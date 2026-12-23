type DroppedItem = DataTransferItem & {
  webkitGetAsEntry?: () => { isDirectory?: boolean } | null;
};

export function collectDroppedFiles(dataTransfer: DataTransfer): File[] {
  const items = Array.from(dataTransfer.items ?? []) as DroppedItem[];
  const supportsEntries =
    items.length > 0 &&
    items.some((item) => typeof item.webkitGetAsEntry === 'function');

  if (!supportsEntries) {
    return Array.from(dataTransfer.files ?? []);
  }

  const files: File[] = [];
  for (const item of items) {
    if (typeof item.webkitGetAsEntry !== 'function') {
      continue;
    }
    const entry = item.webkitGetAsEntry();
    if (entry?.isDirectory === true) {
      continue;
    }
    const file = item.getAsFile?.();
    if (file !== null && file !== undefined) {
      files.push(file);
    }
  }
  return files;
}

export function collectClipboardFiles(dataTransfer: DataTransfer): File[] {
  const files: File[] = [];
  for (const item of Array.from(dataTransfer.items ?? [])) {
    if (item.kind !== 'file') {
      continue;
    }
    const file = item.getAsFile?.();
    if (file !== null && file !== undefined) {
      files.push(file);
    }
  }
  if (files.length > 0) {
    return files;
  }
  return Array.from(dataTransfer.files ?? []);
}
