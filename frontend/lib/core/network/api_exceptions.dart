import 'package:dio/dio.dart';

class ApiException implements Exception {
  ApiException({
    required this.message,
    this.code,
    this.statusCode,
    this.details,
    this.requestId,
    this.isNetworkError = false,
  });

  final String message;
  final String? code;
  final int? statusCode;
  final dynamic details;
  final String? requestId;
  final bool isNetworkError;

  bool get isUnauthorized =>
      statusCode == 401 || code == 'UNAUTHORIZED' || code == 'TOKEN_EXPIRED';

  bool get isTokenExpired => code == 'TOKEN_EXPIRED';

  bool get isForbidden => statusCode == 403 || code == 'FORBIDDEN';

  bool get isNotFound => statusCode == 404 || code == 'NOT_FOUND';

  bool get isConflict => statusCode == 409 || code == 'CONFLICT';

  bool get isImageQualityRejected =>
      statusCode == 422 || code == 'IMAGE_QUALITY_REJECTED';

  bool get isRateLimited => statusCode == 429 || code == 'RATE_LIMITED';

  bool get isServiceUnavailable =>
      statusCode == 502 ||
      statusCode == 503 ||
      statusCode == 504 ||
      code == 'UPSTREAM_BAD_RESPONSE' ||
      code == 'UPSTREAM_UNAVAILABLE' ||
      code == 'UPSTREAM_NOT_CONFIGURED' ||
      code == 'UPSTREAM_TIMEOUT';

  String? get qualityIssue {
    if (details is Map) {
      return (details as Map)['quality_issue']?.toString();
    }
    return null;
  }

  List<String> get validationMessages {
    if (details is! List) return const [];
    final out = <String>[];
    for (final item in details as List) {
      if (item is Map) {
        final path = item['path']?.toString();
        final msg = item['message']?.toString();
        if (msg != null && msg.isNotEmpty) {
          out.add(path != null && path.isNotEmpty ? '$path: $msg' : msg);
        }
      }
    }
    return out;
  }

