class WeatherSnapshotModel {
  const WeatherSnapshotModel({
    this.temperatureC,
    this.humidityPct,
    this.precipitationProbPct,
    this.condition,
    this.source,
  });

  final double? temperatureC;
  final double? humidityPct;
  final double? precipitationProbPct;
  final String? condition;
  final String? source;

  bool get hasData =>
      temperatureC != null ||
      humidityPct != null ||
      precipitationProbPct != null ||
      (condition != null && condition!.isNotEmpty);

  factory WeatherSnapshotModel.fromJson(Map<String, dynamic> json) {
    return WeatherSnapshotModel(
      temperatureC: (json['temperature_c'] as num?)?.toDouble() ??
          (json['temperature'] as num?)?.toDouble(),
      humidityPct: (json['humidity_pct'] as num?)?.toDouble() ??
          (json['humidity'] as num?)?.toDouble(),
      precipitationProbPct:
          (json['precipitation_prob_pct'] as num?)?.toDouble() ??
              (json['rain_probability_pct'] as num?)?.toDouble(),
      condition: json['condition']?.toString() ?? json['summary']?.toString(),
      source: json['source']?.toString(),
    );
  }
}
