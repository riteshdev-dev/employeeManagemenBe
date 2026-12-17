/**
 * Canonical list of navigable modules and API actions.
 * Super Admin toggles these per role in the database; catalog is the source of truth for seeding.
 */
export interface CatalogModule {
  module_key: string;
  name: string;
  route: string | null;
  nav_group: string | null;
  sort_order: number;
  actions: { action_key: string; label: string }[];
}

export const PERMISSION_CATALOG: CatalogModule[] = [
  {
    module_key: 'dashboard',
    name: 'Dashboard',
    route: '/dashboard',
    nav_group: 'Overview',
    sort_order: 10,
    actions: [{ action_key: 'view', label: 'View' }]
  },
  {
    module_key: 'employees',
    name: 'Employees',
    route: '/employees',
    nav_group: 'Organization',
    sort_order: 20,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' }
    ]
  },
  {
    module_key: 'departments',
    name: 'Departments',
    route: '/departments',
    nav_group: 'Organization',
    sort_order: 30,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' }
    ]
  },
  {
    module_key: 'designations',
    name: 'Designations',
    route: '/designations',
    nav_group: 'Organization',
    sort_order: 40,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' }
    ]
  },
  {
    module_key: 'attendance',
    name: 'Attendance',
    route: '/attendance',
    nav_group: 'Workforce',
    sort_order: 50,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'edit', label: 'Edit records' },
      { action_key: 'checkin', label: 'Check in / out' }
    ]
  },
  {
    module_key: 'leaves',
    name: 'Leaves',
    route: '/leaves',
    nav_group: 'Workforce',
    sort_order: 60,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Apply / create' },
      { action_key: 'approve', label: 'Approve' },
      { action_key: 'reject', label: 'Reject' },
      { action_key: 'manage_balances', label: 'Manage balances' }
    ]
  },
  {
    module_key: 'payroll',
    name: 'Payroll',
    route: '/payroll',
    nav_group: 'Workforce',
    sort_order: 70,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' },
      { action_key: 'process', label: 'Process' },
      { action_key: 'mark_paid', label: 'Mark paid' }
    ]
  },
  {
    module_key: 'tasks',
    name: 'Tasks',
    route: '/tasks',
    nav_group: 'Work',
    sort_order: 80,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' },
      { action_key: 'assign', label: 'Assign' }
    ]
  },
  {
    module_key: 'performance',
    name: 'Performance',
    route: '/performance',
    nav_group: 'Work',
    sort_order: 90,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' }
    ]
  },
  {
    module_key: 'holidays',
    name: 'Holidays',
    route: '/holidays',
    nav_group: 'Culture',
    sort_order: 100,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' }
    ]
  },
  {
    module_key: 'announcements',
    name: 'Announcements',
    route: '/announcements',
    nav_group: 'Culture',
    sort_order: 110,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'create', label: 'Create' },
      { action_key: 'edit', label: 'Edit' },
      { action_key: 'delete', label: 'Delete' }
    ]
  },
  {
    module_key: 'reports',
    name: 'Reports',
    route: '/reports',
    nav_group: 'Insights',
    sort_order: 120,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'export', label: 'Export' }
    ]
  },
  {
    module_key: 'notifications',
    name: 'Notifications',
    route: '/notifications',
    nav_group: 'Account',
    sort_order: 130,
    actions: [{ action_key: 'view', label: 'View' }]
  },
  {
    module_key: 'profile',
    name: 'My Profile',
    route: '/profile',
    nav_group: 'Account',
    sort_order: 140,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'edit', label: 'Edit' }
    ]
  },
  {
    module_key: 'settings',
    name: 'Settings',
    route: '/settings',
    nav_group: 'Account',
    sort_order: 150,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'edit', label: 'Edit' }
    ]
  },
  {
    module_key: 'role_management',
    name: 'Role Management',
    route: '/role-management',
    nav_group: 'Administration',
    sort_order: 5,
    actions: [
      { action_key: 'view', label: 'View' },
      { action_key: 'manage', label: 'Manage roles & permissions' }
    ]
  }
];

/** Default grants mirroring legacy hardcoded role behavior before RBAC UI. */
export const LEGACY_DEFAULT_GRANTS: Record<string, string[]> = {
  admin: [
    'dashboard.view',
    'employees.view', 'employees.create', 'employees.edit', 'employees.delete',
    'departments.view', 'departments.create', 'departments.edit', 'departments.delete',
    'designations.view', 'designations.create', 'designations.edit', 'designations.delete',
    'attendance.view', 'attendance.edit', 'attendance.checkin',
    'leaves.view', 'leaves.create', 'leaves.approve', 'leaves.reject', 'leaves.manage_balances',
    'payroll.view', 'payroll.create', 'payroll.edit', 'payroll.delete', 'payroll.process', 'payroll.mark_paid',
    'tasks.view', 'tasks.create', 'tasks.edit', 'tasks.delete', 'tasks.assign',
    'performance.view', 'performance.create', 'performance.edit', 'performance.delete',
    'holidays.view', 'holidays.create', 'holidays.edit', 'holidays.delete',
    'announcements.view', 'announcements.create', 'announcements.edit', 'announcements.delete',
    'reports.view', 'reports.export',
    'notifications.view',
    'profile.view', 'profile.edit',
    'settings.view', 'settings.edit'
  ],
  hr: [
    'dashboard.view',
    'employees.view', 'employees.create', 'employees.edit',
    'departments.view', 'departments.create', 'departments.edit',
    'designations.view', 'designations.create', 'designations.edit',
    'attendance.view', 'attendance.edit', 'attendance.checkin',
    'leaves.view', 'leaves.create', 'leaves.approve', 'leaves.reject', 'leaves.manage_balances',
    'payroll.view', 'payroll.create', 'payroll.edit', 'payroll.delete', 'payroll.process', 'payroll.mark_paid',
    'tasks.view', 'tasks.create', 'tasks.edit', 'tasks.delete', 'tasks.assign',
    'performance.view', 'performance.create', 'performance.edit', 'performance.delete',
    'holidays.view', 'holidays.create', 'holidays.edit', 'holidays.delete',
    'announcements.view', 'announcements.create', 'announcements.edit', 'announcements.delete',
    'reports.view', 'reports.export',
    'notifications.view',
    'profile.view', 'profile.edit',
    'settings.view', 'settings.edit'
  ],
  manager: [
    'dashboard.view',
    'employees.view',
    'departments.view',
    'designations.view',
    'attendance.view', 'attendance.checkin',
    'leaves.view', 'leaves.create', 'leaves.approve', 'leaves.reject',
    'payroll.view',
    'tasks.view', 'tasks.create', 'tasks.edit', 'tasks.delete', 'tasks.assign',
    'performance.view', 'performance.create', 'performance.edit', 'performance.delete',
    'holidays.view',
    'announcements.view',
    'notifications.view',
    'profile.view', 'profile.edit'
  ],
  employee: [
    'dashboard.view',
    'attendance.view', 'attendance.checkin',
    'leaves.view', 'leaves.create',
    'tasks.view',
    'performance.view',
    'holidays.view',
    'announcements.view',
    'notifications.view',
    'profile.view', 'profile.edit'
  ]
};