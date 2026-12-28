import 'package:dio/dio.dart';

import '../storage/secure_storage_service.dart';

class AuthInterceptor extends Interceptor {
  AuthInterceptor({
    required this.storage,
    this.onUnauthorized,
  });

  final SecureStorageService storage;
  final void Function(String? errorCode)? onUnauthorized;

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final token = await storage.readToken();
    if (token != null && token.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $token';
    }
    handler.next(options);
  }

  @override
  void onError(DioException err, ErrorInterceptorHandler handler) {
    final status = err.response?.statusCode;
    final path = err.requestOptions.path;
    final isPublicAuthCall = path.contains('/auth/login') ||
        path.contains('/auth/register') ||
        path.contains('/auth/logout');
    if (status == 401 && !isPublicAuthCall) {
      String? code;
      final data = err.response?.data;
      if (data is Map && data['error'] is Map) {
        code = (data['error'] as Map)['code']?.toString();
      }
      onUnauthorized?.call(code ?? 'UNAUTHORIZED');
    }
    handler.next(err);
  }
}
