import 'package:flutter/foundation.dart';

import '../../../scan/data/models/scan_result_model.dart';
import '../../data/repositories/history_repository.dart';

class HistoryProvider extends ChangeNotifier {
  HistoryProvider({required this.repository});

  final HistoryRepository repository;

  List<ScanResultModel> _scans = [];
  bool _isLoading = false;
  bool _hasLoaded = false;
  String? _error;

  List<ScanResultModel> get scans => List.unmodifiable(_scans);
  bool get isLoading => _isLoading;
  bool get hasLoaded => _hasLoaded;
  String? get error => _error;

  List<ScanResultModel> scansForFarm(String? farmId, {String statusFilter = 'all'}) {
    return _scans.where((scan) {
      final matchesFarm = farmId == null || farmId.isEmpty || scan.farmId == farmId;
      final matchesStatus = statusFilter == 'all' ||
          scan.displayStatus.toLowerCase() == statusFilter.toLowerCase();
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

  Future<void> loadScans({bool force = false}) async {
    if (_hasLoaded && !force && repository.config.demoMode) return;
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      _scans = await repository.fetchScans();
      _hasLoaded = true;
    } catch (e) {
      _error = e.toString();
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
    _hasLoaded = false;
    _error = null;
    notifyListeners();
  }
}
