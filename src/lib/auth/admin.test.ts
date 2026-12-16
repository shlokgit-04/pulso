import { describe, expect, it } from 'vitest';
import { isClinicianAdminEmail } from './admin';

describe('Clinician Admin Email Guard', () => {
  it('allows strictly shlokvane04@gmail.com', () => {
    expect(isClinicianAdminEmail('shlokvane04@gmail.com')).toBe(true);
    expect(isClinicianAdminEmail('  SHLOKVANE04@GMAIL.COM  ')).toBe(true);
  });

  it('rejects empty, non-admin, and spoofing domain emails', () => {
    expect(isClinicianAdminEmail(null)).toBe(false);
    expect(isClinicianAdminEmail('')).toBe(false);
    expect(isClinicianAdminEmail('pulso-e2e+clerk_test@example.com')).toBe(false);
    expect(isClinicianAdminEmail('shlokvane04@gmail.com.evil.com')).toBe(false);
    expect(isClinicianAdminEmail('admin@pulso.app')).toBe(false);
  });
});
