const INVITE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const INVITE_LENGTH = 6;

function asciiUpper(character: string): string {
  const code = character.charCodeAt(0);
  if (code >= 0x61 && code <= 0x7a) {
    return String.fromCharCode(code - 0x20);
  }
  return character;
}

export function normalizeInviteCode(input: string): string | null {
  let normalized = '';

  for (const character of input.trim()) {
    let mapped = asciiUpper(character);
    if (mapped === 'O') {
      mapped = '0';
    } else if (mapped === 'I' || mapped === 'L') {
      mapped = '1';
    }
    normalized += mapped;
  }

  if (
    normalized.length !== INVITE_LENGTH ||
    ![...normalized].every((character) => INVITE_ALPHABET.includes(character))
  ) {
    return null;
  }
  return normalized;
}
