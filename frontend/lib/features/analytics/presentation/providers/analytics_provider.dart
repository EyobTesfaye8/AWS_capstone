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
  String get selectedRegion => _selectedRegion;
  String get selectedCrop => _selectedCrop;
  String get selectedCondition => _selectedCondition;
  int get selectedDays => _selectedDays;
  bool get isLoading => _isLoading;
  bool get isDemoData => _isDemoData;
  String? get error => _error;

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
    notifyListeners();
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
      _isDemoData = bundle.isDemo;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }
}
