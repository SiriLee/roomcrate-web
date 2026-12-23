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

  it('keeps an appearance save warning after a later language save succeeds', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const user = userEvent.setup();
    render(<AppShell><Draft /></AppShell>);
    await user.click(screen.getByRole('button', { name: '个性化' }));

    Storage.prototype.setItem = function setItem(key: string, value: string) {
      if (key === 'roomcrate.appearance.v1') {
        throw new Error('quota');
      }
      return originalSetItem.call(this, key, value);
    };
    try {
      await user.click(screen.getByRole('button', { name: '浅色' }));
      expect(screen.getByRole('alert')).toHaveTextContent(
        '无法保存外观，本次使用仍然有效。',
      );

      await user.click(screen.getByRole('button', { name: 'English' }));

      expect(screen.getByRole('heading', { name: 'Customize' })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not save appearance. Your changes still apply for this session.',
      );
      expect(screen.queryByText(/language preference/)).toBeNull();
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
  });

  it('keeps a language save warning after a later appearance save succeeds', async () => {
    const originalSetItem = Storage.prototype.setItem;
    const user = userEvent.setup();
    let failLanguage = true;
    Storage.prototype.setItem = function setItem(key: string, value: string) {
      if (key === LOCALE_STORAGE_KEY && failLanguage) {
        throw new Error('quota');
      }
      return originalSetItem.call(this, key, value);
    };
    try {
      render(<AppShell><Draft /></AppShell>);
      await user.click(screen.getByRole('button', { name: '个性化' }));
      await user.click(screen.getByRole('button', { name: 'English' }));
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not save the language preference. Your choice still applies for this session.',
      );

      failLanguage = false;
      await user.click(screen.getByRole('button', { name: 'Dark' }));

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not save the language preference. Your choice still applies for this session.',
      );
      expect(screen.queryByText(/appearance/)).toBeNull();
    } finally {
      Storage.prototype.setItem = originalSetItem;
    }
  });
});
