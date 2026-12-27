import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../../core/widgets/risk_alert_banner.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../history/presentation/providers/history_provider.dart';
import '../../data/models/outbreak_trend_model.dart';
import '../providers/analytics_provider.dart';
import '../widgets/disease_frequency_chart.dart';
import '../widgets/high_risk_regions_card.dart';
import '../widgets/outbreak_trend_chart.dart';

class OutbreakDashboardScreen extends StatefulWidget {
  const OutbreakDashboardScreen({super.key});

  @override
  State<OutbreakDashboardScreen> createState() =>
      _OutbreakDashboardScreenState();
}

class _OutbreakDashboardScreenState extends State<OutbreakDashboardScreen> {
  int _farmerDays = 30;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  void _load() {
    final auth = context.read<AuthProvider>();
    final history = context.read<HistoryProvider>();
    if (!history.hasLoaded) history.loadScans();
    if (auth.role.canAccessRegionalAnalytics) {
      context.read<AnalyticsProvider>().loadRegionalAnalytics();
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    if (auth.role.canAccessRegionalAnalytics) {
      return _buildAgronomistView(context, auth);
    }
    return _buildFarmerInsightsView(context, auth);
  }

  Widget _buildAgronomistView(BuildContext context, AuthProvider auth) {
    final provider = context.watch<AnalyticsProvider>();

    final filteredFrequencies = provider.selectedCondition == 'All conditions'
        ? provider.frequencies
        : provider.frequencies
            .where((f) => f.label == provider.selectedCondition)
            .toList();

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: provider.loadRegionalAnalytics,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'Outbreak Analytics',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Explore crop conditions and regional scan trends.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          if (provider.isDemoData || auth.isDemoMode) ...[
            const SizedBox(height: 12),
            const Align(
              alignment: Alignment.centerLeft,
              child: DemoModeBanner(
                text: 'Demo regional analytics · Simulated dataset',
              ),
            ),
          ],
          const SizedBox(height: 16),
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              _FilterChipDropdown(
                value: provider.selectedRegion,
                options: {
                  ...provider.availableRegions,
                  if (provider.isDemoData) ...[
                    'Nashik, Maharashtra',
                    'Pune, Maharashtra',
                  ],
                }.toList(),
                onChanged: provider.setRegion,
              ),
              _FilterChipDropdown(
                value: provider.selectedCrop,
                options: {
                  'All crops',
                  ...AppConstants.commonCrops.map(DateFormatter.titleCase),
                  provider.selectedCrop,
                }.toList(),
                onChanged: provider.setCrop,
              ),
              _FilterChipDropdown(
                value: provider.selectedCondition,
                options: provider.availableConditions,
                onChanged: provider.setCondition,
              ),
            ],
          ),
          const SizedBox(height: 18),
          if (provider.error != null) ...[
            ErrorBanner(
              message: provider.error!,
              onRetry: provider.loadRegionalAnalytics,
            ),
            const SizedBox(height: 14),
          ],
          if (provider.isLoading && provider.trends.isEmpty)
            const LoadingIndicator(message: 'Loading outbreak analytics...')
          else ...[
            ...provider.alerts.map(
              (a) => Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: RiskAlertBanner(
                  title: a.title,
                  subtitle: a.message,
                  isHighSeverity: a.isHigh,
                ),
              ),
            ),
            OutbreakTrendChart(
              points: provider.trends,
              selectedDays: provider.selectedDays,
              onDaysChanged: provider.setDays,
            ),
            const SizedBox(height: 14),
            DiseaseFrequencyChart(items: filteredFrequencies),
            const SizedBox(height: 14),
            HighRiskRegionsCard(regions: provider.regions),
          ],
        ],
      ),
    );
  }

  Widget _buildFarmerInsightsView(BuildContext context, AuthProvider auth) {
    final history = context.watch<HistoryProvider>();
    final scans = history.scans;

    // Derive strictly real personal counts from loaded scans.
    final Map<String, int> labelCounts = {};
    final Map<String, String> labelCategories = {};
    final Map<String, int> dateCounts = {};

    for (final scan in scans) {
      labelCounts[scan.cvLabel] = (labelCounts[scan.cvLabel] ?? 0) + 1;
      labelCategories[scan.cvLabel] = scan.cvCategory;
      final day = DateFormatter.shortDate(scan.createdAt);
      dateCounts[day] = (dateCounts[day] ?? 0) + 1;
    }

    final total = scans.length.clamp(1, 99999);
    final frequencies = labelCounts.entries
        .map(
          (e) => DiseaseFrequencyModel(
            label: e.key,
            category: labelCategories[e.key] ?? 'unknown',
            count: e.value,
            percentage: (e.value / total) * 100,
            avgConfidence: 0,
          ),
        )
        .toList()
      ..sort((a, b) => b.count.compareTo(a.count));

    final trends = dateCounts.entries
        .map(
          (e) => OutbreakTrendModel(
            period: e.key,
            label: 'Scans',
            region: 'Your farms',
            count: e.value,
          ),
        )
        .toList()
        .reversed
        .toList();

    return RefreshIndicator(
      color: AppColors.primary,
      onRefresh: () => history.loadScans(force: true),
      child: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'Crop Insights',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Personal scan summaries computed from your farm history.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          if (auth.isDemoMode) ...[
            const SizedBox(height: 12),
            const Align(
              alignment: Alignment.centerLeft,
              child: DemoModeBanner(
                text: 'Derived from demo scans · Switch to Agronomist for regional trends',
              ),
            ),
          ],
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: AppColors.softGreen,
              borderRadius: BorderRadius.circular(14),
            ),
            child: const Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(Icons.info_outline, color: AppColors.primary, size: 18),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Regional outbreak analytics (/api/v1/analytics/*) are restricted to Agronomist and Admin accounts. Insights below reflect your own recorded scans.',
                    style: TextStyle(
                      fontSize: 12,
                      color: AppColors.primary,
                      height: 1.4,
                    ),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          OutbreakTrendChart(
            points: trends,
            selectedDays: _farmerDays,
            onDaysChanged: (d) => setState(() => _farmerDays = d),
          ),
          const SizedBox(height: 14),
          DiseaseFrequencyChart(items: frequencies),
        ],
      ),
    );
  }
}

class _FilterChipDropdown extends StatelessWidget {
  const _FilterChipDropdown({
    required this.value,
    required this.options,
    required this.onChanged,
  });

  final String value;
  final List<String> options;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        final maxTextWidth = constraints.hasBoundedWidth
            ? (constraints.maxWidth - 52).clamp(60.0, 240.0)
            : 200.0;

        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.borderStrong),
          ),
          child: DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              value: options.contains(value) ? value : options.first,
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
              items: options
                  .map(
                    (opt) => DropdownMenuItem(
                      value: opt,
                      child: ConstrainedBox(
                        constraints: BoxConstraints(maxWidth: maxTextWidth),
                        child: Text(
                          opt,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  )
                  .toList(),
              onChanged: (v) {
                if (v != null) onChanged(v);
              },
            ),
          ),
        );
      },
    );
  }
}
