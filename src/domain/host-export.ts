import type { Translate } from '../i18n';
import type { CreatedRoom } from './types';

export function hostExportFileName(inviteCode: string): string {
  return `roomcrate-host-${inviteCode}.txt`;
}

export function formatHostExport(room: CreatedRoom, t: Translate): string {
  return [
    t('export.title'),
    '',
    t('export.inviteCode', { code: room.inviteCode }),
    t('export.hostToken', { token: room.hostToken }),
    '',
    t('export.warning'),
  ].join('\n');
}
