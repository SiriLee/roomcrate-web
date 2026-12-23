import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { RoomCrateError } from '../../api/errors';
import type { TextEntry } from '../../domain/types';
import type { OperationResult } from './useRoomController';
import { TextComposer } from './TextComposer';

const sentEntry: TextEntry = {
  id: 'e_sent',
  seq: 2,
  kind: 'text',
  createdAt: '2026-12-18T03:05:00Z',
  senderLabel: null,
  sourceIp: '192.168.1.10',
  text: 'sent',
};

function apiError(
  code: string,
  status: number,
  message: string,
  retryAfterSeconds: number | null = null,
): RoomCrateError {
  return new RoomCrateError({
    kind: 'api',
    status,
    code,
    message,
    retryAfterSeconds,
  });
}

function setup(onSend: (text: string) => Promise<OperationResult<TextEntry>>) {
  const utils = render(<TextComposer disabled={false} onSend={onSend} />);
  return {
    onSend,
    textarea: screen.getByLabelText('文本内容'),
    sendButton: screen.getByRole('button', { name: '发送' }),
    ...utils,
  };
}

describe('TextComposer', () => {
  it('sends on Enter, preserving Shift+Enter line breaks and IME selection', async () => {
    const user = userEvent.setup();
    const send = vi.fn().mockResolvedValue({ ok: true, value: sentEntry });
    const { textarea } = setup(send);
    await user.type(textarea, '第一行{Shift>}{Enter}{/Shift}第二行');
    fireEvent.keyDown(textarea, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 229 });
    fireEvent.keyDown(textarea, { key: 'Enter', repeat: true });
    expect(send).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(send).toHaveBeenCalledExactlyOnceWith('第一行\n第二行');
    expect(textarea).toHaveValue('');
  });

  it('sends raw text without trimming, disables submit while pending, and clears on success', async () => {
    const user = userEvent.setup();
    let resolve!: (value: OperationResult<TextEntry>) => void;
    const pending = new Promise<OperationResult<TextEntry>>((res) => {
      resolve = res;
    });
    const onSend = vi.fn(() => pending);
    const { textarea, sendButton } = setup(onSend);
    const raw = '  line one\n    line two  ';

    fireEvent.change(textarea, { target: { value: raw } });
    await user.click(sendButton);

    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith(raw);
    expect(sendButton).toBeDisabled();
    expect(textarea).toHaveValue(raw);

    await act(async () => {
      resolve({ ok: true, value: sentEntry });
      await pending;
    });
    expect(textarea).toHaveValue('');
    expect(sendButton).toBeEnabled();
  });

  it('keeps new typing that happened while the previous send was pending', async () => {
    const user = userEvent.setup();
    let resolve!: (value: OperationResult<TextEntry>) => void;
    const onSend = vi.fn(
      () =>
        new Promise<OperationResult<TextEntry>>((res) => {
          resolve = res;
        }),
    );
    const { textarea, sendButton } = setup(onSend);

    fireEvent.change(textarea, { target: { value: 'first' } });
    await user.click(sendButton);
    await user.type(textarea, ' plus new');
    expect(textarea).toHaveValue('first plus new');

    await act(async () => {
      resolve({ ok: true, value: sentEntry });
    });

    expect(textarea).toHaveValue('first plus new');
  });

  it('keeps input and shows server details plus manual retry guidance on failure', async () => {
    const user = userEvent.setup();
    const error = apiError(
      'rate_limited',
      429,
      '请求过于频繁，请稍后重试',
      7,
    );
    const onSend = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error })
      .mockResolvedValueOnce({ ok: true, value: sentEntry });
    const { textarea, sendButton } = setup(onSend);
    fireEvent.change(textarea, { target: { value: 'keep me' } });

    await user.click(sendButton);

    expect(onSend).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /请求过于频繁.*7 秒.*手动刷新确认后再重试/,
    );
    expect(textarea).toHaveValue('keep me');
    expect(sendButton).toBeEnabled();

    await user.click(sendButton);
    expect(onSend).toHaveBeenCalledTimes(2);
    expect(textarea).toHaveValue('');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('rejects whitespace-only text locally without calling onSend', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    setup(onSend);
    fireEvent.change(screen.getByLabelText('文本内容'), {
      target: { value: ' \n\t ' },
    });

    await user.click(screen.getByRole('button', { name: '发送' }));

    expect(onSend).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent('文本不能为空');
  });

  it('does not enforce a client length limit', async () => {
    const user = userEvent.setup();
    const onSend = vi.fn().mockResolvedValue({ ok: true, value: sentEntry });
    setup(onSend);
    const huge = 'x'.repeat(20_000);
    fireEvent.change(screen.getByLabelText('文本内容'), {
      target: { value: huge },
    });

    await user.click(screen.getByRole('button', { name: '发送' }));

    expect(onSend).toHaveBeenCalledWith(huge);
  });

  it('disables both textarea and submit when the parent disables the composer', () => {
    render(<TextComposer disabled onSend={vi.fn()} />);

    expect(screen.getByLabelText('文本内容')).toBeDisabled();
    expect(screen.getByRole('button', { name: '发送' })).toBeDisabled();
  });
});

