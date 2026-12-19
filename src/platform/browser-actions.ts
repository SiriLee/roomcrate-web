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

export function createBrowserActions(env: BrowserEnv = {}): BrowserActions {
  const navigatorRef = env.navigator ?? globalThis.navigator;
  const documentRef = env.document ?? globalThis.document;
  const urlApi = env.urlApi ?? globalThis.URL;

  return {
    async copyText(text: string) {
      try {
        const clipboard = navigatorRef?.clipboard;
        if (
          clipboard === undefined ||
          typeof clipboard.writeText !== 'function'
        ) {
          return false;
        }
        await clipboard.writeText(text);
        return true;
      } catch {
        return false;
      }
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
