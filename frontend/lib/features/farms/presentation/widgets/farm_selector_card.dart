import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../data/models/farm_model.dart';

class FarmSelectorCard extends StatelessWidget {
  const FarmSelectorCard({
    super.key,
    required this.farms,
    required this.selectedFarmId,
    required this.onChanged,
  });

  final List<FarmModel> farms;
  final String? selectedFarmId;
  final ValueChanged<String?> onChanged;

  @override
  Widget build(BuildContext context) {
    if (farms.isEmpty) {
      return Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(12),
          border: Border.all(color: AppColors.borderStrong),
        ),
        child: const Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(Icons.location_on_outlined, size: 16, color: AppColors.muted),
            SizedBox(width: 6),
            Text(
              'No farms added yet',
              style: TextStyle(
                fontSize: 13,
                color: AppColors.muted,
                fontWeight: FontWeight.w500,
              ),
            ),
          ],
        ),
      );
    }

    final effectiveValue = farms.any((f) => f.id == selectedFarmId)
        ? selectedFarmId
        : farms.first.id;

    return LayoutBuilder(
      builder: (context, constraints) {
        final maxLabelWidth = constraints.hasBoundedWidth
            ? (constraints.maxWidth - 70).clamp(80.0, 220.0)
            : 190.0;

        return Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 2),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: AppColors.borderStrong),
          ),
          child: DropdownButtonHideUnderline(
            child: DropdownButton<String>(
              value: effectiveValue,
              isDense: true,
              borderRadius: BorderRadius.circular(14),
              icon: const Icon(
                Icons.keyboard_arrow_down_rounded,
                size: 18,
                color: AppColors.muted,
              ),
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: AppColors.ink,
              ),
              items: farms
                  .map(
                    (farm) => DropdownMenuItem<String>(
                      value: farm.id,
                      child: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          const Icon(
                            Icons.location_on_outlined,
                            size: 16,
                            color: AppColors.muted,
                          ),
                          const SizedBox(width: 6),
                          ConstrainedBox(
                            constraints: BoxConstraints(maxWidth: maxLabelWidth),
                            child: Text(
                              farm.farmName,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                  .toList(),
              onChanged: onChanged,
            ),
          ),
        );
      },
    );
  }
}