describe('TextComposer pasted attachments', () => {
  function clipboard(files: File[], text: string | null = null): DataTransfer {
    return {
      items: [
        ...(text === null
          ? []
          : [{ kind: 'string', type: 'text/plain', getAsFile: () => null }]),
        ...files.map((file) => ({
          kind: 'file',
          type: file.type,
          getAsFile: () => file,
        })),
      ],
      files,
    } as unknown as DataTransfer;
  }

  it('hands pasted files to the upload handler instead of inserting clipboard text', () => {
    const onSend = vi.fn();
    const onPasteFiles = vi.fn();
    render(
      <TextComposer
        disabled={false}
        onSend={onSend}
        onPasteFiles={onPasteFiles}
      />,
    );
    const textarea = screen.getByLabelText('文本内容');
    fireEvent.change(textarea, { target: { value: 'draft' } });
    const image = new File(['image'], 'image.png', { type: 'image/png' });
    const document = new File(['pdf'], 'notes.pdf', {
      type: 'application/pdf',
    });

    const notPrevented = fireEvent.paste(textarea, {
      clipboardData: clipboard([image, document], 'ignored text'),
    });

    expect(notPrevented).toBe(false);
    expect(onPasteFiles).toHaveBeenCalledExactlyOnceWith([image, document]);
    expect(onSend).not.toHaveBeenCalled();
    expect(textarea).toHaveValue('draft');
  });

  it('leaves text-only paste to the browser and does not call the upload handler', () => {
    const onPasteFiles = vi.fn();
    render(
      <TextComposer
        disabled={false}
        onSend={vi.fn()}
        onPasteFiles={onPasteFiles}
      />,
    );
    const textarea = screen.getByLabelText('文本内容');

    const notPrevented = fireEvent.paste(textarea, {
      clipboardData: clipboard([], 'plain text'),
    });

    expect(notPrevented).toBe(true);
    expect(onPasteFiles).not.toHaveBeenCalled();
  });

  it('blocks pasted files without calling upload when the composer is disabled', () => {
    const onPasteFiles = vi.fn();
    render(
      <TextComposer
        disabled
        onSend={vi.fn()}
        onPasteFiles={onPasteFiles}
      />,
    );
    const textarea = screen.getByLabelText('文本内容');
    const file = new File(['x'], 'x.txt', { type: 'text/plain' });

    const notPrevented = fireEvent.paste(textarea, {
      clipboardData: clipboard([file]),
    });

    expect(notPrevented).toBe(false);
    expect(onPasteFiles).not.toHaveBeenCalled();
  });
});
