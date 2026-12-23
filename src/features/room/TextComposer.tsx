import {
  useState,
  type ClipboardEvent,
  type FormEvent,
} from 'react';

import {
  errorMessage,
  RoomCrateError,
} from '../../api/errors';
import type { Entry } from '../../domain/types';
import { collectClipboardFiles } from './upload-files';
import type { OperationResult } from './useRoomController';

export interface TextComposerProps {
  disabled: boolean;
  onSend(text: string): Promise<OperationResult<Entry>>;
  onPasteFiles?(files: File[]): void;
}

const WRAP_STYLE = {
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
} as const;

export function TextComposer({
  disabled,
  onSend,
  onPasteFiles,
}: TextComposerProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = collectClipboardFiles(event.clipboardData);
    if (files.length === 0) {
      return;
    }
    event.preventDefault();
    if (disabled) {
      return;
    }
    onPasteFiles?.(files);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (disabled || sending) {
      return;
    }
    if (text.trim() === '') {
      setError('文本不能为空。');
      return;
    }

    const submitted = text;
    setSending(true);
    setError(null);
    try {
      const result = await onSend(submitted);
      if (result.ok) {
        setText((current) => (current === submitted ? '' : current));
      } else {
        setError(
          `${errorMessage(result.error)} 若不确定是否已提交，请先手动刷新确认后再重试。`,
        );
      }
    } catch (caught) {
      setError(
        `${
          caught instanceof RoomCrateError
            ? errorMessage(caught)
            : '发送失败，请稍后手动重试。'
        } 若不确定是否已提交，请先手动刷新确认后再重试。`,
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label htmlFor="room-text-input">文本内容</label>
      <textarea
        id="room-text-input"
        rows={1}
        placeholder="发送消息，Shift + Enter 换行"
        enterKeyHint="send"
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.shiftKey ||
              event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
          event.preventDefault();
          if (!event.repeat) event.currentTarget.form?.requestSubmit();
        }}
        value={text}
        disabled={disabled}
        style={WRAP_STYLE}
        onChange={(event) => setText(event.target.value)}
        onPaste={handlePaste}
      />
      <button type="submit" disabled={disabled || sending}>
        发送
      </button>
      {error !== null && <p role="alert">{error}</p>}
    </form>
  );
}
