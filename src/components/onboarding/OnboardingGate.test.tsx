import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18nContext';
import { OnboardingGate } from './OnboardingGate';

describe('OnboardingGate', () => {
  it('blocks submission until Terms & Conditions checkbox is accepted and submits profile fields', async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      user_id: 'u1',
      email: 'a@b.com',
      full_name: 'Priya Sharma',
      age: 28,
      gender: 'female',
      preferred_language: 'en',
      terms_accepted: true,
      accepted_terms_at: new Date().toISOString(),
      terms_version: '2.0',
    });

    render(
      <I18nProvider>
        <OnboardingGate
          defaultName=""
          email="a@b.com"
          onSubmit={onSubmit}
          onOpenTerms={() => {}}
        />
      </I18nProvider>,
    );

    fireEvent.change(screen.getByLabelText(/Full name/i), {
      target: { value: 'Priya Sharma' },
    });
    fireEvent.change(screen.getByLabelText(/^Age/i), {
      target: { value: '28' },
    });
    fireEvent.change(screen.getByLabelText(/Gender/i), {
      target: { value: 'female' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Save profile and continue/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/Terms & Conditions/i);

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Save profile and continue/i }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({
        full_name: 'Priya Sharma',
        age: 28,
        gender: 'female',
        preferred_language: 'en',
        accepted_terms: true,
        email: 'a@b.com',
      });
    });
  });
});
