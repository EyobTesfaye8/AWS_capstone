import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../farms/presentation/providers/farm_provider.dart';
import '../../../farms/presentation/widgets/farm_selector_card.dart';
import '../providers/history_provider.dart';
import '../widgets/scan_history_tile.dart';

class ScanHistoryScreen extends StatefulWidget {
  const ScanHistoryScreen({super.key});

  @override
  State<ScanHistoryScreen> createState() => _ScanHistoryScreenState();
}

class _ScanHistoryScreenState extends State<ScanHistoryScreen> {
  String _statusFilter = 'All statuses';

  static const _statusOptions = [
    'All statuses',
    'Diagnosed',
    'In review',
    'Healthy',
    'Resolved',
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthProvider>();
      if (!auth.isDemoMode && !auth.role.isFarmer) return;
      final farmProvider = context.read<FarmProvider>();
      final historyProvider = context.read<HistoryProvider>();
      if (!farmProvider.hasLoaded) farmProvider.loadFarms();
      if (!historyProvider.hasLoaded) historyProvider.loadScans();
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final farmProvider = context.watch<FarmProvider>();
    final historyProvider = context.watch<HistoryProvider>();
    final selectedFarm = farmProvider.selectedFarm;

    if (!auth.isDemoMode && !auth.role.isFarmer) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'Scan History',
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
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Personal scan history (`/api/v1/scans`) is restricted to Farmer accounts.',
                  style: TextStyle(fontSize: 13.5, color: AppColors.ink, height: 1.45),
                ),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: () => context.push('/triage'),
                  icon: const Icon(Icons.inbox_outlined, size: 18),
                  label: const Text('Open Expert Triage Queue'),
                ),
              ],
            ),
          ),
        ],
      );
    }

    final filtered = historyProvider.scansForFarm(
      selectedFarm?.id,
      statusFilter: _statusFilter == 'All statuses' ? 'all' : _statusFilter,
    );

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () async {
        await Future.wait([
          farmProvider.loadFarms(force: true),
          historyProvider.loadScans(force: true),
        ]);
      },
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'Scan History',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Browse crop scans and expert updates for your selected farm.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          if (auth.isDemoMode) ...[
            const SizedBox(height: 12),
            const Align(
              alignment: Alignment.centerLeft,
              child: DemoModeBanner(
                text: 'Demo history · Includes simulated session scans',
              ),
            ),
          ],
          const SizedBox(height: 14),
          Align(
            alignment: Alignment.centerLeft,
            child: FarmSelectorCard(
              farms: farmProvider.farms,
              selectedFarmId: farmProvider.selectedFarmId,
              onChanged: farmProvider.selectFarm,
            ),
          ),
          const SizedBox(height: 18),
          if (historyProvider.error != null) ...[
            ErrorBanner(
              message: historyProvider.error!,
              onRetry: () => historyProvider.loadScans(force: true),
            ),
            const SizedBox(height: 14),
          ],
          Container(
            width: double.infinity,
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        selectedFarm != null
                            ? '${selectedFarm.farmName} scans'
                            : 'All crop scans',
                        style: const TextStyle(
                          fontSize: 16.5,
                          fontWeight: FontWeight.w700,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 12),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: AppColors.borderStrong),
                        ),
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<String>(
                            value: _statusFilter,
                            isDense: true,
                            borderRadius: BorderRadius.circular(14),
                            icon: const Icon(
                              Icons.keyboard_arrow_down_rounded,
                              size: 18,
                              color: AppColors.muted,
                            ),
                            style: const TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                            ),
                            items: _statusOptions
                                .map(
                                  (status) => DropdownMenuItem(
                                    value: status,
                                    child: Text(
                                      status,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                )
                                .toList(),
                            onChanged: (value) {
                              if (value != null) {
                                setState(() => _statusFilter = value);
                              }
                            },
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                const Divider(),
                if (historyProvider.isLoading && filtered.isEmpty)
                  const LoadingIndicator(message: 'Loading scans...')
                else if (filtered.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(24),
                    child: Center(
                      child: Column(
                        children: [
                          const Icon(
                            Icons.history_rounded,
                            size: 36,
                            color: AppColors.muted,
                          ),
                          const SizedBox(height: 10),
                          const Text(
                            'No scans match this filter yet.',
                            style: TextStyle(
                              fontSize: 13.5,
                              color: AppColors.muted,
                            ),
                          ),
                          const SizedBox(height: 12),
                          OutlinedButton(
                            onPressed: () => context.go('/scan'),
                            child: const Text('Start a crop scan'),
                          ),
                        ],
                      ),
                    ),
                  )
                else
                  Column(
                    children: [
                      for (var i = 0; i < filtered.length; i++) ...[
                        ScanHistoryTile(
                          scan: filtered[i],
                          onTap: () => context.push(
                            '/history/${filtered[i].id}',
                            extra: filtered[i],
                          ),
                        ),
                        if (i < filtered.length - 1)
                          const Divider(indent: 16, endIndent: 16),
                      ],
                    ],
                  ),
              ],
            ),
          ),
          if (historyProvider.hasMore) ...[
            const SizedBox(height: 12),
            OutlinedButton(
              onPressed: historyProvider.isLoadingMore
                  ? null
                  : historyProvider.loadMoreScans,
              child: historyProvider.isLoadingMore
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Load more scans'),
            ),
          ],
        ],
      ),
    );
  }
}
