enum UserRole {
  farmer('farmer', 'Farmer'),
  agronomist('agronomist', 'Agronomist'),
  admin('admin', 'Administrator');

  const UserRole(this.value, this.displayName);

  final String value;
  final String displayName;

  bool get isFarmer => this == UserRole.farmer;
  bool get isAgronomist => this == UserRole.agronomist;
  bool get isAdmin => this == UserRole.admin;

  /// Matches backend RBAC on `/api/v1/analytics/*` and `/api/v1/triage`.
  bool get canAccessRegionalAnalytics =>
      this == UserRole.agronomist || this == UserRole.admin;

  bool get canAccessTriage =>
      this == UserRole.agronomist || this == UserRole.admin;

  /// Only agronomists can submit expert reviews; admins have read-only triage access.
  bool get canSubmitTriageReview => this == UserRole.agronomist;

  bool get canSearchProtocols =>
      this == UserRole.agronomist || this == UserRole.admin;

  bool get canManageKnowledgeDocs => this == UserRole.admin;

  bool get canAccessAdmin => this == UserRole.admin;

  static UserRole fromString(String? raw) {
    switch (raw?.toLowerCase()) {
      case 'agronomist':
        return UserRole.agronomist;
      case 'admin':
        return UserRole.admin;
      default:
        return UserRole.farmer;
    }
  }
}
