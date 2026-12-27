import '../constants/roles.dart';

class RoleGuard {
  RoleGuard._();

  static bool canAccess({
    required UserRole userRole,
    required Set<UserRole> allowedRoles,
  }) {
    return allowedRoles.contains(userRole);
  }

  static String restrictedMessage(String featureName, String requiredRoles) {
    return '$featureName requires $requiredRoles access on the backend API.';
  }
}
