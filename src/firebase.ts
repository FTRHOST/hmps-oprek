import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInAnonymously,
  signInWithPopup,
  signOut,
  type Unsubscribe as AuthUnsubscribe,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import { hashJudgePassword, judgeDocId, normalizeJudgeUsername } from './judgeAuth';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

export const PRIMARY_ADMIN_EMAIL = 'fathironmy4@gmail.com';

export const DIVISIONS = ['Humas', 'RnD', 'Medinfo', 'PSDM', 'Ecotif'] as const;
export type DivisionName = (typeof DIVISIONS)[number];

export const CANDIDATE_STATUSES = ['DITERIMA', 'CADANGAN', 'BELUM LOLOS'] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

export const PORTAL_LIMITS = {
  JUDUL_MIN: 1,
  JUDUL_MAX: 120,
  JUDUL_KEDUA_MAX: 120,
  SUBJUDUL_MIN: 1,
  SUBJUDUL_MAX: 500,
  WAKTU_MAX: 64,
  LINK_MIN: 8,
  LINK_MAX: 500,
} as const;

export const CANDIDATE_LIMITS = {
  KODE_MIN: 3,
  KODE_MAX: 32,
  NIM_MIN: 3,
  NIM_MAX: 32,
  NAMA_MIN: 1,
  NAMA_MAX: 120,
  CATATAN_MAX: 600,
  FOTO_MAX: 500,
} as const;

export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const VALID_URL_REGEX = /^https?:\/\/.+/i;

export interface PortalSettingsData {
  judul?: string;
  judulKedua?: string;
  subJudul?: string;
  waktuPengumuman?: string;
  linkPendaftaran?: string;
}

export interface PortalSettingsInput {
  judul: string;
  judulKedua: string;
  subJudul: string;
  waktuPengumuman: string;
  linkPendaftaran: string;
}

export interface JudgeAssessment {
  score: number;
  notes: string;
  updatedAt?: string;
}

export interface CandidateData {
  kodeUnik: string;
  nim: string;
  nama: string;
  divisi: DivisionName | string;
  status: CandidateStatus | string;
  catatan?: string;
  foto?: string;
  email?: string;
  noHp?: string;
  tempatTanggalLahir?: string;
  angkatan?: string;
  alamatDomisili?: string;
  motivasi?: string;
  divisiAlternatif?: string;
  alasanDivisi?: string;
  cv?: string;
  suratKesanggupan?: string;
  ktmKhs?: string;
  portofolio?: string;
  fotoFormal?: string;
  buktiFollow?: string;
  assessments?: Record<string, JudgeAssessment>;
  totalScore?: number;
}

export interface CandidateInput extends Partial<CandidateData> {
  kodeUnik: string;
  nim: string;
  nama: string;
  divisi: DivisionName;
  status: CandidateStatus;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  role: 'admin';
}

function parseTimestampOrString(value: unknown): string | undefined {
  if (!value) return undefined;
  if (
    typeof value === 'object' &&
    value !== null &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    const date = (value as { toDate: () => Date }).toDate();
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().slice(0, PORTAL_LIMITS.WAKTU_MAX);
    if (!trimmed) return undefined;
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString();
  }
  return undefined;
}

function parsePortalSnapshotData(raw: Record<string, unknown>): PortalSettingsData {
  const parsed: PortalSettingsData = {};

  if (typeof raw.judul === 'string' && raw.judul.trim()) {
    parsed.judul = raw.judul.trim().slice(0, PORTAL_LIMITS.JUDUL_MAX);
  }
  if (typeof raw.judulKedua === 'string') {
    parsed.judulKedua = raw.judulKedua.trim().slice(0, PORTAL_LIMITS.JUDUL_KEDUA_MAX);
  }
  if (typeof raw.subJudul === 'string' && raw.subJudul.trim()) {
    parsed.subJudul = raw.subJudul.trim().slice(0, PORTAL_LIMITS.SUBJUDUL_MAX);
  }
  const waktuISO = parseTimestampOrString(raw.waktuPengumuman);
  if (waktuISO) {
    parsed.waktuPengumuman = waktuISO;
  }
  if (
    typeof raw.linkPendaftaran === 'string' &&
    VALID_URL_REGEX.test(raw.linkPendaftaran.trim())
  ) {
    parsed.linkPendaftaran = raw.linkPendaftaran.trim().slice(0, PORTAL_LIMITS.LINK_MAX);
  }

  return parsed;
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

/* ==========================================================================
   PUBLIC PORTAL READERS
   ========================================================================== */

export function subscribePortalSettings(
  onUpdate: (settings: PortalSettingsData | null) => void
): Unsubscribe {
  const docPath = 'portal_settings/config';
  const ref = doc(db, 'portal_settings', 'config');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      onUpdate(parsePortalSnapshotData((snap.data() || {}) as Record<string, unknown>));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
  );
}

