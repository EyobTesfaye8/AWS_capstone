import 'dart:convert';
import 'dart:typed_data';
import 'dart:ui';

import 'package:agri_intelligence/core/config/app_config.dart';
import 'package:agri_intelligence/core/constants/roles.dart';
import 'package:agri_intelligence/core/network/api_client.dart';
import 'package:agri_intelligence/core/network/api_exceptions.dart';
import 'package:agri_intelligence/core/network/health_service.dart';
import 'package:agri_intelligence/core/storage/secure_storage_service.dart';
import 'package:agri_intelligence/core/utils/bbox_utils.dart';
import 'package:agri_intelligence/features/admin/data/repositories/admin_repository.dart';
import 'package:agri_intelligence/features/analytics/data/repositories/analytics_repository.dart';
import 'package:agri_intelligence/features/auth/data/repositories/auth_repository.dart';
import 'package:agri_intelligence/features/farms/data/repositories/farm_repository.dart';
import 'package:agri_intelligence/features/history/data/repositories/history_repository.dart';
import 'package:agri_intelligence/features/knowledge_base/data/repositories/knowledge_repository.dart';
import 'package:agri_intelligence/features/qa_chat/data/repositories/chat_repository.dart';
import 'package:agri_intelligence/features/scan/data/models/scan_result_model.dart';
import 'package:agri_intelligence/features/scan/data/models/weather_snapshot_model.dart';
import 'package:agri_intelligence/features/scan/data/repositories/scan_repository.dart';
import 'package:agri_intelligence/features/triage/data/repositories/triage_repository.dart';
import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';

typedef MockHandler = Future<ResponseBody> Function(
  RequestOptions options,
  Uint8List? bodyBytes,
);

class _MockHttpClientAdapter implements HttpClientAdapter {
  _MockHttpClientAdapter(this.handler);

