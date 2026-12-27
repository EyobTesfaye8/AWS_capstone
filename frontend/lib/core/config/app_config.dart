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
}
