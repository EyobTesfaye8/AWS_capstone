import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/image_quality_helper.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../../farms/presentation/providers/farm_provider.dart';
import '../../../farms/presentation/widgets/farm_selector_card.dart';
import '../../../history/presentation/providers/history_provider.dart';
import '../../../notifications/data/models/notification_model.dart';
import '../../../notifications/presentation/providers/notifications_provider.dart';
import '../../data/repositories/scan_repository.dart';
import '../providers/scan_provider.dart';
import '../widgets/crop_image_preview.dart';
import '../widgets/image_quality_feedback.dart';
import 'diagnosis_result_screen.dart';

/// Preserves the working camera/gallery scanner from `C:\Users\hp\agri_intelligence`
/// while aligning visually with the Agri Intelligence Figma `New Scan` screen.
class CameraUploadScreen extends StatefulWidget {
  const CameraUploadScreen({super.key, this.picker});

  final ImagePicker? picker;

  @override
  State<CameraUploadScreen> createState() => _CameraUploadScreenState();
}

class _CameraUploadScreenState extends State<CameraUploadScreen> {
  late final ImagePicker _picker = widget.picker ?? ImagePicker();
  final TextEditingController _notesController = TextEditingController();

  XFile? _selectedImage;
  Uint8List? _selectedImageBytes;
  String? _validationError;
  bool _isPicking = false;

