export interface BrowserActions {
  copyText(text: string): Promise<boolean>;
  downloadBlob(blob: Blob, fileName: string): void;
}

interface BrowserEnv {
  navigator?: Navigator;
  document?: Document;
  urlApi?: typeof URL;
  setTimeout?: typeof setTimeout;
}

function copyTextWithLegacyCommand(
  documentRef: Document | undefined,
  text: string,
): boolean {
  if (!documentRef) {
    return false;
  }
  const previousFocus = documentRef.activeElement as
    | { focus?: (options?: FocusOptions) => void }
    | null;
  let area: HTMLTextAreaElement | null = null;
  try {
    if (
      !documentRef.body ||
      typeof documentRef.execCommand !== 'function'
    ) {
      return false;
    }
    area = documentRef.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('aria-hidden', 'true');
    area.style.position = 'fixed';
    area.style.top = '0';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    documentRef.body.appendChild(area);
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, text.length);
    return documentRef.execCommand('copy');
  } catch {
    return false;
  } finally {
    if (area !== null) {
      try {
        area.remove();
      } catch {
        // Cleanup must not replace the copy result.
      }
    }
    if (
      previousFocus &&
      typeof previousFocus.focus === 'function'
    ) {
      try {
        previousFocus.focus({ preventScroll: true });
      } catch {
        // Restoring focus is best-effort.
      }
    }
  }
}

export function createBrowserActions(env: BrowserEnv = {}): BrowserActions {
  const navigatorRef = env.navigator ?? globalThis.navigator;
  const documentRef = env.document ?? globalThis.document;
  const urlApi = env.urlApi ?? globalThis.URL;

  return {
    async copyText(text: string) {
      try {
        const clipboard = navigatorRef?.clipboard;
        if (
          clipboard !== undefined &&
          typeof clipboard.writeText === 'function'
        ) {
          try {
            await clipboard.writeText(text);
            return true;
          } catch {
            // Fall through to the user-gesture-compatible legacy path.
          }
        }
      } catch {
        // Reading clipboard or invoking writeText can throw synchronously.
      }
      return copyTextWithLegacyCommand(documentRef, text);
    },

    downloadBlob(blob: Blob, fileName: string) {
      let objectUrl: string;
      try {
        objectUrl = urlApi.createObjectURL(blob);
      } catch {
        return;
      }

      let anchor: HTMLAnchorElement;
      try {
        anchor = documentRef.createElement('a');
        anchor.href = objectUrl;
        anchor.download = fileName;
        documentRef.body?.appendChild(anchor);
      } catch {
        urlApi.revokeObjectURL(objectUrl);
        return;
      }
      try {
        anchor.click();
      } catch {
        // A blocked click must not surface as an uncaught UI error.
      } finally {
        anchor.remove();
        const schedule =
          env.setTimeout ??
          ((callback: () => void, timeout?: number) =>
            globalThis.setTimeout(callback, timeout));
        const revoke = () => urlApi.revokeObjectURL(objectUrl);
        try {
          schedule(revoke, 0);
        } catch {
          revoke();
        }
      }
    },
  };
}
