import 'package:dio/dio.dart';

class ApiException implements Exception {
  ApiException({
    required this.message,
    this.code,
    this.statusCode,
    this.isNetworkError = false,
  });

  final String message;
  final String? code;
  final int? statusCode;
  final bool isNetworkError;

  factory ApiException.fromDioException(DioException error) {
    final response = error.response;
    final data = response?.data;
    String? serverMessage;
    String? serverCode;

    if (data is Map<String, dynamic>) {
      final errObj = data['error'];
      if (errObj is Map<String, dynamic>) {
        serverMessage = errObj['message']?.toString();
        serverCode = errObj['code']?.toString();
      } else if (data['message'] != null) {
        serverMessage = data['message'].toString();
      }
    }

    if (serverMessage != null && serverMessage.trim().isNotEmpty) {
      return ApiException(
        message: serverMessage,
        code: serverCode,
        statusCode: response?.statusCode,
      );
    }

    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return ApiException(
          message: 'Request timed out. Please check your connection.',
          code: 'TIMEOUT',
          isNetworkError: true,
        );
      case DioExceptionType.connectionError:
        return ApiException(
          message:
              'Unable to reach the Agri Intelligence server. Check API URL or switch to Demo Mode.',
          code: 'CONNECTION_ERROR',
          isNetworkError: true,
        );
      case DioExceptionType.badResponse:
        final code = response?.statusCode;
        if (code == 401) {
          return ApiException(
            message: 'Your session has expired. Please sign in again.',
            code: 'UNAUTHORIZED',
            statusCode: 401,
          );
        }
        if (code == 403) {
          return ApiException(
            message: 'You do not have permission to access this resource.',
            code: 'FORBIDDEN',
            statusCode: 403,
          );
        }
        return ApiException(
          message: 'Server returned an unexpected error (${code ?? 'unknown'}).',
          code: 'SERVER_ERROR',
          statusCode: code,
        );
      default:
        return ApiException(
          message: error.message ?? 'An unexpected network error occurred.',
          code: 'UNKNOWN',
          isNetworkError: true,
        );
    }
  }

  @override
  String toString() => message;
}
