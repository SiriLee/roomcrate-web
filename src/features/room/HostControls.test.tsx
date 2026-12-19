import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi, type Mock } from 'vitest';

import { RoomCrateError } from '../../api/errors';
import type { OperationResult } from './useRoomController';
import { HostControls } from './HostControls';

type CloseMock = Mock<() => Promise<OperationResult>>;

function setup(onClose: CloseMock, disabled = false) {
  render(<HostControls disabled={disabled} onClose={onClose} />);
  return {
    closeButton: screen.queryByRole('button', { name: '关闭房间' }),
  };
}

describe('HostControls close-room confirmation', () => {
  it('shows a destructive confirmation with explicit confirm/cancel text and cancels without calling onClose', async () => {
    const user = userEvent.setup();
    const onClose: CloseMock = vi.fn();
    setup(onClose);

    expect(screen.queryByRole('alertdialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: '关闭房间' }));

    const dialog = screen.getByRole('alertdialog', { name: '确认关闭房间' });
    expect(dialog).toHaveTextContent(
      '关闭后房间和全部内容立即销毁，不可恢复。',
    );
    expect(
      screen.getByRole('button', { name: '确认关闭房间' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '取消关闭' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('calls onClose once, disables the confirm button while pending, and closes the dialog on success', async () => {
    const user = userEvent.setup();
    let resolve!: (value: OperationResult) => void;
    const pending = new Promise<OperationResult>((res) => {
      resolve = res;
    });
    const onClose: CloseMock = vi.fn(() => pending);
    setup(onClose);

    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    const confirmButton = screen.getByRole('button', { name: '确认关闭房间' });
    await user.click(confirmButton);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(confirmButton).toBeDisabled();
    expect(screen.getByText('正在关闭……')).toBeInTheDocument();
    fireEvent.click(confirmButton);
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolve({ ok: true, value: undefined });
      await pending;
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('keeps the confirmation and allows manual retry after a network failure', async () => {
    const user = userEvent.setup();
    const networkError = new RoomCrateError({ kind: 'network', message: 'offline' });
    const onClose: CloseMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: networkError })
      .mockResolvedValueOnce({ ok: true, value: undefined });
    setup(onClose);

    await user.click(screen.getByRole('button', { name: '关闭房间' }));
    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/网络异常/);
    expect(
      screen.getByRole('alertdialog', { name: '确认关闭房间' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '确认关闭房间' })).toBeEnabled();
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '确认关闭房间' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('does not open a confirmation when disabled', async () => {
    const user = userEvent.setup();
    const onClose: CloseMock = vi.fn();
    setup(onClose, true);

    const closeButton = screen.getByRole('button', { name: '关闭房间' });
    expect(closeButton).toBeDisabled();
    await user.click(closeButton);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
