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
      const clipboard = navigatorRef?.clipboard;
      if (clipboard === undefined || typeof clipboard.writeText !== 'function') {
        return false;
      }
      try {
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

      const anchor = documentRef.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      documentRef.body?.appendChild(anchor);
      try {
        anchor.click();
      } finally {
        anchor.remove();
        const schedule =
          env.setTimeout ??
          ((callback: () => void, timeout?: number) =>
            globalThis.setTimeout(callback, timeout));
        schedule(() => urlApi.revokeObjectURL(objectUrl), 0);
      }
    },
  };
}