  factory ApiException.fromDioException(DioException error) {
    final response = error.response;
    final statusCode = response?.statusCode;
    final data = response?.data;

    String? serverMessage;
    String? serverCode;
    dynamic serverDetails;
    String? serverRequestId;

    if (data is Map) {
      final errObj = data['error'];
      if (errObj is Map) {
        serverMessage = errObj['message']?.toString();
        serverCode = errObj['code']?.toString();
        serverDetails = errObj['details'];
        serverRequestId = errObj['request_id']?.toString();
      } else if (data['message'] != null) {
        serverMessage = data['message'].toString();
        serverCode = data['code']?.toString();
      }
    }

    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
        return ApiException(
          message: 'Request timed out. Please check your connection.',
          code: serverCode ?? 'UPSTREAM_TIMEOUT',
          statusCode: statusCode,
          details: serverDetails,
          requestId: serverRequestId,
          isNetworkError: true,
        );
      case DioExceptionType.connectionError:
        return ApiException(
          message:
              'Unable to reach the Agri Intelligence server. Please check your connection.',
          code: serverCode ?? 'CONNECTION_ERROR',
          statusCode: statusCode,
          details: serverDetails,
          requestId: serverRequestId,
          isNetworkError: true,
        );
      case DioExceptionType.badResponse:
        final normalizedCode = serverCode ?? _defaultCodeForStatus(statusCode);
        final resolvedMessage = _buildUserMessage(
          statusCode: statusCode,
          code: normalizedCode,
          serverMessage: serverMessage,
          details: serverDetails,
        );
        return ApiException(
          message: resolvedMessage,
          code: normalizedCode,
          statusCode: statusCode,
          details: serverDetails,
          requestId: serverRequestId,
        );
      default:
        return ApiException(
          message: serverMessage?.trim().isNotEmpty == true
              ? serverMessage!
              : 'An unexpected network error occurred. Please check your connection.',
          code: serverCode ?? 'UNKNOWN',
          statusCode: statusCode,
          details: serverDetails,
          requestId: serverRequestId,
          isNetworkError: true,
        );
    }
  }

  static String _defaultCodeForStatus(int? statusCode) {
    switch (statusCode) {
      case 400:
        return 'VALIDATION_ERROR';
      case 401:
        return 'UNAUTHORIZED';
      case 403:
        return 'FORBIDDEN';
      case 404:
        return 'NOT_FOUND';
      case 409:
        return 'CONFLICT';
      case 413:
        return 'FILE_TOO_LARGE';
      case 415:
        return 'UNSUPPORTED_MEDIA_TYPE';
      case 422:
        return 'IMAGE_QUALITY_REJECTED';
      case 429:
        return 'RATE_LIMITED';
      case 502:
        return 'UPSTREAM_BAD_RESPONSE';
      case 503:
        return 'UPSTREAM_UNAVAILABLE';
      case 504:
        return 'UPSTREAM_TIMEOUT';
      default:
        return 'SERVER_ERROR';
    }
  }

  static String _buildUserMessage({
    required int? statusCode,
    required String code,
    required String? serverMessage,
    required dynamic details,
  }) {
    final trimmed = serverMessage?.trim();

    if (code == 'TOKEN_EXPIRED') {
      return 'Your session has expired. Please sign in again.';
    }
    if (statusCode == 401 || code == 'UNAUTHORIZED') {
      return (trimmed != null && trimmed.isNotEmpty)
          ? trimmed
          : 'Authentication required. Please sign in again.';
    }
    if (statusCode == 403 || code == 'FORBIDDEN') {
      return (trimmed != null && trimmed.isNotEmpty)
          ? trimmed
          : 'You do not have permission to perform this action.';
    }
    if (statusCode == 404 || code == 'NOT_FOUND') {
      return (trimmed != null && trimmed.isNotEmpty)
          ? trimmed
          : 'The requested item was not found.';
    }
    if (statusCode == 409 || code == 'CONFLICT') {
      return (trimmed != null && trimmed.isNotEmpty)
          ? trimmed
          : 'This action conflicts with existing data.';
    }
    if (statusCode == 413 || code == 'FILE_TOO_LARGE') {
      return (trimmed != null && trimmed.isNotEmpty)
          ? trimmed
          : 'The uploaded file exceeds the maximum allowed size.';
    }
    if (statusCode == 415 ||
        code == 'UNSUPPORTED_IMAGE_TYPE' ||
        code == 'UNSUPPORTED_DOCUMENT_TYPE' ||
        code == 'UNSUPPORTED_MEDIA_TYPE') {
      return (trimmed != null && trimmed.isNotEmpty)
          ? trimmed
          : 'Unsupported file format.';
    }
    if (statusCode == 422 || code == 'IMAGE_QUALITY_REJECTED') {
      final issue = details is Map ? details['quality_issue']?.toString() : null;
      if (trimmed != null && trimmed.isNotEmpty) {
        return issue != null && issue.isNotEmpty && !trimmed.contains(issue)
            ? '$trimmed ($issue)'
            : trimmed;
      }
      return issue != null && issue.isNotEmpty
          ? 'Photo rejected for quality: $issue. Please retake a clearer photo.'
          : 'Photo quality was rejected. Please upload a clearer leaf photo.';
    }
    if (statusCode == 429 || code == 'RATE_LIMITED') {
      return 'Too many requests right now. Please wait a moment and try again.';
    }
    if (statusCode == 502 || code == 'UPSTREAM_BAD_RESPONSE') {
      return 'An analysis service returned an unexpected response. Please try again later.';
    }
    if (code == 'TRANSLATE_UNAVAILABLE') {
      return (trimmed != null && trimmed.isNotEmpty)
          ? trimmed
          : 'Translation service is temporarily unavailable. Check AWS Translate permissions and region.';
    }
    if (statusCode == 503 ||
        code == 'UPSTREAM_UNAVAILABLE' ||
        code == 'UPSTREAM_NOT_CONFIGURED') {
      return code == 'UPSTREAM_NOT_CONFIGURED'
          ? 'This analysis service is not configured on the server yet.'
          : 'The analysis service is temporarily unavailable. Please try again shortly.';
    }
    if (statusCode == 504 || code == 'UPSTREAM_TIMEOUT') {
      return 'The analysis service timed out. Please try again.';
    }
    if (statusCode == 400 || code == 'VALIDATION_ERROR') {
      final detailMsg = _firstValidationDetail(details);
      if (trimmed != null && trimmed.isNotEmpty) {
        return detailMsg != null ? '$trimmed: $detailMsg' : trimmed;
      }
      return detailMsg ?? 'Please check the submitted information and try again.';
    }
    if (statusCode != null && statusCode >= 500) {
      return 'The server encountered an unexpected issue ($statusCode). Please try again.';
    }
    if (trimmed != null && trimmed.isNotEmpty) {
      return trimmed;
    }
    return 'Request failed (${statusCode ?? 'unknown'}). Please try again.';
  }

  static String? _firstValidationDetail(dynamic details) {
    if (details is! List || details.isEmpty) return null;
    final first = details.first;
    if (first is Map) {
      final path = first['path']?.toString();
      final msg = first['message']?.toString();
      if (msg != null && msg.isNotEmpty) {
        return path != null && path.isNotEmpty ? '$path - $msg' : msg;
      }
    }
    return null;
  }

  @override
  String toString() => message;
}
