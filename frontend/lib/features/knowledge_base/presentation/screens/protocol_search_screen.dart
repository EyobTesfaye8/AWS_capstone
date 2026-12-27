import 'package:flutter/material.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';

class _ExtensionGuide {
  const _ExtensionGuide({
    required this.title,
    required this.source,
    required this.crop,
    required this.summary,
    required this.url,
  });

  final String title;
  final String source;
  final String crop;
  final String summary;
  final String url;
}

class ProtocolSearchScreen extends StatefulWidget {
  const ProtocolSearchScreen({super.key});

  @override
  State<ProtocolSearchScreen> createState() => _ProtocolSearchScreenState();
}

class _ProtocolSearchScreenState extends State<ProtocolSearchScreen> {
  final _searchController = TextEditingController();
  String _query = '';

  static const _guides = [
    _ExtensionGuide(
      title: 'Early blight in tomato and potato',
      source: 'University of Minnesota Extension',
      crop: 'Tomato / Potato',
      summary:
          'Recognized by dark concentric leaf rings starting on lower foliage. '
          'Manage via crop rotation, mulching, adequate spacing, and removing infected leaves.',
      url:
          'https://extension.umn.edu/disease-management/early-blight-tomato-and-potato',
    ),
    _ExtensionGuide(
      title: 'Common rust of corn',
      source: 'University of Minnesota Extension',
      crop: 'Maize / Corn',
      summary:
          'Appears as brick-red pustules on upper and lower leaf surfaces during cool, humid weather. '
          'Scout fields early and select resistant hybrids for future plantings.',
      url: 'https://extension.umn.edu/corn-pest-management/common-rust-corn',
    ),
    _ExtensionGuide(
      title: 'Late blight field identification',
      source: 'Cornell Cooperative Extension',
      crop: 'Tomato / Potato',
      summary:
          'Water-soaked lesions expanding rapidly in cool, wet periods. '
          'Confirm with a local extension specialist before choosing chemical interventions.',
      url: 'https://blogs.cornell.edu/livegpath/',
    ),
  ];

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final q = _query.trim().toLowerCase();
    final filtered = q.isEmpty
        ? _guides
        : _guides
            .where(
              (g) =>
                  g.title.toLowerCase().contains(q) ||
                  g.source.toLowerCase().contains(q) ||
                  g.crop.toLowerCase().contains(q),
            )
            .toList();

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'Knowledge Base', showBackButton: true),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
        children: [
          const Text(
            'Knowledge Base',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Search extension references for your crops.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              children: [
                TextField(
                  controller: _searchController,
                  onChanged: (value) => setState(() => _query = value),
                  decoration: const InputDecoration(
                    hintText: 'Search extension guides...',
                    prefixIcon: Icon(Icons.search_rounded),
                  ),
                ),
                const SizedBox(height: 14),
                if (filtered.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(20),
                    child: Text(
                      'No matching guides found.',
                      style: TextStyle(color: AppColors.muted, fontSize: 13),
                    ),
                  )
                else
                  ...filtered.map(
                    (guide) => Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.border),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            guide.title,
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: AppColors.ink,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            guide.source,
                            style: const TextStyle(
                              fontSize: 12.5,
                              color: AppColors.muted,
                            ),
                          ),
                          const SizedBox(height: 10),
                          InkWell(
                            onTap: () => _openGuide(context, guide),
                            child: const Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(
                                  'Open guide',
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: FontWeight.w700,
                                    color: AppColors.primary,
                                    decoration: TextDecoration.underline,
                                  ),
                                ),
                                SizedBox(width: 6),
                                Icon(
                                  Icons.arrow_forward_rounded,
                                  size: 15,
                                  color: AppColors.primary,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  void _openGuide(BuildContext context, _ExtensionGuide guide) {
    showModalBottomSheet<void>(
      context: context,
      backgroundColor: AppColors.surface,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => Padding(
        padding: const EdgeInsets.fromLTRB(22, 20, 22, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              guide.crop.toUpperCase(),
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                letterSpacing: 1.0,
                color: AppColors.primary,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              guide.title,
              style: const TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w800,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              guide.source,
              style: const TextStyle(fontSize: 12.5, color: AppColors.muted),
            ),
            const SizedBox(height: 14),
            Text(
              guide.summary,
              style: const TextStyle(
                fontSize: 13.5,
                height: 1.5,
                color: AppColors.ink,
              ),
            ),
            const SizedBox(height: 14),
            SelectableText(
              guide.url,
              style: const TextStyle(fontSize: 12, color: AppColors.primary),
            ),
            const SizedBox(height: 18),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: const Text('Close'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
