import '../../../../core/config/app_config.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/constants/roles.dart';
import '../../../../core/network/api_client.dart';
import '../../../../core/storage/secure_storage_service.dart';
import '../models/user_model.dart';

class AuthRepository {
  AuthRepository({
    required this.apiClient,
    required this.storage,
    required this.config,
  });

  final ApiClient apiClient;
  final SecureStorageService storage;
  final AppConfig config;

  UserModel demoUser({UserRole role = UserRole.farmer, String? name, String? email}) {
    switch (role) {
      case UserRole.agronomist:
        return UserModel(
          id: 'demo-agronomist-1',
          name: name ?? 'Dr. Maya Patel',
          email: email ?? 'agronomist@demo.agri',
          role: UserRole.agronomist,
          createdAt: DateTime(2026, 9, 12),
          isDemo: true,
        );
      case UserRole.admin:
        return UserModel(
          id: 'demo-admin-1',
          name: name ?? 'Admin User',
          email: email ?? 'admin@demo.agri',
          role: UserRole.admin,
          createdAt: DateTime(2026, 8, 1),
          isDemo: true,
        );
      case UserRole.farmer:
        return UserModel(
          id: 'demo-farmer-1',
          name: name ?? 'Aarav Mehta',
          email: email ?? 'farmer@demo.agri',
          role: UserRole.farmer,
          createdAt: DateTime(2026, 10, 4),
          isDemo: true,
        );
    }
  }

  Future<AuthSession> login({
    required String email,
    required String password,
    UserRole demoRole = UserRole.farmer,
  }) async {
    if (config.demoMode) {
      final user = demoUser(role: demoRole, email: email.trim());
      await storage.saveToken('demo-session-token');
      return AuthSession(token: 'demo-session-token', user: user);
    }

    final response = await apiClient.post(
      ApiEndpoints.login,
      data: {'email': email.trim().toLowerCase(), 'password': password},
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    final token = data['access_token']?.toString() ?? '';
    final userJson = (data['user'] as Map<String, dynamic>?) ?? const {};
    final user = UserModel.fromJson(userJson);
    await storage.saveToken(token);
    return AuthSession(token: token, user: user);
  }

  Future<AuthSession> register({
    required String name,
    required String email,
    required String password,
  }) async {
    if (config.demoMode) {
      final user = demoUser(
        role: UserRole.farmer,
        name: name.trim(),
        email: email.trim().toLowerCase(),
      );
      await storage.saveToken('demo-session-token');
      return AuthSession(token: 'demo-session-token', user: user);
    }

    final response = await apiClient.post(
      ApiEndpoints.register,
      data: {
        'name': name.trim(),
        'email': email.trim().toLowerCase(),
        'password': password,
      },
    );
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    final token = data['access_token']?.toString() ?? '';
    final userJson = (data['user'] as Map<String, dynamic>?) ?? const {};
    final user = UserModel.fromJson(userJson);
    await storage.saveToken(token);
    return AuthSession(token: token, user: user);
  }

  Future<UserModel?> restoreSession({UserRole demoRole = UserRole.farmer}) async {
    final token = await storage.readToken();
    if (token == null || token.isEmpty) return null;

    if (config.demoMode || token == 'demo-session-token') {
      return demoUser(role: demoRole);
    }

    try {
      final response = await apiClient.get(ApiEndpoints.me);
      final data = (response['data'] as Map<String, dynamic>?) ?? response;
      return UserModel.fromJson(data);
    } catch (_) {
      await storage.clearToken();
      return null;
    }
  }

  Future<UserModel> fetchCurrentUser() async {
    final response = await apiClient.get(ApiEndpoints.me);
    final data = (response['data'] as Map<String, dynamic>?) ?? response;
    return UserModel.fromJson(data);
  }

  Future<void> logout() async {
    if (!config.demoMode) {
      try {
        await apiClient.post(ApiEndpoints.logout);
      } catch (_) {
        // Always discard local token even if server is unreachable or returns 401.
      }
    }
    await storage.clearToken();
  }
}
