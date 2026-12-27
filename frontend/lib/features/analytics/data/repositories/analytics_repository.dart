import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/api_client.dart';
import '../models/outbreak_trend_model.dart';
import '../models/risk_alert_model.dart';

class AnalyticsBundle {
  const AnalyticsBundle({
    required this.trends,
    required this.frequencies,
    required this.regions,
    required this.alerts,
    this.isDemo = false,
  });

  final List<OutbreakTrendModel> trends;
  final List<DiseaseFrequencyModel> frequencies;
  final List<RegionRiskSummaryModel> regions;
  final List<RiskAlertModel> alerts;
  final bool isDemo;
}

class AnalyticsRepository {
  AnalyticsRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  Future<AnalyticsBundle> fetchRegionalAnalytics({
    String? region,
    String? cropType,
    String? condition,
    int days = 30,
  }) async {
    if (config.demoMode) {
      return _demoBundle();
    }

    final params = <String, dynamic>{
      if (region != null && region != 'All regions')
        'region': region.toLowerCase(),
      if (cropType != null && cropType != 'All crops')
        'crop_type': cropType.toLowerCase(),
    };

    final results = await Future.wait([
      apiClient.get(ApiEndpoints.outbreakTrends, queryParameters: params),
      apiClient.get(ApiEndpoints.diseaseFrequency, queryParameters: params),
      apiClient.get(ApiEndpoints.regions, queryParameters: params),
      apiClient.get(ApiEndpoints.riskAlerts, queryParameters: params),
    ]);

    List<T> parseList<T>(
      Map<String, dynamic> res,
      T Function(Map<String, dynamic>) mapper,
    ) {
      final raw = res['data'];
      if (raw is List) {
        return raw.whereType<Map<String, dynamic>>().map(mapper).toList();
      }
      return const [];
    }

    return AnalyticsBundle(
      trends: parseList(results[0], OutbreakTrendModel.fromJson),
      frequencies: parseList(results[1], DiseaseFrequencyModel.fromJson),
      regions: parseList(results[2], RegionRiskSummaryModel.fromJson),
      alerts: parseList(results[3], RiskAlertModel.fromJson),
      isDemo: false,
    );
  }

  AnalyticsBundle _demoBundle() {
    final now = DateTime.now();
    return AnalyticsBundle(
      isDemo: true,
      trends: const [
        OutbreakTrendModel(
          period: 'Dec 3',
          label: 'Early blight',
          region: 'Nashik, Maharashtra',
          count: 2,
        ),
        OutbreakTrendModel(
          period: 'Dec 7',
          label: 'Early blight',
          region: 'Nashik, Maharashtra',
          count: 4,
        ),
        OutbreakTrendModel(
          period: 'Dec 11',
          label: 'Common rust',
          region: 'Pune, Maharashtra',
          count: 3,
        ),
        OutbreakTrendModel(
          period: 'Dec 15',
          label: 'Early blight',
          region: 'Nashik, Maharashtra',
          count: 2,
        ),
        OutbreakTrendModel(
          period: 'Dec 19',
          label: 'Early blight',
          region: 'Nashik, Maharashtra',
          count: 5,
        ),
        OutbreakTrendModel(
          period: 'Dec 23',
          label: 'Common rust',
          region: 'Pune, Maharashtra',
          count: 3,
        ),
        OutbreakTrendModel(
          period: 'Dec 27',
          label: 'Early blight',
          region: 'Nashik, Maharashtra',
          count: 6,
        ),
      ],
      frequencies: const [
        DiseaseFrequencyModel(
          label: 'Early blight',
          category: 'fungal',
          count: 14,
          percentage: 56,
          avgConfidence: 0.88,
          escalatedCount: 2,
        ),
        DiseaseFrequencyModel(
          label: 'Healthy crop',
          category: 'healthy',
          count: 6,
          percentage: 24,
          avgConfidence: 0.95,
        ),
        DiseaseFrequencyModel(
          label: 'Common rust',
          category: 'fungal',
          count: 3,
          percentage: 12,
          avgConfidence: 0.84,
        ),
        DiseaseFrequencyModel(
          label: 'Uncertain symptoms',
          category: 'unknown',
          count: 2,
          percentage: 8,
          avgConfidence: 0.62,
          escalatedCount: 2,
        ),
      ],
      regions: const [
        RegionRiskSummaryModel(
          region: 'Nashik, Maharashtra',
          totalScans: 18,
          diseasedScans: 12,
          escalatedScans: 2,
          affectedFarmCount: 5,
          dominantCondition: 'Early blight',
          avgHumidityPct: 82,
          riskLevel: 'high',
        ),
        RegionRiskSummaryModel(
          region: 'Pune, Maharashtra',
          totalScans: 7,
          diseasedScans: 3,
          escalatedScans: 0,
          affectedFarmCount: 2,
          dominantCondition: 'Common rust',
          avgHumidityPct: 68,
          riskLevel: 'moderate',
        ),
      ],
      alerts: [
        RiskAlertModel(
          type: 'pathogen_spike',
          severity: 'moderate',
          region: 'Nashik, Maharashtra',
          title: 'Early blight watch · Nashik, Maharashtra',
          message:
              'Demo alert: Elevated humidity and repeated blight reports across nearby plots.',
          condition: 'Early blight',
          detectedAt: now.subtract(const Duration(hours: 4)),
          isDemo: true,
        ),
      ],
    );
  }
}
