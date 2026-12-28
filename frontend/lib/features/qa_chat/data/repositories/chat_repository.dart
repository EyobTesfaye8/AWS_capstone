import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/constants/app_constants.dart';
import '../../../../core/network/api_client.dart';
import '../../../../core/network/pagination_meta.dart';
import '../../../scan/data/models/citation_model.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../models/chat_message_model.dart';

class ChatRepository {
  ChatRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  Future<PaginatedResult<ChatMessageModel>> fetchMessages({
    required String scanId,
    int page = 1,
    int limit = 50,
  }) async {
    if (config.demoMode) {
      return const PaginatedResult(
        items: [],
        pagination: PaginationMeta(page: 1, limit: 50, total: 0, totalPages: 1),
      );
    }

    final response = await apiClient.get(
      ApiEndpoints.scanChat(scanId),
      queryParameters: {'page': page, 'limit': limit},
    );
    final raw = response['data'];
    final items = raw is List
        ? raw
            .whereType<Map<String, dynamic>>()
            .map(ChatMessageModel.fromJson)
            .toList()
        : const <ChatMessageModel>[];
    final pagination = PaginationMeta.fromJson(
      response['pagination'] as Map<String, dynamic>?,
    );
    return PaginatedResult(items: items, pagination: pagination);
  }

  Future<ChatReplyResult> sendMessage({
    required String scanId,
    required String message,
    ScanResultModel? demoScanContext,
  }) async {
    final trimmed = message.trim();
    if (config.demoMode) {
      final now = DateTime.now();
      final userMsg = ChatMessageModel(
        id: 'demo-user-${now.microsecondsSinceEpoch}',
        scanId: scanId,
        sender: 'user',
        messageText: trimmed,
        createdAt: now,
        isDemo: true,
      );

      final isEscalated = demoScanContext?.isEscalated == true;
      final label = demoScanContext?.cvLabel ?? 'your crop scan';
      final asksDosage = RegExp(
        r'dosage|dose|spray|chemical|ml|gram|liter|litre',
        caseSensitive: false,
      ).hasMatch(trimmed);

      final isRefusal = isEscalated && asksDosage;
      final assistantText = isRefusal
          ? 'This simulated scan is currently flagged for agronomist review, so specific chemical dosage recommendations are withheld for safety.'
          : 'Simulated follow-up note for "$label": continue field sanitation, monitor lower foliage humidity, and consult your local agricultural extension office or agronomist before applying inputs.';

      final assistantMsg = ChatMessageModel(
        id: 'demo-assistant-${now.microsecondsSinceEpoch}',
        scanId: scanId,
        sender: 'assistant',
        messageText: assistantText,
        citations: isRefusal
            ? const []
            : const [
                CitationModel(
                  sourceTitle: 'UMN Extension IPM Principles',
                  sourceUrl: 'https://extension.umn.edu/',
                ),
              ],
        isRefusal: isRefusal,
        createdAt: now.add(const Duration(milliseconds: 1)),
        isDemo: true,
      );

      return ChatReplyResult(
        userMessage: userMsg,
        assistantMessage: assistantMsg,
        refusalReason: isRefusal
            ? 'Dosage withheld pending agronomist review.'
            : null,
        advisoryDisclaimer: AppConstants.advisoryDisclaimer,
      );
    }

    final response = await apiClient.post(
      ApiEndpoints.scanChat(scanId),
      data: {'message': trimmed},
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return ChatReplyResult.fromJson(data);
  }
}
