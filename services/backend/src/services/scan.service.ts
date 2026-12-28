import crypto from 'node:crypto';
import { env } from '../config/env';
import * as scanRepository from '../repositories/scan.repository';
import {
  ADVISORY_DISCLAIMER,
  type AgentDiagnosisResponse,
  type Citation,
  type CvPrediction,
  type CvServiceResponse,
  type ScanDto,
  type ScanWithReview,
  type TreatmentPlan,
} from '../types/scan.types';
import {
  BadRequestError,
  NotFoundError,
  UnprocessableEntityError,
} from '../utils/errors.util';
import { logger } from '../utils/logger.util';
import { toPaginationMeta, type PaginationMeta } from '../validators/common.validator';
import type { ListScansQuery } from '../validators/scan.validator';
import * as agentClient from './agent-client.service';
import * as awsAiService from './aws-ai.service';
import * as cvClient from './cv-client.service';
import * as farmService from './farm.service';
import * as ragClient from './rag-client.service';
import * as storageService from './storage.service';
import * as weatherService from './weather.service';

const WITHHELD_REASON =
  'Confidence below threshold or missing verified citations; dosage withheld for safety.';
const DEFAULT_UNCERTAINTY_NOTICE =
  'Diagnosis confidence is below the safety threshold or verified citations are missing. This scan has been escalated for human agronomist review.';

const DOSAGE_STEP_REGEX =
  /\b(\d+(\.\d+)?\s*(ml|l|g|kg|oz|tbsp|tsp|ppm|%|gallons?|liters?|litres?)\b|dosage|dose|per\s+(liter|litre|gallon|hectare|acre|m2|ha)|mix\s+\d)/i;

const SYNTHETIC_UNKNOWN_PREDICTION: CvPrediction = {
  label: 'Unknown Condition',
  category: 'unknown',
  confidence: 0,
  bbox: [0, 0, 0, 0],
};

export interface SafetyGateResult {
  topPrediction: CvPrediction;
  needsEscalation: boolean;
  status: 'completed' | 'escalated';
  treatmentPlan: TreatmentPlan;
  citations: Citation[];
  overridden: boolean;
}

export interface CreateScanServiceInput {
  userId: string;
  farmId: string;
  file: Express.Multer.File | undefined;
  farmerNotes?: string | null;
  requestId?: string;
}

function selectTopPrediction(predictions: CvPrediction[]): CvPrediction {
  if (predictions.length === 0) {
    return { ...SYNTHETIC_UNKNOWN_PREDICTION, bbox: [0, 0, 0, 0] };
  }

  return predictions.reduce((best, candidate) =>
    candidate.confidence > best.confidence ? candidate : best,
  );
}

export function applySafetyGate(
  cvResult: CvServiceResponse,
  agentResponse: AgentDiagnosisResponse,
  threshold: number,
): SafetyGateResult {
  const topPrediction = selectTopPrediction(cvResult.predictions);
  const belowThreshold = topPrediction.confidence < threshold;
  const missingCitations =
    topPrediction.category !== 'healthy' && agentResponse.citations.length === 0;
  const agentEscalated = agentResponse.needs_expert_escalation === true;
  const forcedBySafetyRule = belowThreshold || missingCitations;
  const needsEscalation = agentEscalated || forcedBySafetyRule;
  const overridden = !agentEscalated && forcedBySafetyRule;

  if (overridden) {
    logger.warn(
      {
        event: 'SAFETY_GATE_OVERRIDE',
        label: topPrediction.label,
        category: topPrediction.category,
        confidence: topPrediction.confidence,
        threshold,
        below_threshold: belowThreshold,
        missing_citations: missingCitations,
        citation_count: agentResponse.citations.length,
      },
      'SAFETY_GATE_OVERRIDE: forced expert escalation over agent response',
    );
  }

  const trimmedUncertainty = agentResponse.uncertainty_notice?.trim() || null;

  const treatmentPlan: TreatmentPlan = forcedBySafetyRule
    ? {
        diagnosis_summary: agentResponse.diagnosis_summary,
        treatment_steps: agentResponse.treatment_steps.filter(
          (step) => !DOSAGE_STEP_REGEX.test(step),
        ),
        dosage_and_timing: null,
        preventive_measures: [...agentResponse.preventive_measures],
        uncertainty_notice: trimmedUncertainty ?? DEFAULT_UNCERTAINTY_NOTICE,
        withheld_reason: WITHHELD_REASON,
      }
    : {
        diagnosis_summary: agentResponse.diagnosis_summary,
        treatment_steps: [...agentResponse.treatment_steps],
        dosage_and_timing: agentResponse.dosage_and_timing,
        preventive_measures: [...agentResponse.preventive_measures],
        uncertainty_notice: trimmedUncertainty,
      };

  return {
    topPrediction,
    needsEscalation,
    status: needsEscalation ? 'escalated' : 'completed',
    treatmentPlan,
    citations: [...agentResponse.citations],
    overridden,
  };
}