  final MockHandler handler;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    Uint8List? bytes;
    if (requestStream != null) {
      final chunks = <int>[];
      await for (final chunk in requestStream) {
        chunks.addAll(chunk);
      }
      bytes = Uint8List.fromList(chunks);
    }
    return handler(options, bytes);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _jsonResponse(
  Object? body, {
  int statusCode = 200,
}) {
  final text = body == null ? '' : jsonEncode(body);
  return ResponseBody.fromString(
    text,
    statusCode,
    headers: {
      Headers.contentTypeHeader: ['application/json'],
    },
  );
}

({
  AppConfig config,
  SecureStorageService storage,
  ApiClient client,
  List<String?> unauthorizedCodes,
}) _createClient(MockHandler handler) {
  final config = AppConfig(
    apiBaseUrl: 'http://10.0.2.2:3000/api/v1',
    demoMode: false,
  );
  final storage = SecureStorageService();
  final unauthorizedCodes = <String?>[];
  final dio = Dio(BaseOptions(baseUrl: config.apiBaseUrl))
    ..httpClientAdapter = _MockHttpClientAdapter(handler);
  final client = ApiClient(
    config: config,
    storage: storage,
    dio: dio,
    onUnauthorized: (code) => unauthorizedCodes.add(code),
  );
  return (
    config: config,
    storage: storage,
    client: client,
    unauthorizedCodes: unauthorizedCodes,
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('AppConfig and HealthService', () {
    test('defaults Android emulator URL and derives root health origin', () {
      final config = AppConfig(demoMode: false);
      expect(config.apiBaseUrl, 'http://10.0.2.2:3000/api/v1');
      expect(config.healthBaseUrl, 'http://10.0.2.2:3000');

      final custom = AppConfig(
        apiBaseUrl: 'https://api.agri.example.com/api/v1/',
        demoMode: false,
      );
      expect(custom.healthBaseUrl, 'https://api.agri.example.com');
    });

    test('parses /health/live (200) and /health/ready (503 degraded)', () async {
      final requestedUrls = <String>[];
      final env = _createClient((options, _) async {
        requestedUrls.add(options.uri.toString());
        if (options.uri.path == '/health/live') {
          return _jsonResponse({
            'status': 'ok',
            'uptime_seconds': 42,
            'timestamp': '2026-12-27T12:00:00Z',
          });
        }
        return _jsonResponse(
          {
            'status': 'not_ready',
            'timestamp': '2026-12-27T12:00:00Z',
            'dependencies': {
              'database': 'up',
              'cv_service': 'down',
              'agent_service': 'not_configured',
              'rag_service': 'up',
            },
          },
          statusCode: 503,
        );
      });

      final health = HealthService(apiClient: env.client);
      final report = await health.checkBackendHealth();

      expect(requestedUrls, [
        'http://10.0.2.2:3000/health/live',
        'http://10.0.2.2:3000/health/ready',
      ]);
      expect(report.isLive, isTrue);
      expect(report.isReady, isFalse);
      expect(report.status, 'not_ready');
      expect(report.uptimeSeconds, 42);
      expect(report.dependencies['database'], 'up');
      expect(report.dependencies['cv_service'], 'down');
      expect(report.dependencies['agent_service'], 'not_configured');
    });
  });

  group('Centralized ApiException handling', () {
    final cases = <({
      int status,
      Map<String, dynamic> body,
      String expectedCode,
      String expectedSubstring,
    })>[
      (
        status: 400,
        body: {
          'error': {
            'code': 'VALIDATION_ERROR',
            'message': 'Validation failed',
            'details': [
              {'path': 'email', 'message': 'Invalid email address'},
            ],
            'request_id': 'req-400',
          },
        },
        expectedCode: 'VALIDATION_ERROR',
        expectedSubstring: 'Invalid email address',
      ),
      (
        status: 401,
        body: {
          'error': {
            'code': 'TOKEN_EXPIRED',
            'message': 'Token expired',
            'request_id': 'req-401',
          },
        },
        expectedCode: 'TOKEN_EXPIRED',
        expectedSubstring: 'expired',
      ),
      (
        status: 403,
        body: {
          'error': {
            'code': 'FORBIDDEN',
            'message': 'Only agronomists can submit reviews',
            'request_id': 'req-403',
          },
        },
        expectedCode: 'FORBIDDEN',
        expectedSubstring: 'agronomists',
      ),
      (
        status: 404,
        body: {
          'error': {
            'code': 'NOT_FOUND',
            'message': 'Farm not found',
            'request_id': 'req-404',
          },
        },
        expectedCode: 'NOT_FOUND',
        expectedSubstring: 'Farm not found',
      ),
      (
        status: 409,
        body: {
          'error': {
            'code': 'LAST_ADMIN_PROTECTED',
            'message': 'Cannot demote the last admin account',
            'request_id': 'req-409',
          },
        },
        expectedCode: 'LAST_ADMIN_PROTECTED',
        expectedSubstring: 'last admin',
      ),
      (
        status: 413,
        body: {
          'error': {
            'code': 'FILE_TOO_LARGE',
            'message': 'File exceeds 10 MB limit',
            'request_id': 'req-413',
          },
        },
        expectedCode: 'FILE_TOO_LARGE',
        expectedSubstring: '10 MB',
      ),
      (
        status: 415,
        body: {
          'error': {
            'code': 'UNSUPPORTED_IMAGE_TYPE',
            'message': 'Only JPEG and PNG images are allowed',
            'request_id': 'req-415',
          },
        },
        expectedCode: 'UNSUPPORTED_IMAGE_TYPE',
        expectedSubstring: 'JPEG and PNG',
      ),
      (
        status: 422,
        body: {
          'error': {
            'code': 'IMAGE_QUALITY_REJECTED',
            'message': 'Crop image did not pass quality check',
            'details': {'quality_passed': false, 'quality_issue': 'blurry'},
            'request_id': 'req-422',
          },
        },
        expectedCode: 'IMAGE_QUALITY_REJECTED',
        expectedSubstring: 'blurry',
      ),
      (
        status: 429,
        body: {
          'error': {
            'code': 'RATE_LIMITED',
            'message': 'Rate limit exceeded',
            'request_id': 'req-429',
          },
        },
        expectedCode: 'RATE_LIMITED',
        expectedSubstring: 'Too many requests',
      ),
      (
        status: 502,
        body: {
          'error': {
            'code': 'UPSTREAM_BAD_RESPONSE',
            'message': 'Raw stack trace hidden',
            'request_id': 'req-502',
          },
        },
        expectedCode: 'UPSTREAM_BAD_RESPONSE',
        expectedSubstring: 'unexpected response',
      ),
      (
        status: 503,
        body: {
          'error': {
            'code': 'UPSTREAM_NOT_CONFIGURED',
            'message': 'Missing URL',
            'request_id': 'req-503',
          },
        },
        expectedCode: 'UPSTREAM_NOT_CONFIGURED',
        expectedSubstring: 'not configured',
      ),
      (
        status: 504,
        body: {
          'error': {
            'code': 'UPSTREAM_TIMEOUT',
            'message': 'Timed out',
            'request_id': 'req-504',
          },
        },
        expectedCode: 'UPSTREAM_TIMEOUT',
        expectedSubstring: 'timed out',
      ),
    ];

    for (final c in cases) {
      test('maps HTTP ${c.status} (${c.expectedCode})', () async {
        final env = _createClient((_, _) async {
          return _jsonResponse(c.body, statusCode: c.status);
        });

        await expectLater(
          env.client.get('/farms'),
          throwsA(
            isA<ApiException>()
                .having((e) => e.statusCode, 'statusCode', c.status)
                .having((e) => e.code, 'code', c.expectedCode)
                .having(
                  (e) => e.requestId,
                  'requestId',
                  c.body['error']['request_id'],
                )
                .having((e) => e.message, 'message', contains(c.expectedSubstring)),
          ),
        );
      });
    }
  });

  group('Auth integration contract', () {
    test('register never sends role, persists JWT, and restores via /auth/me', () async {
      Map<String, dynamic>? registerPayload;
      String? authHeaderOnMe;
      String? authHeaderOnLogout;

      final env = _createClient((options, _) async {
        if (options.path == '/auth/register') {
          registerPayload = Map<String, dynamic>.from(options.data as Map);
          return _jsonResponse(
            {
              'data': {
                'access_token': 'jwt-token-123',
                'token_type': 'Bearer',
                'expires_in': '24h',
                'user': {
                  'id': 'u-1',
                  'name': 'Aarav Mehta',
                  'email': 'aarav@example.com',
                  'role': 'farmer',
                  'created_at': '2026-12-27T08:00:00Z',
                },
              },
            },
            statusCode: 201,
          );
        }
        if (options.path == '/auth/me') {
          authHeaderOnMe = options.headers['Authorization']?.toString();
          return _jsonResponse({
            'data': {
              'id': 'u-1',
              'name': 'Aarav Mehta',
              'email': 'aarav@example.com',
              'role': 'farmer',
              'created_at': '2026-12-27T08:00:00Z',
            },
          });
        }
        if (options.path == '/auth/logout') {
          authHeaderOnLogout = options.headers['Authorization']?.toString();
          return _jsonResponse({
            'data': {'message': 'Logged out successfully.'},
          });
        }
        return _jsonResponse({});
      });

      final repo = AuthRepository(
        apiClient: env.client,
        storage: env.storage,
        config: env.config,
      );

      final session = await repo.register(
        name: '  Aarav Mehta ',
        email: ' aarav@example.com ',
        password: 'Password123!',
      );
      expect(registerPayload, isNotNull);
      expect(registerPayload!.containsKey('role'), isFalse);
      expect(registerPayload!['name'], 'Aarav Mehta');
      expect(registerPayload!['email'], 'aarav@example.com');
      expect(session.token, 'jwt-token-123');
      expect(session.user.role, UserRole.farmer);
      expect(await env.storage.readToken(), 'jwt-token-123');

      final restored = await repo.restoreSession();
      expect(authHeaderOnMe, 'Bearer jwt-token-123');
      expect(restored?.email, 'aarav@example.com');

      await repo.logout();
      expect(authHeaderOnLogout, 'Bearer jwt-token-123');
      expect(await env.storage.readToken(), isNull);
    });

    test('triggers onUnauthorized with TOKEN_EXPIRED on protected 401', () async {
      final env = _createClient((options, _) async {
        return _jsonResponse(
          {
            'error': {
              'code': 'TOKEN_EXPIRED',
              'message': 'Session expired',
              'request_id': 'req-exp',
            },
          },
          statusCode: 401,
        );
      });
      await env.storage.saveToken('expired-jwt');

      await expectLater(env.client.get('/farms'), throwsA(isA<ApiException>()));
      expect(env.unauthorizedCodes, ['TOKEN_EXPIRED']);
    });
  });

  group('Farms, Scans, History, and Chat repositories', () {
    test('FarmRepository parses paginated list, detail, update, and 204 delete', () async {
      final env = _createClient((options, _) async {
        if (options.method == 'GET' && options.path == '/farms') {
          expect(options.queryParameters['page'], 1);
          expect(options.queryParameters['region'], 'oromia');
          return _jsonResponse({
            'data': [
              {
                'id': 'f-1',
                'user_id': 'u-1',
                'farm_name': 'Highland Plot',
                'region': 'oromia',
                'latitude': 8.98,
                'longitude': 38.79,
                'crop_type': 'potato',
                'planting_stage': 'vegetative',
                'created_at': '2026-12-20T10:00:00Z',
                'updated_at': '2026-12-20T10:00:00Z',
              },
            ],
            'pagination': {
              'page': 1,
              'limit': 20,
              'total': 25,
              'total_pages': 2,
            },
          });
        }
        if (options.method == 'GET' && options.path == '/farms/f-1') {
          return _jsonResponse({
            'data': {
              'id': 'f-1',
              'user_id': 'u-1',
              'farm_name': 'Highland Plot',
              'region': 'oromia',
              'latitude': 8.98,
              'longitude': 38.79,
              'crop_type': 'potato',
              'planting_stage': 'flowering',
              'created_at': '2026-12-20T10:00:00Z',
              'updated_at': '2026-12-21T10:00:00Z',
            },
          });
        }
        if (options.method == 'DELETE' && options.path == '/farms/f-1') {
          return _jsonResponse(null, statusCode: 204);
        }
        return _jsonResponse({});
      });

      final repo = FarmRepository(apiClient: env.client, config: env.config);
      final page = await repo.fetchFarmsPage(page: 1, limit: 20, region: 'Oromia');
      expect(page.items, hasLength(1));
      expect(page.items.first.farmName, 'Highland Plot');
      expect(page.pagination.hasNextPage, isTrue);

      final detail = await repo.fetchFarmById('f-1');
      expect(detail.plantingStage, 'flowering');

      await repo.deleteFarm('f-1');
    });

    test('ScanRepository sends multipart field image + farmer_notes and parses backend ScanDto', () async {
      String? recordedPath;
      String? multipartBodyString;

      final env = _createClient((options, bodyBytes) async {
        recordedPath = options.path;
        multipartBodyString =
            bodyBytes != null ? latin1.decode(bodyBytes) : null;
        return _jsonResponse(
          {
            'data': {
              'id': 'scan-99',
              'farm_id': 'farm-1',
              'image_url': 'https://s3.example.com/leaf.jpg',
              'cv_label': 'Late blight',
              'cv_category': 'fungal',
              'detected_crop': 'tomato',
              'confidence': 0.58,
              'bounding_boxes_json': [
                {
                  'label': 'Late blight',
                  'category': 'fungal',
                  'confidence': 0.58,
                  'bbox': [0.1, 0.2, 0.5, 0.6],
                },
              ],
              'weather_json': {
                'status': 'unavailable',
                'provider': 'open-meteo',
                'error': 'Weather upstream timeout',
                'latitude': 19.99,
                'longitude': 73.78,
                'fetched_at': '2026-12-27T11:00:00Z',
              },
              'treatment_plan_json': {
                'diagnosis_summary': 'Suspected late blight; low confidence.',
                'treatment_steps': ['Remove heavily symptomatic foliage.'],
                'dosage_and_timing': null,
                'preventive_measures': ['Improve canopy ventilation.'],
                'uncertainty_notice':
                    'Confidence below 0.70 threshold; escalated.',
                'withheld_reason':
                    'Dosage withheld until agronomist review completes.',
              },
              'citations_json': [
                {
                  'source_title': 'UMN Extension',
                  'source_url': 'https://extension.umn.edu/',
                },
              ],
              'farmer_notes': 'Spotted after fog',
              'needs_expert_escalation': true,
              'status': 'escalated',
              'advisory_disclaimer': 'Advisory aid only.',
              'expert_review': null,
              'created_at': '2026-12-27T11:00:00Z',
              'updated_at': '2026-12-27T11:00:00Z',
            },
          },
          statusCode: 201,
        );
      });

      final repo = ScanRepository(apiClient: env.client, config: env.config);
      final result = await repo.submitScan(
        farmId: 'farm-1',
        farmName: 'Green Valley Farm',
        cropType: 'tomato',
        imagePath: '/tmp/leaf_sample.png',
        imageBytes: Uint8List.fromList([0x89, 0x50, 0x4E, 0x47, 0x0D]),
        notes: 'Spotted after fog',
      );

      expect(recordedPath, '/farms/farm-1/scans');
      expect(multipartBodyString, contains('name="image"'));
      expect(multipartBodyString, contains('name="farmer_notes"'));
      expect(multipartBodyString, contains('Spotted after fog'));
      expect(result.id, 'scan-99');
      expect(result.isEscalated, isTrue);
      expect(result.treatmentPlan?.dosageAndTiming, isNull);
      expect(
        result.treatmentPlan?.withheldReason,
        'Dosage withheld until agronomist review completes.',
      );
      expect(result.weather?.isUnavailable, isTrue);
      expect(result.boundingBoxes.first.bbox, [0.1, 0.2, 0.5, 0.6]);

      final rect = BboxUtils.toDisplayRect(
        bbox: result.boundingBoxes.first.bbox,
        renderSize: const Size(200, 100),
      );
      expect(rect, isNotNull);
      expect(rect!.left, closeTo(20, 0.1));
      expect(rect.top, closeTo(20, 0.1));
      expect(rect.right, closeTo(100, 0.1));
      expect(rect.bottom, closeTo(60, 0.1));
    });

    test('WeatherSnapshotModel parses exact backend WeatherSnapshotOk keys', () {
      final weather = WeatherSnapshotModel.fromJson({
        'status': 'ok',
        'provider': 'open-meteo',
        'temperature_c': 23.4,
        'relative_humidity_pct': 88,
        'precipitation_probability_pct': 70,
        'rainfall_mm_current': 1.2,
        'forecast_summary': 'Humid with light rain',
        'fetched_at': '2026-12-27T10:00:00Z',
      });
      expect(weather.isUnavailable, isFalse);
      expect(weather.source, 'open-meteo');
      expect(weather.humidityPct, 88);
      expect(weather.precipitationProbPct, 70);
      expect(weather.rainfallMmCurrent, 1.2);
      expect(weather.condition, 'Humid with light rain');
    });

    test('HistoryRepository and ChatRepository support filters, pagination, and refusal replies', () async {
      final env = _createClient((options, _) async {
        if (options.path == '/scans') {
          expect(options.queryParameters['status'], 'escalated');
          expect(options.queryParameters['needs_expert_escalation'], 'true');
          return _jsonResponse({
            'data': [
              {
                'id': 's-1',
                'farm_id': 'f-1',
                'cv_label': 'Early blight',
                'cv_category': 'fungal',
                'confidence': 0.64,
                'needs_expert_escalation': true,
                'status': 'escalated',
                'created_at': '2026-12-27T09:00:00Z',
              },
            ],
            'pagination': {'page': 1, 'limit': 20, 'total': 1, 'total_pages': 1},
          });
        }
        if (options.path == '/scans/s-1/chat' && options.method == 'GET') {
          return _jsonResponse({
            'data': [
              {
                'id': 'm-1',
                'scan_id': 's-1',
                'sender': 'user',
                'message_text': 'What dosage should I spray?',
                'citations_json': [],
                'is_refusal': false,
                'created_at': '2026-12-27T09:05:00Z',
              },
            ],
            'pagination': {'page': 1, 'limit': 50, 'total': 1, 'total_pages': 1},
          });
        }
        if (options.path == '/scans/s-1/chat' && options.method == 'POST') {
          return _jsonResponse(
            {
              'data': {
                'user_message': {
                  'id': 'm-1',
                  'scan_id': 's-1',
                  'sender': 'user',
                  'message_text': 'What dosage should I spray?',
                  'citations_json': [],
                  'is_refusal': false,
                  'created_at': '2026-12-27T09:05:00Z',
                },
                'assistant_message': {
                  'id': 'm-2',
                  'scan_id': 's-1',
                  'sender': 'assistant',
                  'message_text': 'Dosage advice is withheld until reviewed.',
                  'citations_json': [],
                  'is_refusal': true,
                  'created_at': '2026-12-27T09:05:02Z',
                },
                'refusal_reason': 'escalation_dosage_withheld',
                'advisory_disclaimer': 'Advisory support only.',
              },
            },
            statusCode: 201,
          );
        }
        return _jsonResponse({});
      });

      final historyRepo = HistoryRepository(apiClient: env.client, config: env.config);
      final scansPage = await historyRepo.fetchScansPage(
        status: 'escalated',
        needsExpertEscalation: true,
      );
      expect(scansPage.items, hasLength(1));
      expect(scansPage.items.first.isEscalated, isTrue);

      final chatRepo = ChatRepository(apiClient: env.client, config: env.config);
      final historyMsgs = await chatRepo.fetchMessages(scanId: 's-1');
      expect(historyMsgs.items, hasLength(1));

      final reply = await chatRepo.sendMessage(
        scanId: 's-1',
        message: 'What dosage should I spray?',
      );
      expect(reply.assistantMessage.isRefusal, isTrue);
      expect(reply.refusalReason, 'escalation_dosage_withheld');
      expect(reply.advisoryDisclaimer, 'Advisory support only.');
    });
  });

  group('Triage, Analytics, Admin, and Knowledge repositories', () {
    test('TriageRepository parses anonymized farm_context and submits agronomist review', () async {
      final env = _createClient((options, _) async {
        if (options.method == 'GET' && options.path == '/triage') {
          return _jsonResponse({
            'data': [
              {
                'id': 'scan-t1',
                'cv_label': 'Late blight',
                'cv_category': 'fungal',
                'detected_crop': 'tomato',
                'confidence': 0.59,
                'bounding_boxes_json': [],
                'weather_json': {'status': 'unavailable', 'provider': 'open-meteo'},
                'farmer_notes': 'Wet spots on lower foliage',
                'needs_expert_escalation': true,
                'status': 'escalated',
                'created_at': '2026-12-27T07:00:00Z',
                'updated_at': '2026-12-27T07:00:00Z',
                'farm_context': {
                  'region': 'oromia',
                  'crop_type': 'tomato',
                  'planting_stage': 'flowering',
                },
                'expert_review': null,
              },
            ],
            'pagination': {'page': 1, 'limit': 20, 'total': 1, 'total_pages': 1},
          });
        }
        if (options.method == 'POST' && options.path == '/triage/scan-t1/reviews') {
          final body = options.data as Map<String, dynamic>;
          expect(body['decision'], 'corrected');
          expect(body['verified_diagnosis'], 'Phytophthora infestans');
          return _jsonResponse(
            {
              'data': {
                'id': 'scan-t1',
                'cv_label': 'Late blight',
                'cv_category': 'fungal',
                'confidence': 0.59,
                'needs_expert_escalation': true,
                'status': 'resolved',
                'created_at': '2026-12-27T07:00:00Z',
                'updated_at': '2026-12-27T10:00:00Z',
                'farm_context': {
                  'region': 'oromia',
                  'crop_type': 'tomato',
                  'planting_stage': 'flowering',
                },
                'expert_review': {
                  'id': 'rev-1',
                  'decision': 'corrected',
                  'verified_diagnosis': 'Phytophthora infestans',
                  'notes': 'Clear water-soaked lesions along margins.',
                  'resolved_at': '2026-12-27T10:00:00Z',
                  'agronomist_name': 'Dr. Kavita Rao',
                },
              },
            },
            statusCode: 201,
          );
        }
        return _jsonResponse({});
      });

      final repo = TriageRepository(apiClient: env.client, config: env.config);
      final queue = await repo.fetchTriageCases();
      expect(queue.items.single.farmContext?.region, 'oromia');
      expect(queue.items.single.canSubmitReview, isTrue);

      final resolved = await repo.submitReview(
        scanId: 'scan-t1',
        decision: 'corrected',
        verifiedDiagnosis: 'Phytophthora infestans',
        notes: 'Clear water-soaked lesions along margins.',
      );
      expect(resolved.isResolved, isTrue);
      expect(resolved.expertReview?.decision, 'corrected');
    });

    test('AnalyticsRepository parses nested object envelopes accurately', () async {
      final env = _createClient((options, _) async {
        switch (options.path) {
          case '/analytics/trends':
            return _jsonResponse({
              'data': {
                'interval': 'week',
                'range': {'from': '2026-11-27T00:00:00Z', 'to': '2026-12-27T00:00:00Z'},
                'points': [
                  {
                    'period': '2026-12-21',
                    'label': 'Early blight',
                    'region': 'oromia',
                    'count': 5,
                  },
                ],
              },
            });
          case '/analytics/disease-frequency':
            return _jsonResponse({
              'data': {
                'range': {'from': '2026-11-27T00:00:00Z', 'to': '2026-12-27T00:00:00Z'},
                'total_scans': 10,
                'items': [
                  {
                    'label': 'Early blight',
                    'category': 'fungal',
                    'count': 6,
                    'percentage': 60,
                    'avg_confidence': 0.85,
                    'escalated_count': 1,
                  },
                ],
              },
            });
          case '/analytics/regions':
            return _jsonResponse({
              'data': {
                'range': {'from': '2026-11-27T00:00:00Z', 'to': '2026-12-27T00:00:00Z'},
                'regions': [
                  {
                    'region': 'oromia',
                    'total_scans': 10,
                    'diseased_scans': 7,
                    'escalated_scans': 2,
                    'affected_farm_count': 4,
                    'dominant_condition': 'Early blight',
                    'avg_humidity_pct': 84,
                    'risk_level': 'high',
                  },
                ],
              },
            });
          case '/analytics/risk-alerts':
            return _jsonResponse({
              'data': {
                'window_days': 14,
                'generated_at': '2026-12-27T12:00:00Z',
                'alerts': [
                  {
                    'type': 'outbreak_spike',
                    'severity': 'high',
                    'region': 'oromia',
                    'title': 'Early blight spike in Oromia',
                    'message': 'Detections increased rapidly over 14 days.',
                    'condition': 'Early blight',
                    'detected_at': '2026-12-27T12:00:00Z',
                  },
                ],
              },
            });
          default:
            return _jsonResponse({});
        }
      });

      final repo = AnalyticsRepository(apiClient: env.client, config: env.config);
      final bundle = await repo.fetchRegionalAnalytics(
        region: 'oromia',
        cropType: 'tomato',
        days: 30,
      );
      expect(bundle.totalScans, 10);
      expect(bundle.windowDays, 14);
      expect(bundle.trends.single.count, 5);
      expect(bundle.frequencies.single.label, 'Early blight');
      expect(bundle.regions.single.riskLevel, 'high');
      expect(bundle.alerts.single.isHigh, isTrue);
    });

    test('AdminRepository parses system metrics and manages users CRUD', () async {
      final env = _createClient((options, _) async {
        if (options.path == '/analytics/system-metrics') {
          return _jsonResponse({
            'data': {
              'uptime_seconds': 512,
              'memory_mb': {'rss': 92.5, 'heap_used': 41.2, 'heap_total': 68.0},
              'counts': {
                'users_by_role': {'farmer': 4, 'agronomist': 2, 'admin': 1},
                'total_farms': 8,
                'total_scans': 19,
                'scans_last_24h': 3,
                'open_escalations': 2,
                'resolved_escalations': 5,
              },
              'dependencies': {'database': 'up', 'cv_service': 'up'},
              'generated_at': '2026-12-27T12:00:00Z',
            },
          });
        }
        if (options.path == '/users' && options.method == 'POST') {
          return _jsonResponse(
            {
              'data': {
                'id': 'u-2',
                'name': 'Maya Lin',
                'email': 'maya@example.com',
                'role': 'agronomist',
                'created_at': '2026-12-27T12:00:00Z',
              },
            },
            statusCode: 201,
          );
        }
        if (options.path == '/users/u-2' && options.method == 'PATCH') {
          return _jsonResponse({
            'data': {
              'id': 'u-2',
              'name': 'Maya Lin Updated',
              'email': 'maya@example.com',
              'role': 'admin',
              'created_at': '2026-12-27T12:00:00Z',
            },
          });
        }
        if (options.path == '/users/u-2' && options.method == 'DELETE') {
          return _jsonResponse(null, statusCode: 204);
        }
        return _jsonResponse({});
      });

      final repo = AdminRepository(apiClient: env.client, config: env.config);
      final metrics = await repo.fetchSystemMetrics();
      expect(metrics.totalFarms, 8);
      expect(metrics.usersByRole['agronomist'], 2);

      final created = await repo.createUser(
        name: 'Maya Lin',
        email: 'maya@example.com',
        password: 'Password123!',
        role: UserRole.agronomist,
      );
      expect(created.role, UserRole.agronomist);

      final updated = await repo.updateUser(
        userId: 'u-2',
        name: 'Maya Lin Updated',
        role: UserRole.admin,
      );
      expect(updated.role, UserRole.admin);

      await repo.deleteUser('u-2');
    });

    test('KnowledgeRepository parses passages, validates docs, and uploads/updates', () async {
      String? uploadedContentType;
      String? putMethodPath;

      final env = _createClient((options, bodyBytes) async {
        if (options.path == '/knowledge/protocols') {
          return _jsonResponse({
            'data': {
              'passages': [
                {
                  'id': 'p-1',
                  'document_id': 'doc-1',
                  'source_title': 'UMN Early Blight Guide',
                  'source_url': 'https://extension.umn.edu/',
                  'crop': 'tomato',
                  'condition': 'early blight',
                  'content': 'Remove infected lower leaves.',
                  'score': 0.91,
                },
              ],
            },
          });
        }
        if (options.path == '/knowledge/documents' && options.method == 'POST') {
          uploadedContentType =
              bodyBytes != null ? latin1.decode(bodyBytes) : null;
          return _jsonResponse(
            {
              'data': {
                'document_id': 'doc-42',
                'source_title': 'Early Blight Protocol',
                'status': 'indexed',
                'chunk_count': 4,
              },
            },
            statusCode: 201,
          );
        }
        if (options.path == '/knowledge/documents/doc-42' &&
            options.method == 'PUT') {
          putMethodPath = options.path;
          return _jsonResponse({
            'data': {
              'document_id': 'doc-42',
              'source_title': 'Updated Title',
              'status': 'updated',
            },
          });
        }
        return _jsonResponse({});
      });

      expect(
        KnowledgeRepository.validateDocumentFile(
          byteLength: 100,
          fileName: 'guide.exe',
        ),
        isNotNull,
      );
      expect(
        KnowledgeRepository.validateDocumentFile(
          byteLength: 100,
          fileName: 'guide.pdf',
        ),
        isNull,
      );

      final repo = KnowledgeRepository(apiClient: env.client, config: env.config);
      final passages = await repo.searchProtocols(query: 'early blight');
      expect(passages, hasLength(1));
      expect(passages.first.sourceTitle, 'UMN Early Blight Guide');

      final createdDoc = await repo.uploadDocument(
        fileBytes: Uint8List.fromList(utf8.encode('# Heading\nBody')),
        fileName: 'protocol.md',
        sourceTitle: 'Early Blight Protocol',
      );
      expect(createdDoc.documentId, 'doc-42');
      expect(uploadedContentType, contains('name="file"'));
      expect(uploadedContentType, contains('name="source_title"'));

      final updatedDoc = await repo.updateDocument(
        documentId: 'doc-42',
        sourceTitle: 'Updated Title',
      );
      expect(putMethodPath, '/knowledge/documents/doc-42');
      expect(updatedDoc.sourceTitle, 'Updated Title');
    });
  });

  group('UserRole permissions and BboxUtils', () {
    test('enforces agronomist-only triage review submission vs admin read-only', () {
      expect(UserRole.farmer.canAccessTriage, isFalse);
      expect(UserRole.farmer.canSubmitTriageReview, isFalse);
      expect(UserRole.agronomist.canAccessTriage, isTrue);
      expect(UserRole.agronomist.canSubmitTriageReview, isTrue);
      expect(UserRole.admin.canAccessTriage, isTrue);
      expect(UserRole.admin.canSubmitTriageReview, isFalse);
    });

    test('parses ScanResultModel weather unavailable and null dosage cleanly', () {
      final scan = ScanResultModel.fromJson({
        'id': 's-2',
        'farm_id': 'f-1',
        'cv_label': 'Uncertain leaf spot',
        'cv_category': 'unknown',
        'confidence': 0.55,
        'needs_expert_escalation': true,
        'status': 'escalated',
        'weather_json': {'status': 'unavailable', 'provider': 'open-meteo'},
        'treatment_plan_json': {
          'diagnosis_summary': 'Escalated.',
          'dosage_and_timing': null,
        },
        'created_at': '2026-12-27T10:00:00Z',
      });
      expect(scan.weather?.isUnavailable, isTrue);
      expect(scan.treatmentPlan?.dosageAndTiming, isNull);
    });
  });
}
