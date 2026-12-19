import type { CreatedRoom } from './types';

export function hostExportFileName(inviteCode: string): string {
  return `roomcrate-host-${inviteCode}.txt`;
}

export function formatHostExport(room: CreatedRoom): string {
  return [
    'RoomCrate 房间管理凭证',
    '',
    `邀请码：${room.inviteCode}`,
    `管理令牌：${room.hostToken}`,
    '',
    '注意：管理令牌只用于删除条目/关房，不要发给房间成员；请妥善保存。',
  ].join('\n');
}
