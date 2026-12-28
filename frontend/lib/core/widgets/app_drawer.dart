import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../features/auth/presentation/providers/auth_provider.dart';
import '../../features/triage/presentation/providers/triage_provider.dart';
import '../constants/app_constants.dart';
import '../theme/app_colors.dart';

class AppDrawer extends StatelessWidget {
  const AppDrawer({super.key, required this.activeRoute});

  final String activeRoute;

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final triage = context.watch<TriageProvider>();
    final role = auth.role;
    final triageBadge = !role.canAccessTriage
        ? null
        : (triage.hasLoaded
            ? (triage.openEscalationCount > 0
                ? '${triage.openEscalationCount}'
                : null)
            : (auth.isDemoMode ? '2' : null));

    return Drawer(
      width: 280,
      backgroundColor: AppColors.surface,
      child: SafeArea(
        child: Column(
          children: [
            // Brand header matching Figma drawer screenshot
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 16, 16),
              child: Row(
                children: [
                  Container(
                    width: 40,
                    height: 40,
                    decoration: BoxDecoration(
                      color: AppColors.primary,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: const Icon(
                      Icons.eco_rounded,
                      color: Colors.white,
                      size: 22,
                    ),
                  ),
                  const SizedBox(width: 12),
                  const Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          AppConstants.appName,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: AppColors.ink,
                            letterSpacing: -0.2,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                        SizedBox(height: 1),
                        Text(
                          AppConstants.appSubtitle,
                          style: TextStyle(
                            fontSize: 11,
                            color: AppColors.muted,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                children: [
                  const _DrawerSectionLabel('WORKSPACE'),
                  _DrawerTile(
                    icon: Icons.grid_view_rounded,
                    label: 'Overview',
                    selected: activeRoute == '/home',
                    onTap: () => _go(context, '/home'),
                  ),
                  _DrawerTile(
                    icon: Icons.center_focus_weak_rounded,
                    label: 'New Scan',
                    selected: activeRoute == '/scan',
                    onTap: () => _go(context, '/scan'),
                  ),
                  _DrawerTile(
                    icon: Icons.history_rounded,
                    label: 'Scan History',
                    selected: activeRoute == '/history',
                    onTap: () => _go(context, '/history'),
                  ),
                  _DrawerTile(
                    icon: Icons.warehouse_outlined,
                    label: 'My Farms',
                    selected: activeRoute == '/farms',
                    onTap: () => _go(context, '/farms'),
                  ),
                  if (role.canAccessTriage || role.canAccessRegionalAnalytics) ...[
                    const SizedBox(height: 16),
                    const _DrawerSectionLabel('SPECIALIST (WEB PREFERRED)'),
                    if (role.canAccessTriage)
                      _DrawerTile(
                        icon: Icons.inbox_outlined,
                        label: 'Expert Triage',
                        badge: triageBadge,
                        selected: activeRoute == '/triage',
                        onTap: () => _push(context, '/triage'),
                      ),
                    if (role.canAccessRegionalAnalytics)
                      _DrawerTile(
                        icon: Icons.show_chart_rounded,
                        label: 'Outbreak Analytics',
                        selected: activeRoute == '/insights',
                        onTap: () => _go(context, '/insights'),
                      ),
                  ],
                  if (role.canAccessAdmin) ...[
                    const SizedBox(height: 16),
                    const _DrawerSectionLabel('ADMINISTRATION'),
                    _DrawerTile(
                      icon: Icons.menu_book_outlined,
                      label: 'Knowledge Base',
                      selected: activeRoute == '/knowledge-base',
                      onTap: () => _push(context, '/knowledge-base'),
                    ),
                    _DrawerTile(
                      icon: Icons.admin_panel_settings_outlined,
                      label: 'Admin Dashboard',
                      selected: activeRoute == '/admin',
                      onTap: () => _push(context, '/admin'),
                    ),
                  ],
                  const SizedBox(height: 16),
                  const _DrawerSectionLabel('ACCOUNT'),
                  _DrawerTile(
                    icon: Icons.notifications_none_rounded,
                    label: 'Notifications',
                    selected: activeRoute == '/notifications',
                    onTap: () => _push(context, '/notifications'),
                  ),
                  _DrawerTile(
                    icon: Icons.person_outline_rounded,
                    label: 'Profile',
                    selected: activeRoute == '/profile',
                    onTap: () => _push(context, '/profile'),
                  ),
                  _DrawerTile(
                    icon: Icons.settings_outlined,
                    label: 'Settings',
                    selected: activeRoute == '/settings',
                    onTap: () => _push(context, '/settings'),
                  ),
                  _DrawerTile(
                    icon: Icons.help_outline_rounded,
                    label: 'Help & Support',
                    selected: activeRoute == '/help',
                    onTap: () => _push(context, '/help'),
                  ),
                ],
              ),
            ),
            // Session status card matching Figma drawer footer
            Padding(
              padding: const EdgeInsets.all(14),
              child: Container(
                width: double.infinity,
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(
                  color: AppColors.background,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: AppColors.border),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          width: 7,
                          height: 7,
                          decoration: BoxDecoration(
                            color: auth.isDemoMode
                                ? AppColors.primary
                                : AppColors.healthyFg,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            auth.isDemoMode
                                ? 'Demo workspace'
                                : 'Live API mode',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                              color: AppColors.ink,
                            ),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      auth.isDemoMode
                          ? 'Changes stay in this session.'
                          : 'Connected to /api/v1 backend.',
                      style: const TextStyle(
                        fontSize: 11,
                        color: AppColors.muted,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _go(BuildContext context, String route) {
    Navigator.of(context).pop();
    context.go(route);
  }

  void _push(BuildContext context, String route) {
    Navigator.of(context).pop();
    context.push(route);
  }
}

class _DrawerSectionLabel extends StatelessWidget {
  const _DrawerSectionLabel(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(12, 8, 12, 6),
      child: Text(
        text,
        style: const TextStyle(
          fontSize: 10.5,
          fontWeight: FontWeight.w700,
          letterSpacing: 1.0,
          color: AppColors.muted,
        ),
      ),
    );
  }
}

class _DrawerTile extends StatelessWidget {
  const _DrawerTile({
    required this.icon,
    required this.label,
    required this.onTap,
    this.selected = false,
    this.badge,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool selected;
  final String? badge;

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: selected ? AppColors.softGreen : Colors.transparent,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(12),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            child: Row(
              children: [
                Icon(
                  icon,
                  size: 19,
                  color: selected ? AppColors.primary : AppColors.muted,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    label,
                    style: TextStyle(
                      fontSize: 13.5,
                      fontWeight: selected ? FontWeight.w700 : FontWeight.w500,
                      color: selected ? AppColors.primary : AppColors.ink,
                    ),
                  ),
                ),
                if (badge != null)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: AppColors.background,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Text(
                      badge!,
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: AppColors.ink,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
