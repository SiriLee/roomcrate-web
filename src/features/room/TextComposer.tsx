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
import { useT } from '../../i18n';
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

type ComposerError =
  | { kind: 'empty' }
  | { kind: 'failed'; error: RoomCrateError | null };

export function TextComposer({
  disabled,
  onSend,
  onPasteFiles,
}: TextComposerProps) {
  const { t } = useT();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<ComposerError | null>(null);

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
      setError({ kind: 'empty' });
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
        setError({ kind: 'failed', error: result.error });
      }
    } catch (caught) {
      setError({
        kind: 'failed',
        error: caught instanceof RoomCrateError ? caught : null,
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <label htmlFor="room-text-input">{t('composer.label')}</label>
      <textarea
        id="room-text-input"
        rows={1}
        placeholder={t('composer.placeholder')}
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
        {t('composer.send')}
      </button>
      {error !== null && (
        <p role="alert">
          {error.kind === 'empty'
            ? t('composer.empty')
            : t('composer.failed', {
                reason:
                  error.error === null
                    ? t('composer.unknownError')
                    : errorMessage(error.error, t),
              })}
        </p>
      )}
    </form>
  );
}
