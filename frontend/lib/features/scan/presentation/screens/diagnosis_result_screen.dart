import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/localization/app_strings.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/bounding_box_overlay.dart';
import '../../../../core/widgets/citation_card.dart';
import '../../../../core/widgets/confidence_badge.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/status_pill.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../farms/presentation/providers/farm_provider.dart';
import '../../../qa_chat/presentation/providers/chat_provider.dart';
import '../../../qa_chat/presentation/screens/qa_chat_drawer.dart';
import '../../../settings/presentation/providers/settings_provider.dart';
import '../../data/models/scan_result_model.dart';
import '../widgets/crop_image_preview.dart';
import '../widgets/treatment_plan_card.dart';
import '../widgets/uncertainty_escalation_notice.dart';
import '../widgets/weather_context_card.dart';

/// Preserves the working diagnosis results preview screen from `agri_intelligence`
/// and renders full diagnosis cards when a real or simulated [scanResult] exists.
class DiagnosisResultScreen extends StatelessWidget {
  const DiagnosisResultScreen({
    super.key,
    this.imagePath,
    this.imageBytes,
    this.notes,
    this.scanResult,
  });

  final String? imagePath;
  final Uint8List? imageBytes;
  final String? notes;
  final ScanResultModel? scanResult;

  static const Color forest = AppColors.primary;
  static const Color background = AppColors.background;
  static const Color muted = AppColors.muted;

  static T? _maybeWatch<T>(BuildContext context) {
    try {
      return context.watch<T>();
    } on ProviderNotFoundException {
      return null;
    }
  }

