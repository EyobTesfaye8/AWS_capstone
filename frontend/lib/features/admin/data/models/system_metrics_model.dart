class SystemMetricsModel {
  const SystemMetricsModel({
    required this.uptimeSeconds,
    required this.rssMb,
    required this.heapUsedMb,
    required this.heapTotalMb,
    required this.usersByRole,
    required this.totalFarms,
    required this.totalScans,
    required this.scansLast24h,
    required this.openEscalations,
    required this.resolvedEscalations,
    required this.dependencies,
    this.generatedAt,
    this.isDemo = false,
  });

  final int uptimeSeconds;
  final double rssMb;
  final double heapUsedMb;
  final double heapTotalMb;
  final Map<String, int> usersByRole;
  final int totalFarms;
  final int totalScans;
  final int scansLast24h;
  final int openEscalations;
  final int resolvedEscalations;
  final Map<String, String> dependencies;
  final DateTime? generatedAt;
  final bool isDemo;

  factory SystemMetricsModel.fromJson(Map<String, dynamic> json) {
    final memory = (json['memory_mb'] as Map?) ?? const {};
    final counts = (json['counts'] as Map?) ?? const {};
    final rawUsers = (counts['users_by_role'] as Map?) ?? const {};
    final rawDeps = (json['dependencies'] as Map?) ?? const {};

    final usersMap = <String, int>{};
    rawUsers.forEach((k, v) {
      usersMap[k.toString()] = (v as num?)?.toInt() ?? 0;
    });

    final depsMap = <String, String>{};
    rawDeps.forEach((k, v) {
      depsMap[k.toString()] = v?.toString() ?? 'unknown';
    });

    return SystemMetricsModel(
      uptimeSeconds: (json['uptime_seconds'] as num?)?.toInt() ?? 0,
      rssMb: (memory['rss'] as num?)?.toDouble() ?? 0,
      heapUsedMb: (memory['heap_used'] as num?)?.toDouble() ?? 0,
      heapTotalMb: (memory['heap_total'] as num?)?.toDouble() ?? 0,
      usersByRole: usersMap,
      totalFarms: (counts['total_farms'] as num?)?.toInt() ?? 0,
      totalScans: (counts['total_scans'] as num?)?.toInt() ?? 0,
      scansLast24h: (counts['scans_last_24h'] as num?)?.toInt() ?? 0,
      openEscalations: (counts['open_escalations'] as num?)?.toInt() ?? 0,
      resolvedEscalations:
          (counts['resolved_escalations'] as num?)?.toInt() ?? 0,
      dependencies: depsMap,
      generatedAt: json['generated_at'] != null
          ? DateTime.tryParse(json['generated_at'].toString())
          : null,
    );
  }
}
