class OutbreakTrendModel {
  const OutbreakTrendModel({
    required this.period,
    required this.label,
    required this.region,
    required this.count,
  });

  final String period;
  final String label;
  final String region;
  final int count;

  factory OutbreakTrendModel.fromJson(Map<String, dynamic> json) {
    return OutbreakTrendModel(
      period: json['period']?.toString() ?? '',
      label: json['label']?.toString() ?? '',
      region: json['region']?.toString() ?? '',
      count: (json['count'] as num?)?.toInt() ?? 0,
    );
  }
}

class DiseaseFrequencyModel {
  const DiseaseFrequencyModel({
    required this.label,
    required this.category,
    required this.count,
    required this.percentage,
    required this.avgConfidence,
    this.escalatedCount = 0,
  });

  final String label;
  final String category;
  final int count;
  final double percentage;
  final double avgConfidence;
  final int escalatedCount;

  factory DiseaseFrequencyModel.fromJson(Map<String, dynamic> json) {
    return DiseaseFrequencyModel(
      label: json['label']?.toString() ?? 'Unknown',
      category: json['category']?.toString() ?? 'unknown',
      count: (json['count'] as num?)?.toInt() ?? 0,
      percentage: (json['percentage'] as num?)?.toDouble() ?? 0.0,
      avgConfidence: (json['avg_confidence'] as num?)?.toDouble() ?? 0.0,
      escalatedCount: (json['escalated_count'] as num?)?.toInt() ?? 0,
    );
  }
}

class RegionRiskSummaryModel {
  const RegionRiskSummaryModel({
    required this.region,
    required this.totalScans,
    required this.diseasedScans,
    required this.escalatedScans,
    required this.affectedFarmCount,
    this.dominantCondition,
    this.avgHumidityPct,
    required this.riskLevel,
  });

  final String region;
  final int totalScans;
  final int diseasedScans;
  final int escalatedScans;
  final int affectedFarmCount;
  final String? dominantCondition;
  final double? avgHumidityPct;
  final String riskLevel;

  factory RegionRiskSummaryModel.fromJson(Map<String, dynamic> json) {
    return RegionRiskSummaryModel(
      region: json['region']?.toString() ?? '',
      totalScans: (json['total_scans'] as num?)?.toInt() ?? 0,
      diseasedScans: (json['diseased_scans'] as num?)?.toInt() ?? 0,
      escalatedScans: (json['escalated_scans'] as num?)?.toInt() ?? 0,
      affectedFarmCount: (json['affected_farm_count'] as num?)?.toInt() ?? 0,
      dominantCondition: json['dominant_condition']?.toString(),
      avgHumidityPct: (json['avg_humidity_pct'] as num?)?.toDouble(),
      riskLevel: json['risk_level']?.toString() ?? 'low',
    );
  }
}
