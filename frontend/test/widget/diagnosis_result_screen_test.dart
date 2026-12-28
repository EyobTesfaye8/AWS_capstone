import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:agri_intelligence/features/scan/data/models/scan_result_model.dart';
import 'package:agri_intelligence/features/scan/data/models/treatment_plan_model.dart';
import 'package:agri_intelligence/features/scan/presentation/screens/diagnosis_result_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

final Uint8List _testPngBytes = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

Widget _wrap(Widget child) {
  return MaterialApp(home: child);
}

void main() {
  testWidgets('shows placeholder and hides notes when none provided', (
    tester,
  ) async {
    await tester.pumpWidget(_wrap(const DiagnosisResultScreen()));

    expect(find.text('Diagnosis Results'), findsOneWidget);
    expect(find.text('Crop image preview'), findsOneWidget);
    expect(find.text('Awaiting AI analysis'), findsOneWidget);
    expect(find.text('Additional observations'), findsNothing);
  });

  testWidgets('renders local file path with FileImage instead of NetworkImage', (
    tester,
  ) async {
    final tempDir = Directory.systemTemp.createTempSync('agri_diag_test_');
    final imageFile = File('${tempDir.path}/sample_leaf.png')
      ..writeAsBytesSync(_testPngBytes);

    addTearDown(() {
      if (tempDir.existsSync()) {
        tempDir.deleteSync(recursive: true);
      }
    });

    await tester.pumpWidget(
      _wrap(DiagnosisResultScreen(imagePath: imageFile.path)),
    );

    final image = tester.widget<Image>(find.byType(Image));
    expect(image.image, isA<FileImage>());
    expect((image.image as FileImage).file.path, imageFile.path);
  });

  testWidgets('renders MemoryImage when imageBytes are provided', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(
        DiagnosisResultScreen(
          imagePath: '/tmp/sample_leaf.png',
          imageBytes: _testPngBytes,
        ),
      ),
    );

    final image = tester.widget<Image>(find.byType(Image));
    expect(image.image, isA<MemoryImage>());
  });

  testWidgets('renders trimmed observation notes and hides blank notes', (
    tester,
  ) async {
    await tester.pumpWidget(
      _wrap(
        const DiagnosisResultScreen(
          notes: '  Brown edges spotted after rain  ',
        ),
      ),
    );

    expect(find.text('Additional observations'), findsOneWidget);
    expect(find.text('Recorded with scan'), findsOneWidget);
    expect(find.text('Brown edges spotted after rain'), findsOneWidget);

    await tester.pumpWidget(_wrap(const DiagnosisResultScreen(notes: '   ')));
    expect(find.text('Additional observations'), findsNothing);
  });

  testWidgets('displays demo badge and escalation notice for escalated scans', (
    tester,
  ) async {
    final scan = ScanResultModel(
      id: 'demo-1',
      farmId: 'f-1',
      farmName: 'Green Valley Farm',
      cvLabel: 'Uncertain symptoms',
      cvCategory: 'unknown',
      confidence: 0.62,
      needsExpertEscalation: true,
      status: 'escalated',
      treatmentPlan: const TreatmentPlanModel(
        diagnosisSummary: 'Low confidence demo result.',
        uncertaintyNotice: 'Dosage withheld pending expert review.',
      ),
      createdAt: DateTime(2026, 12, 27),
      isDemo: true,
    );

    await tester.pumpWidget(_wrap(DiagnosisResultScreen(scanResult: scan)));

    expect(
      find.textContaining('Simulated demo diagnosis'),
      findsOneWidget,
    );
    expect(find.text('Escalated for agronomist review'), findsOneWidget);
    expect(find.text('62% confidence'), findsOneWidget);
  });

  testWidgets('scan another crop button pops back to previous screen', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => Scaffold(
            body: TextButton(
              onPressed: () {
                Navigator.push(
                  context,
                  MaterialPageRoute(
                    builder: (_) => const DiagnosisResultScreen(),
                  ),
                );
              },
              child: const Text('Open results'),
            ),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Open results'));
    await tester.pumpAndSettle();

    expect(find.text('Diagnosis Results'), findsOneWidget);

    await tester.ensureVisible(find.text('Scan another crop'));
    await tester.tap(find.text('Scan another crop'));
    await tester.pumpAndSettle();

    expect(find.text('Open results'), findsOneWidget);
    expect(find.text('Diagnosis Results'), findsNothing);
  });
}
