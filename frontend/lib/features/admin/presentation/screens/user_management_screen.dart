import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../../../core/constants/roles.dart';
import '../../../../core/router/role_guard.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/widgets/app_shell.dart';
import '../../../../core/widgets/demo_mode_banner.dart';
import '../../../../core/widgets/error_banner.dart';
import '../../../../core/widgets/loading_indicator.dart';
import '../../../auth/data/models/user_model.dart';
import '../../../auth/presentation/providers/auth_provider.dart';
import '../providers/admin_provider.dart';

class UserManagementScreen extends StatefulWidget {
  const UserManagementScreen({super.key});

  @override
  State<UserManagementScreen> createState() => _UserManagementScreenState();
}

class _UserManagementScreenState extends State<UserManagementScreen> {
  final _searchController = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final auth = context.read<AuthProvider>();
      if (auth.role.canAccessAdmin) {
        context.read<AdminProvider>().loadUsers();
      }
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final admin = context.watch<AdminProvider>();

    if (!auth.role.canAccessAdmin) {
      return Scaffold(
        backgroundColor: AppColors.background,
        appBar: const AppTopBar(title: 'User Management', showBackButton: true),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: Text(
            RoleGuard.restrictedMessage('User Management', 'Administrator'),
          ),
        ),
      );
    }

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: const AppTopBar(title: 'User Management', showBackButton: true),
      body: RefreshIndicator(
        color: AppColors.primary,
        onRefresh: () => admin.loadUsers(),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(20, 20, 20, 32),
          children: [
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'Users',
                    style: TextStyle(
                      fontSize: 30,
                      fontWeight: FontWeight.w800,
                      color: AppColors.ink,
                      letterSpacing: -0.8,
                    ),
                  ),
                ),
                FilledButton.icon(
                  onPressed: admin.isMutatingUser
                      ? null
                      : () => _openCreateDialog(context, admin),
                  icon: const Icon(Icons.person_add_outlined, size: 18),
                  label: const Text('Add user'),
                ),
              ],
            ),
            if (auth.isDemoMode) ...[
              const SizedBox(height: 10),
              const Align(
                alignment: Alignment.centerLeft,
                child: DemoModeBanner(
                  text: 'Demo user directory · Changes stay in this session',
                ),
              ),
            ],
            const SizedBox(height: 14),
            TextField(
              controller: _searchController,
              decoration: InputDecoration(
                hintText: 'Search by name or email...',
                prefixIcon: const Icon(Icons.search_rounded),
                suffixIcon: IconButton(
                  tooltip: 'Search',
                  onPressed: () =>
                      admin.loadUsers(search: _searchController.text),
                  icon: const Icon(Icons.arrow_forward_rounded),
                ),
              ),
              onSubmitted: (value) => admin.loadUsers(search: value),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                ChoiceChip(
                  label: const Text('All'),
                  selected: admin.roleFilter == null,
                  selectedColor: AppColors.softGreen,
                  onSelected: (_) => admin.loadUsers(clearRoleFilter: true),
                ),
                ...UserRole.values.map(
                  (r) => ChoiceChip(
                    label: Text(r.displayName),
                    selected: admin.roleFilter == r,
                    selectedColor: AppColors.softGreen,
                    onSelected: (_) => admin.loadUsers(roleFilter: r),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 16),
            if (admin.error != null) ...[
              ErrorBanner(
                message: admin.error!,
                onRetry: () => admin.loadUsers(),
              ),
              const SizedBox(height: 14),
            ],
            if (admin.isLoadingUsers && admin.users.isEmpty)
              const LoadingIndicator(message: 'Loading users...')
            else if (admin.users.isEmpty)
              Container(
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(18),
                  border: Border.all(color: AppColors.border),
                ),
                child: const Text(
                  'No users matched the current filter.',
                  style: TextStyle(color: AppColors.muted),
                ),
              )
            else ...[
              ...admin.users.map(
                (u) => Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  decoration: BoxDecoration(
                    color: AppColors.surface,
                    borderRadius: BorderRadius.circular(16),
                    border: Border.all(color: AppColors.border),
                  ),
                  child: ListTile(
                    title: Text(
                      u.name,
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        color: AppColors.ink,
                      ),
                    ),
                    subtitle: Text(
                      '${u.email} · ${u.role.displayName}',
                      style: const TextStyle(
                        fontSize: 12.5,
                        color: AppColors.muted,
                      ),
                    ),
                    trailing: PopupMenuButton<String>(
                      onSelected: (action) {
                        if (action == 'edit') {
                          _openEditDialog(context, admin, u);
                        } else if (action == 'delete') {
                          _confirmDelete(context, admin, u);
                        }
                      },
                      itemBuilder: (_) => const [
                        PopupMenuItem(value: 'edit', child: Text('Edit user')),
                        PopupMenuItem(
                          value: 'delete',
                          child: Text(
                            'Delete user',
                            style: TextStyle(color: AppColors.dangerFg),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
              if (admin.hasMoreUsers)
                OutlinedButton(
                  onPressed:
                      admin.isLoadingMoreUsers ? null : admin.loadMoreUsers,
                  child: admin.isLoadingMoreUsers
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Load more users'),
                ),
            ],
          ],
        ),
      ),
    );
  }

  Future<void> _openCreateDialog(
    BuildContext context,
    AdminProvider admin,
  ) async {
    final formKey = GlobalKey<FormState>();
    final nameCtrl = TextEditingController();
    final emailCtrl = TextEditingController();
    final passwordCtrl = TextEditingController();
    var selectedRole = UserRole.agronomist;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => AlertDialog(
          title: const Text('Create User'),
          content: Form(
            key: formKey,
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  TextFormField(
                    controller: nameCtrl,
                    decoration: const InputDecoration(labelText: 'Full name'),
                    validator: (v) =>
                        (v?.trim().length ?? 0) < 2 ? 'Enter full name' : null,
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: emailCtrl,
                    decoration: const InputDecoration(labelText: 'Email'),
                    validator: (v) => (v?.contains('@') ?? false)
                        ? null
                        : 'Enter a valid email',
                  ),
                  const SizedBox(height: 10),
                  TextFormField(
                    controller: passwordCtrl,
                    obscureText: true,
                    decoration: const InputDecoration(labelText: 'Password'),
                    validator: (v) => (v?.length ?? 0) < 8
                        ? 'Minimum 8 characters'
                        : null,
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<UserRole>(
                    initialValue: selectedRole,
                    decoration: const InputDecoration(labelText: 'Role'),
                    items: UserRole.values
                        .map(
                          (r) => DropdownMenuItem(
                            value: r,
                            child: Text(r.displayName),
                          ),
                        )
                        .toList(),
                    onChanged: (v) {
                      if (v != null) setModalState(() => selectedRole = v);
                    },
                  ),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () {
                if (formKey.currentState!.validate()) {
                  Navigator.of(ctx).pop(true);
                }
              },
              child: const Text('Create'),
            ),
          ],
        ),
      ),
    );

    if (confirmed == true && context.mounted) {
      await admin.createUser(
        name: nameCtrl.text,
        email: emailCtrl.text,
        password: passwordCtrl.text,
        role: selectedRole,
      );
    }
    nameCtrl.dispose();
    emailCtrl.dispose();
    passwordCtrl.dispose();
  }

  Future<void> _openEditDialog(
    BuildContext context,
    AdminProvider admin,
    UserModel user,
  ) async {
    final nameCtrl = TextEditingController(text: user.name);
    var selectedRole = user.role;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setModalState) => AlertDialog(
          title: const Text('Edit User'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: nameCtrl,
                decoration: const InputDecoration(labelText: 'Full name'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<UserRole>(
                initialValue: selectedRole,
                decoration: const InputDecoration(labelText: 'Role'),
                items: UserRole.values
                    .map(
                      (r) => DropdownMenuItem(
                        value: r,
                        child: Text(r.displayName),
                      ),
                    )
                    .toList(),
                onChanged: (v) {
                  if (v != null) setModalState(() => selectedRole = v);
                },
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Save'),
            ),
          ],
        ),
      ),
    );

    if (confirmed == true && context.mounted) {
      await admin.updateUser(
        userId: user.id,
        name: nameCtrl.text,
        role: selectedRole,
      );
    }
    nameCtrl.dispose();
  }

  Future<void> _confirmDelete(
    BuildContext context,
    AdminProvider admin,
    UserModel user,
  ) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete user?'),
        content: Text('Delete ${user.email}? This action cannot be undone.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: AppColors.dangerFg),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed == true && context.mounted) {
      await admin.deleteUser(user.id);
    }
  }
}