  static const Color green = AppColors.primary;
  static const Color muted = AppColors.muted;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final auth = _maybeRead<AuthProvider>(context);
      final farmProvider = _maybeRead<FarmProvider>(context);
      if (farmProvider != null &&
          !farmProvider.hasLoaded &&
          (auth == null || auth.isDemoMode || auth.role.isFarmer)) {
        farmProvider.loadFarms();
      }
    });
  }

  T? _maybeRead<T>(BuildContext context) {
    try {
      return Provider.of<T>(context, listen: false);
    } on ProviderNotFoundException {
      return null;
    }
  }

  T? _maybeWatch<T>(BuildContext context) {
    try {
      return Provider.of<T>(context);
    } on ProviderNotFoundException {
      return null;
    }
  }

  Future<void> _pickImage(ImageSource source) async {
    if (_isPicking) return;
    setState(() => _isPicking = true);

    try {
      final image = await _picker.pickImage(
        source: source,
        imageQuality: 85,
        maxWidth: 1800,
      );

      if (!mounted) return;

      if (image != null) {
        final bytes = await image.readAsBytes();
        if (!mounted) return;

        final validationMessage = ImageQualityHelper.validateBytes(
          bytes.length,
          fileName: image.name,
        );

        setState(() {
          _selectedImage = image;
          _selectedImageBytes = bytes;
          _validationError = validationMessage;
        });

        _maybeRead<ScanProvider>(context)?.setSelectedImage(image, bytes);
      }
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text('Could not select image: $error')));
    } finally {
      if (mounted) {
        setState(() => _isPicking = false);
      }
    }
  }

  void _clearImage() {
    setState(() {
      _selectedImage = null;
      _selectedImageBytes = null;
      _validationError = null;
    });
    _maybeRead<ScanProvider>(context)?.clearSelection();
  }

  Future<void> _continue() async {
    final image = _selectedImage;
    if (image == null || _validationError != null) return;

    final notes = _notesController.text.trim();
    final trimmedNotes = notes.isEmpty ? null : notes;

    final auth = _maybeRead<AuthProvider>(context);
    final scanProvider = _maybeRead<ScanProvider>(context);
    final farmProvider = _maybeRead<FarmProvider>(context);
    final historyProvider = _maybeRead<HistoryProvider>(context);
    final notifications = _maybeRead<NotificationsProvider>(context);

    final selectedFarm = farmProvider?.selectedFarm;

    // Standalone widget usage (e.g., direct unit/widget tests without providers)
    if (auth == null || scanProvider == null) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => DiagnosisResultScreen(
            imagePath: image.path,
            imageBytes: _selectedImageBytes,
            notes: trimmedNotes,
          ),
        ),
      );
      return;
    }

    // Live API mode requires a farm ID; if none exists yet, open honest preview mode.
    if (!auth.isDemoMode && selectedFarm == null) {
      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => DiagnosisResultScreen(
            imagePath: image.path,
            imageBytes: _selectedImageBytes,
            notes: trimmedNotes,
          ),
        ),
      );
      return;
    }

    scanProvider.setSelectedImage(image, _selectedImageBytes);
    scanProvider.setNotes(notes);

    final result = await scanProvider.submitScan(
      farmId: selectedFarm?.id ?? 'unassigned',
      farmName: selectedFarm?.farmName ?? 'Selected field',
      cropType: selectedFarm?.cropType ?? 'crop',
      notesOverride: trimmedNotes,
    );

    if (!mounted) return;

    if (result != null) {
      historyProvider?.prependScan(result);
      notifications?.addLocalNotification(
        title: result.isDemo
            ? 'Demo scan saved: ${result.cvLabel}'
            : 'Scan completed: ${result.cvLabel}',
        message: result.isDemo
            ? 'Simulated diagnosis saved for ${result.farmName ?? 'your farm'} in this session.'
            : 'Confidence ${(result.confidence * 100).round()}%. Open History to review details.',
        kind: result.isEscalated
            ? NotificationKind.review
            : NotificationKind.scan,
        isDemo: result.isDemo,
      );

      Navigator.push(
        context,
        MaterialPageRoute(
          builder: (context) => DiagnosisResultScreen(
            imagePath: image.path,
            imageBytes: _selectedImageBytes,
            notes: trimmedNotes,
            scanResult: result,
          ),
        ),
      );
    }
  }

  void _runSampleCase() {
    final scanProvider = _maybeRead<ScanProvider>(context);
    final farmProvider = _maybeRead<FarmProvider>(context);
    final historyProvider = _maybeRead<HistoryProvider>(context);
    if (scanProvider == null) return;

    final farm = farmProvider?.selectedFarm;
    final notes = _notesController.text.trim();
    final sample = scanProvider.runSampleDemoScan(
      farmId: farm?.id ?? 'demo-farm-1',
      farmName: farm?.farmName ?? 'Green Valley Farm',
      cropType: farm?.cropType ?? 'tomato',
      notesOverride: notes.isEmpty ? null : notes,
    );
    historyProvider?.prependScan(sample);

    Navigator.push(
      context,
      MaterialPageRoute(
        builder: (context) => DiagnosisResultScreen(
          notes: notes.isEmpty ? null : notes,
          scanResult: sample,
        ),
      ),
    );
  }

  @override
  void dispose() {
    _notesController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = _maybeWatch<AuthProvider>(context);
    final farmProvider = _maybeWatch<FarmProvider>(context);
    final scanProvider = _maybeWatch<ScanProvider>(context);
    final isDemo = auth?.isDemoMode ?? false;
    final isStandalone = auth == null || scanProvider == null;
    final canFarmerUpload = isStandalone || isDemo || auth.role.isFarmer;
    final selectedFarm = farmProvider?.selectedFarm;
    final isSubmitting = scanProvider?.isSubmitting ?? false;
    final canSubmit = _selectedImage != null &&
        _validationError == null &&
        !_isPicking &&
        !isSubmitting &&
        canFarmerUpload &&
        (isStandalone || isDemo || selectedFarm != null);

    final content = SingleChildScrollView(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 28),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'New Scan',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 5),
          Text(
            isDemo
                ? 'Check a crop photo and explore a simulated diagnosis.'
                : 'Choose a clear image of the affected plant or crop.',
            style: const TextStyle(color: muted, fontSize: 13.5, height: 1.4),
          ),
          if (farmProvider != null) ...[
            const SizedBox(height: 14),
            FarmSelectorCard(
              farms: farmProvider.farms,
              selectedFarmId: farmProvider.selectedFarmId,
              onChanged: farmProvider.selectFarm,
            ),
          ],
          const SizedBox(height: 18),
          if (!canFarmerUpload) ...[
            const SizedBox(height: 12),
            const ErrorBanner(
              message:
                  'Live crop scan uploads require a Farmer account with a registered farm.',
            ),
          ],
          if (scanProvider?.error != null) ...[
            ErrorBanner(message: scanProvider!.error!),
            const SizedBox(height: 14),
          ],

          // Main card matching Figma New Scan screenshot
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(22),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Upload a crop photo',
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  selectedFarm != null
                      ? '${selectedFarm.farmName} · ${selectedFarm.displayCrop}. Frame a single leaf in natural light.'
                      : 'Frame a single leaf in clear natural light.',
                  style: const TextStyle(
                    color: muted,
                    fontSize: 12.5,
                    height: 1.4,
                  ),
                ),
                const SizedBox(height: 16),

                // Image preview / soft sage upload box
                Container(
                  width: double.infinity,
                  height: 220,
                  decoration: BoxDecoration(
                    color: const Color(0xFFF3F6F1),
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(color: AppColors.borderStrong),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: _selectedImage != null
                      ? Stack(
                          fit: StackFit.expand,
                          children: [
                            CropImagePreview(
                              imagePath: _selectedImage!.path,
                              imageBytes: _selectedImageBytes,
                              fit: BoxFit.cover,
                              fallbackBuilder: (_) => _previewFallback(),
                            ),
                            Positioned(
                              top: 10,
                              right: 10,
                              child: IconButton.filled(
                                onPressed: _clearImage,
                                icon: const Icon(Icons.close),
                                tooltip: 'Clear selected image',
                                style: IconButton.styleFrom(
                                  backgroundColor: Colors.white,
                                  foregroundColor: green,
                                ),
                              ),
                            ),
                            Positioned(
                              bottom: 10,
                              left: 10,
                              right: 10,
                              child: Align(
                                alignment: Alignment.centerLeft,
                                child: Container(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 11,
                                    vertical: 6,
                                  ),
                                  decoration: BoxDecoration(
                                    color: Colors.white,
                                    borderRadius: BorderRadius.circular(10),
                                  ),
                                  child: Text(
                                    _selectedImageBytes != null
                                        ? 'Image selected · ${ImageQualityHelper.formatFileSize(_selectedImageBytes!.length)}'
                                        : 'Image selected',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      color: green,
                                      fontWeight: FontWeight.w700,
                                      fontSize: 11.5,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ],
                        )
                      : Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Container(
                              padding: const EdgeInsets.all(14),
                              decoration: BoxDecoration(
                                color: AppColors.softGreen,
                                borderRadius: BorderRadius.circular(14),
                              ),
                              child: const Icon(
                                Icons.upload_outlined,
                                color: green,
                                size: 28,
                              ),
                            ),
                            const SizedBox(height: 12),
                            OutlinedButton(
                              onPressed: _isPicking
                                  ? null
                                  : () => _pickImage(ImageSource.gallery),
                              child: const Text('Choose a photo'),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'JPEG or PNG · up to 10 MB',
                              style: TextStyle(color: muted, fontSize: 11.5),
                            ),
                          ],
                        ),
                ),

                if (_validationError != null) ...[
                  const SizedBox(height: 12),
                  ImageQualityFeedback(
                    message: _validationError!,
                    isError: true,
                  ),
                ],

                const SizedBox(height: 14),

                // Preserved Gallery and Camera buttons
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: _isPicking
                            ? null
                            : () => _pickImage(ImageSource.gallery),
                        icon: const Icon(Icons.photo_library_outlined, size: 18),
                        label: const Text('Gallery'),
                        style: OutlinedButton.styleFrom(
                          foregroundColor: green,
                          side: const BorderSide(color: green),
                          padding: const EdgeInsets.symmetric(vertical: 13),
                        ),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: FilledButton.icon(
                        onPressed: _isPicking
                            ? null
                            : () => _pickImage(ImageSource.camera),
                        icon: const Icon(Icons.camera_alt_outlined, size: 18),
                        label: const Text('Camera'),
                        style: FilledButton.styleFrom(
                          padding: const EdgeInsets.symmetric(vertical: 13),
                        ),
                      ),
                    ),
                  ],
                ),

                const SizedBox(height: 20),

                const Text(
                  'Field notes',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: _notesController,
                  maxLines: 3,
                  onChanged: (v) => _maybeRead<ScanProvider>(context)?.setNotes(v),
                  decoration: const InputDecoration(
                    hintText: 'When did symptoms first appear?',
                  ),
                ),

                if (isDemo && scanProvider != null) ...[
                  const SizedBox(height: 16),
                  const Text(
                    'Simulated diagnosis scenario',
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<DemoScanScenario>(
                    initialValue: scanProvider.demoScenario,
                    isExpanded: true,
                    items: DemoScanScenario.values
                        .map(
                          (scenario) => DropdownMenuItem(
                            value: scenario,
                            child: Text(
                              scenario.label,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(fontSize: 13),
                            ),
                          ),
                        )
                        .toList(),
                    onChanged: (value) {
                      if (value != null) {
                        scanProvider.setDemoScenario(value);
                      }
                    },
                  ),
                ],

                const SizedBox(height: 18),

                Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    FilledButton.icon(
                      onPressed: canSubmit ? _continue : null,
                      icon: isSubmitting
                          ? const SizedBox(
                              width: 16,
                              height: 16,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.arrow_forward_rounded, size: 18),
                      label: Text(
                        isDemo
                            ? 'Run demo scan'
                            : isStandalone || selectedFarm == null
                                ? 'Continue to diagnosis'
                                : 'Run crop scan',
                      ),
                    ),
                    if (isDemo && scanProvider != null)
                      OutlinedButton(
                        onPressed: isSubmitting ? null : _runSampleCase,
                        child: const Text('Use sample case'),
                      ),
                  ],
                ),

                const SizedBox(height: 12),
                Text(
                  isDemo
                      ? 'Demo mode active. Diagnosis, confidence, weather, and annotations are simulated for preview only.'
                      : 'Images are validated (JPEG/PNG, up to 10 MB) and uploaded to /api/v1/farms/:farmId/scans when connected.',
                  style: const TextStyle(
                    fontSize: 11.5,
                    height: 1.4,
                    color: muted,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );

    if (isStandalone) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: AppBar(
          backgroundColor: AppColors.background,
          title: const Text('Crop diagnosis'),
        ),
        body: SafeArea(child: content),
      );
    }

    return content;
  }

  Widget _previewFallback() {
    return Container(
      color: AppColors.softGreen,
      alignment: Alignment.center,
      child: const Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          Icon(Icons.eco_outlined, color: green, size: 36),
          SizedBox(height: 8),
          Text(
            'Unable to preview image',
            style: TextStyle(color: muted, fontSize: 12),
          ),
        ],
      ),
    );
  }
}
