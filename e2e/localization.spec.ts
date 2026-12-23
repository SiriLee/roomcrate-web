import { expect, test } from '@playwright/test';

import { installFakeRoomServer } from './fake-room-server';

test.describe('localized browser experience', () => {
  test.use({ locale: 'en-US' });

  test('detects English, switches live, persists the choice, and keeps room drafts', async ({
    page,
  }) => {
    const backend = await installFakeRoomServer(page);
    const { inviteCode } = backend.seedRoom();
    backend.addExternalText(inviteCode, 'seed message', 'Other');
    await page.goto('/');

    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(
      page.getByRole('button', { name: 'Create room' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Customize' }).click();
    await expect(
      page.getByRole('group', { name: 'Interface language' }),
    ).toBeVisible();
    await page.getByRole('button', { name: '简体中文' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
    await expect(
      page.getByRole('heading', { name: '临时分享空间' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.getByRole('button', { name: 'Close settings' }).click();
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(
      page.getByRole('button', { name: 'Create room' }),
    ).toBeVisible();

    await page.getByLabel('Invite code', { exact: true }).fill(inviteCode);
    await page.getByRole('button', { name: 'Enter room' }).click();
    await expect(
      page.getByRole('region', { name: 'Room', exact: true }),
    ).toBeVisible();
    await expect(page.getByText('seed message')).toBeVisible();

    const textarea = page.getByLabel('Message', { exact: true });
    await textarea.fill('draft stays');
    backend.queueSnapshotFailure(inviteCode, {
      status: 503,
      code: 'server_busy',
      message: '服务器繁忙，请稍后重试',
      retryAfterSeconds: 2,
    });
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      'The server is temporarily unavailable. Try again later. Retry in 2s.',
    );
    await expect(page.getByRole('alert')).not.toContainText('服务器繁忙');

    await page.getByRole('button', { name: 'Customize' }).click();
    await page.getByRole('button', { name: '简体中文' }).click();
    await page.getByRole('button', { name: '关闭设置' }).click();

    await expect(
      page.getByRole('region', { name: '房间', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(
      '服务器暂时无法处理请求，请稍后重试（请 2 秒后重试）',
    );
    await expect(page.getByLabel('文本内容', { exact: true })).toHaveValue(
      'draft stays',
    );
    await expect(page.locator('html')).toHaveAttribute('lang', 'zh-CN');
  });
});
