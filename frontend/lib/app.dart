import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import 'core/config/app_config.dart';
import 'core/constants/app_constants.dart';
import 'core/network/api_client.dart';
import 'core/router/app_router.dart';
import 'core/storage/secure_storage_service.dart';
import 'core/theme/app_theme.dart';
import 'features/analytics/data/repositories/analytics_repository.dart';
import 'features/analytics/presentation/providers/analytics_provider.dart';
import 'features/auth/data/repositories/auth_repository.dart';
import 'features/auth/presentation/providers/auth_provider.dart';
import 'features/farms/data/repositories/farm_repository.dart';
import 'features/farms/presentation/providers/farm_provider.dart';
import 'features/history/data/repositories/history_repository.dart';
import 'features/history/presentation/providers/history_provider.dart';
import 'features/notifications/presentation/providers/notifications_provider.dart';
import 'features/scan/data/repositories/scan_repository.dart';
import 'features/scan/presentation/providers/scan_provider.dart';
import 'features/settings/presentation/providers/settings_provider.dart';

class AgriIntelligenceApp extends StatefulWidget {
  const AgriIntelligenceApp({super.key, this.config});

  final AppConfig? config;

  @override
  State<AgriIntelligenceApp> createState() => _AgriIntelligenceAppState();
}

class _AgriIntelligenceAppState extends State<AgriIntelligenceApp> {
  late final AppConfig _config;
  late final SecureStorageService _storage;
  late final ApiClient _apiClient;
  late final AuthProvider _authProvider;
  late final FarmProvider _farmProvider;
  late final ScanProvider _scanProvider;
  late final HistoryProvider _historyProvider;
  late final AnalyticsProvider _analyticsProvider;
  late final NotificationsProvider _notificationsProvider;
  late final SettingsProvider _settingsProvider;
  late final GoRouter _router;

  @override
  void initState() {
    super.initState();
    _config = widget.config ?? AppConfig();
    _storage = SecureStorageService();
    _apiClient = ApiClient(
      config: _config,
      storage: _storage,
      onUnauthorized: () => _authProvider.handleUnauthorized(),
    );
    _authProvider = AuthProvider(
      repository: AuthRepository(
        apiClient: _apiClient,
        storage: _storage,
        config: _config,
      ),
      config: _config,
    );
    _farmProvider = FarmProvider(
      repository: FarmRepository(apiClient: _apiClient, config: _config),
    );
    _scanProvider = ScanProvider(
      repository: ScanRepository(apiClient: _apiClient, config: _config),
    );
    _historyProvider = HistoryProvider(
      repository: HistoryRepository(apiClient: _apiClient, config: _config),
    );
    _analyticsProvider = AnalyticsProvider(
      repository: AnalyticsRepository(apiClient: _apiClient, config: _config),
    );
    _notificationsProvider = NotificationsProvider();
    _settingsProvider = SettingsProvider()..load(_config.apiBaseUrl);
    _router = createAppRouter(_authProvider);
  }

  @override
  void dispose() {
    _router.dispose();
    _authProvider.dispose();
    _farmProvider.dispose();
    _scanProvider.dispose();
    _historyProvider.dispose();
    _analyticsProvider.dispose();
    _notificationsProvider.dispose();
    _settingsProvider.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider<AppConfig>.value(value: _config),
        Provider<ApiClient>.value(value: _apiClient),
        ChangeNotifierProvider<AuthProvider>.value(value: _authProvider),
        ChangeNotifierProvider<FarmProvider>.value(value: _farmProvider),
        ChangeNotifierProvider<ScanProvider>.value(value: _scanProvider),
        ChangeNotifierProvider<HistoryProvider>.value(value: _historyProvider),
        ChangeNotifierProvider<AnalyticsProvider>.value(
          value: _analyticsProvider,
        ),
        ChangeNotifierProvider<NotificationsProvider>.value(
          value: _notificationsProvider,
        ),
        ChangeNotifierProvider<SettingsProvider>.value(
          value: _settingsProvider,
        ),
      ],
      child: MaterialApp.router(
        debugShowCheckedModeBanner: false,
        title: AppConstants.appName,
        theme: AppTheme.light,
        routerConfig: _router,
      ),
    );
  }
}
