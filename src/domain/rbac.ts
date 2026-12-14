import type { Role } from './types';

export type Permission =
  | 'spots:read'
  | 'spots:manage'
  | 'sessions:read_all'
  | 'sessions:read_own'
  | 'sessions:checkin'
  | 'sessions:checkout'
  | 'sessions:pay_any'
  | 'sessions:pay_own'
  | 'shifts:read'
  | 'shifts:manage'
  | 'tariffs:read'
  | 'tariffs:manage'
  | 'users:manage'
  | 'reports:export';

const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  ADMIN: new Set<Permission>([
    'spots:read',
    'spots:manage',
    'sessions:read_all',
    'sessions:read_own',
    'sessions:checkin',
    'sessions:checkout',
    'sessions:pay_any',
    'sessions:pay_own',
    'shifts:read',
    'shifts:manage',
    'tariffs:read',
    'tariffs:manage',
    'users:manage',
    'reports:export',
  ]),
  OPERATOR: new Set<Permission>([
    'spots:read',
    'sessions:read_all',
    'sessions:read_own',
    'sessions:checkin',
    'sessions:checkout',
    'sessions:pay_any',
    'sessions:pay_own',
    'shifts:read',
    'shifts:manage',
    'tariffs:read',
  ]),
  CUSTOMER: new Set<Permission>([
    'spots:read',
    'sessions:read_own',
    'sessions:pay_own',
    'tariffs:read',
  ]),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].has(permission);
}
