import { expect, test } from '@playwright/test';

import { TINY_PNG, installFakeRoomServer } from './fake-room-server';

const BASE_URL = 'http://127.0.0.1:4173';

test.describe('RoomCrate browser flows', () => {
  test('fake server enforces multipart and file-credential contract edges', async ({
    page,
  }) => {
    const backend = await installFakeRoomServer(page);
    const { inviteCode } = backend.seedRoom();
    await page.goto('/');
    const result = await page.evaluate(
      async ({ code, pngBase64 }) => {
        const pngBytes = Uint8Array.from(atob(pngBase64), (character) =>
          character.charCodeAt(0),
        );
        const validForm = new FormData();
        validForm.append(
          'file',
          new File([pngBytes], 'pixel.png', { type: 'image/png' }),
          'pixel.png',
        );
        const validUpload = await fetch('/api/v1/room/files', {
          method: 'POST',
          headers: { 'X-Room-Code': code },
          body: validForm,
        });
        const validBody = (await validUpload.json()) as {
          entry: { id: string; file: { mime: string; previewable: boolean } };
        };

        const zeroForm = new FormData();
        zeroForm.append(
          'file',
          new File([], 'zero.bin', { type: 'application/octet-stream' }),
          'zero.bin',
        );
        const zeroUpload = await fetch('/api/v1/room/files', {
          method: 'POST',
          headers: { 'X-Room-Code': code },
          body: zeroForm,
        });
        const zeroBody = (await zeroUpload.json()) as {
          entry: { file: { mime: string; previewable: boolean; size: number } };
        };

        const missingBoundary = await fetch('/api/v1/room/files', {
          method: 'POST',
          headers: {
            'X-Room-Code': code,
            'Content-Type': 'multipart/form-data',
          },
          body: 'x',
        });
        const multipleFiles = new FormData();
        multipleFiles.append('file', new File(['a'], 'a.txt'), 'a.txt');
        multipleFiles.append('file', new File(['b'], 'b.txt'), 'b.txt');
        const multipleResponse = await fetch('/api/v1/room/files', {
          method: 'POST',
          headers: { 'X-Room-Code': code },
          body: multipleFiles,
        });
        const emptyName = new FormData();
        emptyName.append('file', new File(['a'], ''), '');
        const emptyNameResponse = await fetch('/api/v1/room/files', {
          method: 'POST',
          headers: { 'X-Room-Code': code },
          body: emptyName,
        });
        const conflictResponse = await fetch(
          `/api/v1/files/${validBody.entry.id}?code=${code}`,
          { headers: { 'X-Room-Code': 'ABCD12' } },
        );
        return {
          validStatus: validUpload.status,
          validMime: validBody.entry.file.mime,
          validPreviewable: validBody.entry.file.previewable,
          zeroStatus: zeroUpload.status,
          zeroSize: zeroBody.entry.file.size,
          zeroMime: zeroBody.entry.file.mime,
          zeroPreviewable: zeroBody.entry.file.previewable,
          missingBoundaryStatus: missingBoundary.status,
          multipleStatus: multipleResponse.status,
          emptyNameStatus: emptyNameResponse.status,
          conflictStatus: conflictResponse.status,
        };
      },
      { code: inviteCode, pngBase64: TINY_PNG.toString('base64') },
    );

    expect(result).toEqual({
      validStatus: 201,
      validMime: 'image/png',
      validPreviewable: true,
      zeroStatus: 201,
      zeroSize: 0,
      zeroMime: 'application/octet-stream',
      zeroPreviewable: false,
      missingBoundaryStatus: 415,
      multipleStatus: 400,
      emptyNameStatus: 400,
      conflictStatus: 400,
    });
  });

  test('creator complete flow: credentials, text, sequential uploads, preview, download, delete, close', async ({
    page,
  }) => {
    const backend = await installFakeRoomServer(page);
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write'], {
        origin: BASE_URL,
      })
      .catch(() => undefined);
    await page.goto('/');

    await page.getByRole('button', { name: '创建房间' }).click();
    await expect(
      page.getByRole('region', { name: '房间已创建' }),
    ).toBeVisible();
    const codeInput = page.getByLabel('邀请码');
    await expect(codeInput).toBeVisible();
    const inviteCode = await codeInput.inputValue();
    const hostToken = await page.getByLabel('管理 token').inputValue();
    expect(inviteCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(hostToken).not.toBe('');
    await expect(page.getByText(/不要发给其他成员/)).toBeVisible();

    await page.getByRole('button', { name: '复制邀请码' }).click();
    await expect(page.getByRole('status')).toContainText(
      /已复制邀请码|复制失败.*手动/,
    );
    await page.getByRole('button', { name: '复制管理 token' }).click();
    await expect(page.getByRole('status')).toContainText(
      /已复制管理 token|复制失败.*手动/,
    );

    const exportDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: '导出管理凭证' }).click();
    const exportDownload = await exportDownloadPromise;
    expect(exportDownload.suggestedFilename()).toBe(
      `roomcrate-host-${inviteCode}.txt`,
    );

    await page.getByRole('button', { name: '进入房间' }).click();
    await expect(
      page.getByRole('region', { name: '房间', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('房主', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: '关闭房间' })).toBeVisible();
    expect(backend.snapshotRequests).toHaveLength(0);

    const rawText = 'Hello <b>world</b>\nsecond line';
    await page.getByLabel('文本内容').fill(rawText);
    await page.getByRole('button', { name: '发送' }).click();
    const entries = page.getByRole('list', { name: '房间条目' });
    const textRow = entries.locator('li').filter({ hasText: rawText });
    await expect(textRow).toHaveCount(1);
    expect(await textRow.locator('p').textContent()).toBe(rawText);
    await expect(entries.locator('b')).toHaveCount(0);

    await page.getByLabel('选择文件上传').setInputFiles([
      { name: 'pixel.png', mimeType: 'image/png', buffer: TINY_PNG },
      {
        name: 'notes.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('plain text notes'),
      },
    ]);
    await expect(page.getByRole('img', { name: 'pixel.png' })).toBeVisible();
    await expect(entries.getByText('notes.txt')).toBeVisible();
    await expect(page.getByRole('list', { name: '上传队列' })).toHaveCount(0);
    expect(backend.maxConcurrentUploads).toBe(1);
    expect(backend.uploadLog.map((item) => item.name)).toEqual([
      'pixel.png',
      'notes.txt',
    ]);
    expect(backend.uploadLog[1].startedAt).toBeGreaterThanOrEqual(
      backend.uploadLog[0].finishedAt,
    );

    await expect
      .poll(() =>
        backend.fileGets.some(
          (item) =>
            item.entryName === 'pixel.png' &&
            item.hasCodeQuery &&
            item.status === 200,
        ),
      )
      .toBe(true);
    const previewGet = backend.fileGets.find(
      (item) => item.entryName === 'pixel.png' && item.hasCodeQuery,
    );
    expect(previewGet?.codeQueryValues).toEqual([inviteCode]);
    expect(previewGet?.roomHeader).toBeNull();
    expect(previewGet?.contentType).toBe('image/png');
    expect(previewGet?.disposition).toMatch(/^inline/);

    const fileDownloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: '下载 pixel.png' }).click();
    const fileDownload = await fileDownloadPromise;
    expect(fileDownload.suggestedFilename()).toBe('pixel.png');
    await expect
      .poll(() =>
        backend.fileGets.some(
          (item) =>
            item.entryName === 'pixel.png' &&
            !item.hasCodeQuery &&
            item.roomHeader === inviteCode &&
            item.status === 200,
        ),
      )
      .toBe(true);
    const downloadGet = backend.fileGets.find(
      (item) =>
        item.entryName === 'pixel.png' &&
        !item.hasCodeQuery &&
        item.roomHeader === inviteCode,
    );
    expect(downloadGet?.codeQueryValues).toEqual([]);
    expect(downloadGet?.contentType).toBe('image/png');
    expect(downloadGet?.disposition).toMatch(/^inline/);

    await textRow.locator('p').click({ button: 'right' });
    const deleteTextButton = textRow.getByRole('button', {
      name: '删除条目',
    });
    await expect(deleteTextButton).toBeVisible();
    await deleteTextButton.click();
    await expect(
      page.getByRole('alertdialog', { name: '确认删除条目' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '确认删除' }).click();
    await expect(
      entries.locator('li').filter({ hasText: rawText }),
    ).toHaveCount(0);

    await page.getByRole('button', { name: '关闭房间' }).click();
    await expect(
      page.getByRole('alertdialog', { name: '确认关闭房间' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '确认关闭房间' }).click();
    await expect(
      page.getByRole('button', { name: '创建房间' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: `进入 ${inviteCode}` }),
    ).toHaveCount(0);
    expect(backend.hasRoom(inviteCode)).toBe(false);
  });

  test('invite-code member uses manual refresh, keeps old entries on 503, disables actions on 404, and leave only clears local state', async ({
    page,
  }) => {
    const backend = await installFakeRoomServer(page);
    const { inviteCode } = backend.seedRoom();
    backend.addExternalText(inviteCode, 'initial entry', 'Creator');
    await page.goto('/');

    await page.getByLabel('邀请码').fill(inviteCode.toLowerCase());
    await page.getByRole('button', { name: '进入房间' }).click();
    await expect(
      page.getByRole('region', { name: '房间', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('initial entry')).toBeVisible();
    await expect(page.getByRole('button', { name: '消息管理' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '关闭房间' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '删除条目' })).toHaveCount(0);

    backend.addExternalText(inviteCode, 'external update', 'Other');
    await page.waitForTimeout(600);
    await expect(page.getByText('external update')).toHaveCount(0);
    await page.getByRole('button', { name: '刷新' }).click();
    await expect(page.getByText('external update')).toBeVisible();

    backend.queueSnapshotFailure(inviteCode, {
      status: 503,
      code: 'server_busy',
      message: '服务器繁忙，请稍后重试',
      retryAfterSeconds: 2,
    });
    await page.getByRole('button', { name: '刷新' }).click();
    await expect(page.getByRole('alert')).toContainText(/服务器暂时无法处理请求/);
    await expect(page.getByRole('alert')).toContainText('2 秒');
    await expect(page.getByText('external update')).toBeVisible();

    backend.queueSnapshotFailure(inviteCode, {
      status: 404,
      code: 'room_not_found',
      message: '房间不存在或已关闭',
    });
    await page.getByRole('button', { name: '刷新' }).click();
    await expect(page.getByRole('alert')).toContainText(
      '房间不存在或已关闭，请确认邀请码',
    );
    await expect(page.getByLabel('文本内容')).toBeDisabled();
    await expect(page.getByLabel('选择文件上传')).toBeDisabled();
    await expect(page.getByRole('button', { name: '刷新' })).toBeDisabled();
    await expect(page.getByText('external update')).toBeVisible();

    await page.getByRole('button', { name: /离开/ }).click();
    await expect(
      page.getByRole('button', { name: '创建房间' }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: `进入 ${inviteCode}` }),
    ).toHaveCount(0);
    expect(backend.hasRoom(inviteCode)).toBe(true);

    await page.getByLabel('邀请码').fill(inviteCode);
    await page.getByRole('button', { name: '进入房间' }).click();
    await expect(
      page.getByRole('region', { name: '房间', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('external update')).toBeVisible();
  });

  test('reload keeps local credentials and sender label; tampered host token only disables management, not text/uploads', async ({
    page,
  }) => {
    const backend = await installFakeRoomServer(page);
    await page.goto('/');
    await page.getByLabel('本机展示标识').fill('Alice');
    await page.getByRole('button', { name: '创建房间' }).click();
    await expect(
      page.getByRole('region', { name: '房间已创建' }),
    ).toBeVisible();
    const inviteCode = await page.getByLabel('邀请码').inputValue();
    await page.getByRole('button', { name: '进入房间' }).click();
    await expect(
      page.getByRole('region', { name: '房间', exact: true }),
    ).toBeVisible();

    await page.getByLabel('文本内容').fill('before tamper');
    await page.getByRole('button', { name: '发送' }).click();
    const entries = page.getByRole('list', { name: '房间条目' });
    await expect(entries.getByText('before tamper')).toBeVisible();
    await expect(entries.getByText('Alice')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('button', { name: `进入 ${inviteCode}` }),
    ).toBeVisible();
    await expect(page.getByLabel('本机展示标识')).toHaveValue('Alice');
    await page.getByRole('button', { name: `进入 ${inviteCode}` }).click();
    await expect(
      page.getByRole('region', { name: '房间', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '消息管理' })).toBeVisible();
    await expect(page.getByText('before tamper')).toBeVisible();

    await page.evaluate((code) => {
      const key = 'roomcrate.rooms.v1';
      const rooms = JSON.parse(window.localStorage.getItem(key) ?? '[]') as Array<{
        inviteCode: string;
        hostToken: string | null;
      }>;
      for (const room of rooms) {
        if (room.inviteCode === code) {
          room.hostToken = 'tampered-token';
        }
      }
      window.localStorage.setItem(key, JSON.stringify(rooms));
    }, inviteCode);
    await page.reload();
    await page.getByRole('button', { name: `进入 ${inviteCode}` }).click();
    await expect(
      page.getByRole('region', { name: '房间', exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: '消息管理' }).click();
    await page.getByRole('button', { name: '删除条目' }).click();
    await page.getByRole('button', { name: '确认删除' }).click();

    await expect(
      page.getByRole('alert').filter({ hasText: '管理凭证无效' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '消息管理' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '关闭房间' })).toHaveCount(0);
    await expect(page.getByText('before tamper')).toBeVisible();
    await expect(page.getByLabel('文本内容')).toBeEnabled();
    await page.getByLabel('文本内容').fill('after invalid token');
    await page.getByRole('button', { name: '发送' }).click();
    await expect(entries.getByText('after invalid token')).toBeVisible();
    await page.getByLabel('选择文件上传').setInputFiles({
      name: 'after-invalid.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('still allowed'),
    });
    await expect(entries.getByText('after-invalid.txt')).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('button', { name: `进入 ${inviteCode}` }),
    ).toBeVisible();
    await page.getByRole('button', { name: `进入 ${inviteCode}` }).click();
    await page.getByRole('button', { name: '关闭房间' }).click();
    await page.getByRole('button', { name: '确认关闭房间' }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: '管理凭证无效' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: '消息管理' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '关闭房间' })).toHaveCount(0);
    await expect(entries.getByText('after invalid token')).toBeVisible();
    await expect(page.getByLabel('文本内容')).toBeEnabled();
    await expect(page.getByLabel('选择文件上传')).toBeEnabled();
    await page.getByLabel('文本内容').fill('after close 403');
    await page.getByRole('button', { name: '发送' }).click();
    await expect(entries.getByText('after close 403')).toBeVisible();
    expect(backend.hasRoom(inviteCode)).toBe(true);
  });

  test('real close gives members 404; entry keeps the local record until local-only removal', async ({
    page,
    browser,
    baseURL,
  }) => {
    const backend = await installFakeRoomServer(page);
    const memberContext = await browser.newContext({
      baseURL: baseURL ?? BASE_URL,
    });
    const memberPage = await memberContext.newPage();
    await installFakeRoomServer(memberPage, backend);
    try {
      await page.goto('/');
      await page.getByRole('button', { name: '创建房间' }).click();
      await expect(
        page.getByRole('region', { name: '房间已创建' }),
      ).toBeVisible();
      const inviteCode = await page.getByLabel('邀请码').inputValue();
      await page.getByRole('button', { name: '进入房间' }).click();
      await expect(
        page.getByRole('region', { name: '房间', exact: true }),
      ).toBeVisible();
      await page.getByLabel('文本内容').fill('shared before close');
      await page.getByRole('button', { name: '发送' }).click();
      await expect(page.getByText('shared before close')).toBeVisible();

      await memberPage.goto('/');
      await memberPage.getByLabel('邀请码').fill(inviteCode);
      await memberPage.getByRole('button', { name: '进入房间' }).click();
      await expect(
        memberPage.getByRole('region', { name: '房间', exact: true }),
      ).toBeVisible();
      await expect(memberPage.getByText('shared before close')).toBeVisible();
      await expect(
        memberPage.getByRole('button', { name: '消息管理' }),
      ).toHaveCount(0);
      await expect(
        memberPage.getByRole('button', { name: '关闭房间' }),
      ).toHaveCount(0);

      await page.getByRole('button', { name: '关闭房间' }).click();
      await page.getByRole('button', { name: '确认关闭房间' }).click();
      await expect(
        page.getByRole('button', { name: '创建房间' }),
      ).toBeVisible();
      await expect(
        page.getByRole('button', { name: `进入 ${inviteCode}` }),
      ).toHaveCount(0);
      expect(backend.hasRoom(inviteCode)).toBe(false);

      await memberPage.getByRole('button', { name: '刷新' }).click();
      await expect(memberPage.getByRole('alert')).toContainText(
        '房间不存在或已关闭，请确认邀请码',
      );
      await expect(memberPage.getByText('shared before close')).toBeVisible();
      await expect(memberPage.getByLabel('文本内容')).toBeDisabled();
      await expect(memberPage.getByLabel('选择文件上传')).toBeDisabled();
      await expect(
        memberPage.getByRole('button', { name: '刷新' }),
      ).toBeDisabled();

      await memberPage.reload();
      await expect(
        memberPage.getByRole('button', { name: `进入 ${inviteCode}` }),
      ).toBeVisible();
      const snapshotsBeforeOpen = backend.snapshotRequests.length;
      await memberPage
        .getByRole('button', { name: `进入 ${inviteCode}` })
        .click();
      await expect(memberPage.getByRole('alert')).toContainText(
        '房间不存在或已关闭，请确认邀请码',
      );
      await expect(
        memberPage.getByRole('button', { name: `进入 ${inviteCode}` }),
      ).toBeVisible();
      const snapshotsBeforeRemove = backend.snapshotRequests.length;
      expect(snapshotsBeforeRemove).toBe(snapshotsBeforeOpen + 1);

      await memberPage
        .getByRole('button', { name: '仅移除本机记录' })
        .click();
      await expect(
        memberPage.getByRole('button', { name: `进入 ${inviteCode}` }),
      ).toHaveCount(0);
      expect(backend.snapshotRequests.length).toBe(snapshotsBeforeRemove);
    } finally {
      await memberContext.close();
    }
  });

  test('pasting files into the room text box uploads them directly and keeps typed text', async ({
    page,
  }) => {
    const backend = await installFakeRoomServer(page);
    await page.goto('/');
    await page.getByRole('button', { name: '创建房间' }).click();
    await page.getByRole('button', { name: '进入房间' }).click();
    const textarea = page.getByLabel('文本内容');
    await textarea.fill('draft remains');
    await textarea.focus();

    await page.evaluate(() => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(
        new File([new Uint8Array([1, 2, 3])], 'pasted.bin', {
          type: 'application/octet-stream',
        }),
      );
      dataTransfer.items.add(
        new File(['pasted notes'], 'pasted.txt', { type: 'text/plain' }),
      );
      (document.activeElement as HTMLElement).dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: dataTransfer,
          bubbles: true,
          cancelable: true,
        }),
      );
    });

    const entries = page.getByRole('list', { name: '房间条目' });
    await expect(entries.getByText('pasted.bin')).toBeVisible();
    await expect(entries.getByText('pasted.txt')).toBeVisible();
    expect(backend.uploadLog.map((item) => item.name)).toEqual([
      'pasted.bin',
      'pasted.txt',
    ]);
    await expect(textarea).toHaveValue('draft remains');
    await expect(page.getByRole('list', { name: '上传队列' })).toHaveCount(0);
  });
});
