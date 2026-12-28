import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:provider/provider.dart';

import '../../../../core/localization/app_strings.dart';
import '../../../../core/services/localization_service.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../settings/presentation/providers/settings_provider.dart';
import '../../data/models/treatment_plan_model.dart';

class TreatmentPlanCard extends StatefulWidget {
  const TreatmentPlanCard({
    super.key,
    required this.plan,
    this.isEscalated = false,
  });

  final TreatmentPlanModel plan;
  final bool isEscalated;

  @override
  State<TreatmentPlanCard> createState() => _TreatmentPlanCardState();
}

class _TreatmentPlanCardState extends State<TreatmentPlanCard> {
  final AudioPlayer _audioPlayer = AudioPlayer();
  String? _amharicSummary;
  bool _showAmharic = false;
  bool _translating = false;
  bool _speaking = false;
  bool _loadingAudio = false;
  String? _statusMsg;

  @override
  void initState() {
    super.initState();
    _audioPlayer.onPlayerComplete.listen((_) {
      if (mounted) setState(() => _speaking = false);
    });
  }

  @override
  void dispose() {
    _audioPlayer.dispose();
    super.dispose();
  }

  Future<void> _toggleTranslate() async {
    if (_showAmharic) {
      setState(() {
        _showAmharic = false;
        _statusMsg = null;
      });
      return;
    }
    if (_amharicSummary != null) {
      setState(() {
        _showAmharic = true;
        _statusMsg = null;
      });
      return;
    }

    LocalizationService? service;
    try {
      service = context.read<LocalizationService>();
    } catch (_) {
      service = null;
    }
    if (service == null) return;

    setState(() {
      _translating = true;
      _statusMsg = null;
    });
    try {
      final combined = [
        widget.plan.diagnosisSummary,
        if (widget.plan.treatmentSteps.isNotEmpty)
          '\nRecommended actions:\n${widget.plan.treatmentSteps.map((s) => '- $s').join('\n')}',
      ].join('\n').trim();
      final translated = await service.translateText(
        text: combined,
        targetLanguage: 'am',
      );
      if (!mounted) return;
      setState(() {
        _amharicSummary = translated;
        _showAmharic = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _statusMsg = 'Amazon Translate unavailable: $e');
    } finally {
      if (mounted) setState(() => _translating = false);
    }
  }

  Future<void> _toggleSpeak(String langCode) async {
    if (_speaking) {
      await _audioPlayer.stop();
      if (mounted) setState(() => _speaking = false);
      return;
    }

    if (_showAmharic) {
      setState(() {
        _statusMsg = AppStrings.t('polly_no_amharic', langCode);
      });
      return;
    }

    LocalizationService? service;
    try {
      service = context.read<LocalizationService>();
    } catch (_) {
      service = null;
    }
    if (service == null) return;

    setState(() {
      _loadingAudio = true;
      _statusMsg = null;
    });
    try {
      final speechText = [
        widget.plan.diagnosisSummary,
        ...widget.plan.treatmentSteps,
      ].join('. ');
      final mp3Bytes = await service.synthesizeSpeech(
        text: speechText,
        language: 'en',
      );
      await _audioPlayer.play(BytesSource(mp3Bytes, mimeType: 'audio/mpeg'));
      if (mounted) setState(() => _speaking = true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _statusMsg = 'Amazon Polly unavailable: $e');
    } finally {
      if (mounted) setState(() => _loadingAudio = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final plan = widget.plan;
    String langCode = 'en';
    try {
      langCode = context.watch<SettingsProvider>().languageCode;
    } catch (_) {}

    final displayedSummary =
        (_showAmharic && _amharicSummary != null) ? _amharicSummary! : plan.diagnosisSummary;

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
          Row(
            children: [
              const Icon(Icons.healing_outlined, color: AppColors.primary, size: 20),
              const SizedBox(width: 8),
              const Expanded(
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
            Wrap(
              spacing: 8,
              runSpacing: 6,
              children: [
                ActionChip(
                  avatar: _translating
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Icon(Icons.translate_rounded, size: 15, color: AppColors.primary),
                  label: Text(
                    _showAmharic
                        ? AppStrings.t('diag_show_en', langCode)
                        : AppStrings.t('diag_translate_am', langCode),
                    style: const TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primary,
                    ),
                  ),
                  backgroundColor: AppColors.softGreen,
                  side: BorderSide.none,
                  onPressed: _translating ? null : _toggleTranslate,
                ),
                ActionChip(
                  avatar: _loadingAudio
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Icon(
                          _speaking ? Icons.stop_rounded : Icons.volume_up_rounded,
                          size: 16,
                          color: AppColors.primary,
                        ),
                  label: Text(
                    _speaking
                        ? AppStrings.t('diag_stop_audio', langCode)
                        : AppStrings.t('diag_listen', langCode),
                    style: const TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                      color: AppColors.primary,
                    ),
                  ),
                  backgroundColor: AppColors.softGreen,
                  side: BorderSide.none,
                  onPressed: _loadingAudio ? null : () => _toggleSpeak(langCode),
                ),
              ],
            ),
            if (_statusMsg != null) ...[
              const SizedBox(height: 6),
              Text(
                _statusMsg!,
                style: const TextStyle(fontSize: 11.5, color: AppColors.warningFg),
              ),
            ],
            const SizedBox(height: 10),
            MarkdownBody(
              data: displayedSummary,
              selectable: true,
              styleSheet: MarkdownStyleSheet(
                p: const TextStyle(
                  fontSize: 13,
                  height: 1.48,
                  color: AppColors.ink,
                ),
                h3: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                  height: 1.4,
                ),
                h2: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: AppColors.ink,
                  height: 1.4,
                ),
                strong: const TextStyle(
                  fontWeight: FontWeight.w700,
                  color: AppColors.ink,
                ),
                listBullet: const TextStyle(
                  fontSize: 13,
                  color: AppColors.primary,
                ),
                blockSpacing: 6,
              ),
            ),
          ],
          if (!_showAmharic && plan.treatmentSteps.isNotEmpty) ...[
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
          ] else if (plan.withheldReason != null || widget.isEscalated) ...[
            const SizedBox(height: 12),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.warningBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Icon(
                    Icons.shield_outlined,
                    size: 18,
                    color: AppColors.warningFg,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      plan.withheldReason ??
                          'Specific dosage & chemical timing are withheld until an agronomist confirms the diagnosis.',
                      style: const TextStyle(
                        fontSize: 12,
                        height: 1.4,
                        color: AppColors.warningFg,
                      ),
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
