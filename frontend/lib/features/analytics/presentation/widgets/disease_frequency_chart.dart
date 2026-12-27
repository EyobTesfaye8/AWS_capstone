import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../data/models/outbreak_trend_model.dart';

class DiseaseFrequencyChart extends StatelessWidget {
  const DiseaseFrequencyChart({
    super.key,
    required this.items,
  });

  final List<DiseaseFrequencyModel> items;

  @override
  Widget build(BuildContext context) {
    final maxCount = items.isEmpty
        ? 1
        : items.map((e) => e.count).reduce((a, b) => a > b ? a : b).clamp(1, 99999);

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
            'Condition frequency',
            style: TextStyle(
              fontSize: 17,
              fontWeight: FontWeight.w700,
              color: AppColors.ink,
            ),
          ),
          const SizedBox(height: 14),
          if (items.isEmpty)
            const Text(
              'No conditions recorded yet.',
              style: TextStyle(fontSize: 13, color: AppColors.muted),
            )
          else
            ...items.map((item) {
              final ratio = (item.count / maxCount).clamp(0.0, 1.0);
              return Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            item.label,
                            style: const TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w600,
                              color: AppColors.ink,
                            ),
                          ),
                        ),
                        Text(
                          '${item.count}',
                          style: const TextStyle(
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(8),
                      child: LinearProgressIndicator(
                        value: ratio,
                        minHeight: 7,
                        backgroundColor: AppColors.softGreen,
                        valueColor: AlwaysStoppedAnimation<Color>(
                          item.category == 'healthy'
                              ? AppColors.chartSecondary
                              : item.category == 'unknown'
                                  ? AppColors.warningDot
                                  : AppColors.primary,
                        ),
                      ),
                    ),
                  ],
                ),
              );
            }),
        ],
      ),
    );
  }
}
