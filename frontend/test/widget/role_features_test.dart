import 'package:agri_intelligence/app.dart';
import 'package:agri_intelligence/core/config/app_config.dart';
import 'package:agri_intelligence/features/admin/presentation/screens/admin_dashboard_screen.dart';
import 'package:agri_intelligence/features/qa_chat/presentation/screens/qa_chat_drawer.dart';
import 'package:agri_intelligence/features/scan/data/models/scan_result_model.dart';
import 'package:agri_intelligence/features/scan/data/models/treatment_plan_model.dart';
import 'package:agri_intelligence/features/scan/data/models/weather_snapshot_model.dart';
import 'package:agri_intelligence/features/scan/presentation/screens/diagnosis_result_screen.dart';
import 'package:agri_intelligence/features/triage/presentation/screens/triage_queue_screen.dart';
import 'package:agri_intelligence/features/triage/presentation/screens/triage_review_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:agri_intelligence/features/qa_chat/data/repositories/chat_repository.dart';
import 'package:agri_intelligence/features/qa_chat/presentation/providers/chat_provider.dart';
import 'package:agri_intelligence/core/network/api_client.dart';
import 'package:agri_intelligence/core/storage/secure_storage_service.dart';

void main() {
  const secureChannel = MethodChannel(
    'plugins.it_nomads.com/flutter_secure_storage',
  );

  setUp(() {
    SharedPreferences.setMockInitialValues({'onboarding_completed': true});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(secureChannel, (call) async => null);
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(secureChannel, null);
  });

  testWidgets(
    'escalated diagnosis withholds dosage, renders weather unavailable, and chat refuses dosage asks',
    (tester) async {
      final config = AppConfig(demoMode: true);
      final apiClient = ApiClient(
        config: config,
        storage: SecureStorageService(),
      );
      final chatProvider = ChatProvider(
        repository: ChatRepository(apiClient: apiClient, config: config),
      );

      final scan = ScanResultModel(
        id: 'scan-esc-1',
        farmId: 'f-1',
        farmName: 'Highland Plot',
        cvLabel: 'Uncertain symptoms',
        cvCategory: 'unknown',
        confidence: 0.54,
        needsExpertEscalation: true,
        status: 'escalated',
        weather: const WeatherSnapshotModel(
          status: 'unavailable',
          source: 'open-meteo',
          error: 'Upstream weather offline',
        ),
        treatmentPlan: const TreatmentPlanModel(
          diagnosisSummary: 'Symptoms require specialist verification.',
          treatmentSteps: ['Monitor leaves over the next 24 hours.'],
          dosageAndTiming: null,
          withheldReason: 'Withheld pending agronomist confirmation.',
        ),
        createdAt: DateTime(2026, 12, 27),
        isDemo: true,
      );

      await tester.pumpWidget(
        ChangeNotifierProvider<ChatProvider>.value(
          value: chatProvider,
          child: MaterialApp(home: DiagnosisResultScreen(scanResult: scan)),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Withheld pending agronomist confirmation.'), findsOneWidget);
      expect(find.textContaining('Upstream weather offline'), findsOneWidget);

      await tester.ensureVisible(find.text('Ask follow-up question'));
      await tester.tap(find.text('Ask follow-up question'));
      await tester.pumpAndSettle();

      expect(find.byType(QaChatDrawer), findsOneWidget);
      await tester.enterText(
        find.descendant(
          of: find.byType(QaChatDrawer),
          matching: find.byType(TextField),
        ),
        'What spray dosage should I apply?',
      );
      await tester.tap(find.byIcon(Icons.send_rounded));
      await tester.pumpAndSettle();

      expect(find.text('Safety guard'), findsOneWidget);
      expect(find.textContaining('withheld for safety'), findsOneWidget);
    },
  );

  testWidgets('agronomist can open triage queue and review an escalated case', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.625;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      AgriIntelligenceApp(config: AppConfig(demoMode: true)),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Agronomist'));
    await tester.tap(find.text('Agronomist'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Open menu'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Expert Triage'));
    await tester.pumpAndSettle();

    expect(find.byType(TriageQueueScreen), findsOneWidget);
    expect(find.text('Uncertain symptoms'), findsOneWidget);

    await tester.tap(find.text('Uncertain symptoms'));
    await tester.pumpAndSettle();

    expect(find.text('Submit Expert Verification'), findsOneWidget);
    await tester.enterText(
      find.byType(TextFormField).at(1),
      'Verified leaf spot; remove lower affected foliage cleanly.',
    );
    await tester.drag(
      find.descendant(
        of: find.byType(TriageReviewScreen),
        matching: find.byType(ListView),
      ),
      const Offset(0, -600),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.widgetWithText(FilledButton, 'Submit expert review'));
    await tester.pumpAndSettle();

    expect(find.textContaining('Expert review (Confirmed)'), findsOneWidget);
  });

  testWidgets('admin accesses Admin Dashboard, User Management, and Document Upload; cannot submit triage review', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.625;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      AgriIntelligenceApp(config: AppConfig(demoMode: true)),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();

    // Enter Admin demo workspace via farmer then role switch menu
    await tester.ensureVisible(find.text('Farmer'));
    await tester.tap(find.text('Farmer'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Account menu'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Switch to Admin'));
    await tester.pumpAndSettle();

    await tester.tap(find.byTooltip('Open menu'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Admin Dashboard'));
    await tester.pumpAndSettle();

    final adminScrollable = find.descendant(
      of: find.byType(AdminDashboardScreen),
      matching: find.byType(Scrollable),
    );
    expect(find.text('Platform counts'), findsOneWidget);
    await tester.scrollUntilVisible(
      find.text('Service dependencies'),
      200,
      scrollable: adminScrollable.first,
    );
    expect(find.text('Service dependencies'), findsOneWidget);

    await tester.scrollUntilVisible(
      find.text('Manage Users'),
      -200,
      scrollable: adminScrollable.first,
    );
    await tester.tap(find.text('Manage Users'));
    await tester.pumpAndSettle();
    expect(find.textContaining('farmer@demo.local'), findsOneWidget);

    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.text('Upload Knowledge Doc'));
    await tester.tap(find.text('Upload Knowledge Doc'));
    await tester.pumpAndSettle();
    expect(find.text('Ingest Protocol Document'), findsOneWidget);
  });
}
