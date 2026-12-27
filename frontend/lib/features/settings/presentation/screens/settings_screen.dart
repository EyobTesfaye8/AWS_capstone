import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/network/api_client.dart';
import '../../../../core/network/health_service.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../admin/presentation/providers/admin_provider.dart';
import '../../../analytics/presentation/providers/analytics_provider.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../farms/presentation/providers/farm_provider.dart';
import '../../../history/presentation/providers/history_provider.dart';
import '../../../knowledge_base/presentation/providers/knowledge_provider.dart';
import '../../../qa_chat/presentation/providers/chat_provider.dart';
import '../../../triage/presentation/providers/triage_provider.dart';
import '../providers/settings_provider.dart';

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final settings = context.watch<SettingsProvider>();

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'Settings', showBackButton: true),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
        children: [
          const Text(
            'Settings',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Preferences are stored locally on this device.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          const SizedBox(height: 18),

          _SectionCard(
            title: 'Data & API connection',
            children: [
              SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Demo / offline mode',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                ),
                subtitle: const Text(
                  'Use simulated workspace data without a running backend',
                  style: TextStyle(fontSize: 12, color: AppColors.muted),
                ),
                value: auth.isDemoMode,
                activeTrackColor: AppColors.primary,
                onChanged: (value) async {
                  await auth.setDemoMode(value);
                  if (!context.mounted) return;
                  context.read<FarmProvider>().resetForSessionChange();
                  context.read<HistoryProvider>().resetForSessionChange();
                  context.read<ChatProvider>().resetForSessionChange();
                  context.read<AnalyticsProvider>().resetForSessionChange();
                  context.read<TriageProvider>().resetForSessionChange();
                  context.read<AdminProvider>().resetForSessionChange();
                  context.read<KnowledgeProvider>().resetForSessionChange();
                  if (auth.role.isFarmer) {
                    await context.read<FarmProvider>().loadFarms(force: true);
                    if (!context.mounted) return;
                    await context.read<HistoryProvider>().loadScans(force: true);
                  } else if (auth.role.canAccessRegionalAnalytics) {
                    await context
                        .read<AnalyticsProvider>()
                        .loadRegionalAnalytics();
                  }
                },
              ),
              const Divider(height: 16),
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Backend API URL',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                ),
                subtitle: Text(
                  settings.apiBaseUrl,
                  style: const TextStyle(fontSize: 12, color: AppColors.muted),
                ),
                trailing: const Icon(Icons.edit_outlined, size: 19),
                onTap: () => _editApiUrl(context, settings),
              ),
            ],
          ),

          const SizedBox(height: 14),
          _SectionCard(
            title: 'Alert preferences (local)',
            children: [
              SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Push-style in-app alerts',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                ),
                value: settings.notificationsEnabled,
                activeTrackColor: AppColors.primary,
                onChanged: settings.setNotificationsEnabled,
              ),
              SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Outbreak watch alerts',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                ),
                value: settings.outbreakAlertsEnabled,
                activeTrackColor: AppColors.primary,
                onChanged: settings.setOutbreakAlertsEnabled,
              ),
              SwitchListTile.adaptive(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Weather risk alerts',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                ),
                value: settings.weatherAlertsEnabled,
                activeTrackColor: AppColors.primary,
                onChanged: settings.setWeatherAlertsEnabled,
              ),
            ],
          ),

          const SizedBox(height: 14),
          _SectionCard(
            title: 'Display',
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Wrap(
                  alignment: WrapAlignment.spaceBetween,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  spacing: 12,
                  runSpacing: 8,
                  children: [
                    const Text(
                      'Temperature unit',
                      style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                    ),
                    SegmentedButton<String>(
                      segments: const [
                        ButtonSegment(value: 'C', label: Text('°C')),
                        ButtonSegment(value: 'F', label: Text('°F')),
                      ],
                      selected: {settings.temperatureUnit},
                      onSelectionChanged: (selection) =>
                          settings.setTemperatureUnit(selection.first),
                    ),
                  ],
                ),
              ),
              const Divider(height: 16),
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Replay onboarding',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                ),
                trailing: const Icon(Icons.chevron_right_rounded),
                onTap: () => context.push('/onboarding'),
              ),
            ],
          ),

          const SizedBox(height: 14),
          _SectionCard(
            title: 'About',
            children: [
              ListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text(
                  'Check backend health',
                  style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14),
                ),
                subtitle: const Text(
                  'Verify GET /health/live & GET /health/ready',
                  style: TextStyle(fontSize: 12, color: AppColors.muted),
                ),
                trailing: const Icon(Icons.health_and_safety_outlined, size: 20),
                onTap: () => _checkBackendHealth(context),
              ),
              const Divider(height: 16),
              const Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      'App version',
                      style: TextStyle(color: AppColors.muted, fontSize: 13),
                    ),
                  ),
                  SizedBox(width: 12),
                  Text(
                    AppConstants.appVersion,
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              const Text(
                AppConstants.advisoryDisclaimer,
                style: TextStyle(
                  fontSize: 12,
                  color: AppColors.muted,
                  height: 1.45,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _editApiUrl(
    BuildContext context,
    SettingsProvider settings,
  ) async {
    final controller = TextEditingController(text: settings.apiBaseUrl);
    final updated = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Backend API URL'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TextField(
              controller: controller,
              decoration: const InputDecoration(
                hintText: 'http://10.0.2.2:3000/api/v1',
              ),
            ),
            const SizedBox(height: 10),
            const Text(
              'Android emulator uses 10.0.2.2 to reach your host machine localhost.',
              style: TextStyle(fontSize: 11.5, color: AppColors.muted),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(controller.text.trim()),
            child: const Text('Save'),
          ),
        ],
      ),
    );
    controller.dispose();

    if (updated != null && updated.isNotEmpty && context.mounted) {
      await settings.setApiBaseUrl(updated);
      if (context.mounted) {
        context.read<ApiClient>().updateBaseUrl(updated);
      }
    }
  }

  Future<void> _checkBackendHealth(BuildContext context) async {
    final health = context.read<HealthService>();
    String summary;
    try {
      final report = await health.checkBackendHealth();
      final deps = report.dependencies.entries
          .map((e) => '• ${e.key}: ${e.value}')
          .join('\n');
      summary = 'Live: ${report.isLive ? 'ok' : 'down'}\n'
          'Ready status: ${report.status}'
          '${report.uptimeSeconds != null ? ' (uptime ${report.uptimeSeconds}s)' : ''}'
          '${deps.isNotEmpty ? '\n\nDependencies:\n$deps' : ''}';
    } catch (e) {
      summary = e.toString();
    }
    if (!context.mounted) return;
    await showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Backend Health Status'),
        content: Text(summary),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  const _SectionCard({required this.title, required this.children});

  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: AppColors.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: const BorderSide(color: AppColors.border),
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 8),
            ...children,
          ],
        ),
      ),
    );
  }
}
