import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:provider/provider.dart';

import '../../features/admin/presentation/providers/admin_provider.dart';
import '../../features/analytics/presentation/providers/analytics_provider.dart';
import '../../features/auth/presentation/providers/auth_provider.dart';
import '../../features/farms/presentation/providers/farm_provider.dart';
import '../../features/history/presentation/providers/history_provider.dart';
import '../../features/knowledge_base/presentation/providers/knowledge_provider.dart';
import '../../features/notifications/presentation/providers/notifications_provider.dart';
import '../../features/qa_chat/presentation/providers/chat_provider.dart';
import '../../features/triage/presentation/providers/triage_provider.dart';
import '../localization/app_strings.dart';
import '../theme/app_colors.dart';
import '../../features/settings/presentation/providers/settings_provider.dart';

class AppTopBar extends StatelessWidget implements PreferredSizeWidget {
  const AppTopBar({
    super.key,
    required this.title,
    this.showBackButton = false,
  });

  final String title;
  final bool showBackButton;

  @override
  Size get preferredSize => const Size.fromHeight(60);

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final notifications = context.watch<NotificationsProvider>();
    final settings = context.watch<SettingsProvider>();
    final lang = settings.languageCode;
    final user = auth.user;

    return Container(
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: SafeArea(
        bottom: false,
        child: SizedBox(
          height: 60,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            child: Row(
              children: [
                if (showBackButton)
                  IconButton(
                    icon: const Icon(Icons.arrow_back_rounded, size: 22),
                    color: AppColors.ink,
                    tooltip: 'Back',
                    onPressed: () {
                      if (context.canPop()) {
                        context.pop();
                      } else {
                        context.go('/home');
                      }
                    },
                  )
                else
                  Padding(
                    padding: const EdgeInsets.only(left: 6, right: 6),
                    child: Container(
                      width: 32,
                      height: 32,
                      decoration: BoxDecoration(
                        color: AppColors.primary,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(
                        Icons.eco_rounded,
                        color: Colors.white,
                        size: 18,
                      ),
                    ),
                  ),
                const SizedBox(width: 4),
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                      color: AppColors.ink,
                      letterSpacing: -0.2,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                // Compact EN / አማ language switcher (persists across the app)
                InkWell(
                  borderRadius: BorderRadius.circular(10),
                  onTap: () =>
                      settings.setLanguageCode(lang == 'am' ? 'en' : 'am'),
                  child: Container(
                    height: 36,
                    padding: const EdgeInsets.symmetric(horizontal: 8),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: lang == 'am'
                          ? AppColors.softGreen
                          : AppColors.surface,
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: lang == 'am'
                            ? AppColors.primary
                            : AppColors.border,
                      ),
                    ),
                    child: Text(
                      lang == 'am' ? 'አማ' : 'EN',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                        color: lang == 'am' ? AppColors.primary : AppColors.ink,
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                // Notification bell with unread dot
                Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Material(
                      color: AppColors.surface,
                      borderRadius: BorderRadius.circular(11),
                      child: InkWell(
                        borderRadius: BorderRadius.circular(11),
                        onTap: () => _showNotificationsPopup(context),
                        child: Container(
                          width: 38,
                          height: 38,
                          decoration: BoxDecoration(
                            borderRadius: BorderRadius.circular(11),
                            border: Border.all(color: AppColors.border),
                          ),
                          child: const Icon(
                            Icons.notifications_none_rounded,
                            size: 20,
                            color: AppColors.ink,
                          ),
                        ),
                      ),
                    ),
                    if (notifications.hasUnread)
                      Positioned(
                        top: 7,
                        right: 8,
                        child: Container(
                          width: 7,
                          height: 7,
                          decoration: BoxDecoration(
                            color: AppColors.warningDot,
                            shape: BoxShape.circle,
                            border: Border.all(color: Colors.white, width: 1),
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(width: 8),
                // Profile avatar menu
                PopupMenuButton<String>(
                  tooltip: 'Account menu',
                  offset: const Offset(0, 48),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16),
                    side: const BorderSide(color: AppColors.border),
                  ),
                  color: AppColors.surface,
                  onSelected: (value) async {
                    switch (value) {
                      case 'profile':
                        context.push('/profile');
                        break;
                      case 'guides':
                        context.push('/knowledge-base');
                        break;
                      case 'settings':
                        context.push('/settings');
                        break;
                      case 'help':
                        context.push('/help');
                        break;
                      case 'logout':
                        await auth.logout();
                        if (context.mounted) {
                          context.read<FarmProvider>().resetForSessionChange();
                          context
                              .read<HistoryProvider>()
                              .resetForSessionChange();
                          context.read<ChatProvider>().resetForSessionChange();
                          context
                              .read<AnalyticsProvider>()
                              .resetForSessionChange();
                          context
                              .read<TriageProvider>()
                              .resetForSessionChange();
                          context.read<AdminProvider>().resetForSessionChange();
                          context
                              .read<KnowledgeProvider>()
                              .resetForSessionChange();
                          context.go('/login');
                        }
                        break;
                    }
                  },
                  itemBuilder: (context) => [
                    PopupMenuItem<String>(
                      enabled: false,
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            user?.name ?? 'Guest User',
                            style: const TextStyle(
                              fontWeight: FontWeight.w700,
                              color: AppColors.ink,
                              fontSize: 13,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            auth.role.displayName,
                            style: const TextStyle(
                              color: AppColors.muted,
                              fontSize: 11,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const PopupMenuDivider(),
                    PopupMenuItem(
                      value: 'profile',
                      child: Row(
                        children: [
                          const Icon(Icons.person_outline_rounded, size: 18),
                          const SizedBox(width: 10),
                          Text(AppStrings.t('menu_profile', lang)),
                        ],
                      ),
                    ),
                    PopupMenuItem(
                      value: 'guides',
                      child: Row(
                        children: [
                          const Icon(Icons.menu_book_outlined, size: 18),
                          const SizedBox(width: 10),
                          Text(AppStrings.t('menu_guides', lang)),
                        ],
                      ),
                    ),
                    PopupMenuItem(
                      value: 'settings',
                      child: Row(
                        children: [
                          const Icon(Icons.settings_outlined, size: 18),
                          const SizedBox(width: 10),
                          Text(AppStrings.t('menu_settings', lang)),
                        ],
                      ),
                    ),
                    PopupMenuItem(
                      value: 'help',
                      child: Row(
                        children: [
                          const Icon(Icons.help_outline_rounded, size: 18),
                          const SizedBox(width: 10),
                          Text(AppStrings.t('menu_help', lang)),
                        ],
                      ),
                    ),
                    const PopupMenuDivider(),
                    PopupMenuItem(
                      value: 'logout',
                      child: Row(
                        children: [
                          const Icon(
                            Icons.logout_rounded,
                            size: 18,
                            color: AppColors.dangerFg,
                          ),
                          const SizedBox(width: 10),
                          Text(
                            AppStrings.t('menu_sign_out', lang),
                            style: const TextStyle(color: AppColors.dangerFg),
                          ),
                        ],
                      ),
                    ),
                  ],
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        CircleAvatar(
                          radius: 17,
                          backgroundColor: AppColors.softGreen,
                          child: Text(
                            user?.initials ?? 'AI',
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w800,
                              color: AppColors.primary,
                            ),
                          ),
                        ),
                        const SizedBox(width: 2),
                        const Icon(
                          Icons.keyboard_arrow_down_rounded,
                          size: 18,
                          color: AppColors.muted,
                        ),
                      ],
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

  void _showNotificationsPopup(BuildContext context) {
    showDialog<void>(
      context: context,
      builder: (dialogContext) {
        final provider = dialogContext.watch<NotificationsProvider>();
        final previewItems = provider.items.take(3).toList();

        return Dialog(
          backgroundColor: AppColors.surface,
          insetPadding: const EdgeInsets.symmetric(horizontal: 24),
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(20),
          ),
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Expanded(
                      child: Text(
                        'Notifications',
                        style: TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w800,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                    IconButton(
                      icon: const Icon(Icons.close_rounded, size: 20),
                      color: AppColors.muted,
                      visualDensity: VisualDensity.compact,
                      onPressed: () => Navigator.of(dialogContext).pop(),
                    ),
                  ],
                ),
                const Divider(height: 16),
                if (previewItems.isEmpty)
                  const Padding(
                    padding: EdgeInsets.symmetric(vertical: 16),
                    child: Text(
                      'No alerts right now.',
                      style: TextStyle(color: AppColors.muted, fontSize: 13),
                    ),
                  )
                else
                  ...previewItems.map(
                    (item) => Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 10),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: item.isRead
                            ? AppColors.background
                            : AppColors.warningBg,
                        borderRadius: BorderRadius.circular(12),
                      ),
                      child: Text(
                        item.title,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight:
                              item.isRead ? FontWeight.w500 : FontWeight.w600,
                          color: AppColors.ink,
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 4),
                SizedBox(
                  width: double.infinity,
                  child: Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    spacing: 8,
                    runSpacing: 4,
                    children: [
                      if (provider.hasUnread)
                        TextButton(
                          onPressed: provider.markAllRead,
                          child: const Text('Mark all read'),
                        ),
                      TextButton.icon(
                        onPressed: () {
                          Navigator.of(dialogContext).pop();
                          context.push('/notifications');
                        },
                        icon: const Text('View all'),
                        label: const Icon(Icons.arrow_forward_rounded, size: 16),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class AppShell extends StatelessWidget {
  const AppShell({
    super.key,
    required this.navigationShell,
  });

  final StatefulNavigationShell navigationShell;

  @override
  Widget build(BuildContext context) {
    final index = navigationShell.currentIndex;
    final auth = context.watch<AuthProvider>();
    final lang = context.watch<SettingsProvider>().languageCode;
    final localizedTitles = [
      AppStrings.t('title_home', lang),
      AppStrings.t('title_farms', lang),
      AppStrings.t('title_scan', lang),
      AppStrings.t('title_history', lang),
      AppStrings.t('title_insights', lang),
    ];
    final title = index == 4 && auth.role.canAccessRegionalAnalytics
        ? AppStrings.t('title_outbreaks', lang)
        : localizedTitles[index.clamp(0, localizedTitles.length - 1)];

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppTopBar(title: title),
      body: navigationShell,
      bottomNavigationBar: _FloatingNavBar(
        selectedIndex: index,
        onSelected: (i) => navigationShell.goBranch(
          i,
          initialLocation: i == navigationShell.currentIndex,
        ),
      ),
    );
  }
}

class _FloatingNavBar extends StatelessWidget {
  const _FloatingNavBar({
    required this.selectedIndex,
    required this.onSelected,
  });

  final int selectedIndex;
  final ValueChanged<int> onSelected;

  @override
  Widget build(BuildContext context) {
    final lang = context.watch<SettingsProvider>().languageCode;
    return SafeArea(
      top: false,
      child: Container(
        margin: const EdgeInsets.fromLTRB(12, 4, 12, 10),
        padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 6),
        decoration: BoxDecoration(
          color: AppColors.surface,
          borderRadius: BorderRadius.circular(26),
          border: Border.all(color: AppColors.border),
          boxShadow: const [
            BoxShadow(
              color: Color(0x1626372D),
              blurRadius: 18,
              offset: Offset(0, 6),
            ),
          ],
        ),
        child: Row(
          children: [
            _NavItem(
              icon: Icons.grid_view_outlined,
              activeIcon: Icons.grid_view_rounded,
              label: AppStrings.t('nav_home', lang),
              selected: selectedIndex == 0,
              onTap: () => onSelected(0),
            ),
            _NavItem(
              icon: Icons.warehouse_outlined,
              activeIcon: Icons.warehouse_rounded,
              label: AppStrings.t('nav_farms', lang),
              selected: selectedIndex == 1,
              onTap: () => onSelected(1),
            ),
            _ScanNavButton(
              label: AppStrings.t('nav_scan', lang),
              selected: selectedIndex == 2,
              onTap: () => onSelected(2),
            ),
            _NavItem(
              icon: Icons.history_rounded,
              activeIcon: Icons.history_rounded,
              label: AppStrings.t('nav_history', lang),
              selected: selectedIndex == 3,
              onTap: () => onSelected(3),
            ),
            _NavItem(
              icon: Icons.show_chart_rounded,
              activeIcon: Icons.show_chart_rounded,
              label: AppStrings.t('nav_insights', lang),
              selected: selectedIndex == 4,
              onTap: () => onSelected(4),
            ),
          ],
        ),
      ),
    );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({
    required this.icon,
    required this.activeIcon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final IconData activeIcon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final fg = selected ? AppColors.primary : AppColors.muted;

    return Expanded(
      child: Material(
        color: selected ? AppColors.softGreen : Colors.transparent,
        borderRadius: BorderRadius.circular(18),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(18),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 2),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(selected ? activeIcon : icon, size: 20, color: fg),
                const SizedBox(height: 3),
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 10.5,
                    fontWeight: selected ? FontWeight.w700 : FontWeight.w600,
                    color: fg,
                  ),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _ScanNavButton extends StatelessWidget {
  const _ScanNavButton({
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 2),
        child: Material(
          color: selected ? AppColors.primaryDark : AppColors.primary,
          borderRadius: BorderRadius.circular(18),
          elevation: selected ? 4 : 2,
          shadowColor: AppColors.primary.withValues(alpha: 0.35),
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(18),
            child: Padding(
              padding: const EdgeInsets.symmetric(vertical: 9, horizontal: 2),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Icon(
                    Icons.photo_camera_outlined,
                    size: 20,
                    color: Colors.white,
                  ),
                  const SizedBox(height: 3),
                  Text(
                    label,
                    style: const TextStyle(
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                      color: Colors.white,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
