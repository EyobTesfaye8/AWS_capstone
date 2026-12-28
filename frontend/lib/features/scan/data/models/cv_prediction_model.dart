class CvPredictionModel {
  const CvPredictionModel({
    required this.label,
    required this.category,
    required this.confidence,
    required this.bbox,
  });

  final String label;
  final String category;
  final double confidence;
  final List<double> bbox;

  factory CvPredictionModel.fromJson(Map<String, dynamic> json) {
    final rawBox = json['bbox'];
    final box = rawBox is List
        ? rawBox.map((e) => (e as num).toDouble()).toList()
        : const <double>[];
    return CvPredictionModel(
      label: json['label']?.toString() ?? 'unknown',
      category: json['category']?.toString() ?? 'unknown',
      confidence: (json['confidence'] as num?)?.toDouble() ?? 0.0,
      bbox: box,
    );
  }
}
