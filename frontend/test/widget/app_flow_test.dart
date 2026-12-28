import 'package:agri_intelligence/app.dart';
import 'package:agri_intelligence/core/config/app_config.dart';
import 'package:agri_intelligence/features/analytics/presentation/screens/outbreak_dashboard_screen.dart';
import 'package:agri_intelligence/features/profile/presentation/screens/profile_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

void main() {
  const secureChannel = MethodChannel(
    'plugins.it_nomads.com/flutter_secure_storage',
  );

  setUp(() {
    SharedPreferences.setMockInitialValues({});
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(secureChannel, (call) async => null);
  });

  tearDown(() {
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(secureChannel, null);
  });

  testWidgets('onboarding reaches login and demo workspace shows 5 tabs', (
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
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();

    // Onboarding shown on fresh launch
    expect(find.text('Explore Demo Workspace'), findsOneWidget);

    // Enter demo workspace directly
    await tester.tap(find.text('Explore Demo Workspace'));
    await tester.pumpAndSettle();

    // Verify dashboard & exact 5 bottom nav tabs
    expect(find.text('Home'), findsWidgets);
    expect(find.text('Farms'), findsWidgets);
    expect(find.text('Scan'), findsOneWidget);
    expect(find.text('History'), findsWidgets);
    expect(find.text('Insights'), findsWidgets);

    // Switch to Farms tab
    await tester.tap(find.text('Farms').last);
    await tester.pumpAndSettle();
    expect(find.text('My Farms'), findsWidgets);
    expect(find.text('Green Valley Farm'), findsOneWidget);

    // Switch to Scan tab
    await tester.tap(find.text('Scan').last);
    await tester.pumpAndSettle();
    expect(find.text('New Scan'), findsWidgets);
    expect(find.text('Gallery'), findsOneWidget);
    expect(find.text('Camera'), findsOneWidget);

    // Switch to History tab
    await tester.tap(find.text('History').last);
    await tester.pumpAndSettle();
    expect(find.text('Scan History'), findsWidgets);

    // Switch to Insights tab (Farmer role shows personal Crop Insights)
    await tester.tap(find.text('Insights').last);
    await tester.pumpAndSettle();
    expect(find.text('Crop Insights'), findsOneWidget);
    final insightsScrollable = find.descendant(
      of: find.byType(OutbreakDashboardScreen),
      matching: find.byType(Scrollable),
    );
    await tester.scrollUntilVisible(
      find.text('Condition frequency'),
      200,
      scrollable: insightsScrollable.first,
    );
    expect(find.text('Condition frequency'), findsOneWidget);
  });

  testWidgets('drawer opens Knowledge Base and notifications popup works', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(1080, 2400);
    tester.view.devicePixelRatio = 2.625;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    SharedPreferences.setMockInitialValues({'onboarding_completed': true});
    await tester.pumpWidget(
      AgriIntelligenceApp(config: AppConfig(demoMode: true)),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();

    // Enter Agronomist demo mode from Login
    expect(find.text('Welcome back'), findsOneWidget);
    await tester.ensureVisible(find.text('Agronomist'));
    await tester.tap(find.text('Agronomist'));
    await tester.pumpAndSettle();

    // Verify Agronomist sees Outbreak Analytics tab
    await tester.tap(find.text('Insights').last);
    await tester.pumpAndSettle();
    expect(find.text('Outbreak Analytics'), findsWidgets);

    // Open Drawer and navigate to Knowledge Base
    await tester.tap(find.byTooltip('Open menu'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Knowledge Base'));
    await tester.pumpAndSettle();
    expect(find.text('Early blight in tomato and potato'), findsOneWidget);

    // Open notifications popup and full screen
    await tester.tap(find.byIcon(Icons.notifications_none_rounded));
    await tester.pumpAndSettle();
    expect(find.text('Notifications'), findsOneWidget);
    await tester.tap(find.text('View all'));
    await tester.pumpAndSettle();
    expect(
      find.text('Crop alerts, scan updates, and workspace notices.'),
      findsOneWidget,
    );
  });

  testWidgets('narrow phone viewport has no overflow across scan, farms, and settings', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    SharedPreferences.setMockInitialValues({'onboarding_completed': true});
    await tester.pumpWidget(
      AgriIntelligenceApp(config: AppConfig(demoMode: true)),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();

    await tester.ensureVisible(find.text('Farmer'));
    await tester.tap(find.text('Farmer'));
    await tester.pumpAndSettle();

    // Scan tab with DemoScanScenario dropdown on narrow screen
    await tester.tap(find.text('Scan').last);
    await tester.pumpAndSettle();
    expect(find.text('Simulated diagnosis scenario'), findsOneWidget);

    // Trigger sample case to check DiagnosisResultScreen on narrow screen
    await tester.ensureVisible(find.text('Use sample case'));
    await tester.tap(find.text('Use sample case'));
    await tester.pumpAndSettle();
    expect(find.text('Diagnosis Results'), findsOneWidget);
    await tester.tap(find.byIcon(Icons.arrow_back));
    await tester.pumpAndSettle();

    // Open account menu -> Settings
    await tester.tap(find.byTooltip('Account menu'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Settings'));
    await tester.pumpAndSettle();
    expect(find.text('Temperature unit'), findsOneWidget);

    // Back -> Account menu -> Profile -> Help & Support
    await tester.tap(find.byTooltip('Back'));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Account menu'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Profile'));
    await tester.pumpAndSettle();
    expect(find.text('Edit display name'), findsOneWidget);

    final profileScrollable = find.descendant(
      of: find.byType(ProfileScreen),
      matching: find.byType(Scrollable),
    );
    await tester.scrollUntilVisible(
      find.text('Help & Support'),
      200,
      scrollable: profileScrollable,
    );
    await tester.tap(find.text('Help & Support'));
    await tester.pumpAndSettle();
    expect(find.text('Tips for better crop photos'), findsOneWidget);
  });

  testWidgets('forgot password, registration, and farm creation/detail work', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    SharedPreferences.setMockInitialValues({'onboarding_completed': true});
    await tester.pumpWidget(
      AgriIntelligenceApp(config: AppConfig(demoMode: true)),
    );
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pumpAndSettle();

    // Forgot password screen
    await tester.ensureVisible(find.text('Forgot password?'));
    await tester.tap(find.text('Forgot password?'));
    await tester.pumpAndSettle();
    expect(find.text('Reset password'), findsOneWidget);
    await tester.enterText(find.byType(TextFormField), 'farmer@demo.agri');
    await tester.tap(find.text('Submit recovery note'));
    await tester.pumpAndSettle();
    expect(find.text('Request noted locally'), findsOneWidget);
    await tester.ensureVisible(find.text('Back to sign in'));
    await tester.tap(find.text('Back to sign in'));
    await tester.pumpAndSettle();

    // Registration screen -> sign up in demo mode
    await tester.ensureVisible(find.text('Create account'));
    await tester.tap(find.text('Create account'));
    await tester.pumpAndSettle();
    expect(find.text('Create farmer account'), findsOneWidget);

    final regFields = find.byType(TextFormField);
    await tester.enterText(regFields.at(0), 'Priya Sharma');
    await tester.enterText(regFields.at(1), 'priya@demo.agri');
    await tester.enterText(regFields.at(2), 'password123');
    await tester.enterText(regFields.at(3), 'password123');
    await tester.ensureVisible(find.byType(CheckboxListTile));
    await tester.tap(find.byType(CheckboxListTile));
    await tester.ensureVisible(find.widgetWithText(FilledButton, 'Create account'));
    await tester.tap(find.widgetWithText(FilledButton, 'Create account'));
    await tester.pumpAndSettle();

    expect(find.textContaining('Hello Priya'), findsOneWidget);

    // Farms tab -> add a farm -> farm detail overview
    await tester.tap(find.text('Farms').last);
    await tester.pumpAndSettle();
    await tester.tap(find.text('Add a farm'));
    await tester.pumpAndSettle();
    expect(find.text('Add a new farm'), findsOneWidget);

    final farmFields = find.byType(TextFormField);
    await tester.enterText(farmFields.at(0), 'Sunrise Plot');
    await tester.enterText(farmFields.at(1), 'Satara, Maharashtra');
    await tester.enterText(farmFields.at(2), 'Wheat');
    await tester.ensureVisible(find.text('Create farm'));
    await tester.tap(find.text('Create farm'));
    await tester.pumpAndSettle();

    expect(find.text('Sunrise Plot'), findsOneWidget);
    await tester.tap(find.text('Open overview').first);
    await tester.pumpAndSettle();
    expect(find.text('Field details'), findsOneWidget);
    expect(find.text('Scan this farm'), findsOneWidget);
  });
}
