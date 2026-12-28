import 'package:flutter/foundation.dart';

import '../../data/models/protocol_passage_model.dart';
import '../../data/repositories/knowledge_repository.dart';

class KnowledgeProvider extends ChangeNotifier {
  KnowledgeProvider({required this.repository});

  final KnowledgeRepository repository;

  List<ProtocolPassageModel> _passages = [];
  KnowledgeDocumentResult? _lastDocumentResult;
  bool _isSearching = false;
  bool _isSubmitting = false;
  bool _hasSearched = false;
  String? _error;

  List<ProtocolPassageModel> get passages => List.unmodifiable(_passages);
  KnowledgeDocumentResult? get lastDocumentResult => _lastDocumentResult;
  bool get isSearching => _isSearching;
  bool get isSubmitting => _isSubmitting;
  bool get hasSearched => _hasSearched;
  String? get error => _error;

  Future<void> searchProtocols({
    String? query,
    String? crop,
    String? condition,
    String? growthStage,
    int topK = 5,
  }) async {
    _isSearching = true;
    _error = null;
    notifyListeners();
    try {
      _passages = await repository.searchProtocols(
        query: query,
        crop: crop,
        condition: condition,
        growthStage: growthStage,
        topK: topK,
      );
      _hasSearched = true;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isSearching = false;
      notifyListeners();
    }
  }

  Future<KnowledgeDocumentResult?> uploadDocument({
    required Uint8List fileBytes,
    required String fileName,
    required String sourceTitle,
    String? sourceUrl,
    String? crop,
    String? condition,
    String? growthStage,
  }) async {
    _isSubmitting = true;
    _error = null;
    notifyListeners();
    try {
      final result = await repository.uploadDocument(
        fileBytes: fileBytes,
        fileName: fileName,
        sourceTitle: sourceTitle,
        sourceUrl: sourceUrl,
        crop: crop,
        condition: condition,
        growthStage: growthStage,
      );
      _lastDocumentResult = result;
      return result;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isSubmitting = false;
      notifyListeners();
    }
  }

  Future<KnowledgeDocumentResult?> updateDocument({
    required String documentId,
    Uint8List? fileBytes,
    String? fileName,
    String? sourceTitle,
    String? sourceUrl,
    String? crop,
    String? condition,
    String? growthStage,
  }) async {
    _isSubmitting = true;
    _error = null;
    notifyListeners();
    try {
      final result = await repository.updateDocument(
        documentId: documentId,
        fileBytes: fileBytes,
        fileName: fileName,
        sourceTitle: sourceTitle,
        sourceUrl: sourceUrl,
        crop: crop,
        condition: condition,
        growthStage: growthStage,
      );
      _lastDocumentResult = result;
      return result;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isSubmitting = false;
      notifyListeners();
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }

  void resetForSessionChange() {
    _passages = [];
    _lastDocumentResult = null;
    _isSearching = false;
    _isSubmitting = false;
    _hasSearched = false;
    _error = null;
    notifyListeners();
  }
}
