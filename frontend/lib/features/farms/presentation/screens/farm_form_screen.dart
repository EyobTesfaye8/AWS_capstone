import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:go_router/go_router.dart';
import 'package:latlong2/latlong.dart';
import 'package:provider/provider.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../data/models/farm_model.dart';
import '../providers/farm_provider.dart';
import '../widgets/farm_location_picker.dart';

class FarmFormScreen extends StatefulWidget {
  const FarmFormScreen({super.key, this.existingFarm});

  final FarmModel? existingFarm;

  bool get isEditing => existingFarm != null;

  @override
  State<FarmFormScreen> createState() => _FarmFormScreenState();
}

class _FarmFormScreenState extends State<FarmFormScreen> {
  final _formKey = GlobalKey<FormState>();
  late final TextEditingController _nameController;
  late final TextEditingController _regionController;
  late final TextEditingController _cropController;
  late double _latitude;
  late double _longitude;
  bool _locating = false;
  String? _locationStatus;
  String? _stage;

  @override
  void initState() {
    super.initState();
    final farm = widget.existingFarm;
    _nameController = TextEditingController(text: farm?.farmName ?? '');
    _regionController = TextEditingController(text: farm?.displayRegion ?? '');
    _cropController = TextEditingController(text: farm?.displayCrop ?? '');
    // Default to Addis Ababa, Ethiopia when adding a new farm
    _latitude = farm?.latitude ?? 9.0300;
    _longitude = farm?.longitude ?? 38.7400;
    _stage = farm?.plantingStage ?? 'vegetative';
  }

  @override
  void dispose() {
    _nameController.dispose();
    _regionController.dispose();
    _cropController.dispose();
    super.dispose();
  }

