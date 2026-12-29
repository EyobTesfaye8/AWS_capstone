import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../../core/constants/app_constants.dart';

class SettingsProvider extends ChangeNotifier {
  bool _notificationsEnabled = true;
  bool _outbreakAlertsEnabled = true;
  bool _weatherAlertsEnabled = true;
  String _temperatureUnit = 'C';
  String _languageCode = 'en';
  String _apiBaseUrl = '';

  bool get notificationsEnabled => _notificationsEnabled;
  bool get outbreakAlertsEnabled => _outbreakAlertsEnabled;
  bool get weatherAlertsEnabled => _weatherAlertsEnabled;
  String get temperatureUnit => _temperatureUnit;
  String get languageCode => _languageCode;
  bool get isAmharic => _languageCode == 'am';
  String get apiBaseUrl => _apiBaseUrl;

  Future<void> load(String defaultBaseUrl) async {
    _apiBaseUrl = defaultBaseUrl;
    try {
      final prefs = await SharedPreferences.getInstance();
      _notificationsEnabled =
          prefs.getBool(AppConstants.prefNotificationsEnabled) ?? true;
      _outbreakAlertsEnabled =
          prefs.getBool(AppConstants.prefOutbreakAlertsEnabled) ?? true;
      _weatherAlertsEnabled =
          prefs.getBool(AppConstants.prefWeatherAlertsEnabled) ?? true;
      _temperatureUnit =
          prefs.getString(AppConstants.prefTemperatureUnit) ?? 'C';
      _languageCode = prefs.getString('app_language_code') ?? 'en';
      final savedUrl = prefs.getString(AppConstants.prefApiBaseUrl);
      if (savedUrl != null && savedUrl.trim().isNotEmpty) {
        _apiBaseUrl = savedUrl.trim();
      }
    } catch (_) {
      // Keep defaults when prefs unavailable.
    }
    notifyListeners();
  }

  Future<void> setNotificationsEnabled(bool value) async {
    _notificationsEnabled = value;
    notifyListeners();
    await _saveBool(AppConstants.prefNotificationsEnabled, value);
  }

  Future<void> setOutbreakAlertsEnabled(bool value) async {
    _outbreakAlertsEnabled = value;
    notifyListeners();
    await _saveBool(AppConstants.prefOutbreakAlertsEnabled, value);
  }

  Future<void> setWeatherAlertsEnabled(bool value) async {
    _weatherAlertsEnabled = value;
    notifyListeners();
    await _saveBool(AppConstants.prefWeatherAlertsEnabled, value);
  }

  Future<void> setTemperatureUnit(String unit) async {
    _temperatureUnit = unit;
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(AppConstants.prefTemperatureUnit, unit);
    } catch (_) {}
  }

  Future<void> setLanguageCode(String code) async {
    final normalized = code == 'am' ? 'am' : 'en';
    if (_languageCode == normalized) return;
    _languageCode = normalized;
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString('app_language_code', normalized);
    } catch (_) {}
  }

  Future<void> setApiBaseUrl(String url) async {
    _apiBaseUrl = url.trim();
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(AppConstants.prefApiBaseUrl, _apiBaseUrl);
    } catch (_) {}
  }

  Future<void> _saveBool(String key, bool value) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(key, value);
    } catch (_) {}
  }
}
