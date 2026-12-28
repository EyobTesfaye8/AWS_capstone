import 'dart:convert';
import 'dart:typed_data';

import 'package:agri_intelligence/features/scan/presentation/screens/camera_upload_screen.dart';
import 'package:agri_intelligence/features/scan/presentation/screens/diagnosis_result_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker/image_picker.dart';

final Uint8List _testPngBytes = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
);

class _FakeImagePicker extends ImagePicker {
  _FakeImagePicker({this.result, this.error});

  final XFile? result;
  final Object? error;
  ImageSource? lastSource;

  @override
  Future<XFile?> pickImage({
    required ImageSource source,
    double? maxWidth,
    double? maxHeight,
    int? imageQuality,
    CameraDevice preferredCameraDevice = CameraDevice.rear,
    bool requestFullMetadata = true,
  }) async {
    lastSource = source;
    if (error != null) {
      throw error!;
    }
    return result;
  }
}

Widget _wrap(Widget child) {
  return MaterialApp(home: child);
}

void main() {
  testWidgets('initial state disables continue until an image is selected', (
    tester,
  ) async {
    await tester.pumpWidget(_wrap(CameraUploadScreen(picker: _FakeImagePicker())));

    expect(find.text('Upload a crop photo'), findsOneWidget);
    expect(find.text('Gallery'), findsOneWidget);
    expect(find.text('Camera'), findsOneWidget);

    final continueButton = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Continue to diagnosis'),
    );
    expect(continueButton.onPressed, isNull);
  });

  testWidgets('gallery selection previews image and enables continue', (
    tester,
  ) async {
    final fakePicker = _FakeImagePicker(
      result: XFile.fromData(
        _testPngBytes,
        name: 'leaf.png',
        path: '/tmp/leaf.png',
      ),
    );

    await tester.pumpWidget(_wrap(CameraUploadScreen(picker: fakePicker)));

    await tester.tap(find.text('Gallery'));
    await tester.pumpAndSettle();

    expect(fakePicker.lastSource, ImageSource.gallery);
    expect(find.textContaining('Image selected'), findsOneWidget);

    final image = tester.widget<Image>(find.byType(Image));
    expect(image.image, isA<MemoryImage>());

    final continueButton = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Continue to diagnosis'),
    );
    expect(continueButton.onPressed, isNotNull);
  });

  testWidgets('camera selection can be cleared to disable continue again', (
    tester,
  ) async {
    final fakePicker = _FakeImagePicker(
      result: XFile.fromData(
        _testPngBytes,
        name: 'camera_leaf.png',
        path: '/tmp/camera_leaf.png',
      ),
    );

    await tester.pumpWidget(_wrap(CameraUploadScreen(picker: fakePicker)));

    await tester.tap(find.text('Camera'));
    await tester.pumpAndSettle();

    expect(fakePicker.lastSource, ImageSource.camera);
    expect(find.textContaining('Image selected'), findsOneWidget);

    await tester.tap(find.byIcon(Icons.close));
    await tester.pumpAndSettle();

    expect(find.textContaining('Image selected'), findsNothing);
    expect(find.text('Choose a photo'), findsOneWidget);

    final continueButton = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Continue to diagnosis'),
    );
    expect(continueButton.onPressed, isNull);
  });

  testWidgets('picker error shows snackbar and keeps continue disabled', (
    tester,
  ) async {
    final fakePicker = _FakeImagePicker(error: Exception('permission denied'));

    await tester.pumpWidget(_wrap(CameraUploadScreen(picker: fakePicker)));

    await tester.tap(find.text('Camera'));
    await tester.pumpAndSettle();

    expect(find.textContaining('Could not select image:'), findsOneWidget);
    final continueButton = tester.widget<FilledButton>(
      find.widgetWithText(FilledButton, 'Continue to diagnosis'),
    );
    expect(continueButton.onPressed, isNull);
  });

  testWidgets('passes image and trimmed observation notes to results screen', (
    tester,
  ) async {
    final fakePicker = _FakeImagePicker(
      result: XFile.fromData(
        _testPngBytes,
        name: 'maize.png',
        path: '/tmp/maize.png',
      ),
    );

    await tester.pumpWidget(_wrap(CameraUploadScreen(picker: fakePicker)));

    await tester.tap(find.text('Gallery'));
    await tester.pumpAndSettle();

    await tester.enterText(
      find.byType(TextField),
      '  Yellow spots on lower leaves  ',
    );
    await tester.ensureVisible(find.text('Continue to diagnosis'));
    await tester.tap(find.text('Continue to diagnosis'));
    await tester.pumpAndSettle();

    expect(find.byType(DiagnosisResultScreen), findsOneWidget);
    expect(find.text('Awaiting AI analysis'), findsOneWidget);
    expect(find.text('Additional observations'), findsOneWidget);
    expect(find.text('Yellow spots on lower leaves'), findsOneWidget);

    final resultImage = tester.widget<Image>(find.byType(Image));
    expect(resultImage.image, isA<MemoryImage>());
  });

  testWidgets('omits notes card when observations are whitespace only', (
    tester,
  ) async {
    final fakePicker = _FakeImagePicker(
      result: XFile.fromData(
        _testPngBytes,
        name: 'maize.png',
        path: '/tmp/maize.png',
      ),
    );

    await tester.pumpWidget(_wrap(CameraUploadScreen(picker: fakePicker)));

    await tester.tap(find.text('Gallery'));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField), '   ');
    await tester.ensureVisible(find.text('Continue to diagnosis'));
    await tester.tap(find.text('Continue to diagnosis'));
    await tester.pumpAndSettle();

    expect(find.byType(DiagnosisResultScreen), findsOneWidget);
    expect(find.text('Additional observations'), findsNothing);
  });
}
