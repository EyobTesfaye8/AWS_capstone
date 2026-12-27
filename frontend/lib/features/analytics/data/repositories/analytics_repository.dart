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
    this.totalScans,
    this.windowDays,
    this.isDemo = false,
  });

  final List<OutbreakTrendModel> trends;
  final List<DiseaseFrequencyModel> frequencies;
  final List<RegionRiskSummaryModel> regions;
  final List<RiskAlertModel> alerts;
  final int? totalScans;
  final int? windowDays;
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
    String? interval,
  }) async {
    if (config.demoMode) {
      return _demoBundle();
    }

    final now = DateTime.now().toUtc();
    final fromIso = now.subtract(Duration(days: days)).toIso8601String();
    final toIso = now.toIso8601String();
    final resolvedInterval =
        interval ?? (days <= 14 ? 'day' : (days <= 60 ? 'week' : 'month'));

    final hasRegion = region != null && region != 'All regions';
    final hasCrop = cropType != null && cropType != 'All crops';
    final hasCondition = condition != null && condition != 'All conditions';

    final trendsParams = <String, dynamic>{
      'interval': resolvedInterval,
      'from': fromIso,
      'to': toIso,
      if (hasRegion) 'region': region.toLowerCase(),
      if (hasCrop) 'crop_type': cropType.toLowerCase(),
      if (hasCondition) 'label': condition,
    };
    final frequencyParams = <String, dynamic>{
      'from': fromIso,
      'to': toIso,
      if (hasRegion) 'region': region.toLowerCase(),
      if (hasCrop) 'crop_type': cropType.toLowerCase(),
    };
    final regionsParams = <String, dynamic>{
      'from': fromIso,
      'to': toIso,
      if (hasCrop) 'crop_type': cropType.toLowerCase(),
    };
    final alertsParams = <String, dynamic>{
      'window_days': days.clamp(1, 30),
      if (hasRegion) 'region': region.toLowerCase(),
    };

    final results = await Future.wait([
      apiClient.get(ApiEndpoints.outbreakTrends, queryParameters: trendsParams),
      apiClient.get(
        ApiEndpoints.diseaseFrequency,
        queryParameters: frequencyParams,
      ),
      apiClient.get(ApiEndpoints.regions, queryParameters: regionsParams),
      apiClient.get(ApiEndpoints.riskAlerts, queryParameters: alertsParams),
    ]);

    List<T> parseNestedList<T>(
      Map<String, dynamic> res,
      String key,
      T Function(Map<String, dynamic>) mapper,
    ) {
      final raw = res['data'];
      dynamic listCandidate;
      if (raw is List) {
        listCandidate = raw;
      } else if (raw is Map) {
        listCandidate = raw[key];
      }
      if (listCandidate is List) {
        return listCandidate
            .whereType<Map<String, dynamic>>()
            .map(mapper)
            .toList();
      }
      return const [];
    }

    final freqData = results[1]['data'];
    final totalScans = freqData is Map
        ? (freqData['total_scans'] as num?)?.toInt()
        : null;
    final alertsData = results[3]['data'];
    final windowDays = alertsData is Map
        ? (alertsData['window_days'] as num?)?.toInt()
        : null;

    return AnalyticsBundle(
      trends: parseNestedList(results[0], 'points', OutbreakTrendModel.fromJson),
      frequencies: parseNestedList(
        results[1],
        'items',
        DiseaseFrequencyModel.fromJson,
      ),
      regions: parseNestedList(
        results[2],
        'regions',
        RegionRiskSummaryModel.fromJson,
      ),
      alerts: parseNestedList(results[3], 'alerts', RiskAlertModel.fromJson),
      totalScans: totalScans,
      windowDays: windowDays,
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
