import 'package:agri_intelligence/core/constants/roles.dart';
import 'package:agri_intelligence/core/utils/image_quality_helper.dart';
import 'package:agri_intelligence/features/auth/data/models/user_model.dart';
import 'package:agri_intelligence/features/farms/data/models/farm_model.dart';
import 'package:agri_intelligence/features/scan/data/models/scan_result_model.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('UserRole RBAC', () {
    test('matches backend analytics and triage permissions', () {
      expect(UserRole.farmer.canAccessRegionalAnalytics, isFalse);
      expect(UserRole.farmer.canAccessTriage, isFalse);
      expect(UserRole.farmer.canAccessAdmin, isFalse);

      expect(UserRole.agronomist.canAccessRegionalAnalytics, isTrue);
      expect(UserRole.agronomist.canAccessTriage, isTrue);
      expect(UserRole.agronomist.canAccessAdmin, isFalse);

      expect(UserRole.admin.canAccessRegionalAnalytics, isTrue);
      expect(UserRole.admin.canAccessTriage, isTrue);
      expect(UserRole.admin.canAccessAdmin, isTrue);
    });
  });

  group('UserModel', () {
    test('derives initials and parses backend JSON', () {
      final user = UserModel.fromJson({
        'id': 'u-1',
        'name': 'Aarav Mehta',
        'email': 'aarav@example.com',
        'role': 'farmer',
        'created_at': '2026-10-04T00:00:00Z',
      });
      expect(user.initials, 'AM');
      expect(user.role, UserRole.farmer);
      expect(user.isDemo, isFalse);
    });
  });

  group('FarmModel', () {
    test('serializes create payload matching backend Zod schema', () {
      final farm = FarmModel(
        id: 'f-1',
        userId: 'u-1',
        farmName: 'Green Valley Farm',
        region: 'Nashik, Maharashtra',
        latitude: 19.9975,
        longitude: 73.7898,
        cropType: 'Tomato',
        plantingStage: 'vegetative',
        createdAt: DateTime(2026, 12, 1),
        updatedAt: DateTime(2026, 12, 1),
      );

      final payload = farm.toCreatePayload();
      expect(payload['farm_name'], 'Green Valley Farm');
      expect(payload['region'], 'nashik, maharashtra');
      expect(payload['crop_type'], 'tomato');
      expect(payload['planting_stage'], 'vegetative');
      expect(payload['latitude'], 19.9975);
      expect(payload['longitude'], 73.7898);
    });
  });

  group('ScanResultModel', () {
    test('parses backend ScanDto fields accurately', () {
      final scan = ScanResultModel.fromJson({
        'id': 's-1',
        'farm_id': 'f-1',
        'image_url': 'https://example.com/leaf.jpg',
        'cv_label': 'Early blight',
        'cv_category': 'fungal',
        'detected_crop': 'tomato',
        'confidence': 0.89,
        'bounding_boxes_json': [
          {
            'label': 'Early blight',
            'category': 'fungal',
            'confidence': 0.89,
            'bbox': [10, 20, 60, 70],
          },
        ],
        'weather_json': {
          'temperature_c': 24,
          'humidity_pct': 82,
          'condition': 'Humid',
        },
        'treatment_plan_json': {
          'diagnosis_summary': 'Early blight detected.',
          'treatment_steps': ['Remove lower infected leaves.'],
          'preventive_measures': ['Rotate crops.'],
        },
        'citations_json': [
          {
            'source_title': 'UMN Extension',
            'source_url': 'https://extension.umn.edu/',
          },
        ],
        'farmer_notes': 'Spotted on lower leaves',
        'needs_expert_escalation': false,
        'status': 'completed',
        'created_at': '2026-12-27T10:00:00Z',
      });

      expect(scan.displayStatus, 'Diagnosed');
      expect(scan.boundingBoxes, hasLength(1));
      expect(scan.citations, hasLength(1));
      expect(scan.farmerNotes, 'Spotted on lower leaves');
      expect(scan.weather?.humidityPct, 82);
    });
  });

  group('ImageQualityHelper', () {
    test('validates file extension and 10 MB limit', () {
      expect(ImageQualityHelper.validateBytes(1024, fileName: 'leaf.jpg'), isNull);
      expect(ImageQualityHelper.validateBytes(1024, fileName: 'leaf.PNG'), isNull);
      expect(
        ImageQualityHelper.validateBytes(1024, fileName: 'leaf.gif'),
        isNotNull,
      );
      expect(
        ImageQualityHelper.validateBytes(11 * 1024 * 1024, fileName: 'big.jpg'),
        isNotNull,
      );
      expect(
        ImageQualityHelper.validateBytes(0, fileName: 'empty.png'),
        isNotNull,
      );
    });
  });
}
