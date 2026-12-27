import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/constants/app_constants.dart';
import '../../../../core/network/api_client.dart';
import '../../../scan/data/models/citation_model.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../../scan/data/models/treatment_plan_model.dart';
import '../../../scan/data/models/weather_snapshot_model.dart';

class HistoryRepository {
  HistoryRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  static List<ScanResultModel> initialDemoScans() {
    final now = DateTime.now();
    return [
      ScanResultModel(
        id: 'demo-scan-101',
        farmId: 'demo-farm-1',
        farmName: 'Green Valley Farm',
        cvLabel: 'Early blight',
        cvCategory: 'fungal',
        detectedCrop: 'tomato',
        confidence: 0.89,
        weather: const WeatherSnapshotModel(
          temperatureC: 23,
          humidityPct: 82,
          precipitationProbPct: 60,
          condition: 'Humid & overcast',
          source: 'Demo weather snapshot',
        ),
        treatmentPlan: const TreatmentPlanModel(
          diagnosisSummary:
              'Demo entry: Concentric brown leaf spots consistent with early blight.',
          treatmentSteps: [
            'Remove heavily infected lower foliage.',
            'Increase airflow between rows and avoid overhead watering.',
          ],
          preventiveMeasures: [
            'Rotate tomato beds next season.',
            'Apply mulch to reduce soil splash.',
          ],
        ),
        citations: const [
          CitationModel(
            sourceTitle: 'Early blight in tomato and potato',
            sourceUrl:
                'https://extension.umn.edu/disease-management/early-blight-tomato-and-potato',
          ),
        ],
        farmerNotes: 'Noticed yellowing on lower leaves after morning dew.',
        status: 'completed',
        advisoryDisclaimer: AppConstants.advisoryDisclaimer,
        createdAt: now.subtract(const Duration(hours: 6)),
        isDemo: true,
      ),
      ScanResultModel(
        id: 'demo-scan-102',
        farmId: 'demo-farm-1',
        farmName: 'Green Valley Farm',
        cvLabel: 'Uncertain symptoms',
        cvCategory: 'unknown',
        detectedCrop: 'tomato',
        confidence: 0.62,
        treatmentPlan: const TreatmentPlanModel(
          diagnosisSummary:
              'Demo entry: Image queued for agronomist verification due to low confidence.',
          uncertaintyNotice:
              'Dosage guidance withheld until expert review completes.',
        ),
        farmerNotes: 'Slight leaf curling near the east irrigation line.',
        needsExpertEscalation: true,
        status: 'escalated',
        advisoryDisclaimer: AppConstants.advisoryDisclaimer,
        createdAt: now.subtract(const Duration(days: 1, hours: 3)),
        isDemo: true,
      ),
      ScanResultModel(
        id: 'demo-scan-103',
        farmId: 'demo-farm-1',
        farmName: 'Green Valley Farm',
        cvLabel: 'Healthy crop',
        cvCategory: 'healthy',
        detectedCrop: 'tomato',
        confidence: 0.96,
        treatmentPlan: const TreatmentPlanModel(
          diagnosisSummary:
              'Demo entry: Leaves look vigorous with no visible lesion patterns.',
          preventiveMeasures: [
            'Continue weekly preventive scouting.',
          ],
        ),
        status: 'completed',
        advisoryDisclaimer: AppConstants.advisoryDisclaimer,
        createdAt: now.subtract(const Duration(days: 2)),
        isDemo: true,
      ),
      ScanResultModel(
        id: 'demo-scan-104',
        farmId: 'demo-farm-1',
        farmName: 'Green Valley Farm',
        cvLabel: 'Early blight',
        cvCategory: 'fungal',
        detectedCrop: 'tomato',
        confidence: 0.87,
        status: 'resolved',
        expertReview: ExpertReviewSummary(
          id: 'demo-rev-1',
          decision: 'confirmed',
          verifiedDiagnosis: 'Early blight (Alternaria solani)',
          notes: 'Demo review: Continue sanitation and monitor humid nights.',
          resolvedAt: now.subtract(const Duration(days: 3)),
          agronomistName: 'Dr. Maya Patel',
        ),
        advisoryDisclaimer: AppConstants.advisoryDisclaimer,
        createdAt: now.subtract(const Duration(days: 4)),
        isDemo: true,
      ),
      ScanResultModel(
        id: 'demo-scan-105',
        farmId: 'demo-farm-2',
        farmName: 'Riverbend Farm',
        cvLabel: 'Common rust',
        cvCategory: 'fungal',
        detectedCrop: 'maize',
        confidence: 0.84,
        treatmentPlan: const TreatmentPlanModel(
          diagnosisSummary:
              'Demo entry: Small reddish-brown pustules observed on upper maize leaves.',
          treatmentSteps: [
            'Scout adjacent rows to estimate severity.',
            'Consult local extension specialist if spreading rapidly.',
          ],
        ),
        citations: const [
          CitationModel(
            sourceTitle: 'Common rust of corn',
            sourceUrl:
                'https://extension.umn.edu/corn-pest-management/common-rust-corn',
          ),
        ],
        status: 'completed',
        advisoryDisclaimer: AppConstants.advisoryDisclaimer,
        createdAt: now.subtract(const Duration(days: 5)),
        isDemo: true,
      ),
      ScanResultModel(
        id: 'demo-scan-106',
        farmId: 'demo-farm-2',
        farmName: 'Riverbend Farm',
        cvLabel: 'Healthy crop',
        cvCategory: 'healthy',
        detectedCrop: 'maize',
        confidence: 0.94,
        status: 'completed',
        advisoryDisclaimer: AppConstants.advisoryDisclaimer,
        createdAt: now.subtract(const Duration(days: 9)),
        isDemo: true,
      ),
    ];
  }

  Future<List<ScanResultModel>> fetchScans({
    String? farmId,
    String? status,
  }) async {
    if (config.demoMode) {
      return initialDemoScans();
    }
    final endpoint = (farmId != null && farmId.isNotEmpty)
        ? ApiEndpoints.farmScans(farmId)
        : ApiEndpoints.scans;
    final response = await apiClient.get(
      endpoint,
      queryParameters: {
        'page': 1,
        'limit': 100,
        if (status != null && status.isNotEmpty) 'status': status,
      },
    );
    final raw = response['data'];
    if (raw is List) {
      return raw
          .whereType<Map<String, dynamic>>()
          .map(ScanResultModel.fromJson)
          .toList();
    }
    return const [];
  }

  Future<ScanResultModel> fetchScanDetail(String scanId) async {
    final response = await apiClient.get(ApiEndpoints.scanById(scanId));
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return ScanResultModel.fromJson(data);
  }
}