async function toScanDto(scan: ScanWithReview): Promise<ScanDto> {
  const signedImageUrl = await storageService.getSignedImageUrl(scan.image_key);
  const { image_key: _imageKey, ...rest } = scan;
  return {
    ...rest,
    image_url: signedImageUrl,
    advisory_disclaimer: ADVISORY_DISCLAIMER,
  };
}

export async function createScan(input: CreateScanServiceInput): Promise<ScanDto> {
  const farm = await farmService.getOwnedFarm(input.userId, input.farmId);

  if (!input.file || !input.file.buffer) {
    throw new BadRequestError(
      'Crop image file is required (field name: image)',
      'IMAGE_REQUIRED',
    );
  }

  const cvResult = await cvClient.predictCropImage({
    buffer: input.file.buffer,
    filename: input.file.originalname || 'crop-image',
    mimeType: input.file.mimetype,
    cropHint: farm.crop_type,
    requestId: input.requestId,
  });

  if (!cvResult.quality_passed) {
    throw new UnprocessableEntityError(
      cvResult.quality_issue ?? 'Image quality is too low. Please retake a clear, well-lit photo.',
      'IMAGE_QUALITY_REJECTED',
      {
        quality_passed: false,
        quality_issue: cvResult.quality_issue,
      },
    );
  }

  const topForRag = selectTopPrediction(cvResult.predictions);
  const scanId = crypto.randomUUID();

  const [weatherOutcome, uploadOutcome, ragPassages] = await Promise.all([
    Promise.allSettled([weatherService.fetchWeatherSnapshot(farm.latitude, farm.longitude)]).then(
      ([res]) => res,
    ),
    Promise.allSettled([
      storageService.uploadScanImage({
        farmId: farm.id,
        buffer: input.file.buffer,
        mimeType: input.file.mimetype as 'image/jpeg' | 'image/png',
      }),
    ]).then(([res]) => res),
    ragClient.tryRetrievePassagesForAgent(
      {
        q: `${cvResult.crop ?? farm.crop_type} ${topForRag.label}`.trim(),
        crop: cvResult.crop ?? farm.crop_type,
        condition: topForRag.label,
        growth_stage: farm.planting_stage ?? undefined,
        top_k: 5,
      },
      input.requestId,
    ),
  ]);

  if (uploadOutcome.status === 'rejected') {
    throw uploadOutcome.reason;
  }

  const { imageKey } = uploadOutcome.value;

  if (weatherOutcome.status === 'rejected') {
    await storageService.deleteObjectBestEffort(imageKey);
    throw weatherOutcome.reason;
  }

  const weather = weatherOutcome.value;
  const normalizedNotes = input.farmerNotes?.trim() ? input.farmerNotes.trim() : null;

  let record;
  try {
    const agentResponse = await agentClient.generateDiagnosis(
      {
        scan_id: scanId,
        farm_id: farm.id,
        scan_context: {
          farm_region: farm.region,
          crop_type: farm.crop_type,
          planting_stage: farm.planting_stage,
          farmer_notes: normalizedNotes,
        },
        cv_result: cvResult,
        rag_result: { passages: ragPassages },
        weather,
        confidence_threshold: env.CONFIDENCE_THRESHOLD,
      },
      input.requestId,
    );

    // Enrich Agent v1 boilerplate with real grounded RAG LLM guidance when passages exist
    let enrichedAgentResponse = agentResponse;
    if (
      ragPassages.length > 0 &&
      topForRag.category !== 'healthy' &&
      !agentResponse.needs_expert_escalation
    ) {
      const normalizedCrop = ragClient.normalizeCropForRag(cvResult.crop ?? farm.crop_type);
      const normalizedDisease = ragClient.normalizeConditionLabel(topForRag.label);
      try {
        const ragSummary = await ragClient.queryRagLlm(
          {
            question: `Provide concise symptoms, prevention, and safe management advice for ${normalizedDisease ?? topForRag.label} on ${normalizedCrop ?? farm.crop_type} in Ethiopia.`,
            crop: normalizedCrop,
            disease: normalizedDisease,
            top_k: 4,
            prioritize_ethiopian: true,
          },
          input.requestId,
        );
        if (ragSummary.evidence_sufficient && ragSummary.generated_answer) {
          enrichedAgentResponse = {
            ...agentResponse,
            diagnosis_summary: ragSummary.generated_answer,
            citations:
              ragSummary.citations.length > 0 ? ragSummary.citations : agentResponse.citations,
          };
        }
      } catch (ragErr) {
        logger.warn({ err: ragErr, requestId: input.requestId }, 'RAG diagnosis enrichment skipped');
      }
    }

    const gated = applySafetyGate(cvResult, enrichedAgentResponse, env.CONFIDENCE_THRESHOLD);

    record = await scanRepository.createScan({
      id: scanId,
      farmId: farm.id,
      imageKey,
      imageUrl: null,
      cvLabel: gated.topPrediction.label,
      cvCategory: gated.topPrediction.category,
      detectedCrop: cvResult.crop,
      confidence: gated.topPrediction.confidence,
      boundingBoxesJson: cvResult.predictions,
      weatherJson: weather,
      treatmentPlanJson: gated.treatmentPlan,
      citationsJson: gated.citations,
      farmerNotes: normalizedNotes,
      needsExpertEscalation: gated.needsEscalation,
      status: gated.status,
    });
  } catch (err) {
    await storageService.deleteObjectBestEffort(imageKey);
    throw err;
  }

  // Best-effort Amazon SNS alert when low confidence or missing evidence triggers agronomist review
  if (record.needs_expert_escalation) {
    void awsAiService.publishAlertBestEffort({
      subject: `[Agri-AI] Escalated scan in ${farm.region}: ${record.cv_label}`,
      message: [
        `A crop scan requires agronomist review.`,
        `Scan ID: ${record.id}`,
        `Region: ${farm.region}`,
        `Crop: ${record.detected_crop ?? farm.crop_type}`,
        `Top Prediction: ${record.cv_label} (${Math.round(record.confidence * 100)}%)`,
        `Notes: ${normalizedNotes ?? 'None'}`,
      ].join('\n'),
      attributes: {
        alert_type: 'scan_escalation',
        region: farm.region,
      },
    });
  }

  return toScanDto({
    ...record,
    expert_review: null,
  });
}

