import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../../scan/data/models/scan_result_model.dart';

class ScanHistoryTile extends StatelessWidget {
  const ScanHistoryTile({
    super.key,
    required this.scan,
    required this.onTap,
  });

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
                      fontSize: 14.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    '${DateFormatter.mediumDate(scan.createdAt)} · ${(scan.confidence * 100).round()}%',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            pill,
          ],
        ),
      ),
    );
  }
}
