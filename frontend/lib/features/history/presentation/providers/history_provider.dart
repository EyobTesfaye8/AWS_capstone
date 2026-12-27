import 'package:flutter/foundation.dart';

import '../../../../core/network/pagination_meta.dart';
import '../../../scan/data/models/scan_result_model.dart';
import '../../data/repositories/history_repository.dart';

class HistoryProvider extends ChangeNotifier {
  HistoryProvider({required this.repository});

  final HistoryRepository repository;

  List<ScanResultModel> _scans = [];
  PaginationMeta? _pagination;
  bool _isLoading = false;
  bool _isLoadingMore = false;
  bool _hasLoaded = false;
  String? _activeFarmId;
  String? _activeStatus;
  bool? _activeEscalated;
  String? _activeCropType;
  String? _error;

  List<ScanResultModel> get scans => List.unmodifiable(_scans);
  PaginationMeta? get pagination => _pagination;
  bool get isLoading => _isLoading;
  bool get isLoadingMore => _isLoadingMore;
  bool get hasMore => _pagination?.hasNextPage ?? false;
  bool get hasLoaded => _hasLoaded;
  String? get error => _error;

  List<ScanResultModel> scansForFarm(
    String? farmId, {
    String statusFilter = 'all',
  }) {
    return _scans.where((scan) {
      final matchesFarm =
          farmId == null || farmId.isEmpty || scan.farmId == farmId;
      final matchesStatus = statusFilter == 'all' ||
          scan.displayStatus.toLowerCase() == statusFilter.toLowerCase() ||
          scan.status.toLowerCase() == statusFilter.toLowerCase();
      return matchesFarm && matchesStatus;
    }).toList()
      ..sort((a, b) => b.createdAt.compareTo(a.createdAt));
  }

  ScanResultModel? scanById(String id) {
    for (final scan in _scans) {
      if (scan.id == id) return scan;
    }
    return null;
  }

  Future<void> loadScans({
    bool force = false,
    String? farmId,
    String? status,
    bool? needsExpertEscalation,
    String? cropType,
  }) async {
    if (_hasLoaded && !force && repository.config.demoMode) return;
    _isLoading = true;
    _error = null;
    _activeFarmId = farmId;
    _activeStatus = status;
    _activeEscalated = needsExpertEscalation;
    _activeCropType = cropType;
    notifyListeners();
    try {
      final result = await repository.fetchScansPage(
        farmId: farmId,
        status: status,
        needsExpertEscalation: needsExpertEscalation,
        cropType: cropType,
        page: 1,
        limit: 50,
      );
      _scans = result.items;
      _pagination = result.pagination;
      _hasLoaded = true;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> loadMoreScans() async {
    if (_isLoadingMore || !hasMore || _pagination == null) return;
    _isLoadingMore = true;
    notifyListeners();
    try {
      final result = await repository.fetchScansPage(
        farmId: _activeFarmId,
        status: _activeStatus,
        needsExpertEscalation: _activeEscalated,
        cropType: _activeCropType,
        page: _pagination!.page + 1,
        limit: _pagination!.limit,
      );
      final existingIds = _scans.map((s) => s.id).toSet();
      _scans = [
        ..._scans,
        ...result.items.where((s) => !existingIds.contains(s.id)),
      ];
      _pagination = result.pagination;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoadingMore = false;
      notifyListeners();
    }
  }

  Future<ScanResultModel?> loadScanDetail(String scanId) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final detail = await repository.fetchScanDetail(scanId);
      final idx = _scans.indexWhere((s) => s.id == detail.id);
      if (idx >= 0) {
        _scans = [
          ..._scans.sublist(0, idx),
          detail,
          ..._scans.sublist(idx + 1),
        ];
      } else {
        _scans = [detail, ..._scans];
      }
      return detail;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void prependScan(ScanResultModel scan) {
    _scans = [scan, ..._scans.where((s) => s.id != scan.id)];
    notifyListeners();
  }

  void resetForSessionChange() {
    _scans = [];
    _pagination = null;
    _hasLoaded = false;
    _isLoadingMore = false;
    _activeFarmId = null;
    _activeStatus = null;
    _activeEscalated = null;
    _activeCropType = null;
    _error = null;
    notifyListeners();
  }
}
