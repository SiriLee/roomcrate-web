import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import type { BrowserActions } from '../../platform/browser-actions';
import type { CreatedRoom } from '../../domain/types';
import { i18n } from '../../i18n';
import { CreatedRoomPanel } from './CreatedRoomPanel';

const room: CreatedRoom = {
  inviteCode: 'K7Q2M9',
  hostToken: 'host-token-sensitive',
  createdAt: '2026-12-18T03:00:00Z',
  expiresAt: '2026-12-19T03:00:00Z',
};

function readBlobText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

function setup(copyResult = true) {
  const browser: BrowserActions = {
    copyText: vi.fn().mockResolvedValue(copyResult),
    downloadBlob: vi.fn(),
  };
  const onEnter = vi.fn();
  const utils = render(
    <CreatedRoomPanel
      room={room}
      storageOk
      browser={browser}
      onEnter={onEnter}
    />,
  );
  return { browser, onEnter, ...utils };
}

describe('CreatedRoomPanel credentials', () => {
  it('shows save warnings and keeps invite code and host token separate', () => {
    setup();

    expect(screen.getByText(/妥善保存管理 token.*不要发给其他成员/)).toBeInTheDocument();
    expect(screen.getByDisplayValue('K7Q2M9')).toBeInTheDocument();
    expect(screen.getByDisplayValue('host-token-sensitive')).toBeInTheDocument();
    expect(screen.getByLabelText('邀请码')).toHaveValue('K7Q2M9');
    expect(screen.getByLabelText('管理 token')).toHaveValue('host-token-sensitive');
  });

  it('copies each credential separately and reports the exact success', async () => {
    const user = userEvent.setup();
    const { browser } = setup();

    await user.click(screen.getByRole('button', { name: '复制邀请码' }));
    expect(browser.copyText).toHaveBeenLastCalledWith('K7Q2M9');
    expect(screen.getByRole('status')).toHaveTextContent('已复制邀请码');

    await user.click(screen.getByRole('button', { name: '复制管理 token' }));
    expect(browser.copyText).toHaveBeenLastCalledWith('host-token-sensitive');
    expect(screen.getByRole('status')).toHaveTextContent('已复制管理 token');
  });

  it('re-translates visible status and exports in the newly selected language', async () => {
    const user = userEvent.setup();
    const { browser } = setup();

    await user.click(screen.getByRole('button', { name: '复制邀请码' }));
    expect(screen.getByRole('status')).toHaveTextContent('已复制邀请码');

    await act(async () => {
      await i18n.changeLanguage('en');
    });

    expect(screen.getByText(/Keep the host token safe/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Copy invite code' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Invite code copied.');

    await user.click(
      screen.getByRole('button', { name: 'Export host credentials' }),
    );
    const [blob] = vi.mocked(browser.downloadBlob).mock.calls[0];
    const exported = await readBlobText(blob);
    expect(exported).toContain('Invite code: K7Q2M9');
    expect(exported).toContain('Host token: host-token-sensitive');
  });

  it('keeps the latest copy feedback when clipboard attempts finish out of order', async () => {
    const user = userEvent.setup();
    let resolveInvite!: (copied: boolean) => void;
    let resolveToken!: (copied: boolean) => void;
    const browser: BrowserActions = {
      copyText: vi
        .fn()
        .mockReturnValueOnce(
          new Promise<boolean>((resolve) => {
            resolveInvite = resolve;
          }),
        )
        .mockReturnValueOnce(
          new Promise<boolean>((resolve) => {
            resolveToken = resolve;
          }),
        ),
      downloadBlob: vi.fn(),
    };
    render(
      <CreatedRoomPanel
        room={room}
        storageOk
        browser={browser}
        onEnter={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: '复制邀请码' }));
    await user.click(screen.getByRole('button', { name: '复制管理 token' }));
    await act(async () => {
      resolveToken(true);
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('已复制管理 token');

    await act(async () => {
      resolveInvite(false);
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('已复制管理 token');
    expect(screen.getByRole('status')).not.toHaveTextContent('手动选择');
  });

  it('shows manual-copy guidance without false success when copy fails', async () => {
    const user = userEvent.setup();
    const { browser } = setup(false);

    await user.click(screen.getByRole('button', { name: '复制邀请码' }));

    expect(browser.copyText).toHaveBeenCalledWith('K7Q2M9');
    expect(screen.getByRole('status')).toHaveTextContent('手动选择');
    expect(screen.getByRole('status')).not.toHaveTextContent('已复制');
    expect(screen.getByDisplayValue('host-token-sensitive')).toBeInTheDocument();
  });

  it('warns when local saving failed while keeping both credentials visible', () => {
    render(
      <CreatedRoomPanel
        room={room}
        storageOk={false}
        browser={{ copyText: vi.fn(), downloadBlob: vi.fn() }}
        onEnter={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('本机保存失败');
    expect(screen.getByDisplayValue('K7Q2M9')).toBeInTheDocument();
    expect(screen.getByDisplayValue('host-token-sensitive')).toBeInTheDocument();
  });

  it('exports the credential text as a downloaded file without network access', async () => {
    const user = userEvent.setup();
    const { browser } = setup();

    await user.click(screen.getByRole('button', { name: '导出管理凭证' }));

    const downloadBlob = vi.mocked(browser.downloadBlob);
    expect(downloadBlob).toHaveBeenCalledTimes(1);
    const [blob, fileName] = downloadBlob.mock.calls[0] as [
      Blob,
      string,
    ];
    expect(fileName).toBe('roomcrate-host-K7Q2M9.txt');
    const text = await readBlobText(blob);
    expect(text).toContain('K7Q2M9');
    expect(text).toContain('host-token-sensitive');
    expect(text).toContain('不要发给房间成员');
  });

  it('enters once when the creator continues', async () => {
    const user = userEvent.setup();
    const { onEnter } = setup();

    await user.click(screen.getByRole('button', { name: '进入房间' }));

    expect(onEnter).toHaveBeenCalledTimes(1);
  });
});
