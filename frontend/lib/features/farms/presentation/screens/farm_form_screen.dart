import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/utils/date_formatter.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../data/models/farm_model.dart';
import '../providers/farm_provider.dart';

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
  late final TextEditingController _latController;
  late final TextEditingController _lngController;
  String? _stage;

  @override
  void initState() {
    super.initState();
    final farm = widget.existingFarm;
    _nameController = TextEditingController(text: farm?.farmName ?? '');
    _regionController = TextEditingController(text: farm?.displayRegion ?? '');
    _cropController = TextEditingController(text: farm?.displayCrop ?? '');
    _latController = TextEditingController(
      text: farm != null ? farm.latitude.toString() : '19.9975',
    );
    _lngController = TextEditingController(
      text: farm != null ? farm.longitude.toString() : '73.7898',
    );
    _stage = farm?.plantingStage ?? 'vegetative';
  }

  @override
  void dispose() {
    _nameController.dispose();
    _regionController.dispose();
    _cropController.dispose();
    _latController.dispose();
    _lngController.dispose();
    super.dispose();
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;

    final lat = double.parse(_latController.text.trim());
    final lng = double.parse(_lngController.text.trim());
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
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              _FieldLabel('Latitude'),
                              TextFormField(
                                controller: _latController,
                                keyboardType:
                                    const TextInputType.numberWithOptions(
                                  decimal: true,
                                  signed: true,
                                ),
                                validator: (v) {
                                  final n = double.tryParse(v?.trim() ?? '');
                                  if (n == null || n < -90 || n > 90) {
                                    return '-90 to 90';
                                  }
                                  return null;
                                },
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              _FieldLabel('Longitude'),
                              TextFormField(
                                controller: _lngController,
                                keyboardType:
                                    const TextInputType.numberWithOptions(
                                  decimal: true,
                                  signed: true,
                                ),
                                validator: (v) {
                                  final n = double.tryParse(v?.trim() ?? '');
                                  if (n == null || n < -180 || n > 180) {
                                    return '-180 to 180';
                                  }
                                  return null;
                                },
                              ),
                            ],
                          ),
                        ),
                      ],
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