export async function listFarmScans(
  userId: string,
  farmId: string,
  query: ListScansQuery,
): Promise<{ data: ScanDto[]; pagination: PaginationMeta }> {
  await farmService.getOwnedFarm(userId, farmId);

  const offset = (query.page - 1) * query.limit;
  const { rows, total } = await scanRepository.listScansForFarmer({
    userId,
    farmId,
    status: query.status,
    needsExpertEscalation: query.needs_expert_escalation,
    cropType: query.crop_type,
    from: query.from,
    to: query.to,
    limit: query.limit,
    offset,
  });

  const data = await Promise.all(rows.map(toScanDto));
  return {
    data,
    pagination: toPaginationMeta(query.page, query.limit, total),
  };
}

export async function listAllUserScans(
  userId: string,
  query: ListScansQuery,
): Promise<{ data: ScanDto[]; pagination: PaginationMeta }> {
  const offset = (query.page - 1) * query.limit;
  const { rows, total } = await scanRepository.listScansForFarmer({
    userId,
    farmId: query.farm_id,
    status: query.status,
    needsExpertEscalation: query.needs_expert_escalation,
    cropType: query.crop_type,
    from: query.from,
    to: query.to,
    limit: query.limit,
    offset,
  });

  const data = await Promise.all(rows.map(toScanDto));
  return {
    data,
    pagination: toPaginationMeta(query.page, query.limit, total),
  };
}

export async function getOwnedScan(userId: string, scanId: string): Promise<ScanDto> {
  const scan = await scanRepository.findScanByIdForFarmer(scanId, userId);
  if (!scan) {
    throw new NotFoundError('Scan not found', 'NOT_FOUND');
  }
  return toScanDto(scan);
}
