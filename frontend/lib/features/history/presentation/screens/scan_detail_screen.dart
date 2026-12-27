import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../../scan/presentation/screens/diagnosis_result_screen.dart';
import '../providers/history_provider.dart';

class ScanDetailScreen extends StatefulWidget {
  const ScanDetailScreen({
    super.key,
    required this.scanId,
    this.initialScan,
  });

  final String scanId;
  final ScanResultModel? initialScan;

  @override
  State<ScanDetailScreen> createState() => _ScanDetailScreenState();
}

class _ScanDetailScreenState extends State<ScanDetailScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthProvider>();
      final history = context.read<HistoryProvider>();
      final cached = history.scanById(widget.scanId) ?? widget.initialScan;
      if (cached == null || !auth.isDemoMode) {
        history.loadScanDetail(widget.scanId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final historyProvider = context.watch<HistoryProvider>();
    final scan = historyProvider.scanById(widget.scanId) ?? widget.initialScan;

    if (scan == null) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: const AppTopBar(title: 'Scan Detail', showBackButton: true),
        body: historyProvider.isLoading
            ? const LoadingIndicator(message: 'Loading scan details...')
            : Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      if (historyProvider.error != null) ...[
                        ErrorBanner(
                          message: historyProvider.error!,
                          onRetry: () =>
                              historyProvider.loadScanDetail(widget.scanId),
                        ),
                        const SizedBox(height: 16),
                      ] else
                        const Text(
                          'Scan record not found.',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: () => context.go('/history'),
                        child: const Text('Back to Scan History'),
                      ),
                    ],
                  ),
                ),
              ),
      );
    }

    return DiagnosisResultScreen(
      imagePath: scan.preferredImagePath,
      imageBytes: scan.imageBytes,
      notes: scan.farmerNotes,
      scanResult: scan,
    );
  }
}
