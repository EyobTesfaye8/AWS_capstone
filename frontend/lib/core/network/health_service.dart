import '../constants/api_endpoints.dart';
import 'api_client.dart';

class BackendReadinessReport {
  const BackendReadinessReport({
    required this.isLive,
    required this.isReady,
    required this.status,
    required this.uptimeSeconds,
    required this.timestamp,
    required this.dependencies,
  });

  final bool isLive;
  final bool isReady;
  final String status;
  final int? uptimeSeconds;
  final DateTime? timestamp;
  final Map<String, String> dependencies;

  factory BackendReadinessReport.fromResponses({
    required Map<String, dynamic> liveBody,
    required Map<String, dynamic> readyBody,
  }) {
    final deps = <String, String>{};
    final rawDeps = readyBody['dependencies'];
    if (rawDeps is Map) {
      rawDeps.forEach((key, value) {
        deps[key.toString()] = value?.toString() ?? 'unknown';
      });
    }
    final status = readyBody['status']?.toString() ??
        (liveBody['status']?.toString() ?? 'unknown');
    return BackendReadinessReport(
      isLive: liveBody['status']?.toString() == 'ok',
      isReady: status == 'ready',
      status: status,
      uptimeSeconds: (liveBody['uptime_seconds'] as num?)?.toInt(),
      timestamp: DateTime.tryParse(
        (readyBody['timestamp'] ?? liveBody['timestamp'])?.toString() ?? '',
      ),
      dependencies: deps,
    );
  }
}

class HealthService {
  HealthService({required this.apiClient});

  final ApiClient apiClient;

  Future<BackendReadinessReport> checkBackendHealth() async {
    final live = await apiClient.getRootHealth(ApiEndpoints.healthLive);
    final ready = await apiClient.getRootHealth(ApiEndpoints.healthReady);
    return BackendReadinessReport.fromResponses(
      liveBody: live.body,
      readyBody: ready.body,
    );
  }
}
