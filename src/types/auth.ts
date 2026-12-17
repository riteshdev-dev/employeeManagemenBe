export interface AuthUser {
  id: number;
  email: string;
  role: string;
  roleId?: number;
  isSuperAdmin?: boolean;
}
