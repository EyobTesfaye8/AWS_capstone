import 'package:flutter/foundation.dart';

import '../../../../core/constants/roles.dart';
import '../../../../core/network/health_service.dart';
import '../../../../core/network/pagination_meta.dart';
import '../../../auth/data/models/user_model.dart';
import '../../data/models/system_metrics_model.dart';
import '../../data/repositories/admin_repository.dart';

class AdminProvider extends ChangeNotifier {
  AdminProvider({required this.repository, this.healthService});

  final AdminRepository repository;
  final HealthService? healthService;

  SystemMetricsModel? _metrics;
  BackendReadinessReport? _healthReport;
  List<UserModel> _users = [];
  PaginationMeta? _pagination;
  UserRole? _roleFilter;
  String _searchQuery = '';
  bool _isLoadingMetrics = false;
  bool _isLoadingUsers = false;
  bool _isLoadingMoreUsers = false;
  bool _isMutatingUser = false;
  String? _error;

  SystemMetricsModel? get metrics => _metrics;
  BackendReadinessReport? get healthReport => _healthReport;
  List<UserModel> get users => List.unmodifiable(_users);
  PaginationMeta? get pagination => _pagination;
  UserRole? get roleFilter => _roleFilter;
  String get searchQuery => _searchQuery;
  bool get isLoadingMetrics => _isLoadingMetrics;
  bool get isLoadingUsers => _isLoadingUsers;
  bool get isLoadingMoreUsers => _isLoadingMoreUsers;
  bool get isMutatingUser => _isMutatingUser;
  bool get hasMoreUsers => _pagination?.hasNextPage ?? false;
  String? get error => _error;

  Future<void> loadDashboard() async {
    _isLoadingMetrics = true;
    _error = null;
    notifyListeners();
    try {
      _metrics = await repository.fetchSystemMetrics();
      if (!repository.config.demoMode && healthService != null) {
        try {
          _healthReport = await healthService!.checkBackendHealth();
        } catch (_) {
          // Metrics succeeded; health endpoint check is supplemental.
        }
      }
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoadingMetrics = false;
      notifyListeners();
    }
  }

  Future<void> loadUsers({
    UserRole? roleFilter,
    bool clearRoleFilter = false,
    String? search,
  }) async {
    if (clearRoleFilter) {
      _roleFilter = null;
    } else if (roleFilter != null) {
      _roleFilter = roleFilter;
    }
    if (search != null) {
      _searchQuery = search;
    }

    _isLoadingUsers = true;
    _error = null;
    notifyListeners();
    try {
      final result = await repository.fetchUsers(
        page: 1,
        limit: 20,
        role: _roleFilter,
        search: _searchQuery,
      );
      _users = result.items;
      _pagination = result.pagination;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoadingUsers = false;
      notifyListeners();
    }
  }

  Future<void> loadMoreUsers() async {
    if (_isLoadingMoreUsers || !hasMoreUsers || _pagination == null) return;
    _isLoadingMoreUsers = true;
    notifyListeners();
    try {
      final result = await repository.fetchUsers(
        page: _pagination!.page + 1,
        limit: _pagination!.limit,
        role: _roleFilter,
        search: _searchQuery,
      );
      final existing = _users.map((u) => u.id).toSet();
      _users = [
        ..._users,
        ...result.items.where((u) => !existing.contains(u.id)),
      ];
      _pagination = result.pagination;
    } catch (e) {
      _error = e.toString();
    } finally {
      _isLoadingMoreUsers = false;
      notifyListeners();
    }
  }

  Future<UserModel?> createUser({
    required String name,
    required String email,
    required String password,
    required UserRole role,
  }) async {
    _isMutatingUser = true;
    _error = null;
    notifyListeners();
    try {
      final created = await repository.createUser(
        name: name,
        email: email,
        password: password,
        role: role,
      );
      _users = [created, ..._users];
      return created;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isMutatingUser = false;
      notifyListeners();
    }
  }

  Future<UserModel?> updateUser({
    required String userId,
    String? name,
    UserRole? role,
  }) async {
    _isMutatingUser = true;
    _error = null;
    notifyListeners();
    try {
      final updated = await repository.updateUser(
        userId: userId,
        name: name,
        role: role,
      );
      _users = _users.map((u) => u.id == updated.id ? updated : u).toList();
      return updated;
    } catch (e) {
      _error = e.toString();
      return null;
    } finally {
      _isMutatingUser = false;
      notifyListeners();
    }
  }

  Future<bool> deleteUser(String userId) async {
    _isMutatingUser = true;
    _error = null;
    notifyListeners();
    try {
      await repository.deleteUser(userId);
      _users = _users.where((u) => u.id != userId).toList();
      return true;
    } catch (e) {
      _error = e.toString();
      return false;
    } finally {
      _isMutatingUser = false;
      notifyListeners();
    }
  }

  void clearError() {
    _error = null;
    notifyListeners();
  }

  void resetForSessionChange() {
    _metrics = null;
    _healthReport = null;
    _users = [];
    _pagination = null;
    _roleFilter = null;
    _searchQuery = '';
    _isLoadingMetrics = false;
    _isLoadingUsers = false;
    _isLoadingMoreUsers = false;
    _isMutatingUser = false;
    _error = null;
    notifyListeners();
  }
}
