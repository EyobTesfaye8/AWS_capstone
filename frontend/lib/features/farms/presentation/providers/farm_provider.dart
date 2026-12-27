import 'package:flutter/foundation.dart';

import '../../../../core/network/pagination_meta.dart';
import '../../data/models/farm_model.dart';
import '../../data/repositories/farm_repository.dart';

class FarmProvider extends ChangeNotifier {
  FarmProvider({required this.repository});

  final FarmRepository repository;

  List<FarmModel> _farms = [];
  PaginationMeta? _pagination;
  String? _selectedFarmId;
  bool _isLoading = false;
  bool _isLoadingMore = false;
  bool _hasLoaded = false;
  String? _regionFilter;
  String? _cropFilter;
  String? _error;

  List<FarmModel> get farms => List.unmodifiable(_farms);
  PaginationMeta? get pagination => _pagination;
  bool get isLoading => _isLoading;
  bool get isLoadingMore => _isLoadingMore;
  bool get hasMore => _pagination?.hasNextPage ?? false;
  bool get hasLoaded => _hasLoaded;
  String? get error => _error;

  String? get selectedFarmId =>
      _selectedFarmId ?? (_farms.isNotEmpty ? _farms.first.id : null);

  FarmModel? get selectedFarm {
    final id = selectedFarmId;
    if (id == null) return null;
    for (final farm in _farms) {
      if (farm.id == id) return farm;
    }
    return _farms.isNotEmpty ? _farms.first : null;
  }

  FarmModel? farmById(String? id) {
    if (id == null) return null;
    for (final farm in _farms) {
      if (farm.id == id) return farm;
    }
    return null;
  }

  Future<void> loadFarms({
    bool force = false,
    String? region,
    String? cropType,
  }) async {
    if (_hasLoaded && !force && repository.config.demoMode) return;
    _isLoading = true;
    _error = null;
    _regionFilter = region;
    _cropFilter = cropType;
    notifyListeners();
    try {
      final result = await repository.fetchFarmsPage(
        page: 1,
        limit: 50,
        region: region,
        cropType: cropType,
      );
      _farms = result.items;
      _pagination = result.pagination;
      if (_selectedFarmId != null &&
          !_farms.any((f) => f.id == _selectedFarmId)) {
        _selectedFarmId = _farms.isNotEmpty ? _farms.first.id : null;
      } else if (_selectedFarmId == null && _farms.isNotEmpty) {
        _selectedFarmId = _farms.first.id;
      }
      _hasLoaded = true;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> loadMoreFarms() async {
    if (_isLoadingMore || !hasMore || _pagination == null) return;
    _isLoadingMore = true;
    notifyListeners();
    try {
      final nextPage = _pagination!.page + 1;
      final result = await repository.fetchFarmsPage(
        page: nextPage,
        limit: _pagination!.limit,
        region: _regionFilter,
        cropType: _cropFilter,
      );
      final existingIds = _farms.map((f) => f.id).toSet();
      _farms = [
        ..._farms,
        ...result.items.where((f) => !existingIds.contains(f.id)),
      ];
      _pagination = result.pagination;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoadingMore = false;
      notifyListeners();
    }
  }

  Future<FarmModel?> loadFarmById(String farmId) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final farm = await repository.fetchFarmById(farmId);
      final idx = _farms.indexWhere((f) => f.id == farm.id);
      if (idx >= 0) {
        _farms = [
          ..._farms.sublist(0, idx),
          farm,
          ..._farms.sublist(idx + 1),
        ];
      } else {
        _farms = [farm, ..._farms];
      }
      return farm;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void selectFarm(String? farmId) {
    if (_selectedFarmId == farmId) return;
    _selectedFarmId = farmId;
    notifyListeners();
  }

  Future<FarmModel?> addFarm(FarmModel draft) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final created = await repository.createFarm(draft);
      _farms = [created, ..._farms];
      _selectedFarmId = created.id;
      notifyListeners();
      return created;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<FarmModel?> updateFarm(FarmModel updated) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final saved = await repository.updateFarm(updated);
      _farms = _farms.map((f) => f.id == saved.id ? saved : f).toList();
      return saved;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<bool> deleteFarm(String farmId) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      await repository.deleteFarm(farmId);
      _farms = _farms.where((f) => f.id != farmId).toList();
      if (_selectedFarmId == farmId) {
        _selectedFarmId = _farms.isNotEmpty ? _farms.first.id : null;
      }
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void resetForSessionChange() {
    _farms = [];
    _pagination = null;
    _selectedFarmId = null;
    _hasLoaded = false;
    _isLoadingMore = false;
    _regionFilter = null;
    _cropFilter = null;
    _error = null;
    notifyListeners();
  }
}
