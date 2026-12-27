import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/router/role_guard.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/bounding_box_overlay.dart';
import '../../../../core/widgets/confidence_badge.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../scan/presentation/widgets/crop_image_preview.dart';
import '../../../scan/presentation/widgets/weather_context_card.dart';
import '../../../settings/presentation/providers/settings_provider.dart';
import '../../data/models/expert_review_model.dart';
import '../providers/triage_provider.dart';

class TriageReviewScreen extends StatefulWidget {
  const TriageReviewScreen({
    super.key,
    required this.scanId,
    this.initialCase,
  });

  final String scanId;
  final TriageCaseModel? initialCase;

  @override
  State<TriageReviewScreen> createState() => _TriageReviewScreenState();
}

class _TriageReviewScreenState extends State<TriageReviewScreen> {
  final _formKey = GlobalKey<FormState>();
  final _diagnosisController = TextEditingController();
  final _notesController = TextEditingController();
  String _decision = 'confirmed';
  bool _prefilled = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final auth = context.read<AuthProvider>();
      final triage = context.read<TriageProvider>();
      final existing = triage.caseById(widget.scanId) ?? widget.initialCase;
      if (existing == null || !auth.isDemoMode) {
        final loaded = await triage.loadCaseDetail(widget.scanId);
        if (loaded != null && mounted) _prefillFrom(loaded);
      } else {
        _prefillFrom(existing);
      }
    });
  }

  void _prefillFrom(TriageCaseModel item) {
    if (_prefilled) return;
    _prefilled = true;
    _diagnosisController.text = item.cvLabel;
  }

  @override
  void dispose() {
    _diagnosisController.dispose();
    _notesController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;
    final triage = context.read<TriageProvider>();
    final updated = await triage.submitReview(
      scanId: widget.scanId,
      decision: _decision,
      verifiedDiagnosis: _diagnosisController.text,
      notes: _notesController.text,
    );
    if (updated != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Expert review submitted.')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final triage = context.watch<TriageProvider>();
    final settings = context.watch<SettingsProvider>();
    final item = triage.caseById(widget.scanId) ?? widget.initialCase;

    if (!auth.role.canAccessTriage) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: const AppTopBar(title: 'Triage Case', showBackButton: true),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            RoleGuard.restrictedMessage('Triage Review', 'Agronomist or Admin'),
          ),
        ),
      );
    }

    if (item == null) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: const AppTopBar(title: 'Triage Case', showBackButton: true),
        body: triage.isLoading
            ? const LoadingIndicator(message: 'Loading case details...')
            : Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (triage.error != null)
                        ErrorBanner(
                          message: triage.error!,
                          onRetry: () => triage.loadCaseDetail(widget.scanId),
                        )
                      else
                        const Text('Triage case not found.'),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: () => context.go('/triage'),
                        child: const Text('Back to Triage Queue'),
                      ),
                    ],
                  ),
                ),
              ),
      );
    }

    if (!_prefilled) {
      _prefillFrom(item);
    }

    final ctx = item.farmContext;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'Triage Review', showBackButton: true),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
        children: [
          if (auth.isDemoMode || item.isDemo) ...[
            const DemoModeBanner(text: 'Demo triage case · Simulated review flow'),
            const SizedBox(height: 12),
          ],
          if (triage.error != null) ...[
            ErrorBanner(message: triage.error!),
            const SizedBox(height: 12),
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
                if (item.imageUrl != null && item.imageUrl!.isNotEmpty) ...[
                  Builder(
                    builder: (_) {
                      final preview = CropImagePreview(
                        imagePath: item.imageUrl,
                        height: 200,
                        width: double.infinity,
                        fallbackBuilder: (_) => Container(
                          height: 200,
                          width: double.infinity,
                          color: AppColors.softGreen,
                          alignment: Alignment.center,
                          child: const Icon(
                            Icons.eco_outlined,
                            size: 40,
                            color: AppColors.primary,
                          ),
                        ),
                      );
                      return ClipRRect(
                        borderRadius: BorderRadius.circular(14),
                        child: SizedBox(
                          height: 200,
                          width: double.infinity,
                          child: item.boundingBoxes.isNotEmpty
                              ? BoundingBoxOverlay(
                                  boxes: item.boundingBoxes
                                      .map(
                                        (b) => BoundingBoxSpec(
                                          bbox: b.bbox,
                                          label: b.label,
                                          confidence: b.confidence,
                                        ),
                                      )
                                      .toList(),
                                  child: preview,
                                )
                              : preview,
                        ),
                      );
                    },
                  ),
                  const SizedBox(height: 14),
                ],
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    item.isResolved
                        ? StatusPill.resolved()
                        : StatusPill.inReview(),
                    ConfidenceBadge(confidence: item.confidence),
                  ],
                ),
                const SizedBox(height: 10),
                Text(
                  item.cvLabel,
                  style: const TextStyle(
                    fontSize: 21,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                  ),
                ),
                if (ctx != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    [
                      DateFormatter.titleCase(ctx.region),
                      if (ctx.cropType != null)
                        DateFormatter.titleCase(ctx.cropType!),
                      if (ctx.plantingStage != null)
                        DateFormatter.titleCase(ctx.plantingStage!),
                    ].join(' · '),
                    style: const TextStyle(fontSize: 13, color: AppColors.muted),
                  ),
                ],
                if (item.farmerNotes != null &&
                    item.farmerNotes!.trim().isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Farmer notes (anonymized case)',
                          style: TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            color: AppColors.muted,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          item.farmerNotes!,
                          style: const TextStyle(
                            fontSize: 13,
                            color: AppColors.ink,
                            height: 1.4,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (item.weather != null && item.weather!.hasData) ...[
            const SizedBox(height: 14),
            WeatherContextCard(
              weather: item.weather!,
              temperatureUnit: settings.temperatureUnit,
            ),
          ],
          const SizedBox(height: 16),
          if (item.expertReview != null)
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: AppColors.softGreen,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                  color: AppColors.primary.withValues(alpha: 0.2),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Expert review (${DateFormatter.titleCase(item.expertReview!.decision)})',
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: AppColors.primary,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    item.expertReview!.verifiedDiagnosis,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    item.expertReview!.notes,
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.ink,
                      height: 1.45,
                    ),
                  ),
                ],
              ),
            )
          else if (!auth.role.canSubmitTriageReview)
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: AppColors.warningBg,
                borderRadius: BorderRadius.circular(16),
              ),
              child: const Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Icon(Icons.info_outline, color: AppColors.warningFg, size: 20),
                  SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      'Admin access is read-only on triage cases. Only Agronomist accounts can submit POST /triage/:scanId/reviews.',
                      style: TextStyle(
                        fontSize: 12.5,
                        color: AppColors.warningFg,
                        height: 1.4,
                      ),
                    ),
                  ),
                ],
              ),
            )
          else
            Container(
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.border),
              ),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Submit Expert Verification',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 12),
                    SegmentedButton<String>(
                      segments: const [
                        ButtonSegment(
                          value: 'confirmed',
                          label: Text('Confirm CV'),
                          icon: Icon(Icons.check_circle_outline, size: 17),
                        ),
                        ButtonSegment(
                          value: 'corrected',
                          label: Text('Correct diagnosis'),
                          icon: Icon(Icons.edit_note_rounded, size: 17),
                        ),
                      ],
                      selected: {_decision},
                      onSelectionChanged: (sel) {
                        setState(() => _decision = sel.first);
                      },
                    ),
                    const SizedBox(height: 14),
                    TextFormField(
                      controller: _diagnosisController,
                      maxLength: 150,
                      decoration: const InputDecoration(
                        labelText: 'Verified diagnosis',
                        hintText: 'e.g. Alternaria solani (Early blight)',
                      ),
                      validator: (v) {
                        final trimmed = v?.trim() ?? '';
                        if (trimmed.length < 2) {
                          return 'Enter at least 2 characters.';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _notesController,
                      maxLines: 4,
                      maxLength: 3000,
                      decoration: const InputDecoration(
                        labelText: 'Agronomist guidance & notes',
                        hintText:
                            'Describe diagnostic signs, cultural steps, and safe product verification guidance.',
                      ),
                      validator: (v) {
                        final trimmed = v?.trim() ?? '';
                        if (trimmed.length < 5) {
                          return 'Enter at least 5 characters.';
                        }
                        return null;
                      },
                    ),
                    const SizedBox(height: 16),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: triage.isSubmitting ? null : _submit,
                        child: triage.isSubmitting
                            ? const SizedBox(
                                width: 18,
                                height: 18,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Text('Submit expert review'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
