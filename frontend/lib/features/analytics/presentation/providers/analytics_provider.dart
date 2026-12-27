import 'package:flutter/foundation.dart';

import '../../data/models/outbreak_trend_model.dart';
import '../../data/models/risk_alert_model.dart';
import '../../data/repositories/analytics_repository.dart';

class AnalyticsProvider extends ChangeNotifier {
  AnalyticsProvider({required this.repository});

  final AnalyticsRepository repository;

  List<OutbreakTrendModel> _trends = [];
  List<DiseaseFrequencyModel> _frequencies = [];
  List<RegionRiskSummaryModel> _regions = [];
  List<RiskAlertModel> _alerts = [];
  int? _totalScans;
  String _selectedRegion = 'All regions';
  String _selectedCrop = 'All crops';
  String _selectedCondition = 'All conditions';
  int _selectedDays = 30;
  bool _isLoading = false;
  bool _isDemoData = false;
  String? _error;

  List<OutbreakTrendModel> get trends => List.unmodifiable(_trends);
  List<DiseaseFrequencyModel> get frequencies => List.unmodifiable(_frequencies);
  List<RegionRiskSummaryModel> get regions => List.unmodifiable(_regions);
  List<RiskAlertModel> get alerts => List.unmodifiable(_alerts);
  int? get totalScans => _totalScans;
  String get selectedRegion => _selectedRegion;
  String get selectedCrop => _selectedCrop;
  String get selectedCondition => _selectedCondition;
  int get selectedDays => _selectedDays;
  bool get isLoading => _isLoading;
  bool get isDemoData => _isDemoData;
  String? get error => _error;

  List<String> get availableRegions {
    final set = <String>{'All regions'};
    for (final r in _regions) {
      if (r.region.isNotEmpty) set.add(r.region);
    }
    for (final t in _trends) {
      if (t.region.isNotEmpty) set.add(t.region);
    }
    if (!set.contains(_selectedRegion)) set.add(_selectedRegion);
    return set.toList();
  }

  List<String> get availableConditions {
    final set = <String>{'All conditions'};
    for (final f in _frequencies) {
      if (f.label.isNotEmpty) set.add(f.label);
    }
    if (!set.contains(_selectedCondition)) set.add(_selectedCondition);
    return set.toList();
  }

  void setRegion(String value) {
    _selectedRegion = value;
    loadRegionalAnalytics();
  }

  void setCrop(String value) {
    _selectedCrop = value;
    loadRegionalAnalytics();
  }

  void setCondition(String value) {
    _selectedCondition = value;
    if (!repository.config.demoMode) {
      loadRegionalAnalytics();
    } else {
      notifyListeners();
    }
  }

  void setDays(int days) {
    _selectedDays = days;
    loadRegionalAnalytics();
  }

  Future<void> loadRegionalAnalytics() async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final bundle = await repository.fetchRegionalAnalytics(
        region: _selectedRegion,
        cropType: _selectedCrop,
        condition: _selectedCondition,
        days: _selectedDays,
      );
      _trends = bundle.trends;
      _frequencies = bundle.frequencies;
      _regions = bundle.regions;
      _alerts = bundle.alerts;
      _totalScans = bundle.totalScans;
      _isDemoData = bundle.isDemo;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void resetForSessionChange() {
    _trends = [];
    _frequencies = [];
    _regions = [];
    _alerts = [];
    _totalScans = null;
    _selectedRegion = 'All regions';
    _selectedCrop = 'All crops';
    _selectedCondition = 'All conditions';
    _selectedDays = 30;
    _isDemoData = false;
    _error = null;
    notifyListeners();
  }
}
