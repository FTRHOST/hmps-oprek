import { useCallback, useEffect, useMemo, useState, useRef, type FormEvent } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  ListOrdered,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  addAdminUser,
  CANDIDATE_LIMITS,
  CANDIDATE_STATUSES,
  checkAdminAccess,
  DIVISIONS,
  generateRandomCode,
  getPortalSettingsOnce,
  getQueueAdminAccount,
  listAdmins,
  listAllCandidates,
  listJudges,
  PORTAL_LIMITS,
  removeAdminUser,
  removeCandidate,
  removeCandidatesBatch,
  removeJudge,
  removeQueueAdminAccount,
  resetCandidateAssessments,
  saveCandidate,
  saveCandidatesBatch,
  saveJudge,
  savePortalSettings,
  saveQueueAdminAccount,
  seedSampleCandidates,
  signInWithGooglePopup,
  signOutAdmin,
  subscribeAuthState,
  syncAcceptedBoardFromCandidates,
  VALID_ID_REGEX,
  VALID_URL_REGEX,
  type AdminUserRecord,
  type CandidateData,
  type CandidateInput,
  type CandidateStatus,
  type DivisionName,
  type JudgeRecord,
  type QueueAdminRecord,
} from './firebase';

type AdminTab = 'config' | 'candidates' | 'judges' | 'antrean' | 'admins';

const DIVISI_ALTERNATIF_SUGGESTIONS = [
  'Humas (Public Image Department)',
  'RnD (Research and Development)',
  'Medinfo (Visual Communication)',
  'PSDM (Talent Development)',
  'Ecotif (Creative Economy Department)',
];

// Samakan label divisi alternatif dari form/CSV dengan nama divisi baku.
function normalizeDivisionLabel(value: string): string {
  const l = (value || '').toLowerCase();
  if (l.includes('humas') || l.includes('public image')) return 'Humas';
  if (l.includes('rnd') || l.includes('research')) return 'RnD';
  if (l.includes('medinfo') || l.includes('visual')) return 'Medinfo';
  if (l.includes('psdm') || l.includes('talent')) return 'PSDM';
  if (l.includes('ecotif') || l.includes('creative')) return 'Ecotif';
  return '';
}

function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Cegah CSV formula injection saat file dibuka di spreadsheet.
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function initialAdminTab(): AdminTab {
  if (typeof window === 'undefined') return 'config';
  const params = new URLSearchParams(window.location.search);
  const tab = params.get('tab');
  if (tab === 'judges' || tab === 'candidates' || tab === 'antrean' || tab === 'admins') return tab;
  return 'config';
}

const DEFAULT_CONFIG = {
  judul: 'Open Recruitment',
  judulKedua: 'HMPS TI 2027.',
  subJudul:
    'Himpunan Mahasiswa Program Studi Teknologi Informasi Fakultas Sains dan Teknologi Universitas Islam Negeri Salatiga',
  linkPendaftaran:
    'https://docs.google.com/forms/d/e/1FAIpQLSeKDGsKnDPtwXToZ_rIoz5gUUhbUyz0QtxmCVRko2DKCZgjBw/viewform?usp=header',
};

const SAMPLE_CANDIDATES: CandidateInput[] = [
  {
    kodeUnik: 'TI27-001',
    nim: '2027001',
    nama: 'Nadia Putri Pratiwi',
    divisi: 'RnD',
    status: 'DITERIMA',
    foto: '',
    catatan:
      'Selamat! Kamu dinyatakan lolos dan bergabung di Research and Development (RnD) HMPS TI UIN Salatiga. Harap hadir pada rapat perdana kepengurusan pekan depan.',
  },
  {
    kodeUnik: 'TI27-002',
    nim: '2027002',
    nama: 'Raka Pratama Wijaya',
    divisi: 'Medinfo',
    status: 'DITERIMA',
    foto: '',
    catatan:
      'Selamat bergabung di Visual Communication (Medinfo) HMPS TI UIN Salatiga. Portofolio desain editorial dan konten kreatifmu sangat relevan dengan program kerja periode ini.',
  },
  {
    kodeUnik: 'TI27-003',
    nim: '2027003',
    nama: 'Fajar Ramadhan Hakim',
    divisi: 'PSDM',
    status: 'CADANGAN',
    foto: '',
    catatan:
      'Kamu masuk dalam daftar cadangan Talent Development (PSDM). Panitia akan menghubungi melalui kontak terdaftar apabila kuota penyesuaian dibuka.',
  },
  {
    kodeUnik: 'TI27-004',
    nim: '2027004',
    nama: 'Siti Aisyah Kartika',
    divisi: 'Ecotif',
    status: 'BELUM LOLOS',
    foto: '',
    catatan:
      'Terima kasih telah berpartisipasi dalam Open Recruitment HMPS TI UIN Salatiga. Jangan berkecil hati, terus kembangkan potensimu dan nantikan kepanitiaan terbuka berikutnya.',
  },
  {
    kodeUnik: 'TI27-005',
    nim: '2027005',
    nama: 'Dimas Bagaskara',
    divisi: 'Humas',
    status: 'DITERIMA',
    foto: '',
    catatan:
      'Selamat! Kemampuan komunikasi publik dan relasi eksternalmu terpilih untuk memperkuat Public Image Department (Humas) HMPS TI UIN Salatiga.',
  },
  {
    kodeUnik: 'TI27-006',
    nim: '2027006',
    nama: 'Clarissa Aurelia Tan',
    divisi: 'PSDM',
    status: 'DITERIMA',
    foto: '',
    catatan:
      'Selamat bergabung di Talent Development (PSDM). Semangat kepemimpinan dan pengembangan potensi mahasiswa yang kamu bawa siap memperkuat himpunan.',
  },
  {
    kodeUnik: 'TI27-007',
    nim: '2027007',
    nama: 'Bagus Setiawan Putra',
    divisi: 'RnD',
    status: 'CADANGAN',
    foto: '',
    catatan:
      'Kamu tercatat sebagai kandidat cadangan Research and Development (RnD). Pantau informasi lanjutan dari tim penilai dalam 3x24 jam.',
  },
  {
    kodeUnik: 'TI27-008',
    nim: '2027008',
    nama: 'Meilani Kusuma Dewi',
    divisi: 'Ecotif',
    status: 'DITERIMA',
    foto: '',
    catatan:
      'Selamat! Gagasan kewirausahaan kreatifmu terpilih untuk memperkuat Creative Economy Department (Ecotif) HMPS TI UIN Salatiga.',
  },
];

function toDatetimeLocalValue(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function defaultTargetLocalValue(): string {
  return toDatetimeLocalValue(new Date(Date.now() + (3 * 86400 + 14 * 3600 + 27 * 60) * 1000));
}

function extractReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed?.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Kuota harian Firestore tercapai. Kuota akan direset otomatis setiap tengah malam waktu Pasifik.';
      }
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return `Akses ditolak oleh aturan Firestore (${parsed.operationType || 'operasi'} pada ${parsed.path || 'dokumen'}). Pastikan akun terverifikasi sebagai admin.`;
      }
      return parsed.error;
    }
  } catch {
    // plain error message
  }
  return raw || 'Terjadi kesalahan yang tidak terduga.';
}

