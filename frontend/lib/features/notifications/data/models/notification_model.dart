enum NotificationKind { alert, scan, review, system }

class AppNotification {
  const AppNotification({
    required this.id,
    required this.title,
    required this.message,
    required this.timestamp,
    required this.kind,
    this.isRead = false,
    this.isDemo = false,
  });

  final String id;
  final String title;
  final String message;
  final DateTime timestamp;
  final NotificationKind kind;
  final bool isRead;
  final bool isDemo;

  AppNotification copyWith({bool? isRead}) {
    return AppNotification(
      id: id,
      title: title,
      message: message,
      timestamp: timestamp,
      kind: kind,
      isRead: isRead ?? this.isRead,
      isDemo: isDemo,
    );
  }
}
