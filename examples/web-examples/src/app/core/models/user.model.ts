// The subset of Supabase's auth user object the rest of the app cares
// about. Kept intentionally small so components never depend on the
// Supabase SDK's own User type directly — only AuthService does.
export interface AppUser {
  id: string;
  email: string;
  fullName: string;
  // Verified from server-controlled app_metadata.is_admin or
  // public.admin_users via public.is_admin() — see
  // docs/database/01_core_auth_admin.sql. Gates the /admin panel.
  isAdmin: boolean;
}