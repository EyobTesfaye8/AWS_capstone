/// REST endpoint paths aligned with `services/backend/src/routes/`.
class ApiEndpoints {
  ApiEndpoints._();

  // Auth
  static const String register = '/auth/register';
  static const String login = '/auth/login';
  static const String me = '/auth/me';
  static const String logout = '/auth/logout';

  // Farms (farmer role)
  static const String farms = '/farms';
  static String farmById(String farmId) => '/farms/$farmId';
  static String farmScans(String farmId) => '/farms/$farmId/scans';

  // Scans (farmer role)
  static const String scans = '/scans';
  static String scanById(String scanId) => '/scans/$scanId';
  static String scanChat(String scanId) => '/scans/$scanId/chat';

  // Triage (agronomist / admin)
  static const String triage = '/triage';
  static String triageCase(String scanId) => '/triage/$scanId';
  static String triageReviews(String scanId) => '/triage/$scanId/reviews';

  // Analytics (agronomist / admin; system-metrics admin only)
  static const String diseaseFrequency = '/analytics/disease-frequency';
  static const String outbreakTrends = '/analytics/trends';
  static const String regions = '/analytics/regions';
  static const String riskAlerts = '/analytics/risk-alerts';
  static const String systemMetrics = '/analytics/system-metrics';

  // Health (root origin, outside /api/v1)
  static const String healthLive = '/health/live';
  static const String healthReady = '/health/ready';

  // Knowledge base
  static const String protocols = '/knowledge/protocols';
  static const String knowledgeDocuments = '/knowledge/documents';
  static String knowledgeDocumentById(String documentId) =>
      '/knowledge/documents/$documentId';

  // AWS Localization (Amazon Translate + Amazon Polly)
  static const String localizeLanguages = '/localize/languages';
  static const String localizeTranslate = '/localize/translate';
  static const String localizeSpeak = '/localize/speak';

  // Admin users
  static const String users = '/users';
  static String userById(String userId) => '/users/$userId';
}
