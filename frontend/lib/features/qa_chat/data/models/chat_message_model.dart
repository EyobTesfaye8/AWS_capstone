import '../../../scan/data/models/citation_model.dart';

class ChatMessageModel {
  const ChatMessageModel({
    required this.id,
    required this.scanId,
    required this.sender,
    required this.messageText,
    this.citations = const [],
    this.isRefusal = false,
    required this.createdAt,
    this.isDemo = false,
  });

  final String id;
  final String scanId;
  final String sender;
  final String messageText;
  final List<CitationModel> citations;
  final bool isRefusal;
  final DateTime createdAt;
  final bool isDemo;

  bool get isUser => sender.toLowerCase() == 'user';
  bool get isAssistant => !isUser;

  factory ChatMessageModel.fromJson(Map<String, dynamic> json) {
    final citationsRaw = json['citations_json'];
    return ChatMessageModel(
      id: json['id']?.toString() ?? '',
      scanId: json['scan_id']?.toString() ?? '',
      sender: json['sender']?.toString() ?? 'assistant',
      messageText: json['message_text']?.toString() ?? '',
      citations: citationsRaw is List
          ? citationsRaw
              .whereType<Map<String, dynamic>>()
              .map(CitationModel.fromJson)
              .toList()
          : const [],
      isRefusal: json['is_refusal'] == true,
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now(),
    );
  }
}

class ChatReplyResult {
  const ChatReplyResult({
    required this.userMessage,
    required this.assistantMessage,
    this.refusalReason,
    this.advisoryDisclaimer,
  });

  final ChatMessageModel userMessage;
  final ChatMessageModel assistantMessage;
  final String? refusalReason;
  final String? advisoryDisclaimer;

  factory ChatReplyResult.fromJson(Map<String, dynamic> json) {
    final userRaw = (json['user_message'] as Map<String, dynamic>?) ?? const {};
    final assistantRaw =
        (json['assistant_message'] as Map<String, dynamic>?) ?? const {};
    return ChatReplyResult(
      userMessage: ChatMessageModel.fromJson(userRaw),
      assistantMessage: ChatMessageModel.fromJson(assistantRaw),
      refusalReason: json['refusal_reason']?.toString(),
      advisoryDisclaimer: json['advisory_disclaimer']?.toString(),
    );
  }
}
