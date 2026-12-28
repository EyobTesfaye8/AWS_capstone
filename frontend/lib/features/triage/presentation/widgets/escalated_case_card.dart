import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/confidence_badge.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../data/models/expert_review_model.dart';

class EscalatedCaseCard extends StatelessWidget {
  const EscalatedCaseCard({
    super.key,
    required this.triageCase,
    required this.onTap,
  });

  final TriageCaseModel triageCase;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final ctx = triageCase.farmContext;
    final contextParts = [
      if (ctx != null && ctx.region.isNotEmpty)
        DateFormatter.titleCase(ctx.region),
      if (ctx?.cropType != null && ctx!.cropType!.isNotEmpty)
        DateFormatter.titleCase(ctx.cropType!),
      if (ctx?.plantingStage != null && ctx!.plantingStage!.isNotEmpty)
        DateFormatter.titleCase(ctx.plantingStage!),
    ];

    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(18),
          side: const BorderSide(color: AppColors.border),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(18),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    triageCase.isResolved
                        ? StatusPill.resolved()
                        : StatusPill.inReview(),
                    ConfidenceBadge(confidence: triageCase.confidence),
                    Text(
                      DateFormatter.relative(triageCase.createdAt),
                      style: const TextStyle(
                        fontSize: 11.5,
                        color: AppColors.muted,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Text(
                  triageCase.cvLabel,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
                if (contextParts.isNotEmpty) ...[
                  const SizedBox(height: 4),
                  Text(
                    contextParts.join(' · '),
                    style: const TextStyle(
                      fontSize: 12.5,
                      color: AppColors.muted,
                    ),
                  ),
                ],
                if (triageCase.farmerNotes != null &&
                    triageCase.farmerNotes!.trim().isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    triageCase.farmerNotes!,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      fontSize: 12.5,
                      color: AppColors.ink,
                      height: 1.4,
                    ),
                  ),
                ],
                if (triageCase.expertReview != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.softGreen,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Text(
                      'Verified (${triageCase.expertReview!.decision}): ${triageCase.expertReview!.verifiedDiagnosis}',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: AppColors.primary,
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
