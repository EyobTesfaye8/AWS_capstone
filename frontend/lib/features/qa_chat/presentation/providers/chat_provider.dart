import 'package:flutter/foundation.dart';

import '../../../../core/network/pagination_meta.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../data/models/chat_message_model.dart';
import '../../data/repositories/chat_repository.dart';

class ChatProvider extends ChangeNotifier {
  ChatProvider({required this.repository});

  final ChatRepository repository;

  final Map<String, List<ChatMessageModel>> _messagesByScan = {};
  final Map<String, PaginationMeta> _paginationByScan = {};
  final Map<String, String> _disclaimerByScan = {};
  bool _isLoading = false;
  bool _isSending = false;
  String? _error;
  String? _lastRefusalReason;

  bool get isLoading => _isLoading;
  bool get isSending => _isSending;
  String? get error => _error;
  String? get lastRefusalReason => _lastRefusalReason;

  List<ChatMessageModel> messagesForScan(String scanId) {
    return List.unmodifiable(_messagesByScan[scanId] ?? const []);
  }

  String? advisoryDisclaimerForScan(String scanId) => _disclaimerByScan[scanId];

  bool hasMore(String scanId) =>
      _paginationByScan[scanId]?.hasNextPage ?? false;

  Future<void> loadMessages(String scanId, {bool force = false}) async {
    if (!force &&
        repository.config.demoMode &&
        _messagesByScan.containsKey(scanId)) {
      return;
    }
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final result = await repository.fetchMessages(scanId: scanId);
      final ordered = [...result.items]
        ..sort((a, b) => a.createdAt.compareTo(b.createdAt));
      _messagesByScan[scanId] = ordered;
      _paginationByScan[scanId] = result.pagination;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<bool> sendMessage({
    required String scanId,
    required String message,
    ScanResultModel? demoScanContext,
  }) async {
    final trimmed = message.trim();
    if (trimmed.isEmpty) return false;

    _isSending = true;
    _error = null;
    _lastRefusalReason = null;
    notifyListeners();
    try {
      final reply = await repository.sendMessage(
        scanId: scanId,
        message: trimmed,
        demoScanContext: demoScanContext,
      );
      final existing = List<ChatMessageModel>.from(
        _messagesByScan[scanId] ?? const [],
      );
      existing.add(reply.userMessage);
      existing.add(reply.assistantMessage);
      _messagesByScan[scanId] = existing;
      _lastRefusalReason = reply.refusalReason;
      if (reply.advisoryDisclaimer != null &&
          reply.advisoryDisclaimer!.isNotEmpty) {
        _disclaimerByScan[scanId] = reply.advisoryDisclaimer!;
      }
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _isSending = false;
      notifyListeners();
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }

  void resetForSessionChange() {
    _messagesByScan.clear();
    _paginationByScan.clear();
    _disclaimerByScan.clear();
    _isLoading = false;
    _isSending = false;
    _error = null;
    _lastRefusalReason = null;
    notifyListeners();
  }
}
