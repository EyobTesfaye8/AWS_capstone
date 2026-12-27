import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/api_client.dart';
import '../../../../core/network/pagination_meta.dart';
import '../../../scan/data/models/cv_prediction_model.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../../scan/data/models/weather_snapshot_model.dart';
import '../models/expert_review_model.dart';

class TriageRepository {
  TriageRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  static List<TriageCaseModel> initialDemoCases() {
    final now = DateTime.now();
    return [
      TriageCaseModel(
        id: 'demo-triage-1',
        cvLabel: 'Uncertain symptoms',
        cvCategory: 'unknown',
        detectedCrop: 'tomato',
        confidence: 0.62,
        boundingBoxes: const [
          CvPredictionModel(
            label: 'Uncertain spots',
            category: 'unknown',
            confidence: 0.62,
            bbox: [0.22, 0.25, 0.66, 0.71],
          ),
        ],
        weather: const WeatherSnapshotModel(
          status: 'ok',
          temperatureC: 22.0,
          humidityPct: 86.0,
          precipitationProbPct: 65.0,
          condition: 'Cool, humid morning dew',
          source: 'Simulated demo weather',
        ),
        farmerNotes:
            'Irregular pale spots appearing along mid-canopy edges after rain.',
        needsExpertEscalation: true,
        status: 'escalated',
        createdAt: now.subtract(const Duration(hours: 5)),
        updatedAt: now.subtract(const Duration(hours: 5)),
        farmContext: const TriageFarmContext(
          region: 'nashik, maharashtra',
          cropType: 'tomato',
          plantingStage: 'flowering',
        ),
        isDemo: true,
      ),
      TriageCaseModel(
        id: 'demo-triage-2',
        cvLabel: 'Late blight suspect',
        cvCategory: 'fungal',
        detectedCrop: 'potato',
        confidence: 0.58,
        weather: const WeatherSnapshotModel(
          status: 'ok',
          temperatureC: 18.0,
          humidityPct: 91.0,
          precipitationProbPct: 75.0,
          condition: 'Persistent overcast moisture',
          source: 'Simulated demo weather',
        ),
        farmerNotes: 'Dark water-soaked borders spreading rapidly overnight.',
        needsExpertEscalation: true,
        status: 'escalated',
        createdAt: now.subtract(const Duration(days: 1)),
        updatedAt: now.subtract(const Duration(days: 1)),
        farmContext: const TriageFarmContext(
          region: 'pune, maharashtra',
          cropType: 'potato',
          plantingStage: 'vegetative',
        ),
        isDemo: true,
      ),
      TriageCaseModel(
        id: 'demo-triage-3',
        cvLabel: 'Early blight',
        cvCategory: 'fungal',
        detectedCrop: 'tomato',
        confidence: 0.66,
        farmerNotes: 'Target-like rings on lower leaves.',
        needsExpertEscalation: true,
        status: 'resolved',
        createdAt: now.subtract(const Duration(days: 3)),
        updatedAt: now.subtract(const Duration(days: 2)),
        farmContext: const TriageFarmContext(
          region: 'nashik, maharashtra',
          cropType: 'tomato',
          plantingStage: 'fruiting',
        ),
        expertReview: ExpertReviewSummary(
          id: 'demo-rev-1',
          decision: 'confirmed',
          verifiedDiagnosis: 'Alternaria solani (Early blight)',
          notes:
              'Confirmed concentric rings on basal foliage. Prune affected lower leaves and follow label sanitation intervals.',
          resolvedAt: now.subtract(const Duration(days: 2)),
          agronomistName: 'Dr. Kavita Rao',
        ),
        isDemo: true,
      ),
    ];
  }

  Future<PaginatedResult<TriageCaseModel>> fetchTriageCases({
    String status = 'escalated',
    String? region,
    String? cropType,
    DateTime? from,
    DateTime? to,
    int page = 1,
    int limit = 20,
  }) async {
    if (config.demoMode) {
      final filtered = initialDemoCases().where((c) {
        if (status != 'all' && c.status != status) return false;
        if (region != null &&
            region.isNotEmpty &&
            c.farmContext?.region.toLowerCase() != region.toLowerCase()) {
          return false;
        }
        if (cropType != null &&
            cropType.isNotEmpty &&
            c.farmContext?.cropType?.toLowerCase() != cropType.toLowerCase()) {
          return false;
        }
        return true;
      }).toList();
      return PaginatedResult(
        items: filtered,
        pagination: PaginationMeta(
          page: 1,
          limit: filtered.isEmpty ? limit : filtered.length,
          total: filtered.length,
          totalPages: 1,
        ),
      );
    }

    final response = await apiClient.get(
      ApiEndpoints.triage,
      queryParameters: {
        'page': page,
        'limit': limit,
        'status': status,
        if (region != null && region.trim().isNotEmpty)
          'region': region.trim().toLowerCase(),
        if (cropType != null && cropType.trim().isNotEmpty)
          'crop_type': cropType.trim().toLowerCase(),
        if (from != null) 'from': from.toUtc().toIso8601String(),
        if (to != null) 'to': to.toUtc().toIso8601String(),
      },
    );
    final raw = response['data'];
    final items = raw is List
        ? raw
            .whereType<Map<String, dynamic>>()
            .map(TriageCaseModel.fromJson)
            .toList()
        : const <TriageCaseModel>[];
    final pagination = PaginationMeta.fromJson(
      response['pagination'] as Map<String, dynamic>?,
    );
    return PaginatedResult(items: items, pagination: pagination);
  }

  Future<TriageCaseModel> fetchTriageCase(String scanId) async {
    if (config.demoMode) {
      for (final item in initialDemoCases()) {
        if (item.id == scanId) return item;
      }
    }
    final response = await apiClient.get(ApiEndpoints.triageCase(scanId));
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return TriageCaseModel.fromJson(data);
  }

  Future<TriageCaseModel> submitReview({
    required String scanId,
    required String decision,
    required String verifiedDiagnosis,
    required String notes,
  }) async {
    if (config.demoMode) {
      final now = DateTime.now();
      final existing = await fetchTriageCase(scanId);
      return TriageCaseModel(
        id: existing.id,
        imageUrl: existing.imageUrl,
        cvLabel: existing.cvLabel,
        cvCategory: existing.cvCategory,
        detectedCrop: existing.detectedCrop,
        confidence: existing.confidence,
        boundingBoxes: existing.boundingBoxes,
        weather: existing.weather,
        farmerNotes: existing.farmerNotes,
        needsExpertEscalation: existing.needsExpertEscalation,
        status: 'resolved',
        createdAt: existing.createdAt,
        updatedAt: now,
        farmContext: existing.farmContext,
        expertReview: ExpertReviewSummary(
          id: 'demo-review-${now.microsecondsSinceEpoch}',
          decision: decision,
          verifiedDiagnosis: verifiedDiagnosis.trim(),
          notes: notes.trim(),
          resolvedAt: now,
          agronomistName: 'Demo Agronomist',
        ),
        isDemo: true,
      );
    }

    final response = await apiClient.post(
      ApiEndpoints.triageReviews(scanId),
      data: {
        'decision': decision,
        'verified_diagnosis': verifiedDiagnosis.trim(),
        'notes': notes.trim(),
      },
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return TriageCaseModel.fromJson(data);
  }
}
