import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../core/router/role_guard.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../../data/repositories/knowledge_repository.dart';
import '../../data/utils/document_bytes_reader.dart';
import '../providers/knowledge_provider.dart';

class DocumentUploadScreen extends StatefulWidget {
  const DocumentUploadScreen({super.key});

  @override
  State<DocumentUploadScreen> createState() => _DocumentUploadScreenState();
}

class _DocumentUploadScreenState extends State<DocumentUploadScreen> {
  final _formKey = GlobalKey<FormState>();
  final _documentIdController = TextEditingController();
  final _titleController = TextEditingController();
  final _urlController = TextEditingController();
  final _cropController = TextEditingController();
  final _conditionController = TextEditingController();
  final _stageController = TextEditingController();
  final _filePathController = TextEditingController();
  final _textContentController = TextEditingController();

  bool _isUpdateMode = false;
  String _sourceFormat = 'md';
  Uint8List? _loadedBytes;
  String? _loadedFileName;

  @override
  void dispose() {
    _documentIdController.dispose();
    _titleController.dispose();
    _urlController.dispose();
    _cropController.dispose();
    _conditionController.dispose();
    _stageController.dispose();
    _filePathController.dispose();
    _textContentController.dispose();
    super.dispose();
  }

  Future<void> _loadFromDevicePath() async {
    final path = _filePathController.text.trim();
    if (path.isEmpty) return;
    final bytes = await readDocumentBytesFromPath(path);
    if (!mounted) return;
    if (bytes == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('File not found or unreadable on this platform.'),
        ),
      );
      return;
    }
    final fileName = path.split(RegExp(r'[/\\]')).last;
    final validation = KnowledgeRepository.validateDocumentFile(
      byteLength: bytes.length,
      fileName: fileName,
    );
    if (validation != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(validation)),
      );
      return;
    }
    setState(() {
      _loadedBytes = bytes;
      _loadedFileName = fileName;
    });
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate()) return;

    Uint8List? bytes = _loadedBytes;
    String? fileName = _loadedFileName;

    if (bytes == null && _textContentController.text.trim().isNotEmpty) {
      bytes = Uint8List.fromList(utf8.encode(_textContentController.text.trim()));
      final slug = _titleController.text
          .trim()
          .toLowerCase()
          .replaceAll(RegExp(r'[^a-z0-9]+'), '_');
      final safeBase = slug.isEmpty ? 'protocol_doc' : slug;
      fileName = '$safeBase.$_sourceFormat';
    }

    if (!_isUpdateMode && (bytes == null || fileName == null)) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Attach a PDF/TXT/MD file path or enter TXT/Markdown text content.',
          ),
        ),
      );
      return;
    }

    final knowledge = context.read<KnowledgeProvider>();
    final result = _isUpdateMode
        ? await knowledge.updateDocument(
            documentId: _documentIdController.text,
            fileBytes: bytes,
            fileName: fileName,
            sourceTitle: _titleController.text,
            sourceUrl: _urlController.text,
            crop: _cropController.text,
            condition: _conditionController.text,
            growthStage: _stageController.text,
          )
        : await knowledge.uploadDocument(
            fileBytes: bytes!,
            fileName: fileName!,
            sourceTitle: _titleController.text,
            sourceUrl: _urlController.text,
            crop: _cropController.text,
            condition: _conditionController.text,
            growthStage: _stageController.text,
          );

    if (result != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            _isUpdateMode
                ? 'Document ${result.documentId} updated.'
                : 'Document uploaded (${result.documentId}).',
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final knowledge = context.watch<KnowledgeProvider>();

    if (!auth.role.canManageKnowledgeDocs) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: const AppTopBar(
          title: 'Knowledge Documents',
          showBackButton: true,
        ),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            RoleGuard.restrictedMessage('Document Ingestion', 'Administrator'),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(
        title: 'Knowledge Documents',
        showBackButton: true,
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
        children: [
          const Text(
            'Ingest Protocol Document',
            style: TextStyle(
              fontSize: 26,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.6,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Supports PDF, TXT, and Markdown (.md) up to 25 MB.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          if (auth.isDemoMode) ...[
            const SizedBox(height: 12),
            const Align(
              alignment: Alignment.centerLeft,
              child: DemoModeBanner(
                text: 'Demo ingestion · Uploads stay simulated in session',
              ),
            ),
          ],
          const SizedBox(height: 16),
          SegmentedButton<bool>(
            segments: const [
              ButtonSegment(value: false, label: Text('Upload new (POST)')),
              ButtonSegment(value: true, label: Text('Update existing (PUT)')),
            ],
            selected: {_isUpdateMode},
            onSelectionChanged: (s) => setState(() => _isUpdateMode = s.first),
          ),
          const SizedBox(height: 16),
          if (knowledge.error != null) ...[
            ErrorBanner(message: knowledge.error!),
            const SizedBox(height: 14),
          ],
          Container(
            padding: const EdgeInsets.all(18),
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
                  if (_isUpdateMode) ...[
                    TextFormField(
                      controller: _documentIdController,
                      decoration: const InputDecoration(
                        labelText: 'Existing Document ID *',
                        hintText: 'doc-uuid',
                      ),
                      validator: (v) => _isUpdateMode && (v?.trim().isEmpty ?? true)
                          ? 'Document ID is required for updates.'
                          : null,
                    ),
                    const SizedBox(height: 12),
                  ],
                  TextFormField(
                    controller: _titleController,
                    decoration: const InputDecoration(
                      labelText: 'Source title',
                      hintText: 'UMN Early Blight Extension Guide',
                    ),
                    validator: (v) => !_isUpdateMode && (v?.trim().isEmpty ?? true)
                        ? 'Source title is required.'
                        : null,
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _urlController,
                    decoration: const InputDecoration(
                      labelText: 'Source URL (optional)',
                      hintText: 'https://extension.umn.edu/...',
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextFormField(
                          controller: _cropController,
                          decoration: const InputDecoration(
                            labelText: 'Crop (optional)',
                            hintText: 'tomato',
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: TextFormField(
                          controller: _conditionController,
                          decoration: const InputDecoration(
                            labelText: 'Condition (optional)',
                            hintText: 'early blight',
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  TextFormField(
                    controller: _stageController,
                    decoration: const InputDecoration(
                      labelText: 'Growth stage (optional)',
                      hintText: 'vegetative',
                    ),
                  ),
                  const SizedBox(height: 16),
                  const Text(
                    'Document file (.pdf, .txt, .md)',
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                    ),
                  ),
                  const SizedBox(height: 8),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _filePathController,
                          decoration: const InputDecoration(
                            labelText: 'Local file path (optional)',
                            hintText: '/storage/emulated/0/Download/guide.pdf',
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      OutlinedButton(
                        onPressed: _loadFromDevicePath,
                        child: const Text('Load file'),
                      ),
                    ],
                  ),
                  if (_loadedFileName != null) ...[
                    const SizedBox(height: 8),
                    Chip(
                      label: Text(
                        '$_loadedFileName (${(_loadedBytes!.length / 1024).toStringAsFixed(1)} KB)',
                      ),
                      onDeleted: () => setState(() {
                        _loadedBytes = null;
                        _loadedFileName = null;
                      }),
                    ),
                  ],
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 6,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      const Text(
                        'Or compose text:',
                        style: TextStyle(fontSize: 12.5, color: AppColors.muted),
                      ),
                      ChoiceChip(
                        label: const Text('.md'),
                        selected: _sourceFormat == 'md',
                        onSelected: (_) => setState(() => _sourceFormat = 'md'),
                      ),
                      ChoiceChip(
                        label: const Text('.txt'),
                        selected: _sourceFormat == 'txt',
                        onSelected: (_) => setState(() => _sourceFormat = 'txt'),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  TextField(
                    controller: _textContentController,
                    maxLines: 5,
                    decoration: const InputDecoration(
                      labelText: 'Markdown / Plain text content (optional)',
                      hintText: '# Protocol notes...',
                    ),
                  ),
                  const SizedBox(height: 18),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      onPressed: knowledge.isSubmitting ? null : _submit,
                      child: knowledge.isSubmitting
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : Text(
                              _isUpdateMode
                                  ? 'Update document'
                                  : 'Upload document',
                            ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
