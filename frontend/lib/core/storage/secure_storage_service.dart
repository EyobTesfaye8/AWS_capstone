import 'package:flutter_secure_storage/flutter_secure_storage.dart';

class SecureStorageService {
  SecureStorageService({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();

  static const _tokenKey = 'agri_access_token';

  final FlutterSecureStorage _storage;
  String? _inMemoryFallback;

  Future<void> saveToken(String token) async {
    _inMemoryFallback = token;
    try {
      await _storage.write(key: _tokenKey, value: token);
    } catch (_) {
      // Fall back to session memory in environments without secure storage.
    }
  }

  Future<String?> readToken() async {
    try {
      final value = await _storage.read(key: _tokenKey);
      if (value != null && value.isNotEmpty) {
        _inMemoryFallback = value;
        return value;
      }
    } catch (_) {
      // Ignore platform channel errors in test/unsupported environments.
    }
    return _inMemoryFallback;
  }

  Future<void> clearToken() async {
    _inMemoryFallback = null;
    try {
      await _storage.delete(key: _tokenKey);
    } catch (_) {
      // Ignore platform channel errors in test/unsupported environments.
    }
  }
}
