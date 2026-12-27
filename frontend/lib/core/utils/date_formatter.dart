import 'package:intl/intl.dart';

class DateFormatter {
  DateFormatter._();

  static final DateFormat _medium = DateFormat('MMM d, yyyy');
  static final DateFormat _short = DateFormat('MMM d');
  static final DateFormat _time = DateFormat('HH:mm');

  static String mediumDate(DateTime date) => _medium.format(date.toLocal());

  static String shortDate(DateTime date) => _short.format(date.toLocal());

  static String dateTime(DateTime date) {
    final local = date.toLocal();
    return '${_medium.format(local)} · ${_time.format(local)}';
  }

  static String relative(DateTime date) {
    final diff = DateTime.now().difference(date);
    if (diff.inMinutes < 1) return 'Just now';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    if (diff.inDays < 7) return '${diff.inDays}d ago';
    return mediumDate(date);
  }

  static String titleCase(String value) {
    if (value.isEmpty) return value;
    return value
        .replaceAll('_', ' ')
        .split(' ')
        .where((part) => part.isNotEmpty)
        .map((part) => '${part[0].toUpperCase()}${part.substring(1)}')
        .join(' ');
  }
}
