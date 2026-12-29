import '../constants/api_endpoints.dart';
import '../network/api_client.dart';

class AppLanguageOption {
  const AppLanguageOption({
    required this.code,
    required this.label,
    required this.nativeLabel,
  });

  final String code;
  final String label;
  final String nativeLabel;
}

/// Client for AWS Amazon Translate via `/api/v1/localize/*`.
class LocalizationService {
  LocalizationService({required this.apiClient});

  final ApiClient apiClient;

  static const List<AppLanguageOption> supportedLanguages = [
    AppLanguageOption(code: 'en', label: 'English', nativeLabel: 'English'),
    AppLanguageOption(code: 'am', label: 'Amharic', nativeLabel: 'አማርኛ'),
    AppLanguageOption(code: 'so', label: 'Somali', nativeLabel: 'Soomaali'),
    AppLanguageOption(code: 'sw', label: 'Swahili', nativeLabel: 'Kiswahili'),
    AppLanguageOption(code: 'ar', label: 'Arabic', nativeLabel: 'العربية'),
    AppLanguageOption(code: 'fr', label: 'French', nativeLabel: 'Français'),
  ];

  static AppLanguageOption optionFor(String code) {
    final normalized = code.trim().toLowerCase();
    for (final opt in supportedLanguages) {
      if (opt.code == normalized) return opt;
    }
    return supportedLanguages.first;
  }

  Future<String> translateText({
    required String text,
    required String targetLanguage,
    String sourceLanguage = 'auto',
  }) async {
    final cleaned = text.trim();
    if (cleaned.isEmpty) return '';
    final target = targetLanguage.trim().toLowerCase();
    if (target == 'en' && sourceLanguage == 'en') return cleaned;

    final response = await apiClient.post(
      ApiEndpoints.localizeTranslate,
      data: {
        'text': cleaned,
        'target_language': target,
        'source_language': sourceLanguage,
      },
    );
    final translated = response['translated_text'];
    if (translated is String && translated.trim().isNotEmpty) {
      return translated.trim();
    }
    return cleaned;
  }
}
