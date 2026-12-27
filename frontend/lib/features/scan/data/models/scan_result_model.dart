import 'dart:typed_data';

import 'citation_model.dart';
import 'cv_prediction_model.dart';
import 'treatment_plan_model.dart';
import 'weather_snapshot_model.dart';

class ExpertReviewSummary {
  const ExpertReviewSummary({
    required this.id,
    required this.decision,
    required this.verifiedDiagnosis,
    required this.notes,
    required this.resolvedAt,
    this.agronomistName,
  });

  final String id;
  final String decision;
  final String verifiedDiagnosis;
  final String notes;
  final DateTime resolvedAt;
  final String? agronomistName;

  factory ExpertReviewSummary.fromJson(Map<String, dynamic> json) {
    return ExpertReviewSummary(
      id: json['id']?.toString() ?? '',
      decision: json['decision']?.toString() ?? 'confirmed',
      verifiedDiagnosis: json['verified_diagnosis']?.toString() ?? '',
      notes: json['notes']?.toString() ?? '',
      resolvedAt: DateTime.tryParse(json['resolved_at']?.toString() ?? '') ??
          DateTime.now(),
      agronomistName: json['agronomist_name']?.toString(),
    );
  }
}

class ScanResultModel {
  const ScanResultModel({
    required this.id,
    required this.farmId,
    this.farmName,
    this.imageUrl,
    this.imagePath,
    this.imageBytes,
    required this.cvLabel,
    required this.cvCategory,
    this.detectedCrop,
    required this.confidence,
    this.boundingBoxes = const [],
    this.weather,
    this.treatmentPlan,
    this.citations = const [],
    this.farmerNotes,
    this.needsExpertEscalation = false,
    required this.status,
    this.advisoryDisclaimer,
    this.expertReview,
    required this.createdAt,
    this.isDemo = false,
    this.isPendingPreview = false,
  });

  final String id;
  final String farmId;
  final String? farmName;
  final String? imageUrl;
  final String? imagePath;
  final Uint8List? imageBytes;
  final String cvLabel;
  final String cvCategory;
  final String? detectedCrop;
  final double confidence;
  final List<CvPredictionModel> boundingBoxes;
  final WeatherSnapshotModel? weather;
  final TreatmentPlanModel? treatmentPlan;
  final List<CitationModel> citations;
  final String? farmerNotes;
  final bool needsExpertEscalation;
  final String status; // 'completed' | 'escalated' | 'resolved' | 'pending'
  final String? advisoryDisclaimer;
  final ExpertReviewSummary? expertReview;
  final DateTime createdAt;
  final bool isDemo;
  final bool isPendingPreview;

  bool get isHealthy => cvCategory.toLowerCase() == 'healthy';
  bool get isEscalated => status == 'escalated' || needsExpertEscalation;
  bool get isResolved => status == 'resolved';

  String get displayStatus {
    if (isPendingPreview) return 'Pending';
    if (isResolved) return 'Resolved';
    if (isEscalated) return 'In review';
    if (isHealthy) return 'Healthy';
    return 'Diagnosed';
  }

  String? get preferredImagePath => imagePath ?? imageUrl;

  factory ScanResultModel.fromJson(Map<String, dynamic> json) {
    final boxesRaw = json['bounding_boxes_json'];
    final citationsRaw = json['citations_json'];
    final weatherRaw = json['weather_json'];
    final planRaw = json['treatment_plan_json'];
    final reviewRaw = json['expert_review'];

    return ScanResultModel(
      id: json['id']?.toString() ?? '',
      farmId: json['farm_id']?.toString() ?? '',
      farmName: json['farm_name']?.toString(),
      imageUrl: json['image_url']?.toString(),
      cvLabel: json['cv_label']?.toString() ?? 'Unknown condition',
      cvCategory: json['cv_category']?.toString() ?? 'unknown',
      detectedCrop: json['detected_crop']?.toString(),
      confidence: (json['confidence'] as num?)?.toDouble() ?? 0.0,
      boundingBoxes: boxesRaw is List
          ? boxesRaw
              .whereType<Map<String, dynamic>>()
              .map(CvPredictionModel.fromJson)
              .toList()
          : const [],
      weather: weatherRaw is Map<String, dynamic>
          ? WeatherSnapshotModel.fromJson(weatherRaw)
          : null,
      treatmentPlan: planRaw is Map<String, dynamic>
          ? TreatmentPlanModel.fromJson(planRaw)
          : null,
      citations: citationsRaw is List
          ? citationsRaw
              .whereType<Map<String, dynamic>>()
              .map(CitationModel.fromJson)
              .toList()
          : const [],
      farmerNotes: json['farmer_notes']?.toString(),
      needsExpertEscalation: json['needs_expert_escalation'] == true,
      status: json['status']?.toString() ?? 'completed',
      advisoryDisclaimer: json['advisory_disclaimer']?.toString(),
      expertReview: reviewRaw is Map<String, dynamic>
          ? ExpertReviewSummary.fromJson(reviewRaw)
          : null,
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now(),
    );
  }
}
