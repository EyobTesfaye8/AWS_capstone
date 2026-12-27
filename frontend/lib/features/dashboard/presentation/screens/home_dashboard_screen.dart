import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../../admin/presentation/providers/admin_provider.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../farms/presentation/providers/farm_provider.dart';
import '../../../history/presentation/providers/history_provider.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../../triage/presentation/providers/triage_provider.dart';

class HomeDashboardScreen extends StatefulWidget {
  const HomeDashboardScreen({super.key});

  @override
  State<HomeDashboardScreen> createState() => _HomeDashboardScreenState();
}

class _HomeDashboardScreenState extends State<HomeDashboardScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadData());
  }

  Future<void> _loadData({bool force = false}) async {
    final auth = context.read<AuthProvider>();
    final farmProvider = context.read<FarmProvider>();
    final historyProvider = context.read<HistoryProvider>();
    final triageProvider = context.read<TriageProvider>();
    final adminProvider = context.read<AdminProvider>();

    if (auth.role.isFarmer || auth.isDemoMode) {
      await Future.wait([
        if (force || !farmProvider.hasLoaded)
          farmProvider.loadFarms(force: force),
        if (force || !historyProvider.hasLoaded)
          historyProvider.loadScans(force: force),
      ]);
    } else if (auth.role.canAccessTriage) {
      await Future.wait([
        if (force || !triageProvider.hasLoaded)
          triageProvider.loadCases(force: force),
        if (auth.role.canAccessAdmin &&
            (force || adminProvider.metrics == null))
          adminProvider.loadDashboard(),
      ]);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final farmProvider = context.watch<FarmProvider>();
    final historyProvider = context.watch<HistoryProvider>();
    final triageProvider = context.watch<TriageProvider>();
    final role = auth.role;
    final farms = farmProvider.farms;
    final recentScans = historyProvider.scansForFarm(null).take(3).toList();
    final firstName = (auth.user?.name ?? 'Farmer').split(' ').first;

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () => _loadData(force: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
        children: [
          if (auth.isDemoMode) ...[
            Align(
              alignment: Alignment.centerLeft,
              child: DemoModeBanner(
                text: 'Demo workspace · ${role.displayName} view (simulated data)',
              ),
            ),
            const SizedBox(height: 14),
          ],
          // Hero greeting preserving original Agri Intelligence typography
          Text(
            'Hello $firstName,',
            style: const TextStyle(
              fontSize: 28,
              fontWeight: FontWeight.w400,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const Text(
            'reimagined.',
            style: TextStyle(
              fontSize: 32,
              fontWeight: FontWeight.w800,
              color: AppColors.primary,
              letterSpacing: -1.2,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            role.canAccessRegionalAnalytics
                ? 'Review escalated cases, regional alerts, and crop trends.'
                : 'Welcome to your intelligent agricultural workspace.',
            style: const TextStyle(
              fontSize: 13,
              height: 1.45,
              color: AppColors.muted,
            ),
          ),
          const SizedBox(height: 22),

          // Primary forest-green CTA card (preserved from source)
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: AppColors.primary,
              borderRadius: BorderRadius.circular(24),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Row(
                  children: [
                    Icon(Icons.auto_awesome, color: AppColors.accent, size: 18),
                    SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'AI CROP INTELLIGENCE',
                        style: TextStyle(
                          color: AppColors.accent,
                          fontSize: 10.5,
                          fontWeight: FontWeight.w700,
                          letterSpacing: 1.2,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Text(
                  role.canAccessRegionalAnalytics
                      ? 'Monitor crop health\nacross regions.'
                      : 'Understand your\ncrops better.',
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 24,
                    height: 1.22,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  role.canAccessRegionalAnalytics
                      ? 'Inspect escalated cases and outbreak frequency trends.'
                      : 'Start a crop health assessment using a clear leaf image.',
                  style: const TextStyle(
                    color: Color(0xFFD7E4DA),
                    fontSize: 12.5,
                    height: 1.45,
                  ),
                ),
                const SizedBox(height: 18),
                FilledButton.icon(
                  onPressed: () => context.go(
                    role.canAccessRegionalAnalytics ? '/insights' : '/scan',
                  ),
                  icon: Icon(
                    role.canAccessRegionalAnalytics
                        ? Icons.show_chart_rounded
                        : Icons.camera_alt_outlined,
                    size: 18,
                  ),
                  label: Text(
                    role.canAccessRegionalAnalytics
                        ? 'Open outbreak analytics'
                        : 'Start crop scan',
                  ),
                  style: FilledButton.styleFrom(
                    backgroundColor: AppColors.accent,
                    foregroundColor: AppColors.primary,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 18,
                      vertical: 13,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(13),
                    ),
                  ),
                ),
              ],
            ),
          ),

          const SizedBox(height: 24),
          if (!role.isFarmer && !auth.isDemoMode) ...[
            _SectionTitle(
              title: 'Specialist workspace',
              subtitle:
                  '${triageProvider.openEscalationCount} open triage cases',
              onTap: () => context.push('/triage'),
            ),
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.border),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: _StatMiniCard(
                      label: 'Open triage',
                      value: '${triageProvider.openEscalationCount}',
                      icon: Icons.inbox_outlined,
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _StatMiniCard(
                      label: 'Role',
                      value: role.displayName,
                      icon: Icons.verified_user_outlined,
                    ),
                  ),
                ],
              ),
            ),
          ] else ...[
            _SectionTitle(
              title: 'Your workspace',
              subtitle: farms.isEmpty
                  ? 'Manage your farm'
                  : '${farms.length} ${farms.length == 1 ? 'farm' : 'farms'} · ${historyProvider.scans.length} scans',
              onTap: () => context.go('/farms'),
            ),
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.border),
              ),
              child: farms.isEmpty
                  ? Column(
                      children: [
                        Container(
                          height: 50,
                          width: 50,
                          decoration: BoxDecoration(
                            color: AppColors.softGreen,
                            borderRadius: BorderRadius.circular(16),
                          ),
                          child: const Icon(
                            Icons.landscape_outlined,
                            color: AppColors.primary,
                            size: 26,
                          ),
                        ),
                        const SizedBox(height: 12),
                        const Text(
                          'Your farm workspace',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 15,
                            color: AppColors.ink,
                          ),
                        ),
                        const SizedBox(height: 5),
                        const Text(
                          'Add a farm to organize scans by region, crop, and planting stage.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: AppColors.muted, fontSize: 12.5),
                        ),
                        const SizedBox(height: 14),
                        OutlinedButton(
                          onPressed: () => context.go('/farms'),
                          child: const Text('Explore farms'),
                        ),
                      ],
                    )
                  : Column(
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: _StatMiniCard(
                                label: 'Farms',
                                value: '${farms.length}',
                                icon: Icons.warehouse_outlined,
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: _StatMiniCard(
                                label: 'Scans',
                                value: '${historyProvider.scans.length}',
                                icon: Icons.document_scanner_outlined,
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: _StatMiniCard(
                                label: 'In review',
                                value:
                                    '${historyProvider.scans.where((s) => s.isEscalated && !s.isResolved).length}',
                                icon: Icons.pending_actions_outlined,
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 14),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton(
                                onPressed: () => context.go('/farms'),
                                child: const Text('Manage farms'),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: FilledButton(
                                onPressed: () => context.go('/scan'),
                                child: const Text('New scan'),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
            ),
          ],

          const SizedBox(height: 24),
          _SectionTitle(
            title: 'Quick access',
            subtitle: 'Explore tools',
            onTap: () => context.push('/knowledge-base'),
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: _QuickActionCard(
                  icon: Icons.camera_alt_outlined,
                  title: 'Crop scan',
                  subtitle: 'Assess crop health',
                  onTap: () => context.go('/scan'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _QuickActionCard(
                  icon: Icons.history_rounded,
                  title: 'History',
                  subtitle: 'Review activity',
                  onTap: () => context.go('/history'),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: _QuickActionCard(
                  icon: Icons.show_chart_rounded,
                  title: role.canAccessRegionalAnalytics
                      ? 'Analytics'
                      : 'Insights',
                  subtitle: role.canAccessRegionalAnalytics
                      ? 'Regional trends'
                      : 'Your crop stats',
                  onTap: () => context.go('/insights'),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _QuickActionCard(
                  icon: role.canAccessTriage
                      ? Icons.inbox_outlined
                      : Icons.menu_book_outlined,
                  title: role.canAccessTriage ? 'Triage queue' : 'Guides',
                  subtitle: role.canAccessTriage
                      ? 'Review escalations'
                      : 'Extension library',
                  onTap: () => context.push(
                    role.canAccessTriage ? '/triage' : '/knowledge-base',
                  ),
                ),
              ),
            ],
          ),

          const SizedBox(height: 24),
          _SectionTitle(
            title: 'Recent activity',
            subtitle: 'Your latest updates',
            onTap: () => context.go('/history'),
          ),
          const SizedBox(height: 12),
          if (recentScans.isEmpty)
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.border),
              ),
              child: const Row(
                children: [
                  Icon(Icons.schedule_rounded, color: AppColors.muted, size: 24),
                  SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'No activity to display yet. Your scans will appear here.',
                      style: TextStyle(
                        fontSize: 12.5,
                        height: 1.45,
                        color: AppColors.muted,
                      ),
                    ),
                  ),
                ],
              ),
            )
          else
            Container(
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                children: [
                  for (var i = 0; i < recentScans.length; i++) ...[
                    _RecentScanRow(
                      scan: recentScans[i],
                      onTap: () => context.push(
                        '/history/${recentScans[i].id}',
                        extra: recentScans[i],
                      ),
                    ),
                    if (i < recentScans.length - 1) const Divider(indent: 16, endIndent: 16),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle({
    required this.title,
    required this.subtitle,
    this.onTap,
  });

  final String title;
  final String subtitle;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  subtitle,
                  style: const TextStyle(fontSize: 11.5, color: AppColors.muted),
                ),
              ],
            ),
          ),
          const SizedBox(width: 8),
          const Icon(
            Icons.arrow_forward_rounded,
            size: 19,
            color: AppColors.primary,
          ),
        ],
      ),
    );
  }
}

