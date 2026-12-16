export const CLINICIAN_ADMIN_EMAIL = 'shlokvane04@gmail.com';

export function isClinicianAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.trim().toLowerCase() === CLINICIAN_ADMIN_EMAIL;
}
