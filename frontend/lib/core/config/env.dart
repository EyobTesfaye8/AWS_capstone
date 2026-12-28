/// Compile-time environment configuration via `--dart-define`.
class AppEnv {
  AppEnv._();

  static const String appEnv = String.fromEnvironment(
    'APP_ENV',
    defaultValue: 'development',
  );

  /// Default points to the deployed AWS EC2 Backend API.
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://51.20.78.230:3000/api/v1',
  );

  /// Live API mode is enabled by default now that AWS integration is complete.
  static const bool defaultDemoMode = bool.fromEnvironment(
    'DEMO_MODE',
    defaultValue: false,
  );
}
