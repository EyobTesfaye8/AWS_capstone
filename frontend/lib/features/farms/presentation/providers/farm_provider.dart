import 'package:flutter/foundation.dart';

import '../../data/models/farm_model.dart';
import '../../data/repositories/farm_repository.dart';

class FarmProvider extends ChangeNotifier {
  FarmProvider({required this.repository});

  final FarmRepository repository;

  List<FarmModel> _farms = [];
  String? _selectedFarmId;
  bool _isLoading = false;
  bool _hasLoaded = false;
  String? _error;

  List<FarmModel> get farms => List.unmodifiable(_farms);
  bool get isLoading => _isLoading;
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

  Future<void> loadFarms({bool force = false}) async {
    if (_hasLoaded && !force && repository.config.demoMode) return;
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      _farms = await repository.fetchFarms();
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
    _selectedFarmId = null;
    _hasLoaded = false;
    _error = null;
    notifyListeners();
  }
}