  Future<void> _useCurrentLocation() async {
    setState(() {
      _locating = true;
      _locationStatus = null;
    });
    try {
      final enabled = await Geolocator.isLocationServiceEnabled();
      if (!enabled) {
        setState(() => _locationStatus = 'Turn on GPS / Location services, or pick on the map.');
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        setState(() => _locationStatus = 'Location permission denied. Use "Pick on Map" instead.');
        return;
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
      setState(() {
        _latitude = pos.latitude;
        _longitude = pos.longitude;
        _locationStatus = 'Current GPS location captured.';
      });
    } catch (_) {
      setState(() => _locationStatus = 'Could not detect GPS location. Try "Pick on Map".');
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  Future<void> _pickOnMap() async {
    final chosen = await FarmLocationPickerSheet.show(
      context,
      initialCenter: LatLng(_latitude, _longitude),
    );
    if (chosen != null && mounted) {
      setState(() {
        _latitude = chosen.latitude;
        _longitude = chosen.longitude;
        _locationStatus = 'Location updated from map.';
      });
    }
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;

    final lat = _latitude;
    final lng = _longitude;
    final farmProvider = context.read<FarmProvider>();

    if (widget.isEditing) {
      final updated = widget.existingFarm!.copyWith(
        farmName: _nameController.text.trim(),
        region: _regionController.text.trim().toLowerCase(),
        cropType: _cropController.text.trim().toLowerCase(),
        latitude: lat,
        longitude: lng,
        plantingStage: _stage,
      );
      final saved = await farmProvider.updateFarm(updated);
      if (saved != null && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Farm updated.')),
        );
        context.pop();
      }
    } else {
      final draft = FarmModel(
        id: '',
        userId: '',
        farmName: _nameController.text.trim(),
        region: _regionController.text.trim().toLowerCase(),
        latitude: lat,
        longitude: lng,
        cropType: _cropController.text.trim().toLowerCase(),
        plantingStage: _stage,
        createdAt: DateTime.now(),
        updatedAt: DateTime.now(),
      );
      final created = await farmProvider.addFarm(draft);
      if (created != null && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Farm added to your workspace.')),
        );
        context.pop();
      }
    }
  }

  Future<void> _confirmDelete() async {
    final farm = widget.existingFarm;
    if (farm == null) return;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete farm?'),
        content: Text(
          'Remove "${farm.farmName}" from your workspace?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.dangerFg),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );

    if (confirmed == true && mounted) {
      final ok = await context.read<FarmProvider>().deleteFarm(farm.id);
      if (ok && mounted) {
        context.go('/farms');
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<FarmProvider>();

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppTopBar(
        title: widget.isEditing ? 'Edit Farm' : 'Add Farm',
        showBackButton: true,
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              widget.isEditing ? 'Edit farm details' : 'Add a new farm',
              style: const TextStyle(
                fontSize: 26,
                fontWeight: FontWeight.w800,
                color: AppColors.ink,
                letterSpacing: -0.6,
              ),
            ),
            const SizedBox(height: 6),
            const Text(
              'Fields match the /api/v1/farms backend contract.',
              style: TextStyle(fontSize: 13, color: AppColors.muted),
            ),
            const SizedBox(height: 18),
            if (provider.error != null) ...[
              ErrorBanner(message: provider.error!),
              const SizedBox(height: 14),
            ],
            Container(
              padding: const EdgeInsets.all(20),
              decoration: BoxDecoration(
                color: AppColors.surface,
                borderRadius: BorderRadius.circular(20),
                border: Border.all(color: AppColors.border),
              ),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    _FieldLabel('Farm name'),
                    TextFormField(
                      controller: _nameController,
                      validator: (v) {
                        final t = v?.trim() ?? '';
                        if (t.length < 2) return 'Enter at least 2 characters.';
                        return null;
                      },
                      decoration: const InputDecoration(
                        hintText: 'Green Valley Farm',
                      ),
                    ),
                    const SizedBox(height: 14),
                    _FieldLabel('Region / district'),
                    TextFormField(
                      controller: _regionController,
                      validator: (v) {
                        final t = v?.trim() ?? '';
                        if (t.length < 2) return 'Enter a region.';
                        return null;
                      },
                      decoration: const InputDecoration(
                        hintText: 'Nashik, Maharashtra',
                      ),
                    ),
                    const SizedBox(height: 14),
                    _FieldLabel('Primary crop type'),
                    TextFormField(
                      controller: _cropController,
                      validator: (v) {
                        final t = v?.trim() ?? '';
                        if (t.length < 2) return 'Enter a crop type.';
                        return null;
                      },
                      decoration: const InputDecoration(
                        hintText: 'Tomato',
                      ),
                    ),
                    const SizedBox(height: 14),
                    _FieldLabel('Planting stage'),
                    DropdownButtonFormField<String>(
                      initialValue: AppConstants.plantingStages.contains(_stage)
                          ? _stage
                          : null,
                      isExpanded: true,
                      decoration: const InputDecoration(
                        hintText: 'Select planting stage',
                      ),
                      items: AppConstants.plantingStages
                          .map(
                            (stage) => DropdownMenuItem<String>(
                              value: stage,
                              child: Text(
                                DateFormatter.titleCase(stage),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: (value) => setState(() => _stage = value),
                    ),
                    const SizedBox(height: 14),
                    _FieldLabel('Farm location'),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              const Icon(
                                Icons.location_on_outlined,
                                size: 18,
                                color: AppColors.primary,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  'Pinned at ${_latitude.toStringAsFixed(4)}° N, ${_longitude.toStringAsFixed(4)}° E',
                                  style: const TextStyle(
                                    fontSize: 12.5,
                                    fontWeight: FontWeight.w600,
                                    color: AppColors.ink,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          if (_locationStatus != null) ...[
                            const SizedBox(height: 6),
                            Text(
                              _locationStatus!,
                              style: const TextStyle(
                                fontSize: 11.5,
                                color: AppColors.muted,
                              ),
                            ),
                          ],
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: OutlinedButton.icon(
                                  onPressed: _locating ? null : _useCurrentLocation,
                                  icon: _locating
                                      ? const SizedBox(
                                          width: 14,
                                          height: 14,
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                          ),
                                        )
                                      : const Icon(
                                          Icons.my_location_rounded,
                                          size: 16,
                                        ),
                                  label: const Text('My location'),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: OutlinedButton.icon(
                                  onPressed: _pickOnMap,
                                  icon: const Icon(
                                    Icons.map_outlined,
                                    size: 16,
                                  ),
                                  label: const Text('Pick on map'),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 22),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton(
                        onPressed: provider.isLoading ? null : _save,
                        child: Text(
                          widget.isEditing ? 'Save changes' : 'Create farm',
                        ),
                      ),
                    ),
                    if (widget.isEditing) ...[
                      const SizedBox(height: 10),
                      SizedBox(
                        width: double.infinity,
                        child: OutlinedButton.icon(
                          onPressed:
                              provider.isLoading ? null : _confirmDelete,
                          style: OutlinedButton.styleFrom(
                            foregroundColor: AppColors.dangerFg,
                          ),
                          icon: const Icon(Icons.delete_outline_rounded, size: 18),
                          label: const Text('Delete farm'),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _FieldLabel extends StatelessWidget {
  const _FieldLabel(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Text(
        text,
        style: const TextStyle(
          fontSize: 13,
          fontWeight: FontWeight.w600,
          color: AppColors.ink,
        ),
      ),
    );
  }
}
