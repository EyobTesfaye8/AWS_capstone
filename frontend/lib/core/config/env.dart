/// Compile-time environment configuration via `--dart-define`.
class AppEnv {
  AppEnv._();

  static const String appEnv = String.fromEnvironment(
    'APP_ENV',
    defaultValue: 'development',
  );

  /// Default points to the Android emulator loopback alias for localhost:3000.
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3000/api/v1',
  );

  /// When true, the app starts in clearly-labeled offline demo workspace mode
  /// so every screen works without requiring a live backend server.
  static const bool defaultDemoMode = bool.fromEnvironment(
    'DEMO_MODE',
    defaultValue: true,
  );
}
