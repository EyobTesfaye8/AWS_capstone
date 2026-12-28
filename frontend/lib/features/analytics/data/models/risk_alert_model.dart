class RiskAlertModel {
  const RiskAlertModel({
    required this.type,
    required this.severity,
    required this.region,
    required this.title,
    required this.message,
    this.condition,
    required this.detectedAt,
    this.isDemo = false,
  });

  final String type;
  final String severity;
  final String region;
  final String title;
  final String message;
  final String? condition;
  final DateTime detectedAt;
  final bool isDemo;

  bool get isHigh => severity.toLowerCase() == 'high';

  factory RiskAlertModel.fromJson(Map<String, dynamic> json) {
    return RiskAlertModel(
      type: json['type']?.toString() ?? 'weather_risk',
      severity: json['severity']?.toString() ?? 'moderate',
      region: json['region']?.toString() ?? '',
      title: json['title']?.toString() ?? 'Risk alert',
      message: json['message']?.toString() ?? '',
      condition: json['condition']?.toString(),
      detectedAt: DateTime.tryParse(json['detected_at']?.toString() ?? '') ??
          DateTime.now(),
    );
  }
}
