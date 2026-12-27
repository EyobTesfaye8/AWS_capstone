import 'package:flutter/material.dart';

import '../../../../core/constants/app_constants.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';

class HelpSupportScreen extends StatelessWidget {
  const HelpSupportScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'Help & Support', showBackButton: true),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
        children: [
          const Text(
            'Help & Support',
            style: TextStyle(
              fontSize: 30,
              fontWeight: FontWeight.w800,
              color: AppColors.ink,
              letterSpacing: -0.8,
            ),
          ),
          const SizedBox(height: 6),
          const Text(
            'Tips for accurate crop scans and working with your account.',
            style: TextStyle(fontSize: 13.5, color: AppColors.muted),
          ),
          const SizedBox(height: 18),
          Container(
            padding: const EdgeInsets.all(18),
            decoration: BoxDecoration(
              color: AppColors.primary,
              borderRadius: BorderRadius.circular(20),
            ),
            child: const Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Tips for better crop photos',
                  style: TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                  ),
                ),
                SizedBox(height: 10),
                _TipLine('Use bright, indirect natural daylight.'),
                _TipLine('Center a single affected leaf cleanly in the frame.'),
                _TipLine('Keep the camera steady to avoid motion blur.'),
                _TipLine('Upload JPEG or PNG images up to 10 MB.'),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Material(
            color: AppColors.surface,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(20),
              side: const BorderSide(color: AppColors.border),
            ),
            child: const Column(
              children: [
                _FaqItem(
                  question: 'What is Demo workspace mode?',
                  answer:
                      'Demo mode lets you explore every screen offline with clearly labeled simulated farms, scans, and regional analytics. Turn it off in Settings to connect to the live /api/v1 backend.',
                ),
                Divider(indent: 16, endIndent: 16),
                _FaqItem(
                  question: 'Why does a scan show "In review"?',
                  answer:
                      'When model confidence falls below 70%, the platform escalates the scan for agronomist verification and withholds dosage advice for safety.',
                ),
                Divider(indent: 16, endIndent: 16),
                _FaqItem(
                  question: 'Why do farmers see Crop Insights instead of Outbreak Analytics?',
                  answer:
                      'The backend restricts /api/v1/analytics/* endpoints to Agronomist and Admin roles. Farmers see personal insights computed strictly from their own scan history.',
                ),
                Divider(indent: 16, endIndent: 16),
                _FaqItem(
                  question: 'How do I reset a forgotten password?',
                  answer:
                      'Automated email password reset is not yet enabled on the backend API. Contact your project administrator to reset account credentials.',
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: AppColors.softGreen,
              borderRadius: BorderRadius.circular(16),
            ),
            child: const Text(
              AppConstants.advisoryDisclaimer,
              style: TextStyle(
                fontSize: 12.5,
                color: AppColors.primary,
                height: 1.45,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _TipLine extends StatelessWidget {
  const _TipLine(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.check_circle, color: AppColors.accent, size: 16),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(color: Color(0xFFE7F0E9), fontSize: 13),
            ),
          ),
        ],
      ),
    );
  }
}

class _FaqItem extends StatelessWidget {
  const _FaqItem({required this.question, required this.answer});
  final String question;
  final String answer;

  @override
  Widget build(BuildContext context) {
    return ExpansionTile(
      shape: const Border(),
      title: Text(
        question,
        style: const TextStyle(
          fontSize: 13.5,
          fontWeight: FontWeight.w700,
          color: AppColors.ink,
        ),
      ),
      childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
      children: [
        Align(
          alignment: Alignment.centerLeft,
          child: Text(
            answer,
            style: const TextStyle(
              fontSize: 12.5,
              height: 1.45,
              color: AppColors.muted,
            ),
          ),
        ),
      ],
    );
  }
}
