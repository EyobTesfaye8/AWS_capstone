import 'package:flutter/foundation.dart';

import '../../../../core/network/pagination_meta.dart';
import '../../data/models/expert_review_model.dart';
import '../../data/repositories/triage_repository.dart';

class TriageProvider extends ChangeNotifier {
  TriageProvider({required this.repository});

  final TriageRepository repository;

  List<TriageCaseModel> _cases = [];
  PaginationMeta? _pagination;
  String _statusFilter = 'escalated';
  bool _isLoading = false;
  bool _isLoadingMore = false;
  bool _isSubmitting = false;
  bool _hasLoaded = false;
  String? _error;

  List<TriageCaseModel> get cases => List.unmodifiable(_cases);
  PaginationMeta? get pagination => _pagination;
  String get statusFilter => _statusFilter;
  bool get isLoading => _isLoading;
  bool get isLoadingMore => _isLoadingMore;
  bool get isSubmitting => _isSubmitting;
  bool get hasMore => _pagination?.hasNextPage ?? false;
  bool get hasLoaded => _hasLoaded;
  String? get error => _error;

  int get openEscalationCount =>
      _cases.where((c) => !c.isResolved).length;

  TriageCaseModel? caseById(String id) {
    for (final item in _cases) {
      if (item.id == id) return item;
    }
    return null;
  }

  Future<void> loadCases({
    bool force = false,
    String? status,
  }) async {
    final targetStatus = status ?? _statusFilter;
    if (_hasLoaded &&
        !force &&
        status == null &&
        repository.config.demoMode) {
      return;
    }
    _statusFilter = targetStatus;
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final result = await repository.fetchTriageCases(
        status: targetStatus,
        page: 1,
        limit: 20,
      );
      _cases = result.items;
      _pagination = result.pagination;
      _hasLoaded = true;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> loadMoreCases() async {
    if (_isLoadingMore || !hasMore || _pagination == null) return;
    _isLoadingMore = true;
    notifyListeners();
    try {
      final result = await repository.fetchTriageCases(
        status: _statusFilter,
        page: _pagination!.page + 1,
        limit: _pagination!.limit,
      );
      final existingIds = _cases.map((c) => c.id).toSet();
      _cases = [
        ..._cases,
        ...result.items.where((c) => !existingIds.contains(c.id)),
      ];
      _pagination = result.pagination;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoadingMore = false;
      notifyListeners();
    }
  }

  Future<TriageCaseModel?> loadCaseDetail(String scanId) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final detail = await repository.fetchTriageCase(scanId);
      _upsertCase(detail);
      return detail;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<TriageCaseModel?> submitReview({
    required String scanId,
    required String decision,
    required String verifiedDiagnosis,
    required String notes,
  }) async {
    _isSubmitting = true;
    _error = null;
    notifyListeners();
    try {
      final updated = await repository.submitReview(
        scanId: scanId,
        decision: decision,
        verifiedDiagnosis: verifiedDiagnosis,
        notes: notes,
      );
      _upsertCase(updated);
      return updated;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isSubmitting = false;
      notifyListeners();
    }
  }

  void _upsertCase(TriageCaseModel item) {
    final idx = _cases.indexWhere((c) => c.id == item.id);
    if (idx >= 0) {
      _cases = [
        ..._cases.sublist(0, idx),
        item,
        ..._cases.sublist(idx + 1),
      ];
    } else {
      _cases = [item, ..._cases];
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }

  void resetForSessionChange() {
    _cases = [];
    _pagination = null;
    _statusFilter = 'escalated';
    _isLoading = false;
    _isLoadingMore = false;
    _isSubmitting = false;
    _hasLoaded = false;
    _error = null;
    notifyListeners();
  }
}