function formatReadableLocalDate(localVal: string): string {
  if (!localVal) return '-';
  const d = new Date(localVal);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

function statusTextClass(status: string): string {
  if (status === 'DITERIMA') return 'text-emerald-700 font-semibold';
  if (status === 'CADANGAN') return 'text-amber-700 font-semibold';
  return 'text-rose-700 font-semibold';
}

function statusDisplayLabel(status: string): string {
  if (status === 'DITERIMA') return 'Diterima (Lolos)';
  if (status === 'CADANGAN') return 'Cadangan';
  return 'Belum Lolos';
}

export default function MiminApp() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [authRoleLoading, setAuthRoleLoading] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isPrimaryAdmin, setIsPrimaryAdmin] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [copiedUid, setCopiedUid] = useState(false);

  const [activeTab, setActiveTab] = useState<AdminTab>(initialAdminTab);

  // Portal Config State
  const [configLoading, setConfigLoading] = useState(false);
  const [configExists, setConfigExists] = useState(false);
  const [judul, setJudul] = useState(DEFAULT_CONFIG.judul);
  const [judulKedua, setJudulKedua] = useState(DEFAULT_CONFIG.judulKedua);
  const [subJudul, setSubJudul] = useState(DEFAULT_CONFIG.subJudul);
  const [waktuLocal, setWaktuLocal] = useState(defaultTargetLocalValue);
  const [linkPendaftaran, setLinkPendaftaran] = useState(DEFAULT_CONFIG.linkPendaftaran);
  const [configSaving, setConfigSaving] = useState(false);
  const [configNotice, setConfigNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Candidates State
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidates, setCandidates] = useState<CandidateData[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDivisi, setFilterDivisi] = useState<string>('ALL');
  const [filterDivisiAlternatif, setFilterDivisiAlternatif] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [candidatesNotice, setCandidatesNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [seedingBusy, setSeedingBusy] = useState(false);
  const [confirmDeleteCode, setConfirmDeleteCode] = useState<string | null>(null);
  const [deletingCode, setDeletingCode] = useState<string | null>(null);

  const [selectedKodeUniks, setSelectedKodeUniks] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const csvFileInputRef = useRef<HTMLInputElement>(null);
  const [resetBusy, setResetBusy] = useState(false);
  const [confirmResetCode, setConfirmResetCode] = useState<string | null>(null);
  const [confirmResetSelected, setConfirmResetSelected] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  function handleToggleSelectAll() {
    if (selectedKodeUniks.size === filteredCandidates.length && filteredCandidates.length > 0) {
      setSelectedKodeUniks(new Set());
    } else {
      setSelectedKodeUniks(new Set(filteredCandidates.map((c) => c.kodeUnik)));
    }
  }

  function handleToggleSelectOne(kodeUnik: string) {
    const next = new Set(selectedKodeUniks);
    if (next.has(kodeUnik)) {
      next.delete(kodeUnik);
    } else {
      next.add(kodeUnik);
    }
    setSelectedKodeUniks(next);
  }

  async function handleBulkDeleteSelected() {
    if (selectedKodeUniks.size === 0) return;
    setBulkDeleting(true);
    setCandidatesNotice(null);
    try {
      const list = Array.from(selectedKodeUniks);
      await removeCandidatesBatch(list);
      setCandidates((prev) => prev.filter((c) => !selectedKodeUniks.has(c.kodeUnik)));
      setSelectedKodeUniks(new Set());
      const syncRes = await syncAcceptedBoardFromCandidates().catch(() => null);
      setCandidatesNotice({
        type: 'ok',
        text: syncRes
          ? `${list.length} data peserta terpilih berhasil dihapus. Tabel /keterima disinkronkan (${syncRes.count} diterima).`
          : `${list.length} data peserta terpilih berhasil dihapus.`,
      });
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setBulkDeleting(false);
    }
  }

  async function handleDeleteAllCandidates() {
    setBulkDeleting(true);
    setCandidatesNotice(null);
    try {
      const allCodes = candidates.map((c) => c.kodeUnik);
      await removeCandidatesBatch(allCodes);
      setCandidates([]);
      setSelectedKodeUniks(new Set());
      setConfirmDeleteAll(false);
      await syncAcceptedBoardFromCandidates([]).catch(() => null);
      setCandidatesNotice({
        type: 'ok',
        text: 'Semua data peserta berhasil dihapus dan tabel /keterima dikosongkan.',
      });
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setBulkDeleting(false);
    }
  }

  function parseCSVRows(text: string): string[][] {
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentField = '';
    let insideQuote = false;

    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      const nextChar = text[i + 1];

      if (char === '"') {
        if (insideQuote && nextChar === '"') {
          currentField += '"';
          i++;
        } else {
          insideQuote = !insideQuote;
        }
      } else if (char === ',' && !insideQuote) {
        currentRow.push(currentField.trim());
        currentField = '';
      } else if ((char === '\r' && nextChar === '\n') || char === '\n') {
        if (!insideQuote) {
          if (char === '\r') i++;
          currentRow.push(currentField.trim());
          if (currentRow.some((f) => f.length > 0)) {
            rows.push(currentRow);
          }
          currentRow = [];
          currentField = '';
        } else {
          currentField += '\n';
        }
      } else {
        currentField += char;
      }
    }
    if (currentField || currentRow.length > 0) {
      currentRow.push(currentField.trim());
      if (currentRow.some((f) => f.length > 0)) {
        rows.push(currentRow);
      }
    }
    return rows;
  }

  function mapDivision(raw: string): DivisionName {
    const l = (raw || '').toLowerCase();
    if (l.includes('humas') || l.includes('public image')) return 'Humas';
    if (l.includes('rnd') || l.includes('research')) return 'RnD';
    if (l.includes('medinfo') || l.includes('visual')) return 'Medinfo';
    if (l.includes('psdm') || l.includes('talent')) return 'PSDM';
    if (l.includes('ecotif') || l.includes('creative economy')) return 'Ecotif';
    return 'Humas';
  }

  async function handleCsvFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvImporting(true);
    setCandidatesNotice(null);

    try {
      const text = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
      const rawRows = parseCSVRows(text);
      if (rawRows.length < 2) {
        throw new Error('File CSV kosong atau format header tidak valid.');
      }

      const headers = rawRows[0].map((h) => h.trim().toLowerCase());
      const dataRows = rawRows.slice(1);

      const idxNama = headers.findIndex((h) => h.includes('nama'));
      const idxEmail = headers.findIndex((h) => h.includes('email'));
      const idxNim = headers.findIndex((h) => h.includes('nim'));
      const idxHp = headers.findIndex((h) => h.includes('hp') || h.includes('telp'));
      const idxDivisi = headers.findIndex((h) => h.includes('divisi') && h.includes('utama'));
      const fallbackDivisi = headers.findIndex((h) => h.includes('divisi'));

      const pick = (row: string[], index: number, fallbackIndex: number): string =>
        (index >= 0 ? row[index] : row[fallbackIndex]) || '';

      const inputs: CandidateInput[] = [];
      for (let i = 0; i < dataRows.length; i++) {
        const row = dataRows[i];
        const nama = pick(row, idxNama, 0);
        const email = pick(row, idxEmail, 1);
        const nim = pick(row, idxNim, 2) || `2027${String(i + 1).padStart(3, '0')}`;
        const noHp = pick(row, idxHp, 3);
        const tempatTanggalLahir = row[4] || '';
        const angkatan = row[5] || '';
        const alamatDomisili = row[6] || '';
        const motivasi = row[7] || '';
        const rawDiv =
          (idxDivisi >= 0
            ? row[idxDivisi]
            : fallbackDivisi >= 0
            ? row[fallbackDivisi]
            : row[8]) || 'Humas';
        const divisiAlternatif = row[9] || '';
        const alasanDivisi = row[10] || '';
        const cv = row[11] || '';
        const suratKesanggupan = row[12] || '';
        const ktmKhs = row[13] || '';
        const portofolio = row[14] || '';
        const fotoFormal = row[15] || '';
        const buktiFollow = row[16] || '';

        if (!nama) continue;

        const cleanNim = nim.replace(/[^a-zA-Z0-9_-]/g, '');
        const kodeUnik = generateRandomCode();
        const divisi = mapDivision(rawDiv);
        const catatan = motivasi.slice(0, 300);

        inputs.push({
          kodeUnik,
          nim: cleanNim || `2027${i + 1}`,
          nama,
          divisi,
          status: 'BELUM LOLOS',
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
          catatan,
          foto: fotoFormal.startsWith('http') ? fotoFormal : '',
        });
      }

      if (inputs.length === 0) {
        throw new Error('Tidak ada data peserta valid yang dapat diparsing dari CSV.');
      }

      const savedCount = await saveCandidatesBatch(inputs);
      const syncRes = await syncAcceptedBoardFromCandidates().catch(() => null);
      setCandidatesNotice({
        type: 'ok',
        text: syncRes
          ? `Berhasil mengimport ${savedCount} peserta dari file CSV. Tabel /keterima disinkronkan (${syncRes.count} diterima).`
          : `Berhasil mengimport ${savedCount} peserta dari file CSV.`,
      });
      await loadCandidates();
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setCsvImporting(false);
      if (e.target) e.target.value = '';
    }
  }

  // Candidate Drawer/Modal State
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorMode, setEditorMode] = useState<'create' | 'edit'>('create');
  const [formKodeUnik, setFormKodeUnik] = useState('');
  const [formNim, setFormNim] = useState('');
  const [formNama, setFormNama] = useState('');
  const [formDivisi, setFormDivisi] = useState<DivisionName>('Humas');
  const [formDivisiAlternatif, setFormDivisiAlternatif] = useState('');
  const [formStatus, setFormStatus] = useState<CandidateStatus>('DITERIMA');
  const [formFoto, setFormFoto] = useState('');
  const [formCatatan, setFormCatatan] = useState('');
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Admins Registry State
  const [adminsLoading, setAdminsLoading] = useState(false);
  const [adminUsers, setAdminUsers] = useState<AdminUserRecord[]>([]);
  const [newAdminUid, setNewAdminUid] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminSaving, setAdminSaving] = useState(false);
  const [adminNotice, setAdminNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteAdminUid, setConfirmDeleteAdminUid] = useState<string | null>(null);

  // Judges Registry State
  const [judgesLoading, setJudgesLoading] = useState(false);
  const [judges, setJudges] = useState<JudgeRecord[]>([]);
  const [newJudgeName, setNewJudgeName] = useState('');
  const [newJudgeUsername, setNewJudgeUsername] = useState('');
  const [newJudgePassword, setNewJudgePassword] = useState('');
  const [judgeSaving, setJudgeSaving] = useState(false);
  const [judgeNotice, setJudgeNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteJudgeId, setConfirmDeleteJudgeId] = useState<string | null>(null);

  // Queue Admin State (single account for /antrean)
  const [queueAdminLoading, setQueueAdminLoading] = useState(false);
  const [queueAdminAccount, setQueueAdminAccount] = useState<QueueAdminRecord | null>(null);
  const [queueAdminName, setQueueAdminName] = useState('');
  const [queueAdminUsername, setQueueAdminUsername] = useState('');
  const [queueAdminPassword, setQueueAdminPassword] = useState('');
  const [queueAdminSaving, setQueueAdminSaving] = useState(false);
  const [queueAdminNotice, setQueueAdminNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [confirmDeleteQueueAdmin, setConfirmDeleteQueueAdmin] = useState(false);

  // Public Accepted Board (/keterima) sync state
  const [syncingAcceptedBoard, setSyncingAcceptedBoard] = useState(false);

  // Auth Listener
  useEffect(() => {
    const unsub = subscribeAuthState(async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      setAuthError('');

      if (!nextUser) {
        setIsAdmin(false);
        setIsPrimaryAdmin(false);
        return;
      }

      setAuthRoleLoading(true);
      try {
        const access = await checkAdminAccess(nextUser);
        setIsAdmin(access.isAdmin);
        setIsPrimaryAdmin(access.isPrimaryAdmin);
      } catch (err) {
        setIsAdmin(false);
        setIsPrimaryAdmin(false);
        setAuthError(extractReadableError(err));
      } finally {
        setAuthRoleLoading(false);
      }
    });
    return unsub;
  }, []);

  const loadPortalConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigNotice(null);
    try {
      const res = await getPortalSettingsOnce();
      setConfigExists(res.exists);
      if (res.data) {
        setJudul(res.data.judul || DEFAULT_CONFIG.judul);
        setJudulKedua(res.data.judulKedua ?? DEFAULT_CONFIG.judulKedua);
        setSubJudul(res.data.subJudul || DEFAULT_CONFIG.subJudul);
        setWaktuLocal(
          res.data.waktuPengumuman
            ? toDatetimeLocalValue(res.data.waktuPengumuman)
            : defaultTargetLocalValue()
        );
        setLinkPendaftaran(res.data.linkPendaftaran || DEFAULT_CONFIG.linkPendaftaran);
      }
    } catch (err) {
      setConfigNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setConfigLoading(false);
    }
  }, []);

  const loadCandidates = useCallback(async () => {
    setCandidatesLoading(true);
    setCandidatesNotice(null);
    try {
      const rows = await listAllCandidates(200);
      setCandidates(rows);
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setCandidatesLoading(false);
    }
  }, []);

  const loadAdminsRegistry = useCallback(async () => {
    if (!isPrimaryAdmin) return;
    setAdminsLoading(true);
    setAdminNotice(null);
    try {
      const list = await listAdmins(50);
      setAdminUsers(list);
    } catch (err) {
      setAdminNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setAdminsLoading(false);
    }
  }, [isPrimaryAdmin]);

  const loadJudgesRegistry = useCallback(async () => {
    setJudgesLoading(true);
    setJudgeNotice(null);
    try {
      const list = await listJudges(100);
      setJudges(list);
    } catch (err) {
      setJudgeNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setJudgesLoading(false);
    }
  }, []);

  const loadQueueAdminAccount = useCallback(async () => {
    setQueueAdminLoading(true);
    setQueueAdminNotice(null);
    try {
      const record = await getQueueAdminAccount();
      setQueueAdminAccount(record);
      if (record.exists) {
        setQueueAdminName((prev) => prev || record.name);
        setQueueAdminUsername((prev) => prev || record.username);
      }
    } catch (err) {
      setQueueAdminNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setQueueAdminLoading(false);
    }
  }, []);

  // Initial Data Fetch once verified as admin
  useEffect(() => {
    if (!authReady || !isAdmin) return;
    void loadPortalConfig();
    void loadCandidates();
  }, [authReady, isAdmin, loadPortalConfig, loadCandidates]);

  useEffect(() => {
    if (authReady && isPrimaryAdmin && activeTab === 'admins') {
      void loadAdminsRegistry();
    }
  }, [authReady, isPrimaryAdmin, activeTab, loadAdminsRegistry]);

  useEffect(() => {
    if (authReady && isAdmin && (activeTab === 'candidates' || activeTab === 'judges')) {
      void loadJudgesRegistry();
    }
  }, [authReady, isAdmin, activeTab, loadJudgesRegistry]);

  useEffect(() => {
    if (authReady && isAdmin && activeTab === 'antrean') {
      void loadQueueAdminAccount();
    }
  }, [authReady, isAdmin, activeTab, loadQueueAdminAccount]);

  function selectTab(tab: AdminTab) {
    setActiveTab(tab);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (tab === 'config') {
      url.searchParams.delete('tab');
    } else {
      url.searchParams.set('tab', tab);
    }
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  }

  async function handleGoogleLogin() {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(extractReadableError(err));
      }
    } finally {
      setSigningIn(false);
    }
  }

  async function handleLogout() {
    try {
      await signOutAdmin();
    } catch (err) {
      setAuthError(extractReadableError(err));
    }
  }

  function handleCopyUid() {
    if (!user?.uid || !navigator.clipboard) return;
    void navigator.clipboard.writeText(user.uid).then(() => {
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 2000);
    });
  }

  // Config Actions
  function applyTimePreset(offsetMs: number) {
    setWaktuLocal(toDatetimeLocalValue(new Date(Date.now() + offsetMs)));
    setConfigNotice(null);
  }

  function handleRestoreDefaults() {
    setJudul(DEFAULT_CONFIG.judul);
    setJudulKedua(DEFAULT_CONFIG.judulKedua);
    setSubJudul(DEFAULT_CONFIG.subJudul);
    setWaktuLocal(defaultTargetLocalValue());
    setLinkPendaftaran(DEFAULT_CONFIG.linkPendaftaran);
    setConfigNotice({
      type: 'ok',
      text: 'Formulir diisi nilai bawaan. Klik "Simpan Konfigurasi" untuk menerapkannya ke Firestore.',
    });
  }

  async function handleSaveConfig(e: FormEvent) {
    e.preventDefault();
    setConfigNotice(null);

    const trimmedJudul = judul.trim();
    const trimmedSub = subJudul.trim();
    const trimmedLink = linkPendaftaran.trim();
    const parsedWaktu = new Date(waktuLocal);

    if (!trimmedJudul) {
      setConfigNotice({ type: 'err', text: 'Judul utama tidak boleh kosong.' });
      return;
    }
    if (!trimmedSub) {
      setConfigNotice({ type: 'err', text: 'Sub judul tidak boleh kosong.' });
      return;
    }
    if (Number.isNaN(parsedWaktu.getTime())) {
      setConfigNotice({ type: 'err', text: 'Format waktu pengumuman tidak valid.' });
      return;
    }
    if (trimmedLink.length < PORTAL_LIMITS.LINK_MIN || !VALID_URL_REGEX.test(trimmedLink)) {
      setConfigNotice({
        type: 'err',
        text: 'Link pendaftaran harus berupa URL valid yang diawali http:// atau https://.',
      });
      return;
    }

    setConfigSaving(true);
    try {
      await savePortalSettings({
        judul: trimmedJudul,
        judulKedua: judulKedua.trim(),
        subJudul: trimmedSub,
        waktuPengumuman: parsedWaktu.toISOString(),
        linkPendaftaran: trimmedLink,
      });
      setConfigExists(true);
      setConfigNotice({
        type: 'ok',
        text: 'Konfigurasi portal berhasil disimpan ke Firestore dan langsung aktif di halaman utama.',
      });
    } catch (err) {
      setConfigNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setConfigSaving(false);
    }
  }

  // Candidate Actions
  function openCreateCandidate() {
    setEditorMode('create');
    setFormKodeUnik(generateRandomCode());
    setFormNim('');
    setFormNama('');
    setFormDivisi('Humas');
    setFormDivisiAlternatif('');
    setFormStatus('DITERIMA');
    setFormFoto('');
    setFormCatatan('');
    setFormError('');
    setEditorOpen(true);
  }

  function openEditCandidate(c: CandidateData) {
    setEditorMode('edit');
    setFormKodeUnik(c.kodeUnik);
    setFormNim(c.nim);
    setFormNama(c.nama);
    setFormDivisi((DIVISIONS.includes(c.divisi as DivisionName) ? c.divisi : 'Humas') as DivisionName);
    setFormDivisiAlternatif(c.divisiAlternatif || '');
    setFormStatus(
      (CANDIDATE_STATUSES.includes(c.status as CandidateStatus)
        ? c.status
        : 'BELUM LOLOS') as CandidateStatus
    );
    setFormFoto(c.foto || '');
    setFormCatatan(c.catatan || '');
    setFormError('');
    setEditorOpen(true);
  }

  async function handleSaveCandidate(e: FormEvent) {
    e.preventDefault();
    setFormError('');

    const kode = formKodeUnik.trim().toUpperCase();
    const nim = formNim.trim();
    const nama = formNama.trim();

    if (kode.length < CANDIDATE_LIMITS.KODE_MIN || !VALID_ID_REGEX.test(kode)) {
      setFormError('Kode unik minimal 3 karakter (hanya huruf, angka, "-" atau "_").');
      return;
    }
    if (nim.length < CANDIDATE_LIMITS.NIM_MIN || !VALID_ID_REGEX.test(nim)) {
      setFormError('NIM minimal 3 karakter (hanya huruf, angka, "-" atau "_").');
      return;
    }
    if (!nama) {
      setFormError('Nama peserta wajib diisi.');
      return;
    }

    setFormSaving(true);
    try {
      const existing =
        editorMode === 'edit'
          ? candidates.find((c) => c.kodeUnik === kode) || null
          : null;

      await saveCandidate(
        {
          // Pertahankan data profil lain saat edit agar tidak ikut terhapus.
          ...(existing
            ? {
                email: existing.email,
                noHp: existing.noHp,
                tempatTanggalLahir: existing.tempatTanggalLahir,
                angkatan: existing.angkatan,
                alamatDomisili: existing.alamatDomisili,
                motivasi: existing.motivasi,
                alasanDivisi: existing.alasanDivisi,
                cv: existing.cv,
                suratKesanggupan: existing.suratKesanggupan,
                ktmKhs: existing.ktmKhs,
                portofolio: existing.portofolio,
                fotoFormal: existing.fotoFormal,
                buktiFollow: existing.buktiFollow,
              }
            : {}),
          kodeUnik: kode,
          nim,
          nama,
          divisi: formDivisi,
          divisiAlternatif: formDivisiAlternatif.trim(),
          status: formStatus,
          foto: formFoto.trim(),
          catatan: formCatatan.trim(),
        },
        editorMode === 'edit'
      );
      setEditorOpen(false);
      const syncRes = await syncAcceptedBoardFromCandidates().catch(() => null);
      setCandidatesNotice({
        type: 'ok',
        text:
          (editorMode === 'edit'
            ? `Data peserta ${kode} berhasil diperbarui.`
            : `Peserta ${kode} berhasil ditambahkan ke Firestore.`) +
          (syncRes ? ` Tabel /keterima disinkronkan (${syncRes.count} diterima).` : ''),
      });
      await loadCandidates();
    } catch (err) {
      setFormError(extractReadableError(err));
    } finally {
      setFormSaving(false);
    }
  }

  function candidateHasAssessment(c: CandidateData): boolean {
    return Object.keys(c.assessments || {}).length > 0 || (c.totalScore || 0) > 0;
  }

  async function performResetAssessments(targetIds: string[]) {
    if (targetIds.length === 0) return;
    setResetBusy(true);
    setCandidatesNotice(null);
    try {
      const count = await resetCandidateAssessments(targetIds);
      const idSet = new Set(targetIds);
      setCandidates((prev) =>
        prev.map((c) =>
          idSet.has(c.kodeUnik) ? { ...c, assessments: {}, totalScore: 0 } : c
        )
      );
      setConfirmResetCode(null);
      setConfirmResetSelected(false);
      setConfirmResetAll(false);
      setCandidatesNotice({
        type: 'ok',
        text: `Penilaian ${count} peserta berhasil direset. Peserta dapat dinilai ulang oleh penilai.`,
      });
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setResetBusy(false);
    }
  }

  async function handleResetAllAssessments() {
    await performResetAssessments(candidates.map((c) => c.kodeUnik));
  }

  async function handleResetSelectedAssessments() {
    await performResetAssessments(Array.from(selectedKodeUniks));
  }

  async function handleResetCandidateAssessment(kodeUnik: string) {
    await performResetAssessments([kodeUnik]);
  }

  async function handleDeleteCandidate(kodeUnik: string) {
    setDeletingCode(kodeUnik);
    setCandidatesNotice(null);
    try {
      await removeCandidate(kodeUnik);
      setConfirmDeleteCode(null);
      setCandidates((prev) => prev.filter((item) => item.kodeUnik !== kodeUnik));
      const syncRes = await syncAcceptedBoardFromCandidates().catch(() => null);
      setCandidatesNotice({
        type: 'ok',
        text: syncRes
          ? `Data peserta ${kodeUnik} telah dihapus. Tabel /keterima disinkronkan (${syncRes.count} diterima).`
          : `Data peserta ${kodeUnik} telah dihapus.`,
      });
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setDeletingCode(null);
    }
  }

  async function handleSyncAcceptedBoard() {
    setSyncingAcceptedBoard(true);
    setCandidatesNotice(null);
    try {
      const { count } = await syncAcceptedBoardFromCandidates();
      setCandidatesNotice({
        type: 'ok',
        text: `Daftar diterima berhasil dipublikasikan ke /keterima (${count} peserta berstatus Diterima).`,
      });
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setSyncingAcceptedBoard(false);
    }
  }

  async function handleSeedSamples() {
    setSeedingBusy(true);
    setCandidatesNotice(null);
    try {
      const inserted = await seedSampleCandidates(SAMPLE_CANDIDATES);
      const syncRes = await syncAcceptedBoardFromCandidates().catch(() => null);
      if (inserted === 0) {
        setCandidatesNotice({
          type: 'ok',
          text: syncRes
            ? `Semua 8 data contoh sudah tersedia. Tabel /keterima disinkronkan (${syncRes.count} diterima).`
            : 'Semua 8 data contoh (TI27-001 s.d. TI27-008) sudah tersedia di Firestore.',
        });
      } else {
        setCandidatesNotice({
          type: 'ok',
          text: syncRes
            ? `${inserted} data peserta contoh berhasil ditambahkan. Tabel /keterima disinkronkan (${syncRes.count} diterima).`
            : `${inserted} data peserta contoh berhasil ditambahkan ke Firestore.`,
        });
        await loadCandidates();
      }
    } catch (err) {
      setCandidatesNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setSeedingBusy(false);
    }
  }

  // Admins Registry Actions
  async function handleAddAdmin(e: FormEvent) {
    e.preventDefault();
    setAdminNotice(null);
    const uid = newAdminUid.trim();
    const email = newAdminEmail.trim().toLowerCase();
    if (!uid || !VALID_ID_REGEX.test(uid)) {
      setAdminNotice({ type: 'err', text: 'UID tidak valid (hanya huruf, angka, "-" atau "_").' });
      return;
    }
    if (!email || !email.includes('@')) {
      setAdminNotice({ type: 'err', text: 'Masukkan alamat email Google yang valid.' });
      return;
    }
    setAdminSaving(true);
    try {
      await addAdminUser(uid, email);
      setNewAdminUid('');
      setNewAdminEmail('');
      setAdminNotice({ type: 'ok', text: `Akses admin diberikan kepada ${email}.` });
      await loadAdminsRegistry();
    } catch (err) {
      setAdminNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setAdminSaving(false);
    }
  }

  async function handleRemoveAdmin(uid: string) {
    setAdminNotice(null);
    try {
      await removeAdminUser(uid);
      setConfirmDeleteAdminUid(null);
      setAdminUsers((prev) => prev.filter((a) => a.uid !== uid));
      setAdminNotice({ type: 'ok', text: 'Akses admin berhasil dicabut.' });
    } catch (err) {
      setAdminNotice({ type: 'err', text: extractReadableError(err) });
    }
  }

  // Judges Registry Actions
  async function handleAddJudge(e: FormEvent) {
    e.preventDefault();
    setJudgeNotice(null);

    const name = newJudgeName.trim();
    const username = newJudgeUsername.trim().toLowerCase();
    const password = newJudgePassword.trim();

    if (!name || !username || !password) {
      setJudgeNotice({ type: 'err', text: 'Nama penilai, username, dan password wajib diisi.' });
      return;
    }
    if (!VALID_ID_REGEX.test(username)) {
      setJudgeNotice({
        type: 'err',
        text: 'Username hanya boleh berisi huruf, angka, "-" atau "_" (tanpa spasi).',
      });
      return;
    }
    if (password.length < 8) {
      setJudgeNotice({ type: 'err', text: 'Password penilai minimal 8 karakter.' });
      return;
    }

    const existed = judges.some((j) => j.username === username);
    setJudgeSaving(true);
    try {
      await saveJudge(username, password, name);
      setNewJudgeName('');
      setNewJudgeUsername('');
      setNewJudgePassword('');
      setJudgeNotice({
        type: 'ok',
        text: existed
          ? `Akun penilai "${name}" (${username}) berhasil diperbarui.`
          : `Akun penilai "${name}" (${username}) berhasil dibuat.`,
      });
      await loadJudgesRegistry();
    } catch (err) {
      setJudgeNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setJudgeSaving(false);
    }
  }

  async function handleRemoveJudge(id: string) {
    setJudgeNotice(null);
    try {
      await removeJudge(id);
      setConfirmDeleteJudgeId(null);
      setJudges((prev) => prev.filter((j) => j.id !== id));
      setJudgeNotice({ type: 'ok', text: 'Akun penilai berhasil dihapus.' });
    } catch (err) {
      setJudgeNotice({ type: 'err', text: extractReadableError(err) });
    }
  }

  // Queue Admin Actions
  async function handleSaveQueueAdmin(e: FormEvent) {
    e.preventDefault();
    setQueueAdminNotice(null);

    const name = queueAdminName.trim();
    const username = queueAdminUsername.trim().toLowerCase();
    const password = queueAdminPassword.trim();

    if (!name || !username || !password) {
      setQueueAdminNotice({
        type: 'err',
        text: 'Nama, username, dan password admin antrean wajib diisi.',
      });
      return;
    }
    if (!VALID_ID_REGEX.test(username)) {
      setQueueAdminNotice({
        type: 'err',
        text: 'Username hanya boleh berisi huruf, angka, "-" atau "_" (tanpa spasi).',
      });
      return;
    }
    if (password.length < 8) {
      setQueueAdminNotice({ type: 'err', text: 'Password admin antrean minimal 8 karakter.' });
      return;
    }

    const existed = Boolean(queueAdminAccount?.exists);
    setQueueAdminSaving(true);
    try {
      await saveQueueAdminAccount(username, password, name);
      setQueueAdminPassword('');
      setQueueAdminNotice({
        type: 'ok',
        text: existed
          ? `Akun admin antrean "${name}" (${username}) berhasil diperbarui.`
          : `Akun admin antrean "${name}" (${username}) berhasil dibuat.`,
      });
      await loadQueueAdminAccount();
    } catch (err) {
      setQueueAdminNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setQueueAdminSaving(false);
    }
  }

  async function handleRemoveQueueAdmin() {
    setQueueAdminNotice(null);
    try {
      await removeQueueAdminAccount();
      setConfirmDeleteQueueAdmin(false);
      setQueueAdminAccount({ exists: false, username: '', name: '', hasPassword: false });
      setQueueAdminName('');
      setQueueAdminUsername('');
      setQueueAdminPassword('');
      setQueueAdminNotice({ type: 'ok', text: 'Akun admin antrean berhasil dihapus.' });
    } catch (err) {
      setQueueAdminNotice({ type: 'err', text: extractReadableError(err) });
    }
  }

  // Derived data
  const isAnnouncementOpenPreview = useMemo(() => {
    const t = new Date(waktuLocal).getTime();
    return !Number.isNaN(t) && t <= Date.now();
  }, [waktuLocal]);

  const filteredCandidates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return candidates.filter((c) => {
      if (filterDivisi !== 'ALL' && c.divisi !== filterDivisi) return false;
      if (
        filterDivisiAlternatif !== 'ALL' &&
        normalizeDivisionLabel(c.divisiAlternatif || '') !== filterDivisiAlternatif
      ) {
        return false;
      }
      if (filterStatus !== 'ALL' && c.status !== filterStatus) return false;
      if (!q) return true;
      return (
        c.kodeUnik.toLowerCase().includes(q) ||
        c.nim.toLowerCase().includes(q) ||
        c.nama.toLowerCase().includes(q)
      );
    });
  }, [candidates, searchQuery, filterDivisi, filterDivisiAlternatif, filterStatus]);

  const candidateStats = useMemo(() => {
    let diterima = 0;
    let cadangan = 0;
    let belum = 0;
    for (const c of candidates) {
      if (c.status === 'DITERIMA') diterima += 1;
      else if (c.status === 'CADANGAN') cadangan += 1;
      else belum += 1;
    }
    return { total: candidates.length, diterima, cadangan, belum };
  }, [candidates]);

  const scoredCandidateCount = useMemo(
    () => candidates.filter((c) => candidateHasAssessment(c)).length,
    [candidates]
  );

  const selectedHasAssessment = useMemo(
    () =>
      candidates.some(
        (c) => selectedKodeUniks.has(c.kodeUnik) && candidateHasAssessment(c)
      ),
    [candidates, selectedKodeUniks]
  );

  const judgeNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const j of judges) {
      map.set(j.id, j.name || j.username || j.id);
    }
    return map;
  }, [judges]);

  const judgeScoredCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of candidates) {
      for (const judgeId of Object.keys(c.assessments || {})) {
        counts.set(judgeId, (counts.get(judgeId) || 0) + 1);
      }
    }
    return counts;
  }, [candidates]);

  function getJudgeDisplayName(judgeId: string): string {
    return (
      judgeNameById.get(judgeId) ||
      (judgeId.startsWith('judge_') ? judgeId.slice('judge_'.length) : judgeId)
    );
  }

  function handleExportCandidatesCsv() {
    setCandidatesNotice(null);
    if (filteredCandidates.length === 0) {
      setCandidatesNotice({ type: 'err', text: 'Tidak ada data peserta untuk diekspor.' });
      return;
    }

    const judgeIds = Array.from(
      new Set(
        filteredCandidates.flatMap((c) => Object.keys(c.assessments || {}))
      )
    ).sort();
    const headers = [
      'Kode Unik',
      'NIM',
      'Nama',
      'Divisi',
      'Status',
      'Email',
      'No HP',
      'Tempat Tanggal Lahir',
      'Angkatan',
      'Alamat Domisili',
      'Motivasi',
      'Divisi Alternatif',
      'Alasan Divisi',
      'CV',
      'Surat Kesanggupan',
      'KTM/KHS',
      'Portofolio',
      'Foto Formal',
      'Bukti Follow',
      'Catatan',
      'Foto',
      'Total Skor',
      'Rata-rata Skor',
      'Jumlah Penilai',
      ...judgeIds.flatMap((id) => [`Skor ${id}`, `Catatan ${id}`]),
    ];

    const lines = [
      headers.map(escapeCsvField).join(','),
      ...filteredCandidates.map((c) => {
        const assessments = c.assessments || {};
        const entries = Object.entries(assessments);
        const sum = entries.reduce((acc, [, a]) => acc + Number(a?.score || 0), 0);
        const count = entries.length;
        const average = count > 0 ? (Math.round((sum / count) * 10) / 10).toFixed(1) : '';
        const values: unknown[] = [
          c.kodeUnik,
          c.nim,
          c.nama,
          c.divisi,
          c.status,
          c.email || '',
          c.noHp || '',
          c.tempatTanggalLahir || '',
          c.angkatan || '',
          c.alamatDomisili || '',
          c.motivasi || '',
          c.divisiAlternatif || '',
          c.alasanDivisi || '',
          c.cv || '',
          c.suratKesanggupan || '',
          c.ktmKhs || '',
          c.portofolio || '',
          c.fotoFormal || '',
          c.buktiFollow || '',
          c.catatan || '',
          c.foto || '',
          c.totalScore ?? sum,
          average,
          count,
          ...judgeIds.flatMap((id) => [
            assessments[id]?.score ?? '',
            assessments[id]?.notes || '',
          ]),
        ];
        return values.map(escapeCsvField).join(',');
      }),
    ];

    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
      now.getHours()
    )}${pad(now.getMinutes())}`;
    const hasFilter =
      Boolean(searchQuery.trim()) ||
      filterDivisi !== 'ALL' ||
      filterDivisiAlternatif !== 'ALL' ||
      filterStatus !== 'ALL';
    const link = document.createElement('a');
    link.href = url;
    link.download = `data-peserta-hmps-ti-${stamp}${hasFilter ? '-terfilter' : ''}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setCandidatesNotice({
      type: 'ok',
      text: `Berhasil mengekspor ${filteredCandidates.length} peserta ke file CSV.`,
    });
  }

  /* ========================================================================
     RENDER: AUTH LOADING / LOGIN / ACCESS DENIED GATES
     ======================================================================== */
  if (!authReady || authRoleLoading) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8">
          <div className="flex items-center gap-3 mb-6">
            <img
              src="/assets/aistudio/logoti_ff2eb8f1.png"
              alt="Logo HMPS TI"
              className="w-9 h-9 object-contain"
              referrerPolicy="no-referrer"
            />
            <div>
              <p className="text-sm font-semibold text-[#100c20]">HMPS TI UIN Salatiga</p>
              <p className="text-xs text-slate-500">Memverifikasi sesi admin</p>
            </div>
          </div>
          <div className="space-y-3 animate-pulse">
            <div className="h-4 bg-slate-100 rounded w-3/4" />
            <div className="h-4 bg-slate-100 rounded w-1/2" />
            <div className="h-10 bg-slate-100 rounded-lg mt-4" />
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-8">
          <div className="flex items-center gap-3 mb-6">
            <img
              src="/assets/aistudio/logoti_ff2eb8f1.png"
              alt="Logo HMPS TI"
              className="w-10 h-10 object-contain"
              referrerPolicy="no-referrer"
            />
            <div>
              <h1 className="text-lg font-bold tracking-tight text-[#100c20]">
                Panel Admin Portal
              </h1>
              <p className="text-xs text-slate-500">
                Open Recruitment HMPS TI UIN Salatiga
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Masuk menggunakan akun Google panitia yang terdaftar untuk mengatur judul portal, jadwal hitung mundur pengumuman, tautan formulir pendaftaran, dan data hasil peserta.
          </p>

          {authError && (
            <div className="mb-4 p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700">
              {authError}
            </div>
          )}

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={signingIn}
            className="w-full py-2.5 px-4 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            {signingIn ? 'Membuka Google Sign-In...' : 'Masuk dengan Google'}
          </button>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <a href="/" className="hover:text-[#100c20] transition-colors inline-flex items-center gap-1">
              <span>Kembali ke Portal Publik</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
            <span className="font-mono">Firestore Auth</span>
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex items-center justify-center p-6">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-8">
          <p className="text-xs font-semibold text-rose-600 mb-1.5">Akses Dibatasi</p>
          <h1 className="text-xl font-bold tracking-tight text-[#100c20] mb-3">
            Akun Belum Terdaftar sebagai Admin
          </h1>
          <p className="text-sm text-slate-600 leading-relaxed mb-5">
            Anda masuk sebagai <strong className="text-[#100c20]">{user.email}</strong>, namun akun ini belum memiliki izin panitia pada sistem. Minta admin utama untuk menambahkan UID Anda di tab Akses Admin.
          </p>

          {authError && (
            <div className="mb-4 p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700">
              {authError}
            </div>
          )}

          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 mb-6 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-500 mb-0.5">UID Akun Anda</p>
              <p className="font-mono text-xs text-[#100c20] truncate">{user.uid}</p>
            </div>
            <button
              type="button"
              onClick={handleCopyUid}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              {copiedUid ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedUid ? 'Tersalin' : 'Salin UID'}</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2.5 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] transition-colors cursor-pointer"
            >
              Ganti Akun Google
            </button>
            <a
              href="/"
              className="px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              Kembali ke Portal
            </a>
          </div>
        </div>
      </div>
    );
  }

  /* ========================================================================
     RENDER: AUTHENTICATED ADMIN CONSOLE (/mimin)
     ======================================================================== */
  const currentTabTitle =
    activeTab === 'config'
      ? 'Konfigurasi Portal'
      : activeTab === 'candidates'
      ? 'Peserta & Kode Unik'
      : activeTab === 'judges'
      ? 'Kelola Penilai'
      : activeTab === 'antrean'
      ? 'Admin Antrean'
      : 'Akses Admin';

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#100c20] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 lg:shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col justify-between">
        <div>
          <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-3">
            <img
              src="/assets/aistudio/logoti_ff2eb8f1.png"
              alt="Logo HMPS TI"
              className="w-8 h-8 object-contain shrink-0"
              referrerPolicy="no-referrer"
            />
            <div className="min-w-0">
              <p className="text-sm font-bold tracking-tight truncate">HMPS TI UIN SAGA</p>
              <p className="text-xs text-slate-500 truncate">Console Admin</p>
            </div>
          </div>

          <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto" aria-label="Menu Admin">
            <button
              type="button"
              onClick={() => selectTab('config')}
              className={`px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'config'
                  ? 'bg-[#100c20] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#100c20]'
              }`}
            >
              <Settings className="w-4 h-4 shrink-0" />
              <span>Konfigurasi Portal</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('candidates')}
              className={`px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'candidates'
                  ? 'bg-[#100c20] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#100c20]'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Peserta & Kode Unik</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('judges')}
              className={`px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'judges'
                  ? 'bg-[#100c20] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#100c20]'
              }`}
            >
              <UserCheck className="w-4 h-4 shrink-0" />
              <span>Kelola Penilai</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('antrean')}
              className={`px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'antrean'
                  ? 'bg-[#100c20] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#100c20]'
              }`}
            >
              <ListOrdered className="w-4 h-4 shrink-0" />
              <span>Admin Antrean</span>
            </button>

            <button
              type="button"
              onClick={() => selectTab('admins')}
              className={`px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'admins'
                  ? 'bg-[#100c20] text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#100c20]'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Akses Admin</span>
            </button>
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-slate-200">
          <p className="text-xs font-medium text-[#100c20] truncate">{user.email}</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {isPrimaryAdmin ? 'Admin Utama' : 'Admin Panitia'}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 w-full px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-slate-400 hidden sm:inline whitespace-nowrap">Portal Oprec</span>
            <span className="text-slate-300 hidden sm:inline">/</span>
            <span className="font-semibold text-[#100c20] truncate">{currentTabTitle}</span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#100c20] hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <span>Lihat Portal</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={handleLogout}
              className="lg:hidden px-3 py-2 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-6xl w-full mx-auto">
          {/* ==============================================================
              TAB 1: KONFIGURASI PORTAL (portal_settings/config)
              ============================================================== */}
          {activeTab === 'config' && (
            <section aria-label="Konfigurasi Portal">
              <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#100c20]">
                    Konfigurasi Halaman Utama
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Atur judul, sub judul, target waktu hitung mundur pengumuman, dan tautan form pendaftaran yang tampil langsung di beranda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadPortalConfig()}
                  disabled={configLoading}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${configLoading ? 'animate-spin' : ''}`} />
                  <span>Muat Ulang</span>
                </button>
              </div>

              {!configExists && !configLoading && (
                <div className="mb-5 p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-800">
                  Dokumen <span className="font-mono">portal_settings/config</span> belum dibuat di Firestore. Klik <strong>Simpan Konfigurasi</strong> di bawah untuk membuat dan menyinkronkannya.
                </div>
              )}

              {configNotice && (
                <div
                  role="status"
                  className={`mb-5 p-3.5 rounded-xl border text-xs ${
                    configNotice.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  {configNotice.text}
                </div>
              )}

              <form
                onSubmit={handleSaveConfig}
                className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6"
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="cfgJudul" className="text-xs font-semibold text-slate-700">
                        Judul Utama (Baris 1)
                      </label>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {judul.length}/{PORTAL_LIMITS.JUDUL_MAX}
                      </span>
                    </div>
                    <input
                      id="cfgJudul"
                      type="text"
                      required
                      maxLength={PORTAL_LIMITS.JUDUL_MAX}
                      value={judul}
                      onChange={(e) => setJudul(e.target.value)}
                      placeholder="Open Recruitment"
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="cfgJudulKedua" className="text-xs font-semibold text-slate-700">
                        Judul Baris 2 (Samping Logo Kabinet)
                      </label>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {judulKedua.length}/{PORTAL_LIMITS.JUDUL_KEDUA_MAX}
                      </span>
                    </div>
                    <input
                      id="cfgJudulKedua"
                      type="text"
                      maxLength={PORTAL_LIMITS.JUDUL_KEDUA_MAX}
                      value={judulKedua}
                      onChange={(e) => setJudulKedua(e.target.value)}
                      placeholder="HMPS TI 2027."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="cfgSubJudul" className="text-xs font-semibold text-slate-700">
                      Sub Judul / Deskripsi Organisasi
                    </label>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {subJudul.length}/{PORTAL_LIMITS.SUBJUDUL_MAX}
                    </span>
                  </div>
                  <textarea
                    id="cfgSubJudul"
                    required
                    rows={3}
                    maxLength={PORTAL_LIMITS.SUBJUDUL_MAX}
                    value={subJudul}
                    onChange={(e) => setSubJudul(e.target.value)}
                    placeholder="Himpunan Mahasiswa Program Studi Teknologi Informasi..."
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm text-[#100c20] leading-relaxed focus:border-[#100c20] focus:outline-none"
                  />
                </div>

                <div className="pt-4 border-t border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-5">
                  <div>
                    <label
                      htmlFor="cfgWaktu"
                      className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mb-1.5"
                    >
                      <CalendarClock className="w-3.5 h-3.5 text-slate-500" />
                      <span>Waktu Target Pengumuman</span>
                    </label>
                    <input
                      id="cfgWaktu"
                      type="datetime-local"
                      required
                      value={waktuLocal}
                      onChange={(e) => setWaktuLocal(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono tabular-nums text-[#100c20] focus:border-[#100c20] focus:outline-none"
                    />

                    <div className="mt-2.5 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => applyTimePreset(-60 * 1000)}
                        className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Buka Sekarang
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTimePreset(3600 * 1000)}
                        className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        +1 Jam
                      </button>
                      <button
                        type="button"
                        onClick={() => applyTimePreset(3 * 86400 * 1000)}
                        className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        +3 Hari
                      </button>
                    </div>

                    <div className="mt-2.5 flex items-center gap-2 text-xs text-slate-600">
                      <span
                        className={
                          isAnnouncementOpenPreview
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-700 font-semibold'
                        }
                      >
                        {isAnnouncementOpenPreview
                          ? 'Status: Pengumuman Dibuka (Form Kode Unik Aktif)'
                          : 'Status: Menuju Pengumuman (Countdown Aktif)'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatReadableLocalDate(waktuLocal)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="cfgLink" className="text-xs font-semibold text-slate-700">
                        Link Form Pendaftaran
                      </label>
                      {VALID_URL_REGEX.test(linkPendaftaran.trim()) && (
                        <a
                          href={linkPendaftaran.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-medium text-[#100c20] hover:underline inline-flex items-center gap-1"
                        >
                          <span>Uji Tautan</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                    <input
                      id="cfgLink"
                      type="url"
                      required
                      maxLength={PORTAL_LIMITS.LINK_MAX}
                      value={linkPendaftaran}
                      onChange={(e) => setLinkPendaftaran(e.target.value)}
                      placeholder="https://docs.google.com/forms/..."
                      className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                    />
                    <p className="mt-2 text-xs text-slate-500">
                      Dipasang pada tombol <strong>Form Pendaftaran</strong> di pojok kanan atas halaman utama.
                    </p>
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={handleRestoreDefaults}
                    className="px-4 py-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Isi Nilai Bawaan
                  </button>

                  <button
                    type="submit"
                    disabled={configSaving}
                    className="px-5 py-2.5 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 transition-colors cursor-pointer"
                  >
                    {configSaving ? 'Menyimpan...' : 'Simpan Konfigurasi'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* ==============================================================
              TAB 2: PESERTA & KODE UNIK (candidates)
              ============================================================== */}
          {activeTab === 'candidates' && (
            <section aria-label="Data Peserta dan Kode Unik">
              <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#100c20]">
                    Peserta & Kode Unik Pengumuman
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Kelola data pendaftar, status kelulusan, penempatan divisi, dan catatan yang muncul saat peserta memasukkan kode unik.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    type="file"
                    ref={csvFileInputRef}
                    accept=".csv"
                    className="hidden"
                    onChange={handleCsvFileSelected}
                  />
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    disabled={csvImporting}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>{csvImporting ? 'Mengimport CSV...' : 'Import CSV Pendaftar'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleExportCandidatesCsv}
                    disabled={filteredCandidates.length === 0}
                    title="Ekspor peserta yang sedang ditampilkan (mengikuti pencarian dan filter) ke CSV"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV Peserta</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleSeedSamples()}
                    disabled={seedingBusy}
                    className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>{seedingBusy ? 'Memuat...' : 'Muat 8 Data Contoh'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={openCreateCandidate}
                    className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-xs font-medium hover:bg-[#1f183d] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Tambah Peserta</span>
                  </button>
                </div>
              </div>

              {/* Tabular Summary Strip */}
              <div className="bg-white border border-slate-200 rounded-2xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 mb-5">
                <div className="p-4">
                  <p className="text-xs text-slate-500">Total Peserta</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-[#100c20]">
                    {candidateStats.total}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-500">Diterima (Lolos)</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-emerald-700">
                    {candidateStats.diterima}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-500">Cadangan</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-amber-700">
                    {candidateStats.cadangan}
                  </p>
                </div>
                <div className="p-4">
                  <p className="text-xs text-slate-500">Belum Lolos</p>
                  <p className="text-2xl font-bold font-mono tabular-nums mt-1 text-rose-700">
                    {candidateStats.belum}
                  </p>
                </div>
              </div>

              {/* Public Accepted Board (/keterima) Sync Bar */}
              <div className="mb-5 px-4 py-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#100c20]">
                    Tabel Publik <span className="font-mono">/keterima</span>
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Menampilkan nama, NIM, dan divisi peserta berstatus Diterima secara publik per kolom divisi (tanpa kode unik atau kontak).
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleSyncAcceptedBoard()}
                    disabled={syncingAcceptedBoard}
                    className="px-3 py-1.5 rounded-lg bg-[#100c20] text-white text-xs font-medium hover:bg-[#1f183d] disabled:opacity-60 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncingAcceptedBoard ? 'animate-spin' : ''}`} />
                    <span>{syncingAcceptedBoard ? 'Menyinkronkan...' : 'Sinkronkan /keterima'}</span>
                  </button>
                  <a
                    href="/keterima"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka Tabel</span>
                  </a>
                </div>
              </div>

              {candidatesNotice && (
                <div
                  role="status"
                  className={`mb-5 p-3.5 rounded-xl border text-xs ${
                    candidatesNotice.type === 'ok'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-700'
                  }`}
                >
                  {candidatesNotice.text}
                </div>
              )}

              {candidates.length > 0 && (
                <div className="mb-4 p-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 cursor-pointer font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={filteredCandidates.length > 0 && selectedKodeUniks.size === filteredCandidates.length}
                        onChange={handleToggleSelectAll}
                        className="rounded border-slate-300 text-[#100c20] focus:ring-0"
                      />
                      <span>Pilih Semua ({filteredCandidates.length})</span>
                    </label>
                    <span className="text-slate-400">|</span>
                    <span className="text-slate-600">Terpilih: <strong className="text-[#100c20]">{selectedKodeUniks.size}</strong></span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedKodeUniks.size > 0 && (
                      <button
                        type="button"
                        disabled={bulkDeleting}
                        onClick={() => void handleBulkDeleteSelected()}
                        className="px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 font-medium hover:bg-rose-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{bulkDeleting ? 'Menghapus...' : `Hapus Terpilih (${selectedKodeUniks.size})`}</span>
                      </button>
                    )}

                    {selectedKodeUniks.size > 0 &&
                      (confirmResetSelected ? (
                        <div className="inline-flex items-center gap-2">
                          <span className="text-amber-700 font-medium">
                            Reset penilaian {selectedKodeUniks.size} peserta terpilih?
                          </span>
                          <button
                            type="button"
                            disabled={resetBusy}
                            onClick={() => void handleResetSelectedAssessments()}
                            className="px-3 py-1.5 rounded bg-amber-500 text-white font-medium hover:bg-amber-600 cursor-pointer disabled:opacity-60"
                          >
                            {resetBusy ? 'Mereset...' : 'Ya, Reset'}
                          </button>
                          <button
                            type="button"
                            disabled={resetBusy}
                            onClick={() => setConfirmResetSelected(false)}
                            className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                          >
                            Batal
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={resetBusy || !selectedHasAssessment}
                          title={
                            selectedHasAssessment
                              ? 'Kosongkan seluruh skor dan catatan penilai untuk peserta terpilih'
                              : 'Peserta terpilih belum memiliki penilaian'
                          }
                          onClick={() => {
                            setConfirmResetSelected(true);
                            setConfirmResetAll(false);
                          }}
                          className="px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 font-medium hover:bg-amber-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Reset Penilaian Terpilih ({selectedKodeUniks.size})</span>
                        </button>
                      ))}

                    {confirmResetAll ? (
                      <div className="inline-flex items-center gap-2">
                        <span className="text-amber-700 font-medium">
                          Yakin reset penilaian semua {candidates.length} peserta?
                        </span>
                        <button
                          type="button"
                          disabled={resetBusy}
                          onClick={() => void handleResetAllAssessments()}
                          className="px-3 py-1.5 rounded bg-amber-500 text-white font-medium hover:bg-amber-600 cursor-pointer disabled:opacity-60"
                        >
                          {resetBusy ? 'Mereset...' : 'Ya, Reset Semua'}
                        </button>
                        <button
                          type="button"
                          disabled={resetBusy}
                          onClick={() => setConfirmResetAll(false)}
                          className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={resetBusy || scoredCandidateCount === 0}
                        title={
                          scoredCandidateCount > 0
                            ? `Reset penilaian ${scoredCandidateCount} peserta yang sudah dinilai`
                            : 'Belum ada peserta yang memiliki penilaian'
                        }
                        onClick={() => {
                          setConfirmResetAll(true);
                          setConfirmResetSelected(false);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-amber-800 font-medium hover:bg-amber-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Reset Penilaian</span>
                      </button>
                    )}

                    {confirmDeleteAll ? (
                      <div className="inline-flex items-center gap-2">
                        <span className="text-rose-600 font-medium">Yakin hapus semua {candidates.length} data?</span>
                        <button
                          type="button"
                          disabled={bulkDeleting}
                          onClick={() => void handleDeleteAllCandidates()}
                          className="px-3 py-1.5 rounded bg-rose-600 text-white font-medium hover:bg-rose-700 cursor-pointer"
                        >
                          {bulkDeleting ? 'Menghapus...' : 'Ya, Hapus Semua'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteAll(false)}
                          className="px-3 py-1.5 rounded border border-slate-200 text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteAll(true)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Hapus Semua</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Search & Filter Toolbar */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Cari kode unik, NIM, atau nama..."
                      className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                    />
                  </div>

                  <select
                    aria-label="Filter Divisi"
                    value={filterDivisi}
                    onChange={(e) => setFilterDivisi(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 bg-white focus:border-[#100c20] focus:outline-none"
                  >
                    <option value="ALL">Semua Divisi</option>
                    {DIVISIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter Divisi Alternatif"
                    value={filterDivisiAlternatif}
                    onChange={(e) => setFilterDivisiAlternatif(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 bg-white focus:border-[#100c20] focus:outline-none"
                  >
                    <option value="ALL">Semua Divisi Alternatif</option>
                    {DIVISIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>

                  <select
                    aria-label="Filter Status"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-200 text-sm text-slate-700 bg-white focus:border-[#100c20] focus:outline-none"
                  >
                    <option value="ALL">Semua Status</option>
                    {CANDIDATE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusDisplayLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Table */}
                {candidatesLoading ? (
                  <div className="p-6 space-y-3 animate-pulse">
                    <div className="h-9 bg-slate-100 rounded" />
                    <div className="h-9 bg-slate-100 rounded" />
                    <div className="h-9 bg-slate-100 rounded" />
                  </div>
                ) : filteredCandidates.length === 0 ? (
                  <div className="p-10 text-center">
                    <p className="text-sm font-medium text-[#100c20]">
                      {candidates.length === 0
                        ? 'Belum ada data peserta di Firestore'
                        : 'Tidak ada peserta yang sesuai dengan filter pencarian'}
                    </p>
                    <p className="text-xs text-slate-500 mt-1 mb-4">
                      {candidates.length === 0
                        ? 'Tambahkan peserta secara manual atau muat 8 data contoh untuk memulai.'
                        : 'Ubah kata kunci pencarian atau setel ulang filter.'}
                    </p>
                    {candidates.length === 0 && (
                      <button
                        type="button"
                        onClick={openCreateCandidate}
                        className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-xs font-medium hover:bg-[#1f183d] cursor-pointer"
                      >
                        Tambah Peserta Pertama
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                          <th className="py-2.5 px-3 w-10 text-center">
                            <span className="sr-only">Pilih</span>
                          </th>
                          <th className="py-2.5 px-4">Kode Unik</th>
                          <th className="py-2.5 px-4">NIM</th>
                          <th className="py-2.5 px-4">Nama Peserta</th>
                          <th className="py-2.5 px-4">Divisi</th>
                          <th className="py-2.5 px-4">Divisi Alternatif</th>
                          <th className="py-2.5 px-4">Status</th>
                          <th className="py-2.5 px-4">Skor Penilai</th>
                          <th className="py-2.5 px-4 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 text-sm">
                        {filteredCandidates.map((c) => (
                          <tr key={c.kodeUnik} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={selectedKodeUniks.has(c.kodeUnik)}
                                onChange={() => handleToggleSelectOne(c.kodeUnik)}
                                className="rounded border-slate-300 text-[#100c20] focus:ring-0 cursor-pointer"
                              />
                            </td>
                            <td className="py-2.5 px-4 font-mono text-xs font-semibold tabular-nums text-[#100c20] whitespace-nowrap">
                              {c.kodeUnik}
                            </td>
                            <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                              {c.nim}
                            </td>
                            <td className="py-2.5 px-4 font-medium text-[#100c20]">
                              {c.nama}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                              {c.divisi}
                            </td>
                            <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                              {c.divisiAlternatif ? (
                                c.divisiAlternatif
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                              <span className={statusTextClass(c.status)}>
                                {statusDisplayLabel(c.status)}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 align-top">
                              {(() => {
                                const assessments = c.assessments || {};
                                const entries = Object.entries(assessments);
                                if (entries.length === 0) {
                                  return (
                                    <span className="text-xs font-mono tabular-nums text-slate-400">
                                      Belum dinilai
                                    </span>
                                  );
                                }
                                const total = entries.reduce(
                                  (sum, [, a]) => sum + Number(a?.score || 0),
                                  0
                                );
                                const avg = Math.round((total / entries.length) * 10) / 10;
                                return (
                                  <div className="space-y-1">
                                    <div className="text-xs font-mono tabular-nums font-semibold text-slate-700 whitespace-nowrap">
                                      {avg}/10 ({entries.length} penilai)
                                    </div>
                                    <ul className="space-y-0.5">
                                      {entries.map(([judgeId, assessment]) => (
                                        <li
                                          key={judgeId}
                                          className="text-[11px] leading-tight text-slate-500"
                                        >
                                          <span className="font-medium text-slate-700">
                                            {getJudgeDisplayName(judgeId)}
                                          </span>
                                          {': '}
                                          <span className="font-mono font-semibold tabular-nums text-[#100c20]">
                                            {assessment?.score ?? 0}
                                          </span>
                                          {assessment?.notes ? (
                                            <span
                                              className="block max-w-[220px] truncate text-slate-400"
                                              title={assessment.notes}
                                            >
                                              “{assessment.notes}”
                                            </span>
                                          ) : null}
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                );
                              })()}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap">
                              {confirmResetCode === c.kodeUnik ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={resetBusy}
                                    onClick={() => void handleResetCandidateAssessment(c.kodeUnik)}
                                    className="px-2.5 py-1 rounded bg-amber-500 text-white text-xs font-medium hover:bg-amber-600 cursor-pointer disabled:opacity-60"
                                  >
                                    {resetBusy ? 'Mereset...' : 'Ya, Reset'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={resetBusy}
                                    onClick={() => setConfirmResetCode(null)}
                                    className="px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-60"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : confirmDeleteCode === c.kodeUnik ? (
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={deletingCode === c.kodeUnik}
                                    onClick={() => void handleDeleteCandidate(c.kodeUnik)}
                                    className="px-2.5 py-1 rounded bg-rose-600 text-white text-xs font-medium hover:bg-rose-700 cursor-pointer"
                                  >
                                    {deletingCode === c.kodeUnik ? 'Menghapus...' : 'Ya, Hapus'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCode(null)}
                                    className="px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-600 hover:bg-slate-100 cursor-pointer"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={resetBusy || !candidateHasAssessment(c)}
                                    onClick={() => setConfirmResetCode(c.kodeUnik)}
                                    aria-label={`Reset penilaian ${c.nama}`}
                                    title={
                                      candidateHasAssessment(c)
                                        ? 'Reset penilaian peserta ini'
                                        : 'Belum ada penilaian untuk direset'
                                    }
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-amber-700 hover:border-amber-200 hover:bg-amber-50 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditCandidate(c)}
                                    aria-label={`Edit ${c.nama}`}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-[#100c20] hover:bg-slate-100 cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteCode(c.kodeUnik)}
                                    aria-label={`Hapus ${c.nama}`}
                                    className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* ==============================================================
              TAB 3: KELOLA PENILAI (judges)
              ============================================================== */}
          {activeTab === 'judges' && (
            <section aria-label="Kelola Penilai" className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#100c20]">
                    Kelola Penilai
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Buat dan kelola akun penilai yang dipakai di portal{' '}
                    <span className="font-mono text-xs">/penilai</span>. Akun penilai tidak
                    ditampilkan di halaman pengumuman publik.
                  </p>
                </div>
                <a
                  href="/penilai"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Buka Portal Penilai</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-900 leading-relaxed">
                Cara kerja penilaian: penilai membuka <span className="font-mono">/penilai</span>, masuk
                dengan <strong>username &amp; password</strong> yang Anda buat di sini, lalu memberi skor
                0–10 beserta catatan pada tiap peserta. Password disimpan sebagai hash, bukan plaintext.
                Pastikan provider <strong>Anonymous</strong> aktif di Firebase Console → Authentication →
                Sign-in method, dan aturan Firestore terbaru sudah dideploy.
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                <div>
                  <h2 className="text-sm font-semibold text-[#100c20]">Tambah / Perbarui Penilai</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Jika username sudah terdaftar, data penilai tersebut akan diperbarui (termasuk password).
                  </p>
                </div>

                {judgeNotice && (
                  <div
                    role="status"
                    className={`p-3 rounded-lg border text-xs ${
                      judgeNotice.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    {judgeNotice.text}
                  </div>
                )}

                <form onSubmit={handleAddJudge} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    required
                    value={newJudgeName}
                    onChange={(e) => setNewJudgeName(e.target.value)}
                    placeholder="Nama lengkap penilai"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={newJudgeUsername}
                    onChange={(e) => setNewJudgeUsername(e.target.value)}
                    placeholder="username"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newJudgePassword}
                    onChange={(e) => setNewJudgePassword(e.target.value)}
                    placeholder="password (min. 8 karakter)"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={judgeSaving}
                    className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {judgeSaving ? 'Menyimpan...' : 'Simpan Penilai'}
                  </button>
                </form>

                <div className="pt-4 border-t border-slate-200">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-semibold text-slate-500">Penilai Terdaftar</h3>
                    <button
                      type="button"
                      onClick={() => void loadJudgesRegistry()}
                      disabled={judgesLoading}
                      className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3 h-3 ${judgesLoading ? 'animate-spin' : ''}`} />
                      <span>Muat Ulang</span>
                    </button>
                  </div>

                  {judgesLoading ? (
                    <div className="h-12 bg-slate-100 rounded animate-pulse" />
                  ) : judges.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Belum ada penilai terdaftar. Tambahkan akun penilai pertama di atas.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                      {judges.map((j) => (
                        <div
                          key={j.id}
                          className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                        >
                          <div className="min-w-0">
                            <p className="font-medium text-[#100c20]">{j.name || j.username}</p>
                            <p className="font-mono text-xs text-slate-500 truncate">
                              @{j.username} · {j.id}
                            </p>
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Sudah menilai{' '}
                              <strong className="text-[#100c20]">
                                {judgeScoredCounts.get(j.id) || 0}
                              </strong>{' '}
                              peserta
                            </p>
                            {!j.hasPassword && (
                              <p className="text-[11px] text-amber-700 mt-0.5">
                                Password belum diatur — simpan ulang akun ini agar bisa login.
                              </p>
                            )}
                          </div>
                          {confirmDeleteJudgeId === j.id ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => void handleRemoveJudge(j.id)}
                                className="px-2.5 py-1 rounded bg-rose-600 text-white text-xs font-medium cursor-pointer"
                              >
                                Ya, Hapus
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteJudgeId(null)}
                                className="px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-600 cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteJudgeId(j.id)}
                              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              Hapus
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ==============================================================
              TAB 4: ADMIN ANTREAN (/antrean)
              ============================================================== */}
          {activeTab === 'antrean' && (
            <section aria-label="Admin Antrean" className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold tracking-tight text-[#100c20]">
                    Admin Antrean
                  </h1>
                  <p className="text-sm text-slate-600 mt-1">
                    Kelola satu akun khusus untuk mengatur giliran screening di halaman{' '}
                    <span className="font-mono text-xs">/antrean</span>. Halaman antrean
                    menampilkan nama peserta yang sedang dipanggil dan persiapan peserta
                    berikutnya.
                  </p>
                </div>
                <a
                  href="/antrean"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <span>Buka Halaman Antrean</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-900 leading-relaxed">
                Cara kerja antrean: admin antrean membuka{' '}
                <span className="font-mono">/antrean</span>, klik tombol{' '}
                <strong>Admin Antrean</strong> di pojok kanan atas, lalu masuk dengan username
                &amp; password yang Anda buat di sini. Setelah masuk, panel kontrol khusus admin
                antrean dapat memanggil peserta berikutnya, menyusun antrean, dan menandai
                screening selesai. Password disimpan sebagai hash, bukan plaintext. Pastikan
                provider <strong>Anonymous</strong> aktif di Firebase Console dan aturan
                Firestore terbaru sudah dideploy.
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                <div>
                  <h2 className="text-sm font-semibold text-[#100c20]">
                    Akun Admin Antrean (1 akun)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Hanya ada satu akun admin antrean. Menyimpan ulang akan memperbarui akun yang
                    ada, termasuk mereset password.
                  </p>
                </div>

                {queueAdminNotice && (
                  <div
                    role="status"
                    className={`p-3 rounded-lg border text-xs ${
                      queueAdminNotice.type === 'ok'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    {queueAdminNotice.text}
                  </div>
                )}

                {queueAdminLoading ? (
                  <div className="h-16 bg-slate-100 rounded-xl animate-pulse" />
                ) : queueAdminAccount?.exists ? (
                  <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/60 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-emerald-800">Akun aktif</p>
                      <p className="text-sm font-medium text-[#100c20] mt-0.5">
                        {queueAdminAccount.name || queueAdminAccount.username}
                      </p>
                      <p className="font-mono text-xs text-slate-500 truncate">
                        @{queueAdminAccount.username} · password tersimpan sebagai hash
                      </p>
                      {!queueAdminAccount.hasPassword && (
                        <p className="text-[11px] text-amber-700 mt-0.5">
                          Password belum diatur — simpan ulang akun ini agar bisa login.
                        </p>
                      )}
                    </div>
                    {confirmDeleteQueueAdmin ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRemoveQueueAdmin()}
                          className="px-2.5 py-1 rounded bg-rose-600 text-white text-xs font-medium cursor-pointer"
                        >
                          Ya, Hapus
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteQueueAdmin(false)}
                          className="px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-600 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteQueueAdmin(true)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        Hapus Akun
                      </button>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">
                    Belum ada akun admin antrean. Buat akun pertama di bawah agar panel kontrol di{' '}
                    <span className="font-mono">/antrean</span> dapat digunakan.
                  </p>
                )}

                <form
                  onSubmit={handleSaveQueueAdmin}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-slate-200"
                >
                  <input
                    type="text"
                    required
                    value={queueAdminName}
                    onChange={(e) => setQueueAdminName(e.target.value)}
                    placeholder="Nama admin antrean"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                  />
                  <input
                    type="text"
                    required
                    value={queueAdminUsername}
                    onChange={(e) => setQueueAdminUsername(e.target.value)}
                    placeholder="username"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={queueAdminPassword}
                    onChange={(e) => setQueueAdminPassword(e.target.value)}
                    placeholder="password (min. 8 karakter)"
                    className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={queueAdminSaving}
                    className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {queueAdminSaving
                      ? 'Menyimpan...'
                      : queueAdminAccount?.exists
                      ? 'Perbarui Akun'
                      : 'Simpan Akun'}
                  </button>
                </form>
              </div>
            </section>
          )}

          {/* ==============================================================
              TAB 5: AKSES ADMIN (admins)
              ============================================================== */}
          {activeTab === 'admins' && (
            <section aria-label="Akses Admin Panitia" className="space-y-6">
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-[#100c20]">
                  Akses Admin Panitia
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Informasi akun yang sedang aktif serta pengelolaan daftar admin tambahan yang diperbolehkan mengubah konfigurasi portal.
                </p>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-6">
                <h2 className="text-sm font-semibold text-[#100c20] mb-4">Sesi Masuk Saat Ini</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Email Google</p>
                    <p className="font-medium text-[#100c20] mt-0.5 break-all">{user.email}</p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Peran</p>
                    <p className="font-medium text-emerald-700 mt-0.5">
                      {isPrimaryAdmin ? 'Admin Utama' : 'Admin Panitia'}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">UID Firebase</p>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-mono text-xs text-slate-700 truncate">{user.uid}</span>
                      <button
                        type="button"
                        onClick={handleCopyUid}
                        className="text-xs text-slate-600 hover:text-[#100c20] cursor-pointer shrink-0"
                        aria-label="Salin UID"
                      >
                        {copiedUid ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {isPrimaryAdmin && (
                <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
                  <div>
                    <h2 className="text-sm font-semibold text-[#100c20]">
                      Tambah Admin Panitia
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Masukkan UID (didapat saat rekan panitia mencoba login ke /mimin) dan alamat email Google terverifikasi.
                    </p>
                  </div>

                  {adminNotice && (
                    <div
                      role="status"
                      className={`p-3 rounded-lg border text-xs ${
                        adminNotice.type === 'ok'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-rose-200 bg-rose-50 text-rose-700'
                      }`}
                    >
                      {adminNotice.text}
                    </div>
                  )}

                  <form onSubmit={handleAddAdmin} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      required
                      value={newAdminUid}
                      onChange={(e) => setNewAdminUid(e.target.value)}
                      placeholder="UID Firebase Panitia"
                      className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                    />
                    <input
                      type="email"
                      required
                      value={newAdminEmail}
                      onChange={(e) => setNewAdminEmail(e.target.value)}
                      placeholder="email@gmail.com"
                      className="px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={adminSaving}
                      className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {adminSaving ? 'Menambahkan...' : 'Berikan Akses Admin'}
                    </button>
                  </form>

                  <div className="pt-4 border-t border-slate-200">
                    <h3 className="text-xs font-semibold text-slate-500 mb-3">
                      Admin Tambahan Terdaftar
                    </h3>
                    {adminsLoading ? (
                      <div className="h-12 bg-slate-100 rounded animate-pulse" />
                    ) : adminUsers.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Belum ada admin tambahan. Saat ini hanya Admin Utama yang memiliki akses.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                        {adminUsers.map((adm) => (
                          <div
                            key={adm.uid}
                            className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-[#100c20]">{adm.email}</p>
                              <p className="font-mono text-xs text-slate-500 truncate">{adm.uid}</p>
                            </div>
                            {confirmDeleteAdminUid === adm.uid ? (
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => void handleRemoveAdmin(adm.uid)}
                                  className="px-2.5 py-1 rounded bg-rose-600 text-white text-xs font-medium cursor-pointer"
                                >
                                  Cabut Akses
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteAdminUid(null)}
                                  className="px-2.5 py-1 rounded border border-slate-200 text-xs text-slate-600 cursor-pointer"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAdminUid(adm.uid)}
                                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </main>
      </div>

      {/* ====================================================================
          CANDIDATE CREATE / EDIT MODAL
          ==================================================================== */}
      {editorOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="candidateModalTitle"
        >
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 id="candidateModalTitle" className="text-base font-bold text-[#100c20]">
                {editorMode === 'edit' ? `Edit Peserta ${formKodeUnik}` : 'Tambah Peserta Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Tutup dialog"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#100c20] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCandidate} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="candKode" className="block text-xs font-semibold text-slate-700 mb-1">
                    Kode Unik
                  </label>
                  <input
                    id="candKode"
                    type="text"
                    required
                    disabled={editorMode === 'edit'}
                    maxLength={CANDIDATE_LIMITS.KODE_MAX}
                    value={formKodeUnik}
                    onChange={(e) => setFormKodeUnik(e.target.value.toUpperCase())}
                    placeholder="TI27-009"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono uppercase disabled:bg-slate-100 disabled:text-slate-500 focus:border-[#100c20] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="candNim" className="block text-xs font-semibold text-slate-700 mb-1">
                    NIM
                  </label>
                  <input
                    id="candNim"
                    type="text"
                    required
                    maxLength={CANDIDATE_LIMITS.NIM_MAX}
                    value={formNim}
                    onChange={(e) => setFormNim(e.target.value)}
                    placeholder="2027009"
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono focus:border-[#100c20] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="candNama" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="candNama"
                  type="text"
                  required
                  maxLength={CANDIDATE_LIMITS.NAMA_MAX}
                  value={formNama}
                  onChange={(e) => setFormNama(e.target.value)}
                  placeholder="Nama lengkap pendaftar"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:border-[#100c20] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="candDivisi" className="block text-xs font-semibold text-slate-700 mb-1">
                    Divisi
                  </label>
                  <select
                    id="candDivisi"
                    value={formDivisi}
                    onChange={(e) => setFormDivisi(e.target.value as DivisionName)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:border-[#100c20] focus:outline-none"
                  >
                    {DIVISIONS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="candStatus" className="block text-xs font-semibold text-slate-700 mb-1">
                    Status Seleksi
                  </label>
                  <select
                    id="candStatus"
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as CandidateStatus)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm bg-white focus:border-[#100c20] focus:outline-none"
                  >
                    {CANDIDATE_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {statusDisplayLabel(s)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="candDivisiAlternatif"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Divisi Alternatif (Opsional)
                </label>
                <input
                  id="candDivisiAlternatif"
                  type="text"
                  list="candDivisiAlternatifOptions"
                  maxLength={200}
                  value={formDivisiAlternatif}
                  onChange={(e) => setFormDivisiAlternatif(e.target.value)}
                  placeholder="Contoh: Talent Development (PSDM)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:border-[#100c20] focus:outline-none"
                />
                <datalist id="candDivisiAlternatifOptions">
                  {DIVISI_ALTERNATIF_SUGGESTIONS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
                <p className="text-[11px] text-slate-500 mt-1">
                  Pilihan divisi alternatif yang diisi peserta. Kosongkan jika tidak ada.
                </p>
              </div>

              <div>
                <label htmlFor="candFoto" className="block text-xs font-semibold text-slate-700 mb-1">
                  URL Foto Peserta (Opsional)
                </label>
                <input
                  id="candFoto"
                  type="text"
                  maxLength={CANDIDATE_LIMITS.FOTO_MAX}
                  value={formFoto}
                  onChange={(e) => setFormFoto(e.target.value)}
                  placeholder="https://... (kosongkan untuk menggunakan inisial otomatis)"
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm font-mono focus:border-[#100c20] focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="candCatatan" className="text-xs font-semibold text-slate-700">
                    Catatan Panitia (Opsional)
                  </label>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {formCatatan.length}/{CANDIDATE_LIMITS.CATATAN_MAX}
                  </span>
                </div>
                <textarea
                  id="candCatatan"
                  rows={3}
                  maxLength={CANDIDATE_LIMITS.CATATAN_MAX}
                  value={formCatatan}
                  onChange={(e) => setFormCatatan(e.target.value)}
                  placeholder="Pesan resmi untuk peserta..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:border-[#100c20] focus:outline-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 cursor-pointer"
                >
                  {formSaving ? 'Menyimpan...' : editorMode === 'edit' ? 'Perbarui Data' : 'Simpan Peserta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
