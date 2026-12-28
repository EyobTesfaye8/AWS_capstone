import 'package:flutter/foundation.dart';

import '../../data/models/notification_model.dart';

class NotificationsProvider extends ChangeNotifier {
  NotificationsProvider() {
    _items = _initialLocalAlerts();
  }

  late List<AppNotification> _items;

  List<AppNotification> get items => List.unmodifiable(_items);
  int get unreadCount => _items.where((item) => !item.isRead).length;
  bool get hasUnread => unreadCount > 0;

  static List<AppNotification> _initialLocalAlerts() {
    final now = DateTime.now();
    return [
      AppNotification(
        id: 'notif-1',
        title: 'Early blight watch · Nashik, Maharashtra',
        message:
            'Demo notification: Elevated humidity forecast this week. Inspect lower tomato leaves early.',
        timestamp: now.subtract(const Duration(hours: 2)),
        kind: NotificationKind.alert,
        isDemo: true,
      ),
      AppNotification(
        id: 'notif-2',
        title: 'Uncertain scan awaiting expert review',
        message:
            'Demo notification: Your Green Valley Farm scan (62% confidence) is flagged as in review.',
        timestamp: now.subtract(const Duration(days: 1)),
        kind: NotificationKind.review,
        isDemo: true,
      ),
      AppNotification(
        id: 'notif-3',
        title: 'Backend notifications not yet exposed',
        message:
            'Alerts shown here are stored locally on this device until a notifications API endpoint is added.',
        timestamp: now.subtract(const Duration(days: 2)),
        kind: NotificationKind.system,
        isRead: true,
        isDemo: false,
      ),
    ];
  }

  void addLocalNotification({
    required String title,
    required String message,
    NotificationKind kind = NotificationKind.scan,
    bool isDemo = false,
  }) {
    _items = [
      AppNotification(
        id: 'notif-${DateTime.now().microsecondsSinceEpoch}',
        title: title,
        message: message,
        timestamp: DateTime.now(),
        kind: kind,
        isDemo: isDemo,
      ),
      ..._items,
    ];
    notifyListeners();
  }

  void markRead(String id) {
    _items = _items
        .map((n) => n.id == id ? n.copyWith(isRead: true) : n)
        .toList();
    notifyListeners();
  }

  void markAllRead() {
    _items = _items.map((n) => n.copyWith(isRead: true)).toList();
    notifyListeners();
  }
}
