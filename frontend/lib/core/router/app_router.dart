import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../features/admin/presentation/screens/admin_dashboard_screen.dart';
import '../../features/admin/presentation/screens/user_management_screen.dart';
import '../../features/analytics/presentation/screens/outbreak_dashboard_screen.dart';
import '../../features/auth/presentation/providers/auth_provider.dart';
import '../../features/auth/presentation/screens/forgot_password_screen.dart';
import '../../features/auth/presentation/screens/login_screen.dart';
import '../../features/auth/presentation/screens/onboarding_screen.dart';
import '../../features/auth/presentation/screens/register_screen.dart';
import '../../features/auth/presentation/screens/splash_screen.dart';
import '../../features/dashboard/presentation/screens/home_dashboard_screen.dart';
import '../../features/farms/data/models/farm_model.dart';
import '../../features/farms/presentation/providers/farm_provider.dart';
import '../../features/farms/presentation/screens/farm_detail_screen.dart';
import '../../features/farms/presentation/screens/farm_form_screen.dart';
import '../../features/farms/presentation/screens/farm_list_screen.dart';
import '../../features/history/presentation/screens/scan_detail_screen.dart';
import '../../features/history/presentation/screens/scan_history_screen.dart';
import '../../features/knowledge_base/presentation/screens/document_upload_screen.dart';
import '../../features/knowledge_base/presentation/screens/protocol_search_screen.dart';
import '../../features/notifications/presentation/screens/notifications_screen.dart';
import '../../features/profile/presentation/screens/profile_screen.dart';
import '../../features/scan/data/models/scan_result_model.dart';
import '../../features/scan/presentation/screens/camera_upload_screen.dart';
import '../../features/settings/presentation/screens/help_support_screen.dart';
import '../../features/settings/presentation/screens/settings_screen.dart';
import '../../features/triage/data/models/expert_review_model.dart';
import '../../features/triage/presentation/screens/triage_queue_screen.dart';
import '../../features/triage/presentation/screens/triage_review_screen.dart';
import '../widgets/app_shell.dart';

final GlobalKey<NavigatorState> rootNavigatorKey = GlobalKey<NavigatorState>();

GoRouter createAppRouter(AuthProvider authProvider, {String initialLocation = '/splash'}) {
  return GoRouter(
    navigatorKey: rootNavigatorKey,
    initialLocation: initialLocation,
    refreshListenable: authProvider,
    redirect: (context, state) {
      final location = state.matchedLocation;
      const publicRoutes = {
        '/splash',
        '/onboarding',
        '/login',
        '/register',
        '/forgot-password',
      };

      if (!authProvider.initialized) {
        return location == '/splash' ? null : '/splash';
      }

      if (!authProvider.isAuthenticated) {
        if (publicRoutes.contains(location)) return null;
        return authProvider.onboardingCompleted ? '/login' : '/onboarding';
      }

      if (location == '/login' || location == '/register' || location == '/splash') {
        return '/home';
      }

      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => const OnboardingScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/register',
        builder: (context, state) => const RegisterScreen(),
      ),
      GoRoute(
        path: '/forgot-password',
        builder: (context, state) => const ForgotPasswordScreen(),
      ),

      // Exactly 5 main navigation tabs preserving state via IndexedStack.
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return AppShell(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/home',
                builder: (context, state) => const HomeDashboardScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/farms',
                builder: (context, state) => const FarmListScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/scan',
                builder: (context, state) => const CameraUploadScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/history',
                builder: (context, state) => const ScanHistoryScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/insights',
                builder: (context, state) => const OutbreakDashboardScreen(),
              ),
            ],
          ),
        ],
      ),

      // Detail & secondary routes
      GoRoute(
        path: '/farms/new',
        builder: (context, state) => const FarmFormScreen(),
      ),
      GoRoute(
        path: '/farms/:farmId',
        builder: (context, state) => FarmDetailScreen(
          farmId: state.pathParameters['farmId'] ?? '',
          initialFarm: state.extra is FarmModel ? state.extra as FarmModel : null,
        ),
      ),
      GoRoute(
        path: '/farms/:farmId/edit',
        builder: (context, state) {
          final extra = state.extra;
          final farm = extra is FarmModel
              ? extra
              : context
                  .read<FarmProvider>()
                  .farmById(state.pathParameters['farmId']);
          return FarmFormScreen(existingFarm: farm);
        },
      ),
      GoRoute(
        path: '/history/:scanId',
        builder: (context, state) => ScanDetailScreen(
          scanId: state.pathParameters['scanId'] ?? '',
          initialScan: state.extra is ScanResultModel
              ? state.extra as ScanResultModel
              : null,
        ),
      ),
      GoRoute(
        path: '/notifications',
        builder: (context, state) => const NotificationsScreen(),
      ),
      GoRoute(
        path: '/profile',
        builder: (context, state) => const ProfileScreen(),
      ),
      GoRoute(
        path: '/settings',
        builder: (context, state) => const SettingsScreen(),
      ),
      GoRoute(
        path: '/help',
        builder: (context, state) => const HelpSupportScreen(),
      ),
      GoRoute(
        path: '/knowledge-base',
        builder: (context, state) => const ProtocolSearchScreen(),
      ),
      GoRoute(
        path: '/knowledge-base/upload',
        builder: (context, state) => const DocumentUploadScreen(),
      ),
      GoRoute(
        path: '/triage',
        builder: (context, state) => const TriageQueueScreen(),
      ),
      GoRoute(
        path: '/triage/:scanId',
        builder: (context, state) => TriageReviewScreen(
          scanId: state.pathParameters['scanId'] ?? '',
          initialCase: state.extra is TriageCaseModel
              ? state.extra as TriageCaseModel
              : null,
        ),
      ),
      GoRoute(
        path: '/admin',
        builder: (context, state) => const AdminDashboardScreen(),
      ),
      GoRoute(
        path: '/admin/users',
        builder: (context, state) => const UserManagementScreen(),
      ),
    ],
  );
}
