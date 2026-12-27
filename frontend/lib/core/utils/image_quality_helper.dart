import '../constants/app_constants.dart';

/// Client-side upload checks aligned with `services/backend/src/middlewares/upload.middleware.ts`.
class ImageQualityHelper {
  ImageQualityHelper._();

  static const Set<String> allowedExtensions = {'jpg', 'jpeg', 'png'};

  static bool isSupportedFileName(String name) {
    final dot = name.lastIndexOf('.');
    if (dot < 0 || dot == name.length - 1) return true;
    final ext = name.substring(dot + 1).toLowerCase();
    return allowedExtensions.contains(ext);
  }

  static String? validateBytes(int lengthBytes, {String? fileName}) {
    if (lengthBytes <= 0) {
      return 'The selected image appears empty.';
    }
    if (lengthBytes > AppConstants.maxUploadBytes) {
      return 'Image exceeds the 10 MB upload limit.';
    }
    if (fileName != null && !isSupportedFileName(fileName)) {
      return 'Only JPEG and PNG crop images are supported.';
    }
    return null;
  }

  static String formatFileSize(int bytes) {
    if (bytes < 1024) return '$bytes B';
    if (bytes < 1024 * 1024) {
      return '${(bytes / 1024).toStringAsFixed(0)} KB';
    }
    return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  }
}
