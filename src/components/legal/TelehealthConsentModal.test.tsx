import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../i18n/I18nContext';
import { TelehealthConsentModal } from './TelehealthConsentModal';

describe('TelehealthConsentModal', () => {
  it('blocks proceeding without checking consent policy and invokes onAccept when checked', async () => {
    const onAccept = vi.fn().mockResolvedValue(undefined);
    const onOpenTerms = vi.fn();

    render(
      <I18nProvider>
        <TelehealthConsentModal open onAccept={onAccept} onOpenFullTerms={onOpenTerms} />
      </I18nProvider>,
    );

    expect(
      screen.getByText(/streaming your live camera feed and real-time heart rate\/vital telemetry/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Accept & Continue/i }));
    expect(onAccept).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('consent-checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Accept & Continue/i }));

    await waitFor(() => {
      expect(onAccept).toHaveBeenCalledTimes(1);
    });
  });
});
