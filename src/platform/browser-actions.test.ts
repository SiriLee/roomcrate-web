import { describe, expect, it, vi } from 'vitest';

import { createBrowserActions } from './browser-actions';

describe('BrowserActions.copyText', () => {
  it('returns true only after navigator.clipboard.writeText resolves', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const navigator = { clipboard: { writeText } } as unknown as Navigator;
    const actions = createBrowserActions({ navigator });

    await expect(actions.copyText('K7Q2M9')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('K7Q2M9');
  });

  it('returns false when clipboard is missing or writeText rejects', async () => {
    const missing = createBrowserActions({
      navigator: {} as Navigator,
    });
    const rejecting = createBrowserActions({
      navigator: {
        clipboard: {
          writeText: vi.fn().mockRejectedValue(new Error('denied')),
        },
      } as unknown as Navigator,
    });

    await expect(missing.copyText('token')).resolves.toBe(false);
    await expect(rejecting.copyText('token')).resolves.toBe(false);
  });
});

describe('BrowserActions.downloadBlob', () => {
  it('clicks a download link once and revokes the object URL on the next macrotask', () => {
    const createObjectURL = vi.fn(() => 'blob:roomcrate-download');
    const revokeObjectURL = vi.fn();
    const clicked: { anchor: HTMLAnchorElement | null } = { anchor: null };
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicked.anchor = this;
      });
    const scheduled: { callback: (() => void) | null } = { callback: null };
    const scheduleTimeout = vi.fn((callback: () => void) => {
      scheduled.callback = callback;
      return 1;
    });

    try {
      const actions = createBrowserActions({
        navigator: {} as Navigator,
        document,
        urlApi: {
          createObjectURL,
          revokeObjectURL,
        } as unknown as typeof URL,
        setTimeout: scheduleTimeout as unknown as typeof globalThis.setTimeout,
      });
      const blob = new Blob(['content']);
      const fileName = '<img onerror=alert(1)>.txt';

      actions.downloadBlob(blob, fileName);

      expect(createObjectURL).toHaveBeenCalledWith(blob);
      expect(click).toHaveBeenCalledTimes(1);
      expect(clicked.anchor).not.toBeNull();
      expect(clicked.anchor?.download).toBe(fileName);
      expect(clicked.anchor?.href).toBe('blob:roomcrate-download');
      expect(scheduleTimeout).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();
      expect(document.querySelector('a[download]')).toBeNull();

      expect(scheduled.callback).not.toBeNull();
      scheduled.callback?.();

      expect(revokeObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:roomcrate-download');
    } finally {
      click.mockRestore();
    }
  });
});
