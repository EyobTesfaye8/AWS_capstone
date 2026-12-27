import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../providers/knowledge_provider.dart';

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
  final _cropController = TextEditingController();
  final _conditionController = TextEditingController();
  final _stageController = TextEditingController();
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
    _cropController.dispose();
    _conditionController.dispose();
    _stageController.dispose();
    super.dispose();
  }

  Future<void> _runLiveSearch(KnowledgeProvider knowledge) async {
    await knowledge.searchProtocols(
      query: _searchController.text,
      crop: _cropController.text,
      condition: _conditionController.text,
      growthStage: _stageController.text,
    );
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final knowledge = context.watch<KnowledgeProvider>();
    final canQueryRag = !auth.isDemoMode && auth.role.canSearchProtocols;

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
          Row(
            children: [
              const Expanded(
                child: Text(
                  'Knowledge Base',
                  style: TextStyle(
                    fontSize: 30,
                    fontWeight: FontWeight.w800,
                    color: AppColors.ink,
                    letterSpacing: -0.8,
                  ),
                ),
              ),
              if (auth.role.canManageKnowledgeDocs)
                FilledButton.icon(
                  onPressed: () => context.push('/knowledge-base/upload'),
                  icon: const Icon(Icons.upload_file_outlined, size: 18),
                  label: const Text('Upload'),
                ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            canQueryRag
                ? 'Search indexed extension protocols via GET /api/v1/knowledge/protocols.'
                : auth.isDemoMode
                    ? 'Search extension references for the crops in this demo.'
                    : 'Extension reference guides (live protocol search requires Agronomist or Admin).',
            style: const TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          if (auth.isDemoMode) ...[
            const SizedBox(height: 12),
            const Align(
              alignment: Alignment.centerLeft,
              child: DemoModeBanner(
                text: 'Local demo reference guides · Toggle live API for RAG',
              ),
            ),
          ],
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                TextField(
                  controller: _searchController,
                  onChanged: (value) {
                    if (!canQueryRag) {
                      setState(() => _query = value);
                    }
                  },
                  onSubmitted: (_) {
                    if (canQueryRag) _runLiveSearch(knowledge);
                  },
                  decoration: InputDecoration(
                    hintText: canQueryRag
                        ? 'Search protocol passages...'
                        : 'Search extension guides..',
                    prefixIcon: const Icon(Icons.search_rounded),
                    suffixIcon: canQueryRag
                        ? IconButton(
                            tooltip: 'Search backend',
                            onPressed: knowledge.isSearching
                                ? null
                                : () => _runLiveSearch(knowledge),
                            icon: const Icon(Icons.arrow_forward_rounded),
                          )
                        : null,
                  ),
                ),
                if (canQueryRag) ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _cropController,
                          decoration: const InputDecoration(
                            labelText: 'Crop filter',
                            hintText: 'tomato',
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: TextField(
                          controller: _conditionController,
                          decoration: const InputDecoration(
                            labelText: 'Condition filter',
                            hintText: 'early blight',
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _stageController,
                          decoration: const InputDecoration(
                            labelText: 'Growth stage',
                            hintText: 'flowering',
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      FilledButton(
                        onPressed: knowledge.isSearching
                            ? null
                            : () => _runLiveSearch(knowledge),
                        child: const Text('Search RAG'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 16),
                  if (knowledge.error != null) ...[
                    ErrorBanner(
                      message: knowledge.error!,
                      onRetry: () => _runLiveSearch(knowledge),
                    ),
                    const SizedBox(height: 12),
                  ],
                  if (knowledge.isSearching)
                    const LoadingIndicator(message: 'Searching protocols...')
                  else if (!knowledge.hasSearched)
                    const Text(
                      'Enter a query or crop/condition filter and tap Search RAG.',
                      style: TextStyle(fontSize: 13, color: AppColors.muted),
                    )
                  else if (knowledge.passages.isEmpty)
                    const Text(
                      'No matching protocol passages returned.',
                      style: TextStyle(fontSize: 13, color: AppColors.muted),
                    )
                  else
                    ...knowledge.passages.map(
                      (p) => Container(
                        width: double.infinity,
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: AppColors.background,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(color: AppColors.border),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              p.sourceTitle,
                              style: const TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w700,
                                color: AppColors.ink,
                              ),
                            ),
                            if (p.crop != null || p.condition != null) ...[
                              const SizedBox(height: 3),
                              Text(
                                [
                                  if (p.crop != null) p.crop!,
                                  if (p.condition != null) p.condition!,
                                  if (p.score != null)
                                    'score ${(p.score! * 100).round()}%',
                                ].join(' · '),
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  color: AppColors.muted,
                                ),
                              ),
                            ],
                            const SizedBox(height: 8),
                            Text(
                              p.content,
                              style: const TextStyle(
                                fontSize: 13,
                                color: AppColors.ink,
                                height: 1.45,
                              ),
                            ),
                            if (p.sourceUrl.isNotEmpty) ...[
                              const SizedBox(height: 8),
                              Text(
                                p.sourceUrl,
                                style: const TextStyle(
                                  fontSize: 11.5,
                                  color: AppColors.primary,
                                  decoration: TextDecoration.underline,
                                ),
                              ),
                            ],
                          ],
                        ),
                      ),
                    ),
                ] else ...[
                  const SizedBox(height: 16),
                  if (filtered.isEmpty)
                    const Text(
                      'No local guides matched your search.',
                      style: TextStyle(color: AppColors.muted, fontSize: 13),
                    )
                  else
                    ...filtered.map(
                      (g) => Container(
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
                              g.title,
                              style: const TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                                color: AppColors.ink,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              g.source,
                              style: const TextStyle(
                                fontSize: 12.5,
                                color: AppColors.muted,
                              ),
                            ),
                            const SizedBox(height: 10),
                            InkWell(
                              onTap: () => showDialog<void>(
                                context: context,
                                builder: (ctx) => AlertDialog(
                                  title: Text(g.title),
                                  content: Column(
                                    mainAxisSize: MainAxisSize.min,
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        'Crop: ${g.crop}',
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w600,
                                          fontSize: 13,
                                        ),
                                      ),
                                      const SizedBox(height: 8),
                                      Text(
                                        g.summary,
                                        style: const TextStyle(
                                          fontSize: 13.5,
                                          height: 1.45,
                                        ),
                                      ),
                                      const SizedBox(height: 10),
                                      Text(
                                        g.url,
                                        style: const TextStyle(
                                          fontSize: 11.5,
                                          color: AppColors.muted,
                                        ),
                                      ),
                                    ],
                                  ),
                                  actions: [
                                    TextButton(
                                      onPressed: () => Navigator.of(ctx).pop(),
                                      child: const Text('Close'),
                                    ),
                                  ],
                                ),
                              ),
                              child: const Text(
                                'Open guide  →',
                                style: TextStyle(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w600,
                                  color: AppColors.primary,
                                  decoration: TextDecoration.underline,
                                  decorationColor: AppColors.primary,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}