  @override
  Widget build(BuildContext context) {
    final result = scanResult;
    final auth = _maybeWatch<AuthProvider>(context);
    final farmProvider = _maybeWatch<FarmProvider>(context);
    final settings = _maybeWatch<SettingsProvider>(context);
    final chatProvider = _maybeWatch<ChatProvider>(context);
    final lang = settings?.languageCode ?? 'en';
    final resolvedFarmName = result == null
        ? null
        : (result.farmName ?? farmProvider?.farmById(result.farmId)?.farmName);
    final effectivePath = imagePath ?? result?.preferredImagePath;
    final effectiveBytes = imageBytes ?? result?.imageBytes;
    final effectiveNotes = (notes ?? result?.farmerNotes)?.trim();
    final hasNotes = effectiveNotes != null && effectiveNotes.isNotEmpty;

    final bboxSpecs = result != null
        ? result.boundingBoxes
            .map(
              (b) => BoundingBoxSpec(
                bbox: b.bbox,
                label: b.label,
                confidence: b.confidence,
              ),
            )
            .toList()
        : const <BoundingBoxSpec>[];

    final seenRefKeys = <String>{};
    final uniqueCitations = (result?.citations ?? const []).where((c) {
      final shortTitle = c.sourceTitle
          .replaceAll(RegExp(r'\s+[—–-]\s+[^—–-]+,\s*p\.\s*\d+$'), '')
          .trim();
      final key = (shortTitle.isNotEmpty ? shortTitle : c.sourceTitle)
          .toLowerCase();
      if (key.isEmpty || seenRefKeys.contains(key)) return false;
      seenRefKeys.add(key);
      return true;
    }).toList();

    final imageWidget = CropImagePreview(
      imagePath: effectivePath,
      imageBytes: effectiveBytes,
      height: 205,
      width: double.infinity,
      fit: BoxFit.cover,
      fallbackBuilder: (_) => _imagePlaceholder(),
    );

    final fullResImageWidget = CropImagePreview(
      imagePath: effectivePath,
      imageBytes: effectiveBytes,
      fit: BoxFit.contain,
      fallbackBuilder: (_) => _imagePlaceholder(),
    );

    return Scaffold(
      backgroundColor: background,
      appBar: AppBar(
        backgroundColor: background,
        elevation: 0,
        title: Text(
          AppStrings.t('title_diagnosis', lang),
          style: const TextStyle(
            fontWeight: FontWeight.bold,
            color: AppColors.ink,
          ),
        ),
        leading: IconButton(
          icon: const Icon(Icons.arrow_back),
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (result != null && result.isDemo) ...[
              const DemoModeBanner(
                text: 'Simulated demo diagnosis · Not real AI inference',
              ),
              const SizedBox(height: 12),
            ],
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(18),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.border),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  GestureDetector(
                    onTap: () => FullscreenImageViewer.show(
                      context,
                      image: fullResImageWidget,
                      boxes: bboxSpecs,
                      title: result?.cvLabel ?? 'Crop Scan Preview',
                    ),
                    child: ClipRRect(
                      borderRadius: BorderRadius.circular(14),
                      child: SizedBox(
                        height: 205,
                        width: double.infinity,
                        child: Stack(
                          fit: StackFit.expand,
                          children: [
                            bboxSpecs.isNotEmpty
                                ? BoundingBoxOverlay(
                                    boxes: bboxSpecs,
                                    child: imageWidget,
                                  )
                                : imageWidget,
                            Positioned(
                              right: 8,
                              bottom: 8,
                              child: IgnorePointer(
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  decoration: BoxDecoration(
                                    color: Colors.black.withValues(alpha: 0.6),
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  child: const Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        Icons.zoom_in_rounded,
                                        color: Colors.white,
                                        size: 13,
                                      ),
                                      SizedBox(width: 4),
                                      Text(
                                        'Tap to zoom',
                                        style: TextStyle(
                                          color: Colors.white,
                                          fontSize: 10.5,
                                          fontWeight: FontWeight.w600,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  if (result == null) ...[
                    const Text(
                      'ANALYSIS STATUS',
                      style: TextStyle(
                        color: muted,
                        fontSize: 11,
                        letterSpacing: 1.3,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Row(
                      children: [
                        Icon(
                          Icons.hourglass_empty,
                          color: Colors.orange,
                          size: 20,
                        ),
                        SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            'Awaiting AI analysis',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 17,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Your crop image is ready. Connect the AI diagnosis service to receive an actual result.',
                      style: TextStyle(color: muted, height: 1.45),
                    ),
                  ] else ...[
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        result.isResolved
                            ? StatusPill.resolved()
                            : result.isEscalated
                                ? StatusPill.inReview()
                                : result.isHealthy
                                    ? StatusPill.healthy()
                                    : StatusPill.diagnosed(),
                        ConfidenceBadge(confidence: result.confidence),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Text(
                      result.cvLabel,
                      style: const TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                        color: AppColors.ink,
                      ),
                    ),
                    if (resolvedFarmName != null ||
                        result.detectedCrop != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        [
                          ?resolvedFarmName,
                          ?result.detectedCrop,
                        ].join(' · '),
                        style: const TextStyle(color: muted, fontSize: 13),
                      ),
                    ],
                  ],
                ],
              ),
            ),
            if (result != null && result.isEscalated) ...[
              const SizedBox(height: 14),
              UncertaintyEscalationNotice(
                message: result.treatmentPlan?.uncertaintyNotice ??
                    'Confidence is below the automated threshold. Dosage recommendations are withheld pending agronomist review.',
                reason: result.treatmentPlan?.withheldReason,
              ),
            ] else if (result?.treatmentPlan?.uncertaintyNotice != null) ...[
              const SizedBox(height: 14),
              _infoCard(
                Icons.warning_amber_rounded,
                'Confidence & uncertainty notice',
                'Advisory note',
                result!.treatmentPlan!.uncertaintyNotice!,
              ),
            ],
            const SizedBox(height: 20),
            Text(
              AppStrings.t('diag_overview', lang),
              style: const TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.bold,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 12),
            if (result == null) ...[
              _infoCard(
                Icons.biotech_outlined,
                'Disease identification',
                'Not available yet',
                'The AI model has not analyzed this image.',
              ),
              _infoCard(
                Icons.analytics_outlined,
                'Confidence score',
                'Pending',
                'A score will appear after model analysis.',
              ),
              _infoCard(
                Icons.healing_outlined,
                'Treatment guidance',
                'Pending',
                'Recommendations will be based on the confirmed diagnosis.',
              ),
              _infoCard(
                Icons.shield_outlined,
                'Prevention',
                'Pending',
                'Preventive guidance will be provided after analysis.',
              ),
            ] else ...[
              if (result.treatmentPlan != null) ...[
                TreatmentPlanCard(
                  plan: result.treatmentPlan!,
                  isEscalated: result.isEscalated,
                ),
                const SizedBox(height: 12),
              ],
              if (result.weather != null && result.weather!.hasData) ...[
                WeatherContextCard(
                  weather: result.weather!,
                  temperatureUnit: settings?.temperatureUnit ?? 'C',
                ),
                const SizedBox(height: 12),
              ],
              if (uniqueCitations.isNotEmpty) ...[
                Text(
                  AppStrings.t('diag_references', lang),
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 8),
                ...uniqueCitations.map(
                  (c) {
                    final displayTitle = c.sourceTitle
                        .replaceAll(RegExp(r'\s+[—–-]\s+[^—–-]+,\s*p\.\s*\d+$'), '')
                        .trim();
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: CitationCard(
                        title: displayTitle.isNotEmpty ? displayTitle : c.sourceTitle,
                        url: c.sourceUrl,
                        onTap: () {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                c.sourceUrl.isNotEmpty
                                    ? '${c.sourceTitle}: ${c.sourceUrl}'
                                    : c.sourceTitle,
                              ),
                            ),
                          );
                        },
                      ),
                    );
                  },
                ),
                const SizedBox(height: 4),
              ],
              if (result.expertReview != null) ...[
                _infoCard(
                  Icons.verified_outlined,
                  'Agronomist review (${result.expertReview!.decision})',
                  result.expertReview!.verifiedDiagnosis,
                  '${result.expertReview!.notes}${result.expertReview!.agronomistName != null ? ' — ${result.expertReview!.agronomistName}' : ''}',
                ),
              ],
            ],
            if (hasNotes)
              _infoCard(
                Icons.notes_outlined,
                'Additional observations',
                'Recorded with scan',
                effectiveNotes,
              ),
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(15),
              decoration: BoxDecoration(
                color: AppColors.softGreen,
                borderRadius: BorderRadius.circular(16),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(Icons.info_outline, color: forest, size: 20),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      result == null
                          ? 'This is a preview screen. No disease has been identified, and no treatment recommendation has been generated.'
                          : (result.advisoryDisclaimer ??
                              AppConstants.advisoryDisclaimer),
                      style: const TextStyle(
                        color: forest,
                        fontSize: 12.5,
                        height: 1.45,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            if (result != null &&
                !result.isPendingPreview &&
                chatProvider != null &&
                (auth == null || auth.role.isFarmer)) ...[
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: OutlinedButton.icon(
                  onPressed: () => QaChatDrawer.show(context, scan: result),
                  icon: const Icon(Icons.chat_bubble_outline_rounded, size: 19),
                  label: Text(AppStrings.t('diag_follow_up', lang)),
                ),
              ),
            ],
            const SizedBox(height: 16),
            SizedBox(
              width: double.infinity,
              height: 52,
              child: ElevatedButton.icon(
                onPressed: () => Navigator.pop(context),
                icon: const Icon(Icons.camera_alt_outlined),
                label: Text(AppStrings.t('diag_scan_another', lang)),
                style: ElevatedButton.styleFrom(
                  backgroundColor: forest,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(14),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),
          ],
        ),
      ),
    );
  }

  Widget _imagePlaceholder() {
    return Container(
      height: 205,
      width: double.infinity,
      color: AppColors.softGreen,
      child: const Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.eco_outlined, size: 46, color: forest),
          SizedBox(height: 8),
          Text('Crop image preview', style: TextStyle(color: muted)),
        ],
      ),
    );
  }

  Widget _infoCard(
    IconData icon,
    String title,
    String status,
    String description,
  ) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, color: forest, size: 22),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    fontSize: 14.5,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  status,
                  style: const TextStyle(
                    color: forest,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  description,
                  style: const TextStyle(
                    color: muted,
                    fontSize: 12.5,
                    height: 1.4,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
