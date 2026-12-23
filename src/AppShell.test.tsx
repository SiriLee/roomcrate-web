import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { AppShell } from './AppShell';
import { LOCALE_STORAGE_KEY, i18n } from './i18n';

function Draft() {
  return <textarea aria-label="draft" defaultValue="" />;
}

describe('AppShell localization', () => {
  beforeAll(() => {
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close = function close() {
      this.removeAttribute('open');
    };
  });

  beforeEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('zh-CN');
  });

  afterEach(async () => {
    localStorage.clear();
    await i18n.changeLanguage('zh-CN');
  });

  it('switches the whole shell language live, persists it, and keeps child state', async () => {
    const user = userEvent.setup();
    render(
      <AppShell>
        <Draft />
      </AppShell>,
    );

    const draft = screen.getByLabelText('draft');
    await user.type(draft, 'keep this draft');
    await user.click(screen.getByRole('button', { name: '个性化' }));
    await user.click(screen.getByRole('button', { name: 'English' }));

    expect(screen.getByRole('heading', { name: 'Customize' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Appearance' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Theme color' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Interface language' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Orange' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'English' })).toHaveAttribute('aria-pressed', 'true');
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe('en');
    expect(screen.getByLabelText('draft')).toHaveValue('keep this draft');
  });
});
