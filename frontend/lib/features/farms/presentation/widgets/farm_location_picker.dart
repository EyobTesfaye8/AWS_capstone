import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';

import '../../../../core/theme/app_colors.dart';

/// Lets a farmer pick their farm location via GPS or an interactive
/// OpenStreetMap screen (no raw latitude/longitude typing required).
class FarmLocationPickerSheet extends StatefulWidget {
  const FarmLocationPickerSheet({
    super.key,
    required this.initialCenter,
  });

  final LatLng initialCenter;

  static Future<LatLng?> show(
    BuildContext context, {
    required LatLng initialCenter,
  }) {
    return Navigator.of(context).push<LatLng>(
      MaterialPageRoute<LatLng>(
        fullscreenDialog: true,
        builder: (_) => FarmLocationPickerSheet(initialCenter: initialCenter),
      ),
    );
  }

  @override
  State<FarmLocationPickerSheet> createState() =>
      _FarmLocationPickerSheetState();
}

class _FarmLocationPickerSheetState extends State<FarmLocationPickerSheet> {
  final MapController _mapController = MapController();
  late LatLng _selected;
  bool _locating = false;
  String? _statusError;

  @override
  void initState() {
    super.initState();
    _selected = widget.initialCenter;
  }

  Future<void> _useCurrentLocation() async {
    setState(() {
      _locating = true;
      _statusError = null;
    });
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        setState(() => _statusError = 'Please enable GPS / Location services.');
        return;
      }

      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        setState(() {
          _statusError =
              'Location permission denied. Tap anywhere on the map instead.';
        });
        return;
      }

      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
      final target = LatLng(pos.latitude, pos.longitude);
      setState(() => _selected = target);
      _mapController.move(target, 14);
    } catch (_) {
      setState(() {
        _statusError = 'Could not get GPS fix. Tap anywhere on the map instead.';
      });
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        foregroundColor: AppColors.ink,
        elevation: 0,
        title: const Text(
          'Select Farm Location',
          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
        ),
        actions: [
          TextButton.icon(
            onPressed: _locating ? null : _useCurrentLocation,
            icon: _locating
                ? const SizedBox(
                    width: 14,
                    height: 14,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.my_location_rounded, size: 18),
            label: const Text('My GPS'),
          ),
        ],
      ),
      body: Stack(
        children: [
          FlutterMap(
            mapController: _mapController,
            options: MapOptions(
              initialCenter: _selected,
              initialZoom: 8,
              onTap: (_, point) => setState(() => _selected = point),
            ),
            children: [
              TileLayer(
                urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                userAgentPackageName: 'com.agri.platform',
              ),
              MarkerLayer(
                markers: [
                  Marker(
                    point: _selected,
                    width: 44,
                    height: 44,
                    alignment: Alignment.topCenter,
                    child: const Icon(
                      Icons.location_on_rounded,
                      color: AppColors.dangerFg,
                      size: 42,
                    ),
                  ),
                ],
              ),
            ],
          ),
          Positioned(
            left: 16,
            right: 16,
            bottom: 24,
            child: SafeArea(
              top: false,
              child: Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x22000000),
                      blurRadius: 14,
                      offset: Offset(0, 6),
                    ),
                  ],
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Tap anywhere on the map to move the pin',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w600,
                        color: AppColors.ink,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Pin: ${_selected.latitude.toStringAsFixed(4)}° N, '
                      '${_selected.longitude.toStringAsFixed(4)}° E',
                      style: const TextStyle(
                        fontSize: 11.5,
                        color: AppColors.muted,
                      ),
                    ),
                    if (_statusError != null) ...[
                      const SizedBox(height: 6),
                      Text(
                        _statusError!,
                        style: const TextStyle(
                          fontSize: 11.5,
                          color: AppColors.dangerFg,
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    SizedBox(
                      width: double.infinity,
                      child: FilledButton.icon(
                        onPressed: () => Navigator.of(context).pop(_selected),
                        icon: const Icon(Icons.check_rounded, size: 18),
                        label: const Text('Use this location'),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
