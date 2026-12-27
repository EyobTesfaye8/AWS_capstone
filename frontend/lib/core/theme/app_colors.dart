import 'package:flutter/material.dart';

/// Core color palette matching the Agri Intelligence Figma/Stitch screens.
class AppColors {
  AppColors._();

  // Brand palette
  static const Color primary = Color(0xFF245B43);
  static const Color primaryDark = Color(0xFF1A4633);
  static const Color background = Color(0xFFF7F8F4);
  static const Color surface = Color(0xFFFFFFFF);
  static const Color accent = Color(0xFFE9D8A6);
  static const Color muted = Color(0xFF78847B);
  static const Color softGreen = Color(0xFFEAF1E9);
  static const Color ink = Color(0xFF26372D);

  // Borders & dividers
  static const Color border = Color(0xFFE5EAE3);
  static const Color borderStrong = Color(0xFFDCE5DA);

  // Semantic statuses (matching Scan History & Notifications screenshots)
  static const Color diagnosedBg = Color(0xFFEAF1E9);
  static const Color diagnosedFg = Color(0xFF245B43);
  static const Color healthyBg = Color(0xFFE6F4EA);
  static const Color healthyFg = Color(0xFF1E6F47);
  static const Color warningBg = Color(0xFFFEF6E7);
  static const Color warningFg = Color(0xFF975A16);
  static const Color warningDot = Color(0xFFE09F3E);
  static const Color dangerBg = Color(0xFFFCECEC);
  static const Color dangerFg = Color(0xFFA63232);

  // Chart series
  static const Color chartSecondary = Color(0xFF6B9E78);
  static const Color chartFillTop = Color(0x28245B43);
  static const Color chartFillBottom = Color(0x02245B43);

  // Disabled CTA
  static const Color disabledButton = Color(0xFFB0C2B7);
}
