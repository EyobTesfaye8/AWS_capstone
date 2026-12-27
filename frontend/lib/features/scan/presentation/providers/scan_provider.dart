import 'package:flutter/foundation.dart';
import 'package:image_picker/image_picker.dart';

import '../../data/models/scan_result_model.dart';
import '../../data/repositories/scan_repository.dart';

class ScanProvider extends ChangeNotifier {
  ScanProvider({required this.repository});

  final ScanRepository repository;

  XFile? _selectedImage;
  Uint8List? _selectedImageBytes;
  String _notes = '';
  DemoScanScenario _demoScenario = DemoScanScenario.highConfidence;
  bool _isSubmitting = false;
  String? _error;
  ScanResultModel? _lastResult;

  XFile? get selectedImage => _selectedImage;
  Uint8List? get selectedImageBytes => _selectedImageBytes;
  String get notes => _notes;
  DemoScanScenario get demoScenario => _demoScenario;
  bool get isSubmitting => _isSubmitting;
  String? get error => _error;
  ScanResultModel? get lastResult => _lastResult;
  bool get hasImage => _selectedImage != null;

  void setSelectedImage(XFile? file, Uint8List? bytes) {
    _selectedImage = file;
    _selectedImageBytes = bytes;
    _error = null;
    notifyListeners();
  }

  void setNotes(String value) {
    _notes = value;
  }

  void setDemoScenario(DemoScanScenario scenario) {
    _demoScenario = scenario;
    notifyListeners();
  }

  void clearSelection() {
    _selectedImage = null;
    _selectedImageBytes = null;
    _error = null;
    notifyListeners();
  }

  Future<ScanResultModel?> submitScan({
    required String farmId,
    required String farmName,
    required String cropType,
    String? notesOverride,
  }) async {
    final image = _selectedImage;
    if (image == null) return null;

    _isSubmitting = true;
    _error = null;
    notifyListeners();
    try {
      final result = await repository.submitScan(
        farmId: farmId,
        farmName: farmName,
        cropType: cropType,
        imagePath: image.path,
        imageBytes: _selectedImageBytes,
        notes: notesOverride ?? _notes,
        scenario: _demoScenario,
      );
      _lastResult = result;
      return result;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isSubmitting = false;
      notifyListeners();
    }
  }

  ScanResultModel runSampleDemoScan({
    required String farmId,
    required String farmName,
    required String cropType,
    String? notesOverride,
  }) {
    final result = repository.buildDemoScan(
      farmId: farmId,
      farmName: farmName,
      cropType: cropType,
      notes: notesOverride ?? _notes,
      scenario: _demoScenario,
    );
    _lastResult = result;
    notifyListeners();
    return result;
  }
}
