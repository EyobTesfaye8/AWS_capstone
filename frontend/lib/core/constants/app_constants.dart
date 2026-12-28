class AppConstants {
  AppConstants._();

  static const String appName = 'Agri Intelligence';
  static const String appSubtitle = 'Crop intelligence';
  static const String appVersion = '1.0.0';
  static const int maxUploadBytes = 10 * 1024 * 1024;
  static const double confidenceThreshold = 0.70;

  static const String advisoryDisclaimer =
      'This output is an advisory decision-support aid and does not replace '
      'certified agronomic inspection. Follow product label instructions and '
      'local agricultural extension guidance.';

  static const String demoBannerMessage =
      'Demo workspace — data is simulated locally and changes stay on this device.';

  static const List<String> plantingStages = [
    'seedling',
    'vegetative',
    'flowering',
    'fruiting',
    'harvest',
    'dormant',
  ];

  static const List<String> commonCrops = [
    'tomato',
    'maize',
    'potato',
    'wheat',
    'rice',
    'cotton',
    'pepper',
    'soybean',
  ];

  // SharedPreferences keys
  static const String prefOnboardingDone = 'onboarding_completed';
  static const String prefDemoMode = 'demo_mode_enabled';
  static const String prefApiBaseUrl = 'api_base_url';
  static const String prefNotificationsEnabled = 'notifications_enabled';
  static const String prefOutbreakAlertsEnabled = 'outbreak_alerts_enabled';
  static const String prefWeatherAlertsEnabled = 'weather_alerts_enabled';
  static const String prefTemperatureUnit = 'temperature_unit';
  static const String prefSelectedFarmId = 'selected_farm_id';
  static const String prefDemoRole = 'demo_user_role';
}
