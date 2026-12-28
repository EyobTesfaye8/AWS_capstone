import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../history/presentation/providers/history_provider.dart';
import '../../data/models/farm_model.dart';
import '../providers/farm_provider.dart';

class FarmDetailScreen extends StatefulWidget {
  const FarmDetailScreen({
    super.key,
    required this.farmId,
    this.initialFarm,
  });

  final String farmId;
  final FarmModel? initialFarm;

  @override
  State<FarmDetailScreen> createState() => _FarmDetailScreenState();
}

class _FarmDetailScreenState extends State<FarmDetailScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthProvider>();
      final farmProvider = context.read<FarmProvider>();
      final cached = farmProvider.farmById(widget.farmId) ?? widget.initialFarm;
      if (cached == null || !auth.isDemoMode) {
        farmProvider.loadFarmById(widget.farmId);
      }
      if (!auth.isDemoMode) {
        context.read<HistoryProvider>().loadScans(farmId: widget.farmId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final farmProvider = context.watch<FarmProvider>();
    final historyProvider = context.watch<HistoryProvider>();
    final farm = farmProvider.farmById(widget.farmId) ?? widget.initialFarm;

    if (farm == null) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: const AppTopBar(title: 'Farm overview', showBackButton: true),
        body: farmProvider.isLoading
            ? const LoadingIndicator(message: 'Loading farm details...')
            : Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (farmProvider.error != null) ...[
                        ErrorBanner(
                          message: farmProvider.error!,
                          onRetry: () => farmProvider.loadFarmById(widget.farmId),
                        ),
                        const SizedBox(height: 14),
                      ] else
                        const Text(
                          'Farm not found.',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: () => context.go('/farms'),
                        child: const Text('Back to My Farms'),
                      ),
                    ],
                  ),
                ),
              ),
      );
    }

    final scans = historyProvider.scansForFarm(farm.id);

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppTopBar(title: farm.farmName, showBackButton: true),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: AppColors.primary,
              borderRadius: BorderRadius.circular(22),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  farm.displayRegion.toUpperCase(),
                  style: const TextStyle(
                    fontSize: 11,
                    letterSpacing: 1.1,
                    fontWeight: FontWeight.w700,
                    color: AppColors.accent,
                  ),
                ),
                const SizedBox(height: 8),
                Text(
                  farm.farmName,
                  style: const TextStyle(
                    fontSize: 25,
                    fontWeight: FontWeight.w800,
                    color: Colors.white,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  '${farm.displayCrop} · ${farm.displayStage}',
                  style: const TextStyle(
                    fontSize: 13.5,
                    color: Color(0xFFD7E4DA),
                  ),
                ),
                const SizedBox(height: 18),
                Wrap(
                  spacing: 10,
                  runSpacing: 8,
                  children: [
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: AppColors.accent,
                        foregroundColor: AppColors.primary,
                      ),
                      onPressed: () {
                        farmProvider.selectFarm(farm.id);
                        context.go('/scan');
                      },
                      icon: const Icon(Icons.camera_alt_outlined, size: 18),
                      label: const Text('Scan this farm'),
                    ),
                    OutlinedButton.icon(
                      style: OutlinedButton.styleFrom(
                        backgroundColor: Colors.transparent,
                        foregroundColor: Colors.white,
                        side: BorderSide(
                          color: Colors.white.withValues(alpha: 0.4),
                        ),
                      ),
                      onPressed: () => context.push(
                        '/farms/${farm.id}/edit',
                        extra: farm,
                      ),
                      icon: const Icon(Icons.edit_outlined, size: 17),
                      label: const Text('Edit'),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Field details',
                  style: TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 12),
                _DetailRow('Region', farm.displayRegion),
                _DetailRow('Crop type', farm.displayCrop),
                _DetailRow('Planting stage', farm.displayStage),
                _DetailRow(
                  'Coordinates',
                  '${farm.latitude.toStringAsFixed(4)}, ${farm.longitude.toStringAsFixed(4)}',
                ),
                _DetailRow('Total scans', '${scans.length}'),
              ],
            ),
          ),
          const SizedBox(height: 20),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              const Text(
                'Farm scans',
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w800,
                  color: AppColors.ink,
                ),
              ),
              TextButton(
                onPressed: () {
                  farmProvider.selectFarm(farm.id);
                  context.go('/history');
                },
                child: const Text('View all'),
              ),
            ],
          ),
          const SizedBox(height: 8),
          if (scans.isEmpty)
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(color: AppColors.border),
              ),
              child: const Text(
                'No scans recorded for this farm yet.',
                style: TextStyle(color: AppColors.muted, fontSize: 13),
              ),
            )
          else
            Material(
              color: AppColors.surface,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: const BorderSide(color: AppColors.border),
              ),
              child: Column(
                children: [
                  for (var i = 0; i < scans.length; i++) ...[
                    ListTile(
                      contentPadding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 4,
                      ),
                      title: Text(
                        scans[i].cvLabel,
                        style: const TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: AppColors.ink,
                        ),
                      ),
                      subtitle: Text(
                        '${DateFormatter.mediumDate(scans[i].createdAt)} · ${(scans[i].confidence * 100).round()}%',
                        style: const TextStyle(
                          fontSize: 12,
                          color: AppColors.muted,
                        ),
                      ),
                      trailing: scans[i].isResolved
                          ? StatusPill.resolved()
                          : scans[i].isEscalated
                              ? StatusPill.inReview()
                              : scans[i].isHealthy
                                  ? StatusPill.healthy()
                                  : StatusPill.diagnosed(),
                      onTap: () => context.push(
                        '/history/${scans[i].id}',
                        extra: scans[i],
                      ),
                    ),
                    if (i < scans.length - 1) const Divider(indent: 16, endIndent: 16),
                  ],
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _DetailRow extends StatelessWidget {
  const _DetailRow(this.label, this.value);

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 6),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: const TextStyle(fontSize: 13, color: AppColors.muted),
          ),
          const SizedBox(width: 12),
          Flexible(
            child: Text(
              value,
              textAlign: TextAlign.end,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
