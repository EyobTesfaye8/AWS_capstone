import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/constants/app_constants.dart';
import '../../../../core/network/api_client.dart';
import '../models/citation_model.dart';
import '../models/cv_prediction_model.dart';
import '../models/scan_result_model.dart';
import '../models/treatment_plan_model.dart';
import '../models/weather_snapshot_model.dart';

enum DemoScanScenario {
  highConfidence('High confidence · verified source'),
  lowConfidence('Uncertain symptoms · needs review'),
  healthy('Healthy crop · no disease detected');

  const DemoScanScenario(this.label);
  final String label;
}

class ScanRepository {
  ScanRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  Future<ScanResultModel> submitScan({
    required String farmId,
    required String farmName,
    required String cropType,
    required String imagePath,
    Uint8List? imageBytes,
    String? notes,
    DemoScanScenario scenario = DemoScanScenario.highConfidence,
  }) async {
    if (config.demoMode) {
      return buildDemoScan(
        farmId: farmId,
        farmName: farmName,
        cropType: cropType,
        imagePath: imagePath,
        imageBytes: imageBytes,
        notes: notes,
        scenario: scenario,
      );
    }

    final fileName = _extractFileName(imagePath);
    final multipartFile = imageBytes != null && imageBytes.isNotEmpty
        ? MultipartFile.fromBytes(
            imageBytes,
            filename: fileName,
            contentType: _mediaTypeFor(fileName),
          )
        : await MultipartFile.fromFile(
            imagePath,
            filename: fileName,
            contentType: _mediaTypeFor(fileName),
          );

    final trimmedNotes = notes?.trim();
    final formData = FormData.fromMap({
      'image': multipartFile,
      if (trimmedNotes != null && trimmedNotes.isNotEmpty)
        'farmer_notes': trimmedNotes,
    });

    final response = await apiClient.postMultipart(
      ApiEndpoints.farmScans(farmId),
      formData: formData,
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return ScanResultModel.fromJson(data);
  }

  ScanResultModel buildDemoScan({
    required String farmId,
    required String farmName,
    required String cropType,
    String? imagePath,
    Uint8List? imageBytes,
    String? notes,
    DemoScanScenario scenario = DemoScanScenario.highConfidence,
  }) {
    final now = DateTime.now();
    final trimmedNotes = notes?.trim();

    switch (scenario) {
      case DemoScanScenario.lowConfidence:
        return ScanResultModel(
          id: 'demo-scan-${now.microsecondsSinceEpoch}',
          farmId: farmId,
          farmName: farmName,
          imagePath: imagePath,
          imageBytes: imageBytes,
          cvLabel: 'Uncertain symptoms',
          cvCategory: 'unknown',
          detectedCrop: cropType,
          confidence: 0.62,
          boundingBoxes: const [
            CvPredictionModel(
              label: 'Uncertain lesion',
              category: 'unknown',
              confidence: 0.62,
              bbox: [22, 24, 72, 74],
            ),
          ],
          weather: const WeatherSnapshotModel(
            temperatureC: 24,
            humidityPct: 79,
            precipitationProbPct: 45,
            condition: 'Partly cloudy',
            source: 'Demo weather snapshot',
          ),
          treatmentPlan: const TreatmentPlanModel(
            diagnosisSummary:
                'Simulated result: Confidence (62%) is below the 70% threshold. '
                'This case would be escalated for agronomist review.',
            treatmentSteps: [
              'Retake a sharp photo in natural daylight if possible.',
              'Monitor affected leaves for spread over the next 48 hours.',
            ],
            preventiveMeasures: [
              'Avoid overhead irrigation in the evening.',
              'Isolate heavily spotted debris from healthy rows.',
            ],
            uncertaintyNotice:
                'Dosage recommendations are withheld when confidence is below 70%.',
            withheldReason: 'Low confidence demo scenario',
          ),
          citations: const [],
          farmerNotes: (trimmedNotes == null || trimmedNotes.isEmpty)
              ? null
              : trimmedNotes,
          needsExpertEscalation: true,
          status: 'escalated',
          advisoryDisclaimer: AppConstants.advisoryDisclaimer,
          createdAt: now,
          isDemo: true,
        );
      case DemoScanScenario.healthy:
        return ScanResultModel(
          id: 'demo-scan-${now.microsecondsSinceEpoch}',
          farmId: farmId,
          farmName: farmName,
          imagePath: imagePath,
          imageBytes: imageBytes,
          cvLabel: 'Healthy crop',
          cvCategory: 'healthy',
          detectedCrop: cropType,
          confidence: 0.96,
          weather: const WeatherSnapshotModel(
            temperatureC: 26,
            humidityPct: 58,
            precipitationProbPct: 15,
            condition: 'Clear',
            source: 'Demo weather snapshot',
          ),
          treatmentPlan: const TreatmentPlanModel(
            diagnosisSummary:
                'Simulated result: No significant foliar disease detected in this demo case.',
            preventiveMeasures: [
              'Continue regular morning field scouting.',
              'Maintain balanced irrigation and airflow between plants.',
            ],
          ),
          citations: const [
            CitationModel(
              sourceTitle: 'Healthy canopy management guide (Demo reference)',
              sourceUrl: 'https://extension.umn.edu/',
            ),
          ],
          farmerNotes: (trimmedNotes == null || trimmedNotes.isEmpty)
              ? null
              : trimmedNotes,
          status: 'completed',
          advisoryDisclaimer: AppConstants.advisoryDisclaimer,
          createdAt: now,
          isDemo: true,
        );
      case DemoScanScenario.highConfidence:
        return ScanResultModel(
          id: 'demo-scan-${now.microsecondsSinceEpoch}',
          farmId: farmId,
          farmName: farmName,
          imagePath: imagePath,
          imageBytes: imageBytes,
          cvLabel: 'Early blight',
          cvCategory: 'fungal',
          detectedCrop: cropType,
          confidence: 0.89,
          boundingBoxes: const [
            CvPredictionModel(
              label: 'Early blight',
              category: 'fungal',
              confidence: 0.89,
              bbox: [20, 22, 68, 70],
            ),
          ],
          weather: const WeatherSnapshotModel(
            temperatureC: 23,
            humidityPct: 82,
            precipitationProbPct: 60,
            condition: 'Humid & overcast',
            source: 'Demo weather snapshot',
          ),
          treatmentPlan: const TreatmentPlanModel(
            diagnosisSummary:
                'Simulated demo result: Visual pattern resembles Early blight (Alternaria solani). '
                'Connect the live AI backend for verified diagnosis.',
            treatmentSteps: [
              'Remove heavily affected lower leaves and dispose away from the field.',
              'Improve spacing and canopy airflow to reduce leaf wetness duration.',
              'Consult your local agricultural extension office before applying any fungicide.',
            ],
            dosageAndTiming:
                'Follow local extension guidance and approved product label directions '
                'during dry conditions (simulated demo guidance only).',
            preventiveMeasures: [
              'Rotate crops away from nightshades for 2–3 seasons.',
              'Mulch soil to prevent spore splash during watering.',
              'Water at the base rather than overhead.',
            ],
          ),
          citations: const [
            CitationModel(
              sourceTitle: 'Early blight in tomato and potato',
              sourceUrl:
                  'https://extension.umn.edu/disease-management/early-blight-tomato-and-potato',
            ),
          ],
          farmerNotes: (trimmedNotes == null || trimmedNotes.isEmpty)
              ? null
              : trimmedNotes,
          status: 'completed',
          advisoryDisclaimer: AppConstants.advisoryDisclaimer,
          createdAt: now,
          isDemo: true,
        );
    }
  }

  String _extractFileName(String path) {
    final normalized = path.replaceAll('\\', '/');
    final idx = normalized.lastIndexOf('/');
    final raw = idx >= 0 ? normalized.substring(idx + 1) : normalized;
    if (raw.isEmpty || !raw.contains('.')) return 'crop_scan.jpg';
    return raw;
  }

  DioMediaType _mediaTypeFor(String fileName) {
    if (fileName.toLowerCase().endsWith('.png')) {
      return DioMediaType('image', 'png');
    }
    return DioMediaType('image', 'jpeg');
  }
}