export async function fetchCandidateByCode(rawCode: string): Promise<CandidateData | null> {
  const cleaned = rawCode.trim().slice(0, CANDIDATE_LIMITS.KODE_MAX);
  if (!cleaned || !VALID_ID_REGEX.test(cleaned)) {
    return null;
  }

  const normalizedUpper = cleaned.toUpperCase();
  const candidatesToTry =
    normalizedUpper === cleaned ? [cleaned] : [normalizedUpper, cleaned];

  for (const id of candidatesToTry) {
    const docPath = `candidates/${id}`;
    try {
      const snap = await getDoc(doc(db, 'candidates', id));
      if (snap.exists()) {
        const d = snap.data() || {};
        return {
          kodeUnik: typeof d.kodeUnik === 'string' ? d.kodeUnik.slice(0, CANDIDATE_LIMITS.KODE_MAX) : id,
          nim: typeof d.nim === 'string' ? d.nim.slice(0, CANDIDATE_LIMITS.NIM_MAX) : '',
          nama: typeof d.nama === 'string' ? d.nama.slice(0, CANDIDATE_LIMITS.NAMA_MAX) : '-',
          divisi: typeof d.divisi === 'string' ? d.divisi : 'Humas',
          status: typeof d.status === 'string' ? d.status : 'BELUM LOLOS',
          catatan: typeof d.catatan === 'string' ? d.catatan.slice(0, CANDIDATE_LIMITS.CATATAN_MAX) : '',
          foto: typeof d.foto === 'string' ? d.foto.slice(0, CANDIDATE_LIMITS.FOTO_MAX) : '',
        };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
  }

  return null;
}

/* ==========================================================================
   ADMIN AUTHENTICATION (/mimin)
   ========================================================================== */

export function subscribeAuthState(callback: (user: User | null) => void): AuthUnsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signInWithGooglePopup(): Promise<User> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const result = await signInWithPopup(auth, provider);
  return result.user;
}

export async function signOutAdmin(): Promise<void> {
  await signOut(auth);
}

export async function checkAdminAccess(
  user: User | null
): Promise<{ isAdmin: boolean; isPrimaryAdmin: boolean }> {
  if (!user || !user.emailVerified) {
    return { isAdmin: false, isPrimaryAdmin: false };
  }
  if (user.email === PRIMARY_ADMIN_EMAIL) {
    return { isAdmin: true, isPrimaryAdmin: true };
  }

  const docPath = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return { isAdmin: snap.exists(), isPrimaryAdmin: false };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

/* ==========================================================================
   ADMIN PORTAL SETTINGS CRUD (/mimin)
   ========================================================================== */

export async function getPortalSettingsOnce(): Promise<{
  exists: boolean;
  data: PortalSettingsData | null;
}> {
  const docPath = 'portal_settings/config';
  try {
    const snap = await getDoc(doc(db, 'portal_settings', 'config'));
    if (!snap.exists()) {
      return { exists: false, data: null };
    }
    return {
      exists: true,
      data: parsePortalSnapshotData((snap.data() || {}) as Record<string, unknown>),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function savePortalSettings(input: PortalSettingsInput): Promise<void> {
  const judul = input.judul.trim().slice(0, PORTAL_LIMITS.JUDUL_MAX);
  const judulKedua = input.judulKedua.trim().slice(0, PORTAL_LIMITS.JUDUL_KEDUA_MAX);
  const subJudul = input.subJudul.trim().slice(0, PORTAL_LIMITS.SUBJUDUL_MAX);
  const linkPendaftaran = input.linkPendaftaran.trim().slice(0, PORTAL_LIMITS.LINK_MAX);
  const parsedDate = new Date(input.waktuPengumuman);

  if (judul.length < PORTAL_LIMITS.JUDUL_MIN) {
    throw new Error('Judul utama wajib diisi (minimal 1 karakter).');
  }
  if (subJudul.length < PORTAL_LIMITS.SUBJUDUL_MIN) {
    throw new Error('Sub judul wajib diisi (minimal 1 karakter).');
  }
  if (Number.isNaN(parsedDate.getTime())) {
    throw new Error('Waktu pengumuman tidak valid.');
  }
  if (linkPendaftaran.length < PORTAL_LIMITS.LINK_MIN || !VALID_URL_REGEX.test(linkPendaftaran)) {
    throw new Error('Link pendaftaran harus diawali http:// atau https://.');
  }

  const waktuPengumuman = parsedDate.toISOString().slice(0, PORTAL_LIMITS.WAKTU_MAX);
  const docPath = 'portal_settings/config';
  const ref = doc(db, 'portal_settings', 'config');

  let alreadyExists = false;
  try {
    const existingSnap = await getDoc(ref);
    alreadyExists = existingSnap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (alreadyExists) {
    try {
      await updateDoc(ref, {
        judul,
        judulKedua,
        subJudul,
        waktuPengumuman,
        linkPendaftaran,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  } else {
    try {
      await setDoc(ref, {
        judul,
        judulKedua,
        subJudul,
        waktuPengumuman,
        linkPendaftaran,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }
}

/* ==========================================================================
   ADMIN CANDIDATES CRUD (/mimin)
   ========================================================================== */

export function generateRandomCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  let res = '';
  for (let i = 0; i < 6; i++) {
    res += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return res;
}

export async function listAllCandidates(maxResults = 200): Promise<CandidateData[]> {
  const path = 'candidates';
  try {
    const q = query(collection(db, path), orderBy('kodeUnik'), limit(maxResults));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        kodeUnik: typeof data.kodeUnik === 'string' ? data.kodeUnik : d.id,
        nim: typeof data.nim === 'string' ? data.nim : '',
        nama: typeof data.nama === 'string' ? data.nama : '-',
        divisi: typeof data.divisi === 'string' ? data.divisi : 'Humas',
        status: typeof data.status === 'string' ? data.status : 'BELUM LOLOS',
        catatan: typeof data.catatan === 'string' ? data.catatan : '',
        foto: typeof data.foto === 'string' ? data.foto : '',
        email: typeof data.email === 'string' ? data.email : '',
        noHp: typeof data.noHp === 'string' ? data.noHp : '',
        tempatTanggalLahir: typeof data.tempatTanggalLahir === 'string' ? data.tempatTanggalLahir : '',
        angkatan: typeof data.angkatan === 'string' ? data.angkatan : '',
        alamatDomisili: typeof data.alamatDomisili === 'string' ? data.alamatDomisili : '',
        motivasi: typeof data.motivasi === 'string' ? data.motivasi : '',
        divisiAlternatif: typeof data.divisiAlternatif === 'string' ? data.divisiAlternatif : '',
        alasanDivisi: typeof data.alasanDivisi === 'string' ? data.alasanDivisi : '',
        cv: typeof data.cv === 'string' ? data.cv : '',
        suratKesanggupan: typeof data.suratKesanggupan === 'string' ? data.suratKesanggupan : '',
        ktmKhs: typeof data.ktmKhs === 'string' ? data.ktmKhs : '',
        portofolio: typeof data.portofolio === 'string' ? data.portofolio : '',
        fotoFormal: typeof data.fotoFormal === 'string' ? data.fotoFormal : '',
        buktiFollow: typeof data.buktiFollow === 'string' ? data.buktiFollow : '',
        assessments: (data.assessments || {}) as Record<string, JudgeAssessment>,
        totalScore: typeof data.totalScore === 'number' ? data.totalScore : 0,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function sanitizeCandidateInput(input: CandidateInput) {
  const kodeUnik = (input.kodeUnik && input.kodeUnik.trim().length >= 3)
    ? input.kodeUnik.trim().toUpperCase().slice(0, CANDIDATE_LIMITS.KODE_MAX)
    : generateRandomCode();
  const nim = (input.nim || '').trim().slice(0, CANDIDATE_LIMITS.NIM_MAX);
  const nama = (input.nama || '').trim().slice(0, CANDIDATE_LIMITS.NAMA_MAX);
  const divisi = input.divisi || 'Humas';
  const status = input.status || 'BELUM LOLOS';
  const catatan = (input.catatan || '').trim().slice(0, CANDIDATE_LIMITS.CATATAN_MAX);
  const foto = (input.foto || '').trim().slice(0, CANDIDATE_LIMITS.FOTO_MAX);

  const email = (input.email || '').trim().slice(0, 200);
  const noHp = (input.noHp || '').trim().slice(0, 50);
  const tempatTanggalLahir = (input.tempatTanggalLahir || '').trim().slice(0, 200);
  const angkatan = (input.angkatan || '').trim().slice(0, 50);
  const alamatDomisili = (input.alamatDomisili || '').trim().slice(0, 500);
  const motivasi = (input.motivasi || '').trim().slice(0, 2000);
  const divisiAlternatif = (input.divisiAlternatif || '').trim().slice(0, 200);
  const alasanDivisi = (input.alasanDivisi || '').trim().slice(0, 2000);
  const cv = (input.cv || '').trim().slice(0, 500);
  const suratKesanggupan = (input.suratKesanggupan || '').trim().slice(0, 500);
  const ktmKhs = (input.ktmKhs || '').trim().slice(0, 500);
  const portofolio = (input.portofolio || '').trim().slice(0, 500);
  const fotoFormal = (input.fotoFormal || '').trim().slice(0, 500);
  const buktiFollow = (input.buktiFollow || '').trim().slice(0, 500);
  const assessments = input.assessments || {};
  const totalScore = input.totalScore || 0;

  if (!nama) {
    throw new Error('Nama peserta wajib diisi.');
  }

  return {
    kodeUnik,
    nim: nim || generateRandomCode(),
    nama,
    divisi,
    status,
    catatan,
    foto,
    email,
    noHp,
    tempatTanggalLahir,
    angkatan,
    alamatDomisili,
    motivasi,
    divisiAlternatif,
    alasanDivisi,
    cv,
    suratKesanggupan,
    ktmKhs,
    portofolio,
    fotoFormal,
    buktiFollow,
    assessments,
    totalScore,
  };
}

export async function saveCandidate(input: CandidateInput, isEdit: boolean): Promise<void> {
  const clean = sanitizeCandidateInput(input);
  const docPath = `candidates/${clean.kodeUnik}`;
  const ref = doc(db, 'candidates', clean.kodeUnik);

  if (isEdit) {
    try {
      await updateDoc(ref, {
        nim: clean.nim,
        nama: clean.nama,
        divisi: clean.divisi,
        status: clean.status,
        catatan: clean.catatan,
        foto: clean.foto,
        email: clean.email,
        noHp: clean.noHp,
        tempatTanggalLahir: clean.tempatTanggalLahir,
        angkatan: clean.angkatan,
        alamatDomisili: clean.alamatDomisili,
        motivasi: clean.motivasi,
        divisiAlternatif: clean.divisiAlternatif,
        alasanDivisi: clean.alasanDivisi,
        cv: clean.cv,
        suratKesanggupan: clean.suratKesanggupan,
        ktmKhs: clean.ktmKhs,
        portofolio: clean.portofolio,
        fotoFormal: clean.fotoFormal,
        buktiFollow: clean.buktiFollow,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
    return;
  }

  let alreadyExists = false;
  try {
    const snap = await getDoc(ref);
    alreadyExists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (alreadyExists) {
    throw new Error(`Kode unik "${clean.kodeUnik}" sudah terdaftar. Gunakan mode edit atau kode lain.`);
  }

  try {
    await setDoc(ref, {
      kodeUnik: clean.kodeUnik,
      nim: clean.nim,
      nama: clean.nama,
      divisi: clean.divisi,
      status: clean.status,
      catatan: clean.catatan,
      foto: clean.foto,
      email: clean.email,
      noHp: clean.noHp,
      tempatTanggalLahir: clean.tempatTanggalLahir,
      angkatan: clean.angkatan,
      alamatDomisili: clean.alamatDomisili,
      motivasi: clean.motivasi,
      divisiAlternatif: clean.divisiAlternatif,
      alasanDivisi: clean.alasanDivisi,
      cv: clean.cv,
      suratKesanggupan: clean.suratKesanggupan,
      ktmKhs: clean.ktmKhs,
      portofolio: clean.portofolio,
      fotoFormal: clean.fotoFormal,
      buktiFollow: clean.buktiFollow,
      assessments: clean.assessments || {},
      totalScore: clean.totalScore || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function removeCandidate(kodeUnik: string): Promise<void> {
  const cleanId = kodeUnik.trim().slice(0, CANDIDATE_LIMITS.KODE_MAX);
  if (!cleanId || !VALID_ID_REGEX.test(cleanId)) {
    throw new Error('Kode unik tidak valid.');
  }
  const docPath = `candidates/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'candidates', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

export async function removeCandidatesBatch(kodeUniks: string[]): Promise<number> {
  if (!kodeUniks.length) return 0;
  const batch = writeBatch(db);
  let count = 0;
  for (const id of kodeUniks) {
    const cleanId = id.trim().slice(0, CANDIDATE_LIMITS.KODE_MAX);
    if (cleanId && VALID_ID_REGEX.test(cleanId)) {
      const ref = doc(db, 'candidates', cleanId);
      batch.delete(ref);
      count++;
    }
  }
  if (count === 0) return 0;
  try {
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'candidates');
  }
}

export async function resetCandidateAssessments(kodeUniks: string[]): Promise<number> {
  if (!kodeUniks.length) return 0;
  const batch = writeBatch(db);
  let count = 0;
  for (const id of kodeUniks) {
    const cleanId = id.trim().slice(0, CANDIDATE_LIMITS.KODE_MAX);
    if (cleanId && VALID_ID_REGEX.test(cleanId)) {
      batch.update(doc(db, 'candidates', cleanId), {
        assessments: {},
        totalScore: 0,
        updatedAt: serverTimestamp(),
      });
      count++;
    }
  }
  if (count === 0) return 0;
  try {
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'candidates');
  }
}

export async function saveCandidatesBatch(inputs: CandidateInput[]): Promise<number> {
  if (!inputs.length) return 0;
  const bounded = inputs.slice(0, 500).map(sanitizeCandidateInput);
  const batch = writeBatch(db);
  let count = 0;

  for (const item of bounded) {
    const ref = doc(db, 'candidates', item.kodeUnik);
    batch.set(ref, {
      kodeUnik: item.kodeUnik,
      nim: item.nim,
      nama: item.nama,
      divisi: item.divisi,
      status: item.status,
      catatan: item.catatan,
      foto: item.foto,
      email: item.email,
      noHp: item.noHp,
      tempatTanggalLahir: item.tempatTanggalLahir,
      angkatan: item.angkatan,
      alamatDomisili: item.alamatDomisili,
      motivasi: item.motivasi,
      divisiAlternatif: item.divisiAlternatif,
      alasanDivisi: item.alasanDivisi,
      cv: item.cv,
      suratKesanggupan: item.suratKesanggupan,
      ktmKhs: item.ktmKhs,
      portofolio: item.portofolio,
      fotoFormal: item.fotoFormal,
      buktiFollow: item.buktiFollow,
      assessments: item.assessments || {},
      totalScore: item.totalScore || 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }, { merge: true });
    count++;
  }

  try {
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'candidates');
  }
}

export interface JudgeRecord {
  id: string;
  username: string;
  name: string;
  hasPassword: boolean;
}

export interface JudgeSession {
  judgeId: string;
  judgeHash: string;
}

export interface JudgeProfile {
  id: string;
  username: string;
  name: string;
}

export async function listJudges(maxResults = 50): Promise<JudgeRecord[]> {
  const path = 'judges';
  try {
    const q = query(collection(db, path), limit(maxResults));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        id: d.id,
        username: typeof data.username === 'string' ? data.username : '',
        name: typeof data.name === 'string' ? data.name : '',
        hasPassword: typeof data.passwordHash === 'string' && data.passwordHash.length > 0,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveJudge(username: string, password: string, name: string): Promise<string> {
  const cleanUser = normalizeJudgeUsername(username);
  const cleanName = name.trim();
  if (!cleanUser || !password.trim() || !cleanName) {
    throw new Error('Username, password, dan nama penilai wajib diisi.');
  }
  if (password.trim().length < 8) {
    throw new Error('Password penilai minimal 8 karakter.');
  }

  const passwordHash = await hashJudgePassword(cleanUser, password);
  const id = judgeDocId(cleanUser);
  const ref = doc(db, 'judges', id);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        username: cleanUser,
        passwordHash,
        password: deleteField(),
        name: cleanName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        username: cleanUser,
        passwordHash,
        name: cleanName,
        createdAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `judges/${id}`);
  }
}

export async function removeJudge(id: string): Promise<void> {
  const cleanId = id.trim();
  if (!cleanId) throw new Error('ID penilai tidak valid.');
  try {
    await deleteDoc(doc(db, 'judges', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `judges/${cleanId}`);
  }
}

export async function signInJudgeAnonymously(): Promise<User> {
  if (auth.currentUser) {
    if (auth.currentUser.isAnonymous) return auth.currentUser;
    throw new Error(
      'Sesi Google admin sedang aktif di browser ini. Keluar dari console admin terlebih dahulu atau gunakan jendela privat untuk login sebagai penilai.'
    );
  }
  const result = await signInAnonymously(auth);
  return result.user;
}

export async function createJudgeSession(username: string, password: string): Promise<JudgeSession> {
  const user = await signInJudgeAnonymously();
  const judgeId = judgeDocId(username);
  const judgeHash = await hashJudgePassword(username, password);

  try {
    await setDoc(doc(db, 'judge_sessions', user.uid), {
      judgeId,
      judgeHash,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `judge_sessions/${user.uid}`);
  }

  return { judgeId, judgeHash };
}

export async function getActiveJudgeSession(): Promise<JudgeSession | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const snap = await getDoc(doc(db, 'judge_sessions', user.uid));
    if (!snap.exists()) return null;
    const data = snap.data() || {};
    if (typeof data.judgeId !== 'string' || !data.judgeId) return null;
    return {
      judgeId: data.judgeId,
      judgeHash: typeof data.judgeHash === 'string' ? data.judgeHash : '',
    };
  } catch {
    return null;
  }
}

export async function getJudgeProfile(judgeId: string): Promise<JudgeProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'judges', judgeId));
    if (!snap.exists()) return null;
    const data = snap.data() || {};
    return {
      id: snap.id,
      username: typeof data.username === 'string' ? data.username : '',
      name: typeof data.name === 'string' ? data.name : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `judges/${judgeId}`);
  }
}

export async function signOutJudge(): Promise<void> {
  const user = auth.currentUser;
  if (user) {
    try {
      await deleteDoc(doc(db, 'judge_sessions', user.uid));
    } catch {
      // Sesi lokal tetap dihapus walaupun dokumen sudah tidak ada.
    }
  }
  await signOut(auth);
}

export async function saveCandidateAssessment(
  kodeUnik: string,
  judgeId: string,
  score: number,
  notes: string
): Promise<void> {
  const cleanCode = kodeUnik.trim().toUpperCase();
  const cleanJudge = judgeId.trim();
  const clampedScore = Math.max(0, Math.min(10, Number(score) || 0));
  const cleanNotes = (notes || '').trim().slice(0, 500);

  const ref = doc(db, 'candidates', cleanCode);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error(`Peserta dengan kode ${cleanCode} tidak ditemukan.`);
    }
    const data = snap.data() || {};
    const assessments = (data.assessments || {}) as Record<string, JudgeAssessment>;
    assessments[cleanJudge] = {
      score: clampedScore,
      notes: cleanNotes,
      updatedAt: new Date().toISOString(),
    };

    let total = 0;
    for (const jId of Object.keys(assessments)) {
      total += Number(assessments[jId]?.score || 0);
    }

    await updateDoc(ref, {
      assessments,
      totalScore: total,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `candidates/${cleanCode}`);
  }
}

/* ==========================================================================
   QUEUE ADMIN (single account for /antrean) & LIVE QUEUE STATE
   ========================================================================== */

export interface QueueAdminRecord {
  exists: boolean;
  username: string;
  name: string;
  hasPassword: boolean;
}

export interface QueueAdminProfile {
  username: string;
  name: string;
}

export interface QueueEntry {
  kodeUnik: string;
  nama: string;
  nim: string;
  divisi: string;
}

export interface QueueStateData {
  current: QueueEntry | null;
  queue: QueueEntry[];
}

function parseQueueEntry(raw: unknown): QueueEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const kodeUnik = typeof data.kodeUnik === 'string' ? data.kodeUnik : '';
  const nama = typeof data.nama === 'string' ? data.nama : '';
  if (!kodeUnik || !nama) return null;
  return {
    kodeUnik,
    nama,
    nim: typeof data.nim === 'string' ? data.nim : '',
    divisi: typeof data.divisi === 'string' ? data.divisi : '',
  };
}

export async function getQueueAdminAccount(): Promise<QueueAdminRecord> {
  try {
    const snap = await getDoc(doc(db, 'queue_admin', 'account'));
    if (!snap.exists()) {
      return { exists: false, username: '', name: '', hasPassword: false };
    }
    const data = snap.data() || {};
    return {
      exists: true,
      username: typeof data.username === 'string' ? data.username : '',
      name: typeof data.name === 'string' ? data.name : '',
      hasPassword: typeof data.passwordHash === 'string' && data.passwordHash.length > 0,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'queue_admin/account');
  }
}

export async function saveQueueAdminAccount(
  username: string,
  password: string,
  name: string
): Promise<void> {
  const cleanUser = normalizeJudgeUsername(username);
  const cleanName = name.trim();
  if (!cleanUser || !cleanName || !password.trim()) {
    throw new Error('Nama, username, dan password admin antrean wajib diisi.');
  }
  if (!VALID_ID_REGEX.test(cleanUser)) {
    throw new Error('Username hanya boleh berisi huruf, angka, "-" atau "_" (tanpa spasi).');
  }
  if (password.trim().length < 8) {
    throw new Error('Password admin antrean minimal 8 karakter.');
  }

  const passwordHash = await hashJudgePassword(cleanUser, password);
  const ref = doc(db, 'queue_admin', 'account');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        username: cleanUser,
        passwordHash,
        name: cleanName,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        username: cleanUser,
        passwordHash,
        name: cleanName,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'queue_admin/account');
  }
}

export async function removeQueueAdminAccount(): Promise<void> {
  try {
    await deleteDoc(doc(db, 'queue_admin', 'account'));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'queue_admin/account');
  }
}

export async function signInQueueAdminAnonymously(): Promise<User> {
  if (auth.currentUser) {
    if (auth.currentUser.isAnonymous) return auth.currentUser;
    throw new Error(
      'Sesi Google admin sedang aktif di browser ini. Keluar dari console admin terlebih dahulu atau gunakan jendela privat untuk login sebagai admin antrean.'
    );
  }
  const result = await signInAnonymously(auth);
  return result.user;
}

export async function createQueueAdminSession(username: string, password: string): Promise<void> {
  const user = await signInQueueAdminAnonymously();
  const cleanUser = normalizeJudgeUsername(username);
  const passwordHash = await hashJudgePassword(cleanUser, password);
  try {
    await setDoc(doc(db, 'queue_admin_sessions', user.uid), {
      username: cleanUser,
      passwordHash,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `queue_admin_sessions/${user.uid}`);
  }
}

export async function getActiveQueueAdminSession(): Promise<{ username: string } | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    const snap = await getDoc(doc(db, 'queue_admin_sessions', user.uid));
    if (!snap.exists()) return null;
    const data = snap.data() || {};
    if (typeof data.username !== 'string' || !data.username) return null;
    return { username: data.username };
  } catch {
    return null;
  }
}

export async function getQueueAdminProfile(): Promise<QueueAdminProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'queue_admin', 'account'));
    if (!snap.exists()) return null;
    const data = snap.data() || {};
    return {
      username: typeof data.username === 'string' ? data.username : '',
      name: typeof data.name === 'string' ? data.name : '',
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'queue_admin/account');
  }
}

export async function signOutQueueAdmin(): Promise<void> {
  const user = auth.currentUser;
  if (user) {
    try {
      await deleteDoc(doc(db, 'queue_admin_sessions', user.uid));
    } catch {
      // Sesi lokal tetap dihapus walaupun dokumen sudah tidak ada.
    }
  }
  await signOut(auth);
}

export function subscribeQueueState(
  onChange: (state: QueueStateData) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const ref = doc(db, 'queue_state', 'current');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange({ current: null, queue: [] });
        return;
      }
      const data = snap.data() || {};
      const current = parseQueueEntry(data.current);
      const rawQueue = Array.isArray(data.queue) ? data.queue : [];
      const queue = rawQueue
        .map(parseQueueEntry)
        .filter((item): item is QueueEntry => item !== null);
      onChange({ current, queue });
    },
    (error) => {
      if (onError) onError(extractQueueErrorMessage(error));
    }
  );
}

function extractQueueErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) return parsed.error;
  } catch {
    // plain message
  }
  return raw || 'Gagal memuat data antrean.';
}

export async function saveQueueState(
  current: QueueEntry | null,
  queue: QueueEntry[]
): Promise<void> {
  const cleanCurrent = current ? parseQueueEntry(current) : null;
  const cleanQueue = queue
    .map(parseQueueEntry)
    .filter((entry): entry is QueueEntry => entry !== null)
    .slice(0, 300);
  try {
    await setDoc(doc(db, 'queue_state', 'current'), {
      current: cleanCurrent,
      queue: cleanQueue,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'queue_state/current');
  }
}

/* ==========================================================================
   PUBLIC ACCEPTED BOARD (/keterima) — projection without kodeUnik or PII
   ========================================================================== */

export interface AcceptedEntry {
  nama: string;
  nim: string;
  divisi: DivisionName;
}

export interface AcceptedBoardData {
  entries: AcceptedEntry[];
  updatedAt?: string;
}

const VALID_DIVISION_SET = new Set<string>(DIVISIONS);

function parseAcceptedEntry(raw: unknown): AcceptedEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const nama = typeof data.nama === 'string' ? data.nama.trim().slice(0, CANDIDATE_LIMITS.NAMA_MAX) : '';
  const nim = typeof data.nim === 'string' ? data.nim.trim().slice(0, CANDIDATE_LIMITS.NIM_MAX) : '';
  const divisiRaw = typeof data.divisi === 'string' ? data.divisi.trim() : '';
  if (!nama || !VALID_DIVISION_SET.has(divisiRaw)) return null;
  return {
    nama,
    nim,
    divisi: divisiRaw as DivisionName,
  };
}

export function buildAcceptedEntriesFromCandidates(candidates: CandidateData[]): AcceptedEntry[] {
  return candidates
    .filter((c) => c.status === 'DITERIMA')
    .map((c) =>
      parseAcceptedEntry({
        nama: c.nama,
        nim: c.nim,
        divisi: c.divisi,
      })
    )
    .filter((entry): entry is AcceptedEntry => entry !== null)
    .sort((a, b) => {
      const divCmp = a.divisi.localeCompare(b.divisi, 'id');
      if (divCmp !== 0) return divCmp;
      return a.nama.localeCompare(b.nama, 'id', { sensitivity: 'base' });
    })
    .slice(0, 300);
}

export function subscribeAcceptedBoard(
  onChange: (board: AcceptedBoardData) => void,
  onError?: (message: string) => void
): Unsubscribe {
  const ref = doc(db, 'accepted_board', 'current');
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange({ entries: [] });
        return;
      }
      const data = (snap.data() || {}) as Record<string, unknown>;
      const rawEntries = Array.isArray(data.entries) ? data.entries : [];
      const entries = rawEntries
        .map(parseAcceptedEntry)
        .filter((item): item is AcceptedEntry => item !== null)
        .slice(0, 300);
      const updatedAt = parseTimestampOrString(data.updatedAt);
      onChange({ entries, updatedAt });
    },
    (error) => {
      if (onError) onError(extractQueueErrorMessage(error));
    }
  );
}

export async function getAcceptedBoardOnce(): Promise<{
  exists: boolean;
  data: AcceptedBoardData;
}> {
  const docPath = 'accepted_board/current';
  try {
    const snap = await getDoc(doc(db, 'accepted_board', 'current'));
    if (!snap.exists()) {
      return { exists: false, data: { entries: [] } };
    }
    const raw = (snap.data() || {}) as Record<string, unknown>;
    const rawEntries = Array.isArray(raw.entries) ? raw.entries : [];
    const entries = rawEntries
      .map(parseAcceptedEntry)
      .filter((item): item is AcceptedEntry => item !== null)
      .slice(0, 300);
    return {
      exists: true,
      data: {
        entries,
        updatedAt: parseTimestampOrString(raw.updatedAt),
      },
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function syncAcceptedBoardFromCandidates(
  candidates?: CandidateData[]
): Promise<{ count: number }> {
  const source = candidates ?? (await listAllCandidates(300));
  const entries = buildAcceptedEntriesFromCandidates(source);
  try {
    await setDoc(doc(db, 'accepted_board', 'current'), {
      entries,
      updatedAt: serverTimestamp(),
    });
    return { count: entries.length };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'accepted_board/current');
  }
}

export async function seedSampleCandidates(samples: CandidateInput[]): Promise<number> {
  const bounded = samples.slice(0, 10).map(sanitizeCandidateInput);
  const batch = writeBatch(db);
  let count = 0;

  for (const item of bounded) {
    const docPath = `candidates/${item.kodeUnik}`;
    const ref = doc(db, 'candidates', item.kodeUnik);
    try {
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          kodeUnik: item.kodeUnik,
          nim: item.nim,
          nama: item.nama,
          divisi: item.divisi,
          status: item.status,
          catatan: item.catatan,
          foto: item.foto,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count += 1;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, docPath);
    }
  }

  if (count === 0) return 0;

  try {
    await batch.commit();
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'candidates');
  }
}

/* ==========================================================================
   PRIMARY ADMIN REGISTRY (/admins)
   ========================================================================== */

export async function listAdmins(maxResults = 50): Promise<AdminUserRecord[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, path), limit(maxResults));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        uid: d.id,
        email: typeof data.email === 'string' ? data.email : '',
        role: 'admin',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAdminUser(uid: string, email: string): Promise<void> {
  const cleanUid = uid.trim().slice(0, 128);
  const cleanEmail = email.trim().toLowerCase().slice(0, 200);

  if (!cleanUid || !VALID_ID_REGEX.test(cleanUid)) {
    throw new Error('UID harus valid (hanya huruf, angka, "-" atau "_").');
  }
  if (cleanEmail.length < 3 || !cleanEmail.includes('@')) {
    throw new Error('Alamat email tidak valid.');
  }

  const docPath = `admins/${cleanUid}`;
  const ref = doc(db, 'admins', cleanUid);

  let alreadyExists = false;
  try {
    const snap = await getDoc(ref);
    alreadyExists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }

  if (alreadyExists) {
    try {
      await updateDoc(ref, {
        email: cleanEmail,
        role: 'admin',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  } else {
    try {
      await setDoc(ref, {
        email: cleanEmail,
        role: 'admin',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, docPath);
    }
  }
}

export async function removeAdminUser(uid: string): Promise<void> {
  const cleanUid = uid.trim().slice(0, 128);
  if (!cleanUid || !VALID_ID_REGEX.test(cleanUid)) {
    throw new Error('UID tidak valid.');
  }
  const docPath = `admins/${cleanUid}`;
  try {
    await deleteDoc(doc(db, 'admins', cleanUid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}
