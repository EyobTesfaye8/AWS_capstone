import 'dart:typed_data';

import '../constants/api_endpoints.dart';
import '../network/api_client.dart';

class AppLanguageOption {
  const AppLanguageOption({
    required this.code,
    required this.label,
    required this.nativeLabel,
    required this.ttsSupported,
  });

  final String code;
  final String label;
  final String nativeLabel;
  final bool ttsSupported;
}

/// Client for AWS Amazon Translate & Amazon Polly via `/api/v1/localize/*`.
class LocalizationService {
  LocalizationService({required this.apiClient});

  final ApiClient apiClient;

  static const List<AppLanguageOption> supportedLanguages = [
    AppLanguageOption(
      code: 'en',
      label: 'English',
      nativeLabel: 'English',
      ttsSupported: true,
    ),
    AppLanguageOption(
      code: 'am',
      label: 'Amharic',
      nativeLabel: 'አማርኛ',
      ttsSupported: false,
    ),
    AppLanguageOption(
      code: 'so',
      label: 'Somali',
      nativeLabel: 'Soomaali',
      ttsSupported: false,
    ),
    AppLanguageOption(
      code: 'sw',
      label: 'Swahili',
      nativeLabel: 'Kiswahili',
      ttsSupported: false,
    ),
    AppLanguageOption(
      code: 'ar',
      label: 'Arabic',
      nativeLabel: 'العربية',
      ttsSupported: true,
    ),
    AppLanguageOption(
      code: 'fr',
      label: 'French',
      nativeLabel: 'Français',
      ttsSupported: true,
    ),
  ];

  static AppLanguageOption optionFor(String code) {
    final normalized = code.trim().toLowerCase();
    for (final opt in supportedLanguages) {
      if (opt.code == normalized) return opt;
    }
    return supportedLanguages.first;
  }

  /// Strips Markdown formatting symbols so Amazon Polly reads smooth prose.
  static String stripMarkdownForSpeech(String text) {
    return text
        .replaceAll(RegExp(r'#{1,6}\s*'), '')
        .replaceAll(RegExp(r'\*{1,3}([^*]+)\*{1,3}'), r'$1')
        .replaceAll(RegExp(r'`([^`]+)`'), r'$1')
        .replaceAll(RegExp(r'^\s*[-*•]\s+', multiLine: true), '')
        .replaceAll(RegExp(r'\s+'), ' ')
        .trim();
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

  Future<Uint8List> synthesizeSpeech({
    required String text,
    required String language,
  }) async {
    final cleanText = stripMarkdownForSpeech(text);
    final clipped =
        cleanText.length > 2800 ? cleanText.substring(0, 2800) : cleanText;
    return apiClient.postBytes(
      ApiEndpoints.localizeSpeak,
      data: {
        'text': clipped,
        'language': language.trim().toLowerCase(),
      },
    );
  }
}
