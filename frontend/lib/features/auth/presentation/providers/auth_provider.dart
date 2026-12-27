import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../../core/config/app_config.dart';
import '../../../../core/constants/app_constants.dart';
import '../../../../core/constants/roles.dart';
import '../../data/models/user_model.dart';
import '../../data/repositories/auth_repository.dart';

class AuthProvider extends ChangeNotifier {
  AuthProvider({
    required this.repository,
    required this.config,
  });

  final AuthRepository repository;
  final AppConfig config;

  UserModel? _user;
  bool _initialized = false;
  bool _isLoading = false;
  bool _onboardingCompleted = false;
  String? _error;

  UserModel? get user => _user;
  bool get initialized => _initialized;
  bool get isLoading => _isLoading;
  bool get isAuthenticated => _user != null;
  bool get onboardingCompleted => _onboardingCompleted;
  bool get isDemoMode => config.demoMode;
  String? get error => _error;
  UserRole get role => _user?.role ?? UserRole.farmer;

  Future<void> bootstrap() async {
    if (_initialized) return;
    _isLoading = true;
    notifyListeners();

    try {
      final prefs = await SharedPreferences.getInstance();
      _onboardingCompleted = prefs.getBool(AppConstants.prefOnboardingDone) ?? false;
      final savedDemo = prefs.getBool(AppConstants.prefDemoMode);
      if (savedDemo != null) {
        config.demoMode = savedDemo;
      }
      final savedUrl = prefs.getString(AppConstants.prefApiBaseUrl);
      if (savedUrl != null && savedUrl.trim().isNotEmpty) {
        repository.apiClient.updateBaseUrl(savedUrl.trim());
      }
      final savedRole = UserRole.fromString(prefs.getString(AppConstants.prefDemoRole));

      final restored = await repository.restoreSession(demoRole: savedRole);
      _user = restored;
      _error = null;
    } catch (_) {
      _user = null;
      await repository.storage.clearToken();
    } finally {
      _isLoading = false;
      _initialized = true;
      notifyListeners();
    }
  }

  Future<void> completeOnboarding() async {
    _onboardingCompleted = true;
    notifyListeners();
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(AppConstants.prefOnboardingDone, true);
    } catch (_) {
      // Ignore persistence failures in restricted environments.
    }
  }

  Future<void> setDemoMode(bool enabled) async {
    config.demoMode = enabled;
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setBool(AppConstants.prefDemoMode, enabled);
    } catch (_) {
      // Ignore persistence failures.
    }
    notifyListeners();
  }

  Future<void> enterDemoWorkspace({UserRole role = UserRole.farmer}) async {
    await setDemoMode(true);
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final session = await repository.login(
        email: role == UserRole.agronomist
            ? 'agronomist@demo.agri'
            : role == UserRole.admin
                ? 'admin@demo.agri'
                : 'farmer@demo.agri',
        password: 'demo',
        demoRole: role,
      );
      _user = session.user;
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(AppConstants.prefDemoRole, role.value);
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<void> switchDemoRole(UserRole role) async {
    if (!config.demoMode || _user == null) return;
    _user = repository.demoUser(role: role);
    try {
      final prefs = await SharedPreferences.getInstance();
      await prefs.setString(AppConstants.prefDemoRole, role.value);
    } catch (_) {
      // Ignore persistence failures.
    }
    notifyListeners();
  }

  Future<bool> login({required String email, required String password}) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final session = await repository.login(email: email, password: password);
      _user = session.user;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  Future<bool> register({
    required String name,
    required String email,
    required String password,
  }) async {
    _isLoading = true;
    _error = null;
    notifyListeners();
    try {
      final session = await repository.register(
        name: name,
        email: email,
        password: password,
      );
      _user = session.user;
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void updateLocalProfileName(String newName) {
    if (_user == null || newName.trim().isEmpty) return;
    _user = _user!.copyWith(name: newName.trim());
    notifyListeners();
  }

  Future<void> logout() async {
    _isLoading = true;
    notifyListeners();
    try {
      await repository.logout();
      _user = null;
      _error = null;
    } finally {
      _isLoading = false;
      notifyListeners();
    }
  }

  void handleUnauthorized([String? errorCode]) {
    if (_user == null || config.demoMode) return;
    _user = null;
    _error = errorCode == 'TOKEN_EXPIRED'
        ? 'Your session has expired. Please sign in again.'
        : 'Your authentication session is no longer valid. Please sign in again.';
    repository.storage.clearToken();
    notifyListeners();
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }
}
