import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../data/models/farm_model.dart';
import '../providers/farm_provider.dart';

class FarmListScreen extends StatefulWidget {
  const FarmListScreen({super.key});

  @override
  State<FarmListScreen> createState() => _FarmListScreenState();
}

class _FarmListScreenState extends State<FarmListScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthProvider>();
      if (!auth.isDemoMode && !auth.role.isFarmer) return;
      final provider = context.read<FarmProvider>();
      if (!provider.hasLoaded) {
        provider.loadFarms();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    if (!auth.isDemoMode && !auth.role.isFarmer) {
      return ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'My Farms',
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
            child: const Text(
              'Farm management (`/api/v1/farms`) is scoped to Farmer accounts so private field details stay protected.',
              style: TextStyle(fontSize: 13.5, color: AppColors.ink, height: 1.45),
            ),
          ),
        ],
      );
    }
    final farmProvider = context.watch<FarmProvider>();
    final farms = farmProvider.farms;

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () => farmProvider.loadFarms(force: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'My Farms',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Organize your fields by region, crop, and planting stage.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          if (auth.isDemoMode) ...[
            const SizedBox(height: 12),
            const Align(
              alignment: Alignment.centerLeft,
              child: DemoModeBanner(
                text: 'Demo farms · Changes stay in this session',
              ),
            ),
          ],
          const SizedBox(height: 16),
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton(
              onPressed: () => context.push('/farms/new'),
              child: const Text('Add a farm'),
            ),
          ),
          const SizedBox(height: 20),
          if (farmProvider.error != null) ...[
            ErrorBanner(
              message: farmProvider.error!,
              onRetry: () => farmProvider.loadFarms(force: true),
            ),
            const SizedBox(height: 16),
          ],
          if (farmProvider.isLoading && farms.isEmpty)
            const LoadingIndicator(message: 'Loading your farms...')
          else if (farms.isEmpty)
            Container(
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                children: [
                  Container(
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: AppColors.softGreen,
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: const Icon(
                      Icons.warehouse_outlined,
                      color: AppColors.primary,
                      size: 32,
                    ),
                  ),
                  const SizedBox(height: 14),
                  const Text(
                    'No farms yet',
                    style: TextStyle(
                      fontSize: 17,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 6),
                  const Text(
                    'Create your first farm to start logging crop scans by field.',
                    textAlign: TextAlign.center,
                    style: TextStyle(fontSize: 13, color: AppColors.muted),
                  ),
                  const SizedBox(height: 16),
                  FilledButton(
                    onPressed: () => context.push('/farms/new'),
                    child: const Text('Add a farm'),
                  ),
                ],
              ),
            )
          else ...[
            ...farms.map((farm) => _FarmCard(farm: farm)),
            if (farmProvider.hasMore)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: OutlinedButton(
                  onPressed: farmProvider.isLoadingMore
                      ? null
                      : farmProvider.loadMoreFarms,
                  child: farmProvider.isLoadingMore
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Load more farms'),
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _FarmCard extends StatelessWidget {
  const _FarmCard({required this.farm});

  final FarmModel farm;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 14),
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
            farm.farmName,
            style: const TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w700,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            farm.summaryLine,
            style: const TextStyle(
              fontSize: 13,
              color: AppColors.muted,
            ),
          ),
          const SizedBox(height: 16),
          Wrap(
            spacing: 10,
            runSpacing: 8,
            children: [
              OutlinedButton(
                onPressed: () => context.push(
                  '/farms/${farm.id}/edit',
                  extra: farm,
                ),
                child: const Text('Edit farm'),
              ),
              FilledButton(
                onPressed: () {
                  context.read<FarmProvider>().selectFarm(farm.id);
                  context.push('/farms/${farm.id}', extra: farm);
                },
                child: const Text('Open overview'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
