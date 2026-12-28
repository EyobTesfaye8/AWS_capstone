import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../data/models/outbreak_trend_model.dart';

class HighRiskRegionsCard extends StatelessWidget {
  const HighRiskRegionsCard({super.key, required this.regions});

  final List<RegionRiskSummaryModel> regions;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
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
            'Regional risk summary',
            style: TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w700,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 12),
          if (regions.isEmpty)
            const Text(
              'No regional summaries available.',
              style: TextStyle(fontSize: 13, color: AppColors.muted),
            )
          else
            ...regions.map((r) {
              final isHigh = r.riskLevel.toLowerCase() == 'high';
              final pill = isHigh
                  ? const StatusPill(
                      label: 'High risk',
                      backgroundColor: AppColors.dangerBg,
                      foregroundColor: AppColors.dangerFg,
                    )
                  : r.riskLevel.toLowerCase() == 'moderate'
                      ? StatusPill.inReview()
                      : StatusPill.healthy();

              return Container(
                margin: const EdgeInsets.only(bottom: 10),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.border),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            r.region,
                            style: const TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w700,
                              color: AppColors.ink,
                            ),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            '${r.totalScans} scans · ${r.diseasedScans} diseased'
                            '${r.dominantCondition != null ? ' · ${r.dominantCondition}' : ''}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.muted,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    pill,
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }
}
