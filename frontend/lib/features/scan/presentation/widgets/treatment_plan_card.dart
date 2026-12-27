import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../data/models/treatment_plan_model.dart';

class TreatmentPlanCard extends StatelessWidget {
  const TreatmentPlanCard({super.key, required this.plan});

  final TreatmentPlanModel plan;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(Icons.healing_outlined, color: AppColors.primary, size: 20),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Guidance & next steps',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
              ),
            ],
          ),
          if (plan.diagnosisSummary.isNotEmpty) ...[
            const SizedBox(height: 10),
            Text(
              plan.diagnosisSummary,
              style: const TextStyle(
                fontSize: 13,
                height: 1.45,
                color: AppColors.ink,
              ),
            ),
          ],
          if (plan.treatmentSteps.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              'Recommended actions',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 6),
            ...plan.treatmentSteps.map((step) => _Bullet(step)),
          ],
          if (plan.dosageAndTiming != null &&
              plan.dosageAndTiming!.trim().isNotEmpty) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.softGreen,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Dosage & timing',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: AppColors.primary,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    plan.dosageAndTiming!,
                    style: const TextStyle(
                      fontSize: 12.5,
                      height: 1.4,
                      color: AppColors.ink,
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (plan.preventiveMeasures.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              'Prevention',
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w700,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 6),
            ...plan.preventiveMeasures.map((step) => _Bullet(step)),
          ],
        ],
      ),
    );
  }
}

class _Bullet extends StatelessWidget {
  const _Bullet(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 6,
            height: 6,
            margin: const EdgeInsets.only(top: 6, right: 10),
            decoration: const BoxDecoration(
              color: AppColors.primary,
              shape: BoxShape.circle,
            ),
          ),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(
                fontSize: 13,
                height: 1.4,
                color: AppColors.muted,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