class _StatMiniCard extends StatelessWidget {
  const _StatMiniCard({
    required this.label,
    required this.value,
    required this.icon,
  });

  final String label;
  final String value;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      decoration: BoxDecoration(
        color: AppColors.background,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 17, color: AppColors.primary),
          const SizedBox(height: 8),
          Text(
            value,
            style: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
            ),
          ),
          Text(
            label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: const TextStyle(fontSize: 11, color: AppColors.muted),
          ),
        ],
      ),
    );
  }
}

class _QuickActionCard extends StatelessWidget {
  const _QuickActionCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Container(
        padding: const EdgeInsets.all(15),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: AppColors.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: AppColors.softGreen,
                borderRadius: BorderRadius.circular(11),
              ),
              child: Icon(icon, color: AppColors.primary, size: 20),
            ),
            const SizedBox(height: 12),
            Text(
              title,
              style: const TextStyle(
                fontWeight: FontWeight.w700,
                fontSize: 13.5,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 2),
            Text(
              subtitle,
              style: const TextStyle(fontSize: 11, color: AppColors.muted),
            ),
          ],
        ),
      ),
    );
  }
}

class _RecentScanRow extends StatelessWidget {
  const _RecentScanRow({required this.scan, required this.onTap});

  final ScanResultModel scan;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final pill = scan.isResolved
        ? StatusPill.resolved()
        : scan.isEscalated
            ? StatusPill.inReview()
            : scan.isHealthy
                ? StatusPill.healthy()
                : StatusPill.diagnosed();

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    scan.cvLabel,
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    '${DateFormatter.mediumDate(scan.createdAt)} · ${(scan.confidence * 100).round()}%',
                    style: const TextStyle(fontSize: 12, color: AppColors.muted),
                  ),
                ],
              ),
            ),
            pill,
          ],
        ),
      ),
    );
  }
}
