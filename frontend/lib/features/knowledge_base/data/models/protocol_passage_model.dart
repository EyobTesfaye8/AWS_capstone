class ProtocolPassageModel {
  const ProtocolPassageModel({
    required this.id,
    this.documentId,
    required this.sourceTitle,
    required this.sourceUrl,
    this.crop,
    this.condition,
    this.growthStage,
    required this.content,
    this.score,
  });

  final String id;
  final String? documentId;
  final String sourceTitle;
  final String sourceUrl;
  final String? crop;
  final String? condition;
  final String? growthStage;
  final String content;
  final double? score;

  factory ProtocolPassageModel.fromJson(Map<String, dynamic> json) {
    final metadata = (json['metadata'] as Map?) ?? const {};
    return ProtocolPassageModel(
      id: (json['id'] ?? json['chunk_id'] ?? json['document_id'] ?? '')
          .toString(),
      documentId: (json['document_id'] ?? metadata['document_id'])?.toString(),
      sourceTitle: (json['source_title'] ??
              json['title'] ??
              metadata['source_title'] ??
              'Extension protocol')
          .toString(),
      sourceUrl:
          (json['source_url'] ?? json['url'] ?? metadata['source_url'] ?? '')
              .toString(),
      crop: (json['crop'] ?? metadata['crop'])?.toString(),
      condition: (json['condition'] ?? metadata['condition'])?.toString(),
      growthStage:
          (json['growth_stage'] ?? metadata['growth_stage'])?.toString(),
      content: (json['content'] ??
              json['text'] ??
              json['excerpt'] ??
              json['passage'] ??
              json['summary'] ??
              '')
          .toString(),
      score: (json['score'] as num?)?.toDouble(),
    );
  }
}

class KnowledgeDocumentResult {
  const KnowledgeDocumentResult({
    required this.documentId,
    required this.sourceTitle,
    this.sourceUrl,
    this.crop,
    this.condition,
    this.growthStage,
    this.status,
    this.chunkCount,
    this.isDemo = false,
  });

  final String documentId;
  final String sourceTitle;
  final String? sourceUrl;
  final String? crop;
  final String? condition;
  final String? growthStage;
  final String? status;
  final int? chunkCount;
  final bool isDemo;

  factory KnowledgeDocumentResult.fromJson(Map<String, dynamic> json) {
    return KnowledgeDocumentResult(
      documentId:
          (json['document_id'] ?? json['id'] ?? '').toString(),
      sourceTitle: json['source_title']?.toString() ?? 'Document',
      sourceUrl: json['source_url']?.toString(),
      crop: json['crop']?.toString(),
      condition: json['condition']?.toString(),
      growthStage: json['growth_stage']?.toString(),
      status: json['status']?.toString(),
      chunkCount: (json['chunk_count'] as num?)?.toInt(),
    );
  }
}
