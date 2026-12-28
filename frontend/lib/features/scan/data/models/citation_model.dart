class CitationModel {
  const CitationModel({
    required this.sourceTitle,
    required this.sourceUrl,
  });

  final String sourceTitle;
  final String sourceUrl;

  factory CitationModel.fromJson(Map<String, dynamic> json) {
    return CitationModel(
      sourceTitle: json['source_title']?.toString() ?? 'Extension reference',
      sourceUrl: json['source_url']?.toString() ?? '',
    );
  }
}
