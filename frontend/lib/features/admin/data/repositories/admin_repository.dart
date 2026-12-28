import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/constants/roles.dart';
import '../../../../core/network/api_client.dart';
import '../../../../core/network/pagination_meta.dart';
import '../../../auth/data/models/user_model.dart';
import '../models/system_metrics_model.dart';

class AdminRepository {
  AdminRepository({required this.apiClient, required this.config});

  final ApiClient apiClient;
  final AppConfig config;

  static List<UserModel> initialDemoUsers() {
    final now = DateTime.now();
    return [
      UserModel(
        id: 'demo-farmer-1',
        name: 'Aarav Mehta',
        email: 'farmer@demo.local',
        role: UserRole.farmer,
        createdAt: now.subtract(const Duration(days: 30)),
        isDemo: true,
      ),
      UserModel(
        id: 'demo-agronomist-1',
        name: 'Dr. Kavita Rao',
        email: 'agronomist@demo.local',
        role: UserRole.agronomist,
        createdAt: now.subtract(const Duration(days: 45)),
        isDemo: true,
      ),
      UserModel(
        id: 'demo-admin-1',
        name: 'Rohan Kulkarni',
        email: 'admin@demo.local',
        role: UserRole.admin,
        createdAt: now.subtract(const Duration(days: 60)),
        isDemo: true,
      ),
    ];
  }

  Future<SystemMetricsModel> fetchSystemMetrics() async {
    if (config.demoMode) {
      return SystemMetricsModel(
        uptimeSeconds: 3600,
        rssMb: 84.2,
        heapUsedMb: 42.6,
        heapTotalMb: 64.0,
        usersByRole: const {'farmer': 12, 'agronomist': 3, 'admin': 1},
        totalFarms: 18,
        totalScans: 42,
        scansLast24h: 6,
        openEscalations: 3,
        resolvedEscalations: 11,
        dependencies: const {
          'database': 'up',
          'cv_service': 'not_configured',
          'agent_service': 'not_configured',
          'rag_service': 'not_configured',
        },
        generatedAt: DateTime.now(),
        isDemo: true,
      );
    }

    final response = await apiClient.get(ApiEndpoints.systemMetrics);
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return SystemMetricsModel.fromJson(data);
  }

  Future<PaginatedResult<UserModel>> fetchUsers({
    int page = 1,
    int limit = 20,
    UserRole? role,
    String? search,
  }) async {
    if (config.demoMode) {
      final filtered = initialDemoUsers().where((u) {
        if (role != null && u.role != role) return false;
        if (search != null && search.trim().isNotEmpty) {
          final q = search.trim().toLowerCase();
          return u.name.toLowerCase().contains(q) ||
              u.email.toLowerCase().contains(q);
        }
        return true;
      }).toList();
      return PaginatedResult(
        items: filtered,
        pagination: PaginationMeta(
          page: 1,
          limit: filtered.isEmpty ? limit : filtered.length,
          total: filtered.length,
          totalPages: 1,
        ),
      );
    }

    final response = await apiClient.get(
      ApiEndpoints.users,
      queryParameters: {
        'page': page,
        'limit': limit,
        if (role != null) 'role': role.value,
        if (search != null && search.trim().isNotEmpty)
          'search': search.trim(),
      },
    );
    final raw = response['data'];
    final items = raw is List
        ? raw.whereType<Map<String, dynamic>>().map(UserModel.fromJson).toList()
        : const <UserModel>[];
    final pagination = PaginationMeta.fromJson(
      response['pagination'] as Map<String, dynamic>?,
    );
    return PaginatedResult(items: items, pagination: pagination);
  }

  Future<UserModel> fetchUserById(String userId) async {
    if (config.demoMode) {
      for (final u in initialDemoUsers()) {
        if (u.id == userId) return u;
      }
    }
    final response = await apiClient.get(ApiEndpoints.userById(userId));
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return UserModel.fromJson(data);
  }

  Future<UserModel> createUser({
    required String name,
    required String email,
    required String password,
    required UserRole role,
  }) async {
    if (config.demoMode) {
      return UserModel(
        id: 'demo-user-${DateTime.now().microsecondsSinceEpoch}',
        name: name.trim(),
        email: email.trim().toLowerCase(),
        role: role,
        createdAt: DateTime.now(),
        isDemo: true,
      );
    }

    final response = await apiClient.post(
      ApiEndpoints.users,
      data: {
        'name': name.trim(),
        'email': email.trim(),
        'password': password,
        'role': role.value,
      },
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return UserModel.fromJson(data);
  }

  Future<UserModel> updateUser({
    required String userId,
    String? name,
    UserRole? role,
  }) async {
    final payload = <String, dynamic>{
      if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
      if (role != null) 'role': role.value,
    };

    if (config.demoMode) {
      final existing = await fetchUserById(userId);
      return existing.copyWith(name: name?.trim(), role: role);
    }

    final response = await apiClient.patch(
      ApiEndpoints.userById(userId),
      data: payload,
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return UserModel.fromJson(data);
  }

  Future<void> deleteUser(String userId) async {
    if (config.demoMode) return;
    await apiClient.delete(ApiEndpoints.userById(userId));
  }
}
