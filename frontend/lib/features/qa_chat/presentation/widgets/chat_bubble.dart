import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';
import 'package:provider/provider.dart';

import '../../../../core/localization/app_strings.dart';
import '../../../../core/services/localization_service.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../scan/data/models/citation_model.dart';
import '../../../settings/presentation/providers/settings_provider.dart';
import '../../data/models/chat_message_model.dart';

List<CitationModel> _dedupeCitations(List<CitationModel> raw) {
  final seen = <String>{};
  final result = <CitationModel>[];
  for (final c in raw) {
    final shortTitle = c.sourceTitle
        .replaceAll(RegExp(r'\s+[—–-]\s+[^—–-]+,\s*p\.\s*\d+$'), '')
        .trim();
    final key = (shortTitle.isNotEmpty ? shortTitle : c.sourceTitle)
        .toLowerCase();
    if (key.isEmpty || seen.contains(key)) continue;
    seen.add(key);
    result.add(CitationModel(
      sourceTitle: shortTitle.isNotEmpty ? shortTitle : c.sourceTitle,
      sourceUrl: c.sourceUrl,
    ));
  }
  return result;
}

class ChatBubble extends StatefulWidget {
  const ChatBubble({super.key, required this.message});

  final ChatMessageModel message;

  @override
  State<ChatBubble> createState() => _ChatBubbleState();
}

class _ChatBubbleState extends State<ChatBubble> {
  AudioPlayer? _audioPlayer;
  String? _amharicText;
  bool _showAmharic = false;
  bool _translating = false;
  bool _speaking = false;
  bool _loadingAudio = false;
  String? _statusMsg;

  @override
  void dispose() {
    _audioPlayer?.dispose();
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
    if (_amharicText != null) {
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
      final translated = await service.translateText(
        text: widget.message.messageText,
        targetLanguage: 'am',
      );
      if (!mounted) return;
      setState(() {
        _amharicText = translated;
        _showAmharic = true;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _statusMsg = 'Translate error: $e');
    } finally {
      if (mounted) setState(() => _translating = false);
    }
  }

  Future<void> _toggleSpeak(String langCode) async {
    if (_speaking && _audioPlayer != null) {
      await _audioPlayer!.stop();
      if (mounted) setState(() => _speaking = false);
      return;
    }
    if (_showAmharic) {
      setState(() => _statusMsg = AppStrings.t('polly_no_amharic', langCode));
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
      _audioPlayer ??= AudioPlayer()
        ..onPlayerComplete.listen((_) {
          if (mounted) setState(() => _speaking = false);
        });
      final mp3Bytes = await service.synthesizeSpeech(
        text: widget.message.messageText,
        language: 'en',
      );
      await _audioPlayer!.play(BytesSource(mp3Bytes, mimeType: 'audio/mpeg'));
      if (mounted) setState(() => _speaking = true);
    } catch (e) {
      if (!mounted) return;
      setState(() => _statusMsg = 'Polly error: $e');
    } finally {
      if (mounted) setState(() => _loadingAudio = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final message = widget.message;
    final isUser = message.isUser;
    String langCode = 'en';
    try {
      langCode = context.watch<SettingsProvider>().languageCode;
    } catch (_) {}

    final uniqueCitations = _dedupeCitations(message.citations);
    final displayedText =
        (_showAmharic && _amharicText != null) ? _amharicText! : message.messageText;

    final bg = isUser
        ? AppColors.primary
        : (message.isRefusal ? AppColors.warningBg : AppColors.surface);
    final fg = isUser
        ? Colors.white
        : (message.isRefusal ? AppColors.warningFg : AppColors.ink);
    final border = isUser
        ? null
        : Border.all(
            color: message.isRefusal
                ? AppColors.warningFg.withValues(alpha: 0.25)
                : AppColors.border,
          );

    return Align(
      alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.84,
        ),
        child: Container(
          margin: const EdgeInsets.only(bottom: 10),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.only(
              topLeft: const Radius.circular(16),
              topRight: const Radius.circular(16),
              bottomLeft: Radius.circular(isUser ? 16 : 4),
              bottomRight: Radius.circular(isUser ? 4 : 16),
            ),
            border: border,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              if (message.isRefusal && !isUser) ...[
                const Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      Icons.shield_outlined,
                      size: 14,
                      color: AppColors.warningFg,
                    ),
                    SizedBox(width: 5),
                    Text(
                      'Safety guard',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: AppColors.warningFg,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
              ],
              if (isUser)
                Text(
                  displayedText,
                  style: TextStyle(
                    color: fg,
                    fontSize: 13.5,
                    height: 1.4,
                  ),
                )
              else
                MarkdownBody(
                  data: displayedText,
                  selectable: true,
                  styleSheet: MarkdownStyleSheet(
                    p: TextStyle(color: fg, fontSize: 13.5, height: 1.45),
                    h3: TextStyle(
                      color: fg,
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      height: 1.4,
                    ),
                    h2: TextStyle(
                      color: fg,
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      height: 1.4,
                    ),
                    strong: TextStyle(
                      color: fg,
                      fontWeight: FontWeight.w700,
                    ),
                    listBullet: TextStyle(color: fg, fontSize: 13.5),
                    blockSpacing: 6,
                  ),
                ),
              if (!isUser && !message.isRefusal) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 4,
                  children: [
                    InkWell(
                      onTap: _translating ? null : _toggleTranslate,
                      borderRadius: BorderRadius.circular(8),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _translating
                                ? const SizedBox(
                                    width: 12,
                                    height: 12,
                                    child: CircularProgressIndicator(strokeWidth: 1.8),
                                  )
                                : const Icon(Icons.translate_rounded,
                                    size: 13, color: AppColors.primary),
                            const SizedBox(width: 4),
                            Text(
                              _showAmharic
                                  ? AppStrings.t('diag_show_en', langCode)
                                  : 'አማርኛ',
                              style: const TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                                color: AppColors.primary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    InkWell(
                      onTap: _loadingAudio ? null : () => _toggleSpeak(langCode),
                      borderRadius: BorderRadius.circular(8),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            _loadingAudio
                                ? const SizedBox(
                                    width: 12,
                                    height: 12,
                                    child: CircularProgressIndicator(strokeWidth: 1.8),
                                  )
                                : Icon(
                                    _speaking ? Icons.stop_rounded : Icons.volume_up_rounded,
                                    size: 14,
                                    color: AppColors.primary,
                                  ),
                            const SizedBox(width: 4),
                            Text(
                              _speaking
                                  ? AppStrings.t('diag_stop_audio', langCode)
                                  : 'Polly',
                              style: const TextStyle(
                                fontSize: 11,
                                fontWeight: FontWeight.w600,
                                color: AppColors.primary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ],
              if (_statusMsg != null) ...[
                const SizedBox(height: 4),
                Text(
                  _statusMsg!,
                  style: const TextStyle(fontSize: 10.5, color: AppColors.warningFg),
                ),
              ],
              if (uniqueCitations.isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: uniqueCitations.map((c) {
                    return ActionChip(
                      visualDensity: VisualDensity.compact,
                      backgroundColor: AppColors.softGreen,
                      side: BorderSide.none,
                      label: Text(
                        c.sourceTitle,
                        style: const TextStyle(
                          fontSize: 11,
                          color: AppColors.primary,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      onPressed: () {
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
                    );
                  }).toList(),
                ),
              ],
              const SizedBox(height: 4),
              Text(
                DateFormatter.relative(message.createdAt),
                style: TextStyle(
                  fontSize: 10,
                  color: isUser ? Colors.white70 : AppColors.muted,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
