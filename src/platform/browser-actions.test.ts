import { describe, expect, it, vi } from 'vitest';

import { createBrowserActions } from './browser-actions';

function createLegacyCopyEnv(options: {
  copyResult?: boolean;
  throwOnExec?: boolean;
} = {}) {
  const area = {
    value: '',
    style: {},
    setAttribute: vi.fn(),
    focus: vi.fn(),
    select: vi.fn(),
    setSelectionRange: vi.fn(),
    remove: vi.fn(),
  } as unknown as HTMLTextAreaElement;
  const previousFocus = { focus: vi.fn() };
  const appendChild = vi.fn((node: HTMLTextAreaElement) => node);
  const execCommand = vi.fn(() => {
    if (options.throwOnExec) {
      throw new Error('execCommand blocked');
    }
    return options.copyResult ?? true;
  });
  const documentRef = {
    activeElement: previousFocus,
    body: { appendChild },
    createElement: vi.fn(() => area),
    execCommand,
  } as unknown as Document;
  return { area, previousFocus, appendChild, execCommand, documentRef };
}

describe('BrowserActions.copyText', () => {
  it('returns true only after navigator.clipboard.writeText resolves', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const navigator = { clipboard: { writeText } } as unknown as Navigator;
    const legacy = createLegacyCopyEnv();
    const actions = createBrowserActions({
      navigator,
      document: legacy.documentRef,
    });

    await expect(actions.copyText('K7Q2M9')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('K7Q2M9');
    expect(legacy.execCommand).not.toHaveBeenCalled();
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

  it('returns false when reading navigator.clipboard throws', async () => {
    const navigator = Object.defineProperty({}, 'clipboard', {
      get() {
        throw new Error('clipboard access blocked');
      },
    }) as unknown as Navigator;
    const actions = createBrowserActions({ navigator });

    await expect(actions.copyText('token')).resolves.toBe(false);
  });

  it('falls back to execCommand copy when navigator.clipboard is unavailable', async () => {
    const legacy = createLegacyCopyEnv();
    const actions = createBrowserActions({
      navigator: {} as Navigator,
      document: legacy.documentRef,
    });

    await expect(actions.copyText('K7Q2M9')).resolves.toBe(true);

    expect(legacy.execCommand).toHaveBeenCalledWith('copy');
    expect(legacy.area.value).toBe('K7Q2M9');
    expect(legacy.area.setAttribute).toHaveBeenCalledWith('readonly', '');
    expect(legacy.appendChild).toHaveBeenCalledWith(legacy.area);
    expect(legacy.area.focus).toHaveBeenCalledTimes(1);
    expect(legacy.area.select).toHaveBeenCalledTimes(1);
    expect(legacy.area.setSelectionRange).toHaveBeenCalledWith(0, 6);
    expect(legacy.area.remove).toHaveBeenCalledTimes(1);
    expect(legacy.previousFocus.focus).toHaveBeenCalledTimes(1);
  });

  it('falls back to execCommand copy when navigator.clipboard.writeText rejects', async () => {
    const legacy = createLegacyCopyEnv();
    const navigator = {
      clipboard: {
        writeText: vi.fn().mockRejectedValue(new Error('denied')),
      },
    } as unknown as Navigator;
    const actions = createBrowserActions({
      navigator,
      document: legacy.documentRef,
    });

    await expect(actions.copyText('host-token')).resolves.toBe(true);

    expect(legacy.execCommand).toHaveBeenCalledWith('copy');
    expect(legacy.area.value).toBe('host-token');
    expect(legacy.area.remove).toHaveBeenCalledTimes(1);
    expect(legacy.previousFocus.focus).toHaveBeenCalledTimes(1);
  });

  it('returns false and cleans up when the legacy copy command fails or throws', async () => {
    const failing = createLegacyCopyEnv({ copyResult: false });
    const failingActions = createBrowserActions({
      navigator: {} as Navigator,
      document: failing.documentRef,
    });
    await expect(failingActions.copyText('token')).resolves.toBe(false);
    expect(failing.execCommand).toHaveBeenCalledWith('copy');
    expect(failing.area.remove).toHaveBeenCalledTimes(1);
    expect(failing.previousFocus.focus).toHaveBeenCalledTimes(1);

    const throwing = createLegacyCopyEnv({ throwOnExec: true });
    const throwingActions = createBrowserActions({
      navigator: {} as Navigator,
      document: throwing.documentRef,
    });
    await expect(throwingActions.copyText('token')).resolves.toBe(false);
    expect(throwing.execCommand).toHaveBeenCalledWith('copy');
    expect(throwing.area.remove).toHaveBeenCalledTimes(1);
    expect(throwing.previousFocus.focus).toHaveBeenCalledTimes(1);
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

  it('revokes the object URL without throwing when the download link cannot be created', () => {
    const createObjectURL = vi.fn(() => 'blob:create-failed');
    const revokeObjectURL = vi.fn();
    const documentRef = {
      createElement: vi.fn(() => {
        throw new Error('element creation blocked');
      }),
    } as unknown as Document;
    const actions = createBrowserActions({
      navigator: {} as Navigator,
      document: documentRef,
      urlApi: {
        createObjectURL,
        revokeObjectURL,
      } as unknown as typeof URL,
    });

    expect(() => actions.downloadBlob(new Blob(['x']), 'x.txt')).not.toThrow();

    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:create-failed');
  });

  it('revokes the object URL without throwing when attaching the download link fails', () => {
    const createObjectURL = vi.fn(() => 'blob:attach-failed');
    const revokeObjectURL = vi.fn();
    const anchor = {
      href: '',
      download: '',
      click: vi.fn(),
      remove: vi.fn(),
    } as unknown as HTMLAnchorElement;
    const documentRef = {
      createElement: vi.fn(() => anchor),
      body: {
        appendChild: vi.fn(() => {
          throw new Error('body unavailable');
        }),
      },
    } as unknown as Document;
    const actions = createBrowserActions({
      navigator: {} as Navigator,
      document: documentRef,
      urlApi: {
        createObjectURL,
        revokeObjectURL,
      } as unknown as typeof URL,
    });

    expect(() => actions.downloadBlob(new Blob(['x']), 'x.txt')).not.toThrow();

    expect(revokeObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:attach-failed');
  });

  it('swallows a click failure while still removing the link and revoking the object URL', () => {
    const createObjectURL = vi.fn(() => 'blob:click-failed');
    const revokeObjectURL = vi.fn();
    const scheduled: { callback: (() => void) | null } = { callback: null };
    const scheduleTimeout = vi.fn((callback: () => void) => {
      scheduled.callback = callback;
      return 1;
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => {
        throw new Error('click blocked');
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

      expect(() => actions.downloadBlob(new Blob(['x']), 'x.txt')).not.toThrow();
      expect(document.querySelector('a[download]')).toBeNull();
      expect(revokeObjectURL).not.toHaveBeenCalled();
      expect(scheduled.callback).not.toBeNull();
      scheduled.callback?.();
      expect(revokeObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:click-failed');
    } finally {
      click.mockRestore();
    }
  });
});
