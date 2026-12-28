class WeatherSnapshotModel {
  const WeatherSnapshotModel({
    this.status = 'ok',
    this.temperatureC,
    this.humidityPct,
    this.precipitationProbPct,
    this.rainfallMmCurrent,
    this.condition,
    this.source,
    this.latitude,
    this.longitude,
    this.fetchedAt,
    this.error,
  });

  final String status;
  final double? temperatureC;
  final double? humidityPct;
  final double? precipitationProbPct;
  final double? rainfallMmCurrent;
  final String? condition;
  final String? source;
  final double? latitude;
  final double? longitude;
  final DateTime? fetchedAt;
  final String? error;

  bool get isUnavailable => status.toLowerCase() == 'unavailable';

  bool get hasData =>
      isUnavailable ||
      temperatureC != null ||
      humidityPct != null ||
      precipitationProbPct != null ||
      rainfallMmCurrent != null ||
      (condition != null && condition!.isNotEmpty);

  factory WeatherSnapshotModel.fromJson(Map<String, dynamic> json) {
    return WeatherSnapshotModel(
      status: json['status']?.toString() ?? 'ok',
      temperatureC: (json['temperature_c'] as num?)?.toDouble() ??
          (json['temperature'] as num?)?.toDouble(),
      humidityPct: (json['relative_humidity_pct'] as num?)?.toDouble() ??
          (json['humidity_pct'] as num?)?.toDouble() ??
          (json['humidity'] as num?)?.toDouble(),
      precipitationProbPct:
          (json['precipitation_probability_pct'] as num?)?.toDouble() ??
              (json['precipitation_prob_pct'] as num?)?.toDouble() ??
              (json['rain_probability_pct'] as num?)?.toDouble(),
      rainfallMmCurrent: (json['rainfall_mm_current'] as num?)?.toDouble(),
      condition: json['forecast_summary']?.toString() ??
          json['condition']?.toString() ??
          json['summary']?.toString(),
      source: json['provider']?.toString() ?? json['source']?.toString(),
      latitude: (json['latitude'] as num?)?.toDouble(),
      longitude: (json['longitude'] as num?)?.toDouble(),
      fetchedAt: json['fetched_at'] != null
          ? DateTime.tryParse(json['fetched_at'].toString())
          : null,
      error: json['error']?.toString(),
    );
  }
}
