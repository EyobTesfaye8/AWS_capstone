import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../config/app_config.dart';
import '../storage/secure_storage_service.dart';
import 'api_exceptions.dart';
import 'auth_interceptor.dart';

class ApiClient {
  ApiClient({
    required AppConfig config,
    required SecureStorageService storage,
    void Function(String? errorCode)? onUnauthorized,
    Dio? dio,
  })  : _config = config,
        _dio = dio ??
            Dio(
              BaseOptions(
                baseUrl: config.apiBaseUrl,
                connectTimeout: config.connectTimeout,
                receiveTimeout: config.receiveTimeout,
                headers: const {'Accept': 'application/json'},
              ),
            ) {
    _dio.interceptors.add(
      AuthInterceptor(storage: storage, onUnauthorized: onUnauthorized),
    );
  }

  final AppConfig _config;
  final Dio _dio;

  AppConfig get config => _config;

  void updateBaseUrl(String baseUrl) {
    _config.apiBaseUrl = baseUrl;
    _dio.options.baseUrl = baseUrl;
  }

  Future<Map<String, dynamic>> get(
    String path, {
    Map<String, dynamic>? queryParameters,
  }) async {
    try {
      final response = await _dio.get<dynamic>(
        path,
        queryParameters: queryParameters,
      );
      return _ensureMap(response.data, statusCode: response.statusCode);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  /// Calls an endpoint relative to the server root origin (e.g. `/health/ready`)
  /// outside the `/api/v1` prefix. Accepts HTTP 503 for `/health/ready` so
  /// dependency readiness JSON can still be parsed.
  Future<({int statusCode, Map<String, dynamic> body})> getRootHealth(
    String path,
  ) async {
    final normalizedPath = path.startsWith('/') ? path : '/$path';
    final url = '${_config.healthBaseUrl}$normalizedPath';
    try {
      final response = await _dio.get<dynamic>(
        url,
        options: Options(
          validateStatus: (status) =>
              status != null && ((status >= 200 && status < 300) || status == 503),
        ),
      );
      return (
        statusCode: response.statusCode ?? 200,
        body: _ensureMap(response.data, statusCode: response.statusCode),
      );
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  Future<Map<String, dynamic>> post(
    String path, {
    Object? data,
    Map<String, dynamic>? queryParameters,
  }) async {
    try {
      final response = await _dio.post<dynamic>(
        path,
        data: data,
        queryParameters: queryParameters,
      );
      return _ensureMap(response.data, statusCode: response.statusCode);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  /// Sends a POST request expecting raw binary bytes (e.g. Amazon Polly MP3).
  Future<Uint8List> postBytes(
    String path, {
    Object? data,
  }) async {
    try {
      final response = await _dio.post<List<int>>(
        path,
        data: data,
        options: Options(
          responseType: ResponseType.bytes,
          headers: const {'Accept': 'audio/mpeg, application/octet-stream'},
        ),
      );
      final bytes = response.data ?? const <int>[];
      return Uint8List.fromList(bytes);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  Future<Map<String, dynamic>> patch(
    String path, {
    Object? data,
  }) async {
    try {
      final response = await _dio.patch<dynamic>(path, data: data);
      return _ensureMap(response.data, statusCode: response.statusCode);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  Future<Map<String, dynamic>> put(
    String path, {
    Object? data,
  }) async {
    try {
      final response = await _dio.put<dynamic>(path, data: data);
      return _ensureMap(response.data, statusCode: response.statusCode);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  Future<void> delete(String path) async {
    try {
      await _dio.delete<dynamic>(path);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  Future<Map<String, dynamic>> postMultipart(
    String path, {
    required FormData formData,
  }) async {
    try {
      final response = await _dio.post<dynamic>(
        path,
        data: formData,
        options: Options(contentType: 'multipart/form-data'),
      );
      return _ensureMap(response.data, statusCode: response.statusCode);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  Future<Map<String, dynamic>> putMultipart(
    String path, {
    required FormData formData,
  }) async {
    try {
      final response = await _dio.put<dynamic>(
        path,
        data: formData,
        options: Options(contentType: 'multipart/form-data'),
      );
      return _ensureMap(response.data, statusCode: response.statusCode);
    } on DioException catch (e) {
      throw ApiException.fromDioException(e);
    }
  }

  Map<String, dynamic> _ensureMap(dynamic data, {int? statusCode}) {
    if (statusCode == 204 || data == null || (data is String && data.isEmpty)) {
      return const <String, dynamic>{};
    }
    if (data is Map<String, dynamic>) {
      return data;
    }
    if (data is Map) {
      return Map<String, dynamic>.from(data);
    }
    return {'data': data};
  }
}
