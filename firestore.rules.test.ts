/**
 * Security Rules Specification Verification Tests (Dirty Dozen)
 * Documents expected PERMISSION_DENIED outcomes for adversarial payloads against firestore.rules.
 */

export const DIRTY_DOZEN_CASES = [
  {
    id: 1,
    target: '/portal_settings/config',
    op: 'write',
    auth: null,
    payload: {
      judul: 'Hacked Title',
      subJudul: 'Sub',
      waktuPengumuman: '2026-12-20T00:00:00Z',
      linkPendaftaran: 'https://evil.example.com'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 2,
    target: '/portal_settings/config',
    op: 'update',
    auth: { uid: 'spoof', token: { email: 'fathironmy4@gmail.com', email_verified: false } },
    payload: { judul: 'Spoofed' },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 3,
    target: '/portal_settings/config',
    op: 'update',
    auth: { uid: 'user1', token: { email: 'random@example.com', email_verified: true } },
    payload: { judul: 'Non-admin edit' },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 4,
    target: '/portal_settings/config',
    op: 'create',
    auth: { uid: 'admin', token: { email: 'fathironmy4@gmail.com', email_verified: true } },
    payload: { judul: 'Open Recruitment', subJudul: 'HMPS TI', waktuPengumuman: '2026-12-20T00:00:00Z', linkPendaftaran: 'https://example.com', ghostField: true },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 5,
    target: '/portal_settings/config',
    op: 'update',
    auth: { uid: 'admin', token: { email: 'fathironmy4@gmail.com', email_verified: true } },
    payload: { judul: '' },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 6,
    target: '/portal_settings/config',
    op: 'update',
    auth: { uid: 'admin', token: { email: 'fathironmy4@gmail.com', email_verified: true } },
    payload: { linkPendaftaran: 'javascript:alert(1)' },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 7,
    target: '/portal_settings/config',
    op: 'update',
    auth: { uid: 'admin', token: { email: 'fathironmy4@gmail.com', email_verified: true } },
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 8,
    target: '/candidates',
    op: 'list',
    auth: null,
    payload: null,
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 9,
    target: '/portal_settings',
    op: 'list',
    auth: null,
    payload: null,
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 10,
    target: '/candidates/' + 'a'.repeat(150),
    op: 'get',
    auth: null,
    payload: null,
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 11,
    target: '/admins/user1',
    op: 'create',
    auth: { uid: 'user1', token: { email: 'user1@example.com', email_verified: true } },
    payload: { email: 'user1@example.com', role: 'admin' },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 12,
    target: '/candidates/TI26-999',
    op: 'create',
    auth: { uid: 'admin', token: { email: 'fathironmy4@gmail.com', email_verified: true } },
    payload: { kodeUnik: 'TI26-999', nim: '2026999', nama: 'Test', divisi: 'InvalidDiv', status: 'HACKED' },
    expected: 'PERMISSION_DENIED'
  }
];
