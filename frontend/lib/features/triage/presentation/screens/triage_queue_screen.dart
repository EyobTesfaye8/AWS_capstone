import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../core/router/role_guard.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../../auth/presentation/providers/auth_provider.dart';

class TriageQueueScreen extends StatelessWidget {
  const TriageQueueScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final allowed = auth.role.canAccessTriage;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'Expert Triage', showBackButton: true),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'Expert Triage',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Escalated low-confidence scans awaiting agronomist verification.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          const SizedBox(height: 18),
          if (!allowed)
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.border),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.lock_outline_rounded, color: AppColors.warningFg),
                  const SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      RoleGuard.restrictedMessage(
                        'Expert Triage (/api/v1/triage)',
                        'Agronomist or Admin',
                      ),
                      style: const TextStyle(fontSize: 13, color: AppColors.ink, height: 1.45),
                    ),
                  ),
                ],
              ),
            )
          else ...[
            if (auth.isDemoMode) ...[
              const Align(
                alignment: Alignment.centerLeft,
                child: DemoModeBanner(text: 'Demo triage queue placeholder'),
              ),
              const SizedBox(height: 14),
            ],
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
                  Row(
                    children: [
                      const Expanded(
                        child: Text(
                          'Escalated queue module',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                            color: AppColors.ink,
                          ),
                        ),
                      ),
                      StatusPill.inReview(),
                    ],
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Team placeholder preserved for the full Agronomist review workflow wired to GET /api/v1/triage and POST /api/v1/triage/:scanId/reviews.',
                    style: TextStyle(
                      fontSize: 13,
                      height: 1.45,
                      color: AppColors.muted,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }
}
