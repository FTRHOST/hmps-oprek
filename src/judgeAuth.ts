/**
 * Shared judge credential helpers.
 *
 * Password penilai tidak pernah disimpan sebagai plaintext. Admin dan portal
 * penilai sama-sama menurunkan hash PBKDF2-SHA256 dari (username, password)
 * sehingga Firestore hanya menyimpan hash dan dapat memverifikasinya lewat
 * security rules tanpa membocorkan password asli.
 */

const PBKDF2_ITERATIONS = 120_000;
const SALT_PREFIX = 'hmps-ti-judge:';

export function normalizeJudgeUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function judgeDocId(username: string): string {
  const cleanUser = normalizeJudgeUsername(username);
  return `judge_${cleanUser.replace(/[^a-z0-9_-]/g, '_')}`;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashJudgePassword(username: string, password: string): Promise<string> {
  const cleanUser = normalizeJudgeUsername(username);
  const cleanPass = password.trim();
  if (!cleanUser || !cleanPass) {
    throw new Error('Username dan password penilai wajib diisi.');
  }
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    throw new Error(
      'Browser ini tidak mendukung Web Crypto. Buka portal melalui HTTPS atau localhost.'
    );
  }

  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(cleanPass),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`${SALT_PREFIX}${cleanUser}`),
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return toHex(bits);
}
