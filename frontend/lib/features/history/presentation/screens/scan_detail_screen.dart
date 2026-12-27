import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../../scan/presentation/screens/diagnosis_result_screen.dart';
import '../providers/history_provider.dart';

class ScanDetailScreen extends StatelessWidget {
  const ScanDetailScreen({
    super.key,
    required this.scanId,
    this.initialScan,
  });

  final String scanId;
  final ScanResultModel? initialScan;

  @override
  Widget build(BuildContext context) {
    final historyProvider = context.watch<HistoryProvider>();
    final scan = historyProvider.scanById(scanId) ?? initialScan;

    if (scan == null) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: const AppTopBar(title: 'Scan Detail', showBackButton: true),
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'Scan record not found.',
                style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () => context.go('/history'),
                child: const Text('Back to Scan History'),
              ),
            ],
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
