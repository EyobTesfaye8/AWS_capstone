import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/api_client.dart';
import '../models/protocol_passage_model.dart';

class KnowledgeRepository {
  KnowledgeRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  static const int maxDocumentBytes = 25 * 1024 * 1024;
  static const List<String> supportedExtensions = ['pdf', 'txt', 'md', 'markdown'];

  static String? validateDocumentFile({
    required int byteLength,
    required String fileName,
  }) {
    if (byteLength <= 0) {
      return 'Selected document is empty.';
    }
    if (byteLength > maxDocumentBytes) {
      return 'Document exceeds the 25 MB upload limit.';
    }
    final ext = fileName.split('.').last.toLowerCase();
    if (!supportedExtensions.contains(ext)) {
      return 'Unsupported file type. Upload a PDF, TXT, or Markdown (.md) file.';
    }
    return null;
  }

  Future<List<ProtocolPassageModel>> searchProtocols({
    String? query,
    String? crop,
    String? condition,
    String? growthStage,
    int topK = 5,
  }) async {
    final response = await apiClient.get(
      ApiEndpoints.protocols,
      queryParameters: {
        'top_k': topK.clamp(1, 20),
        if (query != null && query.trim().isNotEmpty) 'q': query.trim(),
        if (crop != null && crop.trim().isNotEmpty) 'crop': crop.trim(),
        if (condition != null && condition.trim().isNotEmpty)
          'condition': condition.trim(),
        if (growthStage != null && growthStage.trim().isNotEmpty)
          'growth_stage': growthStage.trim(),
      },
    );

    final raw = response['data'];
    dynamic listCandidate;
    if (raw is List) {
      listCandidate = raw;
    } else if (raw is Map) {
      listCandidate =
          raw['passages'] ?? raw['items'] ?? raw['results'] ?? raw['chunks'];
    }
    if (listCandidate is List) {
      return listCandidate
          .whereType<Map<String, dynamic>>()
          .map(ProtocolPassageModel.fromJson)
          .toList();
    }
    return const [];
  }

  Future<KnowledgeDocumentResult> uploadDocument({
    required Uint8List fileBytes,
    required String fileName,
    required String sourceTitle,
    String? sourceUrl,
    String? crop,
    String? condition,
    String? growthStage,
  }) async {
    final validationError = validateDocumentFile(
      byteLength: fileBytes.length,
      fileName: fileName,
    );
    if (validationError != null) {
      throw ArgumentError(validationError);
    }

    if (config.demoMode) {
      return KnowledgeDocumentResult(
        documentId: 'demo-doc-${DateTime.now().microsecondsSinceEpoch}',
        sourceTitle: sourceTitle.trim(),
        sourceUrl: sourceUrl?.trim(),
        crop: crop?.trim(),
        condition: condition?.trim(),
        growthStage: growthStage?.trim(),
        status: 'demo_staged',
        chunkCount: 1,
        isDemo: true,
      );
    }

    final formData = FormData.fromMap({
      'file': MultipartFile.fromBytes(
        fileBytes,
        filename: fileName,
        contentType: _mediaTypeForDocument(fileName),
      ),
      'source_title': sourceTitle.trim(),
      if (sourceUrl != null && sourceUrl.trim().isNotEmpty)
        'source_url': sourceUrl.trim(),
      if (crop != null && crop.trim().isNotEmpty) 'crop': crop.trim(),
      if (condition != null && condition.trim().isNotEmpty)
        'condition': condition.trim(),
      if (growthStage != null && growthStage.trim().isNotEmpty)
        'growth_stage': growthStage.trim(),
    });

    final response = await apiClient.postMultipart(
      ApiEndpoints.knowledgeDocuments,
      formData: formData,
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return KnowledgeDocumentResult.fromJson(data);
  }

  Future<KnowledgeDocumentResult> updateDocument({
    required String documentId,
    Uint8List? fileBytes,
    String? fileName,
    String? sourceTitle,
    String? sourceUrl,
    String? crop,
    String? condition,
    String? growthStage,
  }) async {
    if (fileBytes != null) {
      final name = (fileName != null && fileName.isNotEmpty)
          ? fileName
          : 'document.md';
      final validationError = validateDocumentFile(
        byteLength: fileBytes.length,
        fileName: name,
      );
      if (validationError != null) {
        throw ArgumentError(validationError);
      }
    }

    if (config.demoMode) {
      return KnowledgeDocumentResult(
        documentId: documentId.trim(),
        sourceTitle: sourceTitle?.trim() ?? 'Updated demo document',
        sourceUrl: sourceUrl?.trim(),
        crop: crop?.trim(),
        condition: condition?.trim(),
        growthStage: growthStage?.trim(),
        status: 'demo_updated',
        isDemo: true,
      );
    }

    if (fileBytes != null) {
      final name = (fileName != null && fileName.isNotEmpty)
          ? fileName
          : 'document.md';
      final formData = FormData.fromMap({
        'file': MultipartFile.fromBytes(
          fileBytes,
          filename: name,
          contentType: _mediaTypeForDocument(name),
        ),
        if (sourceTitle != null && sourceTitle.trim().isNotEmpty)
          'source_title': sourceTitle.trim(),
        if (sourceUrl != null && sourceUrl.trim().isNotEmpty)
          'source_url': sourceUrl.trim(),
        if (crop != null && crop.trim().isNotEmpty) 'crop': crop.trim(),
        if (condition != null && condition.trim().isNotEmpty)
          'condition': condition.trim(),
        if (growthStage != null && growthStage.trim().isNotEmpty)
          'growth_stage': growthStage.trim(),
      });
      final response = await apiClient.putMultipart(
        ApiEndpoints.knowledgeDocumentById(documentId.trim()),
        formData: formData,
      );
      final data = (response['data'] as Map<String, dynamic>?) ?? response;
      return KnowledgeDocumentResult.fromJson(data);
    }

    final jsonPayload = <String, dynamic>{
      if (sourceTitle != null && sourceTitle.trim().isNotEmpty)
        'source_title': sourceTitle.trim(),
      if (sourceUrl != null && sourceUrl.trim().isNotEmpty)
        'source_url': sourceUrl.trim(),
      if (crop != null && crop.trim().isNotEmpty) 'crop': crop.trim(),
      if (condition != null && condition.trim().isNotEmpty)
        'condition': condition.trim(),
      if (growthStage != null && growthStage.trim().isNotEmpty)
        'growth_stage': growthStage.trim(),
    };
    final response = await apiClient.put(
      ApiEndpoints.knowledgeDocumentById(documentId.trim()),
      data: jsonPayload,
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return KnowledgeDocumentResult.fromJson(data);
  }

  DioMediaType _mediaTypeForDocument(String fileName) {
    final ext = fileName.split('.').last.toLowerCase();
    if (ext == 'pdf') {
      return DioMediaType('application', 'pdf');
    }
    if (ext == 'md' || ext == 'markdown') {
      return DioMediaType('text', 'markdown');
    }
    return DioMediaType('text', 'plain');
  }
}
