import 'env.dart';

class AppConfig {
  AppConfig({
    this.apiBaseUrl = AppEnv.apiBaseUrl,
    this.demoMode = AppEnv.defaultDemoMode,
    this.appEnv = AppEnv.appEnv,
    this.connectTimeout = const Duration(seconds: 10),
    this.receiveTimeout = const Duration(seconds: 30),
    this.maxImageBytes = 10 * 1024 * 1024,
  });

  String apiBaseUrl;
  bool demoMode;
  final String appEnv;
  final Duration connectTimeout;
  final Duration receiveTimeout;
  final int maxImageBytes;

  /// Root origin derived from [apiBaseUrl] for root health checks
  /// (`/health/live`, `/health/ready` live outside `/api/v1`).
  String get healthBaseUrl {
    final trimmed = apiBaseUrl.trim().replaceAll(RegExp(r'/+$'), '');
    if (trimmed.endsWith('/api/v1')) {
      return trimmed.substring(0, trimmed.length - '/api/v1'.length);
    }
    final uri = Uri.tryParse(trimmed);
    if (uri != null && uri.hasScheme && uri.host.isNotEmpty) {
      return uri.hasPort
          ? '${uri.scheme}://${uri.host}:${uri.port}'
          : '${uri.scheme}://${uri.host}';
    }
    return trimmed;
  }
}
