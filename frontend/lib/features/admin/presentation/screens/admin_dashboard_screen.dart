import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/router/role_guard.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../providers/admin_provider.dart';

class AdminDashboardScreen extends StatefulWidget {
  const AdminDashboardScreen({super.key});

  @override
  State<AdminDashboardScreen> createState() => _AdminDashboardScreenState();
}

class _AdminDashboardScreenState extends State<AdminDashboardScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthProvider>();
      if (auth.role.canAccessAdmin) {
        context.read<AdminProvider>().loadDashboard();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final allowed = auth.role.canAccessAdmin;
    final admin = context.watch<AdminProvider>();
    final metrics = admin.metrics;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'Admin Dashboard', showBackButton: true),
      body: !allowed
          ? ListView(
              padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
              children: [
                const Text(
                  'Admin Dashboard',
                  style: TextStyle(
                    fontSize: 30,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                    letterSpacing: -0.8,
                  ),
                ),
                const SizedBox(height: 16),
                Container(
                  padding: const EdgeInsets.all(20),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(
                        Icons.lock_outline_rounded,
                        color: AppColors.warningFg,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          RoleGuard.restrictedMessage(
                            'Admin Dashboard',
                            'Administrator',
                          ),
                          style: const TextStyle(
                            fontSize: 13.5,
                            height: 1.45,
                            color: AppColors.ink,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            )
          : RefreshIndicator(
              color: AppColors.primary,
              onRefresh: admin.loadDashboard,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
                children: [
                  const Text(
                    'Admin Dashboard',
                    style: TextStyle(
                      fontSize: 30,
                      fontWeight: FontWeight.w800,
                      color: AppColors.ink,
                      letterSpacing: -0.8,
                    ),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'User management, knowledge ingestion, and system metrics.',
                    style: TextStyle(fontSize: 13.5, color: AppColors.muted),
                  ),
                  if (auth.isDemoMode) ...[
                    const SizedBox(height: 12),
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: DemoModeBanner(
                        text: 'Demo admin console · Simulated metrics & users',
                      ),
                    ),
                  ],
                  const SizedBox(height: 16),
                  Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    children: [
                      FilledButton.icon(
                        onPressed: () => context.push('/admin/users'),
                        icon: const Icon(Icons.group_outlined, size: 18),
                        label: const Text('Manage Users'),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => context.push('/knowledge-base/upload'),
                        icon: const Icon(Icons.upload_file_outlined, size: 18),
                        label: const Text('Upload Knowledge Doc'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 18),
                  if (admin.error != null) ...[
                    ErrorBanner(
                      message: admin.error!,
                      onRetry: admin.loadDashboard,
                    ),
                    const SizedBox(height: 14),
                  ],
                  if (admin.isLoadingMetrics && metrics == null)
                    const LoadingIndicator(
                      message: 'Loading system metrics...',
                    )
                  else if (metrics != null) ...[
                    _AdminCard(
                      title: 'Platform counts',
                      child: Wrap(
                        spacing: 12,
                        runSpacing: 12,
                        children: [
                          _MetricTile('Total farms', '${metrics.totalFarms}'),
                          _MetricTile('Total scans', '${metrics.totalScans}'),
                          _MetricTile('Scans (24h)', '${metrics.scansLast24h}'),
                          _MetricTile(
                            'Open triage',
                            '${metrics.openEscalations}',
                          ),
                          _MetricTile(
                            'Resolved triage',
                            '${metrics.resolvedEscalations}',
                          ),
                          ...metrics.usersByRole.entries.map(
                            (e) => _MetricTile(
                              '${DateFormatter.titleCase(e.key)}s',
                              '${e.value}',
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 14),
                    _AdminCard(
                      title: 'Service dependencies',
                      child: Column(
                        children: metrics.dependencies.entries.map((entry) {
                          final val = entry.value.toLowerCase();
                          final pill = val == 'up'
                              ? StatusPill.healthy()
                              : val == 'down'
                                  ? const StatusPill(
                                      label: 'Down',
                                      backgroundColor: AppColors.dangerBg,
                                      foregroundColor: AppColors.dangerFg,
                                    )
                                  : StatusPill.pending();
                          return Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    DateFormatter.titleCase(entry.key),
                                    style: const TextStyle(
                                      fontSize: 13.5,
                                      fontWeight: FontWeight.w600,
                                      color: AppColors.ink,
                                    ),
                                  ),
                                ),
                                pill,
                              ],
                            ),
                          );
                        }).toList(),
                      ),
                    ),
                    const SizedBox(height: 14),
                    _AdminCard(
                      title: 'Process runtime',
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Uptime: ${metrics.uptimeSeconds}s · RSS: ${metrics.rssMb.toStringAsFixed(1)} MB',
                            style: const TextStyle(
                              fontSize: 13,
                              color: AppColors.ink,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Heap used: ${metrics.heapUsedMb.toStringAsFixed(1)} / ${metrics.heapTotalMb.toStringAsFixed(1)} MB',
                            style: const TextStyle(
                              fontSize: 12.5,
                              color: AppColors.muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ],
              ),
            ),
    );
  }
}

class _AdminCard extends StatelessWidget {
  const _AdminCard({required this.title, required this.child});

  final String title;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w700,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 12),
          child,
        ],
      ),
    );
  }
}

class _MetricTile extends StatelessWidget {
  const _MetricTile(this.label, this.value);

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: 105,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            value,
            style: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            label,
            style: const TextStyle(fontSize: 11.5, color: AppColors.muted),
          ),
        ],
      ),
    );
  }
}
