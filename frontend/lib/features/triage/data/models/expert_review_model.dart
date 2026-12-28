import '../../../scan/data/models/cv_prediction_model.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../../scan/data/models/weather_snapshot_model.dart';

class TriageFarmContext {
  const TriageFarmContext({
    required this.region,
    this.cropType,
    this.plantingStage,
  });

  final String region;
  final String? cropType;
  final String? plantingStage;

  factory TriageFarmContext.fromJson(Map<String, dynamic> json) {
    return TriageFarmContext(
      region: json['region']?.toString() ?? 'Unknown region',
      cropType: json['crop_type']?.toString(),
      plantingStage: json['planting_stage']?.toString(),
    );
  }
}

class TriageCaseModel {
  const TriageCaseModel({
    required this.id,
    this.imageUrl,
    required this.cvLabel,
    required this.cvCategory,
    this.detectedCrop,
    required this.confidence,
    this.boundingBoxes = const [],
    this.weather,
    this.farmerNotes,
    required this.needsExpertEscalation,
    required this.status,
    required this.createdAt,
    required this.updatedAt,
    this.farmContext,
    this.expertReview,
    this.isDemo = false,
  });

  final String id;
  final String? imageUrl;
  final String cvLabel;
  final String cvCategory;
  final String? detectedCrop;
  final double confidence;
  final List<CvPredictionModel> boundingBoxes;
  final WeatherSnapshotModel? weather;
  final String? farmerNotes;
  final bool needsExpertEscalation;
  final String status;
  final DateTime createdAt;
  final DateTime updatedAt;
  final TriageFarmContext? farmContext;
  final ExpertReviewSummary? expertReview;
  final bool isDemo;

  bool get isResolved => status.toLowerCase() == 'resolved' || expertReview != null;
  bool get canSubmitReview => status.toLowerCase() == 'escalated' && expertReview == null;

  factory TriageCaseModel.fromJson(Map<String, dynamic> json) {
    final boxesRaw = json['bounding_boxes_json'];
    final weatherRaw = json['weather_json'];
    final contextRaw = json['farm_context'];
    final reviewRaw = json['expert_review'];

    return TriageCaseModel(
      id: json['id']?.toString() ?? '',
      imageUrl: json['image_url']?.toString(),
      cvLabel: json['cv_label']?.toString() ?? 'Unknown condition',
      cvCategory: json['cv_category']?.toString() ?? 'unknown',
      detectedCrop: json['detected_crop']?.toString(),
      confidence: (json['confidence'] as num?)?.toDouble() ?? 0.0,
      boundingBoxes: boxesRaw is List
          ? boxesRaw
              .whereType<Map<String, dynamic>>()
              .map(CvPredictionModel.fromJson)
              .toList()
          : const [],
      weather: weatherRaw is Map<String, dynamic>
          ? WeatherSnapshotModel.fromJson(weatherRaw)
          : null,
      farmerNotes: json['farmer_notes']?.toString(),
      needsExpertEscalation: json['needs_expert_escalation'] == true,
      status: json['status']?.toString() ?? 'escalated',
      createdAt: DateTime.tryParse(json['created_at']?.toString() ?? '') ??
          DateTime.now(),
      updatedAt: DateTime.tryParse(json['updated_at']?.toString() ?? '') ??
          DateTime.now(),
      farmContext: contextRaw is Map<String, dynamic>
          ? TriageFarmContext.fromJson(contextRaw)
          : null,
      expertReview: reviewRaw is Map<String, dynamic>
          ? ExpertReviewSummary.fromJson(reviewRaw)
          : null,
    );
  }
}
