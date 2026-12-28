import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../providers/chat_provider.dart';
import '../widgets/chat_bubble.dart';

class QaChatDrawer extends StatefulWidget {
  const QaChatDrawer({super.key, required this.scan});

  final ScanResultModel scan;

  static Future<void> show(
    BuildContext context, {
    required ScanResultModel scan,
  }) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: AppColors.background,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (_) => FractionallySizedBox(
        heightFactor: 0.85,
        child: QaChatDrawer(scan: scan),
      ),
    );
  }

  @override
  State<QaChatDrawer> createState() => _QaChatDrawerState();
}

class _QaChatDrawerState extends State<QaChatDrawer> {
  final _inputController = TextEditingController();
  final _scrollController = ScrollController();

  static T? _maybeWatch<T>(BuildContext context) {
    try {
      return context.watch<T>();
    } on ProviderNotFoundException {
      return null;
    }
  }

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<ChatProvider>().loadMessages(widget.scan.id);
    });
  }

  @override
  void dispose() {
    _inputController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final text = _inputController.text.trim();
    if (text.isEmpty) return;

    final chat = context.read<ChatProvider>();
    _inputController.clear();
    final ok = await chat.sendMessage(
      scanId: widget.scan.id,
      message: text,
      demoScanContext: widget.scan,
    );
    if (!ok && mounted) {
      _inputController.text = text;
    }
    if (ok && mounted && _scrollController.hasClients) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scrollController.hasClients) {
          _scrollController.animateTo(
            _scrollController.position.maxScrollExtent,
            duration: const Duration(milliseconds: 220),
            curve: Curves.easeOut,
          );
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = _maybeWatch<AuthProvider>(context);
    final chat = context.watch<ChatProvider>();
    final isDemo = auth?.isDemoMode ?? chat.repository.config.demoMode;
    final messages = chat.messagesForScan(widget.scan.id);
    final disclaimer = chat.advisoryDisclaimerForScan(widget.scan.id) ??
        widget.scan.advisoryDisclaimer ??
        AppConstants.advisoryDisclaimer;

    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 14, 12, 10),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Follow-up Questions',
                        style: TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        'Scan: ${widget.scan.cvLabel}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 12.5,
                          color: AppColors.muted,
                        ),
                      ),
                    ],
                  ),
                ),
                IconButton(
                  tooltip: 'Close',
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(Icons.close_rounded),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: ListView(
              controller: _scrollController,
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
              children: [
                if (isDemo) ...[
                  const DemoModeBanner(
                    text: 'Simulated follow-up replies · Not live RAG AI',
                  ),
                  const SizedBox(height: 10),
                ],
                Container(
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: AppColors.softGreen,
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Text(
                    disclaimer,
                    style: const TextStyle(
                      fontSize: 11.5,
                      color: AppColors.primary,
                      height: 1.35,
                    ),
                  ),
                ),
                const SizedBox(height: 14),
                if (chat.error != null) ...[
                  ErrorBanner(
                    message: chat.error!,
                    onRetry: () => chat.loadMessages(widget.scan.id, force: true),
                  ),
                  const SizedBox(height: 12),
                ],
                if (chat.isLoading && messages.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 32),
                    child: Center(
                      child: CircularProgressIndicator(color: AppColors.primary),
                    ),
                  )
                else if (messages.isEmpty)
                  Container(
                    padding: const EdgeInsets.all(18),
                    decoration: BoxDecoration(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: const Text(
                      'Ask a follow-up question about crop symptoms, prevention steps, or timing for this scan.',
                      style: TextStyle(
                        fontSize: 13,
                        color: AppColors.muted,
                        height: 1.45,
                      ),
                    ),
                  )
                else
                  ...messages.map((m) => ChatBubble(message: m)),
                if (chat.isSending)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 8),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: Text(
                        'Preparing grounded response...',
                        style: TextStyle(fontSize: 12, color: AppColors.muted),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          Container(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 14),
            decoration: const BoxDecoration(
              color: AppColors.surface,
              border: Border(top: BorderSide(color: AppColors.border)),
            ),
            child: Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _inputController,
                    maxLength: 2000,
                    maxLines: 3,
                    minLines: 1,
                    textInputAction: TextInputAction.send,
                    onSubmitted: (_) => _send(),
                    decoration: const InputDecoration(
                      hintText: 'Ask a question about this scan...',
                      counterText: '',
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                FilledButton(
                  onPressed: chat.isSending ? null : _send,
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(52, 48),
                    padding: const EdgeInsets.symmetric(horizontal: 14),
                  ),
                  child: chat.isSending
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(Icons.send_rounded, size: 20),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
