import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/router/role_guard.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../providers/triage_provider.dart';
import '../widgets/escalated_case_card.dart';

class TriageQueueScreen extends StatefulWidget {
  const TriageQueueScreen({super.key});

  @override
  State<TriageQueueScreen> createState() => _TriageQueueScreenState();
}

class _TriageQueueScreenState extends State<TriageQueueScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthProvider>();
      if (auth.role.canAccessTriage) {
        context.read<TriageProvider>().loadCases();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final allowed = auth.role.canAccessTriage;
    final triage = context.watch<TriageProvider>();

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'Expert Triage', showBackButton: true),
      body: !allowed
          ? ListView(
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
                const SizedBox(height: 16),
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
                      const Icon(
                        Icons.lock_outline_rounded,
                        color: AppColors.warningFg,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Text(
                          RoleGuard.restrictedMessage(
                            'Expert Triage (/api/v1/triage)',
                            'Agronomist or Admin',
                          ),
                          style: const TextStyle(
                            fontSize: 13,
                            color: AppColors.ink,
                            height: 1.45,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            )
          : RefreshIndicator(
              color: AppColors.primary,
              onRefresh: () => triage.loadCases(force: true),
              child: ListView(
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
                  Text(
                    auth.role.canSubmitTriageReview
                        ? 'Escalated low-confidence scans awaiting your verification.'
                        : 'Read-only escalated queue overview for administrators.',
                    style: const TextStyle(fontSize: 13.5, color: AppColors.muted),
                  ),
                  if (auth.isDemoMode) ...[
                    const SizedBox(height: 12),
                    const Align(
                      alignment: Alignment.centerLeft,
                      child: DemoModeBanner(
                        text: 'Demo triage queue · Local session state',
                      ),
                    ),
                  ],
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final entry in const {
                        'escalated': 'Escalated',
                        'resolved': 'Resolved',
                        'all': 'All',
                      }.entries)
                        ChoiceChip(
                          label: Text(entry.value),
                          selected: triage.statusFilter == entry.key,
                          selectedColor: AppColors.softGreen,
                          labelStyle: TextStyle(
                            color: triage.statusFilter == entry.key
                                ? AppColors.primary
                                : AppColors.ink,
                            fontWeight: FontWeight.w600,
                          ),
                          onSelected: (_) => triage.loadCases(
                            force: true,
                            status: entry.key,
                          ),
                        ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (triage.error != null) ...[
                    ErrorBanner(
                      message: triage.error!,
                      onRetry: () => triage.loadCases(force: true),
                    ),
                    const SizedBox(height: 14),
                  ],
                  if (triage.isLoading && triage.cases.isEmpty)
                    const LoadingIndicator(message: 'Loading triage cases...')
                  else if (triage.cases.isEmpty)
                    Container(
                      padding: const EdgeInsets.all(24),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        children: [
                          const Icon(
                            Icons.inbox_outlined,
                            size: 36,
                            color: AppColors.muted,
                          ),
                          const SizedBox(height: 10),
                          Text(
                            'No ${triage.statusFilter} cases found.',
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: AppColors.ink,
                            ),
                          ),
                          const SizedBox(height: 4),
                          const Text(
                            'Escalated farmer scans will appear here for review.',
                            textAlign: TextAlign.center,
                            style: TextStyle(
                              fontSize: 13,
                              color: AppColors.muted,
                            ),
                          ),
                        ],
                      ),
                    )
                  else ...[
                    ...triage.cases.map(
                      (c) => EscalatedCaseCard(
                        triageCase: c,
                        onTap: () => context.push('/triage/${c.id}', extra: c),
                      ),
                    ),
                    if (triage.hasMore)
                      OutlinedButton(
                        onPressed: triage.isLoadingMore
                            ? null
                            : triage.loadMoreCases,
                        child: triage.isLoadingMore
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(strokeWidth: 2),
                              )
                            : const Text('Load more cases'),
                      ),
                  ],
                ],
              ),
            ),
    );
  }
}
