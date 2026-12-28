class FarmModel {
  const FarmModel({
    required this.id,
    required this.userId,
    required this.farmName,
    required this.region,
    required this.latitude,
    required this.longitude,
    required this.cropType,
    this.plantingStage,
    required this.createdAt,
    required this.updatedAt,
    this.isDemo = false,
  });

  final String id;
  final String userId;
  final String farmName;
  final String region;
  final double latitude;
  final double longitude;
  final String cropType;
  final String? plantingStage;
  final DateTime createdAt;
  final DateTime updatedAt;
  final bool isDemo;

  String get displayRegion => _titleCase(region);
  String get displayCrop => _titleCase(cropType);
  String get displayStage =>
      plantingStage == null || plantingStage!.isEmpty
          ? 'Not specified'
          : _titleCase(plantingStage!);

  String get summaryLine => '$displayRegion · $displayCrop · $displayStage';

  static String _titleCase(String value) {
    return value
        .replaceAll('_', ' ')
        .split(' ')
        .where((s) => s.isNotEmpty)
        .map((s) => '${s[0].toUpperCase()}${s.substring(1)}')
        .join(' ');
  }

  FarmModel copyWith({
    String? farmName,
    String? region,
    double? latitude,
    double? longitude,
    String? cropType,
    String? plantingStage,
    bool clearStage = false,
    DateTime? updatedAt,
  }) {
    return FarmModel(
      id: id,
      userId: userId,
      farmName: farmName ?? this.farmName,
      region: region ?? this.region,
      latitude: latitude ?? this.latitude,
      longitude: longitude ?? this.longitude,
      cropType: cropType ?? this.cropType,
      plantingStage: clearStage ? null : (plantingStage ?? this.plantingStage),
      createdAt: createdAt,
      updatedAt: updatedAt ?? DateTime.now(),
      isDemo: isDemo,
    );
  }

  factory FarmModel.fromJson(Map<String, dynamic> json) {
    return FarmModel(
      id: json['id']?.toString() ?? '',
      userId: json['user_id']?.toString() ?? '',
      farmName: json['farm_name']?.toString() ?? 'Unnamed farm',
      region: json['region']?.toString() ?? '',
      latitude: (json['latitude'] as num?)?.toDouble() ?? 0,
      longitude: (json['longitude'] as num?)?.toDouble() ?? 0,
      cropType: json['crop_type']?.toString() ?? '',
      plantingStage: json['planting_stage']?.toString(),
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now(),
      updatedAt: DateTime.tryParse(json['updated_at']?.toString() ?? '') ??
          DateTime.now(),
    );
  }

  Map<String, dynamic> toCreatePayload() => {
        'farm_name': farmName.trim(),
        'region': region.trim().toLowerCase(),
        'latitude': latitude,
        'longitude': longitude,
        'crop_type': cropType.trim().toLowerCase(),
        if (plantingStage != null && plantingStage!.isNotEmpty)
          'planting_stage': plantingStage!.toLowerCase(),
      };
}
