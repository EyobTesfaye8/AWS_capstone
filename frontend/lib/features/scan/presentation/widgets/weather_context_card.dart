import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../data/models/weather_snapshot_model.dart';

class WeatherContextCard extends StatelessWidget {
  const WeatherContextCard({
    super.key,
    required this.weather,
    this.temperatureUnit = 'C',
  });

  final WeatherSnapshotModel weather;
  final String temperatureUnit;

  @override
  Widget build(BuildContext context) {
    if (!weather.hasData) return const SizedBox.shrink();

    final tempValue = weather.temperatureC;
    final formattedTemp = tempValue == null
        ? null
        : temperatureUnit.toUpperCase() == 'F'
            ? '${((tempValue * 9 / 5) + 32).toStringAsFixed(0)}°F'
            : '${tempValue.toStringAsFixed(0)}°C';

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(Icons.cloud_outlined, color: AppColors.primary, size: 20),
              const SizedBox(width: 8),
              const Expanded(
                child: Text(
                  'Weather context',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: AppColors.ink,
                  ),
                ),
              ),
              if (weather.source != null)
                Flexible(
                  child: Text(
                    weather.source!,
                    textAlign: TextAlign.end,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontSize: 10.5, color: AppColors.muted),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 12),
          if (weather.isUnavailable)
            Text(
              weather.error?.trim().isNotEmpty == true
                  ? 'Live weather unavailable (${weather.error}).'
                  : 'Weather data was unavailable when this scan was recorded.',
              style: const TextStyle(
                fontSize: 12.5,
                color: AppColors.muted,
                height: 1.4,
              ),
            )
          else
            Wrap(
              spacing: 16,
              runSpacing: 10,
              children: [
                if (formattedTemp != null)
                  _Metric(
                    label: 'Temperature',
                    value: formattedTemp,
                  ),
                if (weather.humidityPct != null)
                  _Metric(
                    label: 'Humidity',
                    value: '${weather.humidityPct!.toStringAsFixed(0)}%',
                  ),
                if (weather.precipitationProbPct != null)
                  _Metric(
                    label: 'Rain chance',
                    value: '${weather.precipitationProbPct!.toStringAsFixed(0)}%',
                  ),
                if (weather.rainfallMmCurrent != null)
                  _Metric(
                    label: 'Rainfall',
                    value: '${weather.rainfallMmCurrent!.toStringAsFixed(1)} mm',
                  ),
                if (weather.condition != null && weather.condition!.isNotEmpty)
                  _Metric(label: 'Condition', value: weather.condition!),
              ],
            ),
        ],
      ),
    );
  }
}

class _Metric extends StatelessWidget {
  const _Metric({required this.label, required this.value});
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 11, color: AppColors.muted),
        ),
        const SizedBox(height: 2),
        Text(
          value,
          style: const TextStyle(
            fontSize: 13.5,
            fontWeight: FontWeight.w700,
            color: AppColors.ink,
          ),
        ),
      ],
    );
  }
}
