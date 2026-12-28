import 'package:flutter/material.dart';
import 'package:flutter_markdown_plus/flutter_markdown_plus.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../scan/data/models/citation_model.dart';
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

class ChatBubble extends StatelessWidget {
  const ChatBubble({super.key, required this.message});

  final ChatMessageModel message;

  @override
  Widget build(BuildContext context) {
    final isUser = message.isUser;
    final uniqueCitations = _dedupeCitations(message.citations);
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
          maxWidth: MediaQuery.sizeOf(context).width * 0.8,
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
                  message.messageText,
                  style: TextStyle(
                    color: fg,
                    fontSize: 13.5,
                    height: 1.4,
                  ),
                )
              else
                MarkdownBody(
                  data: message.messageText,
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
