import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  Check,
  ExternalLink,
  LogOut,
  RefreshCw,
  Save,
  Search,
  Star,
  UserCheck,
  X,
} from 'lucide-react';
import {
  createJudgeSession,
  DIVISIONS,
  getActiveJudgeSession,
  getJudgeProfile,
  listAllCandidates,
  saveCandidateAssessment,
  signOutJudge,
  subscribeAuthState,
  type CandidateData,
  type JudgeProfile,
} from './firebase';

const LIMITS = {
  SCORE_MIN: 0,
  SCORE_MAX: 10,
  NOTES_MAX: 500,
};

// Samakan label divisi alternatif dari form/CSV (mis. "Talent Development (PSDM)")
// dengan nama divisi baku yang dipakai filter.
function normalizeDivisionLabel(value: string): string {
  const l = (value || '').toLowerCase();
  if (l.includes('humas') || l.includes('public image')) return 'Humas';
  if (l.includes('rnd') || l.includes('research')) return 'RnD';
  if (l.includes('medinfo') || l.includes('visual')) return 'Medinfo';
  if (l.includes('psdm') || l.includes('talent')) return 'PSDM';
  if (l.includes('ecotif') || l.includes('creative')) return 'Ecotif';
  return '';
}

function extractReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/admin-restricted-operation')) {
    return 'Login penilai belum dapat digunakan: aktifkan provider Anonymous di Firebase Console → Authentication → Sign-in method.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Anonymous sign-in belum diaktifkan di Firebase Console.';
  }
  if (raw.toLowerCase().includes('permission') || raw.includes('PERMISSION_DENIED')) {
    return 'Akses ditolak. Periksa kembali username dan password penilai Anda.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string; path?: string };
    if (parsed?.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Kuota harian Firestore tercapai. Coba lagi besok.';
      }
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return 'Akses ditolak. Periksa kembali username dan password penilai Anda.';
      }
      return parsed.error;
    }
  } catch {
    // plain error message
  }
  return raw || 'Terjadi kesalahan yang tidak terduga.';
}

type AppState = 'loading' | 'login' | 'ready';

export default function PenilaiApp() {
  const [appState, setAppState] = useState<AppState>('loading');
  const [judge, setJudge] = useState<JudgeProfile | null>(null);
  const [authError, setAuthError] = useState('');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [candidates, setCandidates] = useState<CandidateData[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterDivisi, setFilterDivisi] = useState<string>('ALL');
  const [filterDivisiAlternatif, setFilterDivisiAlternatif] = useState<string>('ALL');

  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [scoreInput, setScoreInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [savingScore, setSavingScore] = useState(false);
  const [scoreError, setScoreError] = useState('');

  const loadCandidates = useCallback(async () => {
    setCandidatesLoading(true);
    setNotice(null);
    try {
      const rows = await listAllCandidates(200);
      setCandidates(rows);
    } catch (err) {
      setNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setCandidatesLoading(false);
    }
  }, []);

  const loadSession = useCallback(async () => {
    setAppState('loading');
    setAuthError('');
    try {
      const session = await getActiveJudgeSession();
      if (!session) {
        setJudge(null);
        setAppState('login');
        return;
      }
      const profile = await getJudgeProfile(session.judgeId);
      if (!profile) {
        setJudge(null);
        setAppState('login');
        return;
      }
      setJudge(profile);
      setAppState('ready');
    } catch (err) {
      setJudge(null);
      setAuthError(extractReadableError(err));
      setAppState('login');
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeAuthState(() => {
      void loadSession();
    });
    return unsub;
  }, [loadSession]);

  useEffect(() => {
    if (appState === 'ready') {
      void loadCandidates();
    }
  }, [appState, loadCandidates]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoginError('');
    const cleanUser = username.trim();
    const cleanPass = password.trim();
    if (!cleanUser || !cleanPass) {
      setLoginError('Username dan password penilai wajib diisi.');
      return;
    }

    setLoginBusy(true);
    try {
      const session = await createJudgeSession(cleanUser, cleanPass);
      const profile = await getJudgeProfile(session.judgeId);
      if (!profile) {
        throw new Error('Data penilai tidak ditemukan.');
      }
      setJudge(profile);
      setPassword('');
      setAppState('ready');
    } catch (err) {
      setLoginError(extractReadableError(err));
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await signOutJudge();
    } catch {
      // abaikan, state lokal tetap direset
    }
    setJudge(null);
    setCandidates([]);
    setSelectedCode(null);
    setUsername('');
    setPassword('');
    setAppState('login');
  }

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
      if (!q) return true;
      return (
        c.nama.toLowerCase().includes(q) ||
        c.nim.toLowerCase().includes(q) ||
        c.kodeUnik.toLowerCase().includes(q) ||
        (c.divisi || '').toLowerCase().includes(q)
      );
    });
  }, [candidates, searchQuery, filterDivisi, filterDivisiAlternatif]);

  const selectedCandidate = useMemo(
    () => (selectedCode ? candidates.find((c) => c.kodeUnik === selectedCode) || null : null),
    [candidates, selectedCode]
  );

  const myScoredCount = useMemo(() => {
    if (!judge) return 0;
    return candidates.filter((c) => Boolean(c.assessments?.[judge.id])).length;
  }, [candidates, judge]);

  function openScoreModal(c: CandidateData) {
    setSelectedCode(c.kodeUnik);
    setScoreError('');
    const existing = judge ? c.assessments?.[judge.id] : undefined;
    setScoreInput(existing ? String(existing.score) : '');
    setNotesInput(existing?.notes || '');
  }

  function closeScoreModal() {
    setSelectedCode(null);
    setScoreInput('');
    setNotesInput('');
    setScoreError('');
  }

  async function handleSaveScore(e: FormEvent) {
    e.preventDefault();
    if (!judge || !selectedCandidate) return;
    setScoreError('');

    const parsed = Number(scoreInput);
    if (scoreInput.trim() === '' || Number.isNaN(parsed)) {
      setScoreError('Masukkan skor berupa angka 0–10.');
      return;
    }
    if (parsed < LIMITS.SCORE_MIN || parsed > LIMITS.SCORE_MAX) {
      setScoreError('Skor harus di antara 0 dan 10.');
      return;
    }
    if (notesInput.trim().length > LIMITS.NOTES_MAX) {
      setScoreError(`Catatan maksimal ${LIMITS.NOTES_MAX} karakter.`);
      return;
    }

    setSavingScore(true);
    try {
      await saveCandidateAssessment(selectedCandidate.kodeUnik, judge.id, parsed, notesInput);
      closeScoreModal();
      setNotice({
        type: 'ok',
        text: `Penilaian untuk ${selectedCandidate.nama} berhasil disimpan.`,
      });
      await loadCandidates();
    } catch (err) {
      setScoreError(extractReadableError(err));
    } finally {
      setSavingScore(false);
    }
  }

  if (appState === 'loading') {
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
              <p className="text-xs text-slate-500">Memuat sesi penilai…</p>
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

  if (appState === 'login') {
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
              <h1 className="text-lg font-bold tracking-tight text-[#100c20]">Portal Penilai</h1>
              <p className="text-xs text-slate-500">
                Penilaian Peserta Open Recruitment HMPS TI
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Masuk menggunakan akun penilai yang dibuat panitia. Halaman ini khusus penilai dan tidak
            ditampilkan di portal pengumuman publik.
          </p>

          {(loginError || authError) && (
            <div
              role="alert"
              className="mb-4 p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700"
            >
              {loginError || authError}
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label htmlFor="judgeUsername" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Username
              </label>
              <input
                id="judgeUsername"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="username penilai"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="judgePassword" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Password
              </label>
              <input
                id="judgePassword"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loginBusy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loginBusy ? 'Memverifikasi…' : 'Masuk sebagai Penilai'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <a href="/" className="hover:text-[#100c20] transition-colors inline-flex items-center gap-1">
              <span>Portal Pengumuman</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
            <span>Khusus panitia &amp; penilai</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#100c20]">
      <header className="bg-white border-b border-slate-200 px-5 sm:px-8 py-3.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <img
            src="/assets/aistudio/logoti_ff2eb8f1.png"
            alt="Logo HMPS TI"
            className="w-8 h-8 object-contain shrink-0"
            referrerPolicy="no-referrer"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight truncate">Portal Penilai</p>
            <p className="text-xs text-slate-500 truncate">
              Masuk sebagai {judge?.name || judge?.username}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleLogout()}
          className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Keluar</span>
        </button>
      </header>

      <main className="p-5 sm:p-8 max-w-5xl w-full mx-auto">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Daftar Peserta</h1>
            <p className="text-sm text-slate-600 mt-1">
              Pilih peserta untuk melihat berkas pendaftaran dan memberikan penilaian.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-xs text-slate-600">
            <Star className="w-3.5 h-3.5 text-amber-500" />
            <span>
              Sudah dinilai: <strong className="text-[#100c20]">{myScoredCount}</strong> /{' '}
              {candidates.length}
            </span>
          </div>
        </div>

        {notice && (
          <div
            role="status"
            className={`mb-5 p-3.5 rounded-xl border text-xs ${
              notice.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-rose-200 bg-rose-50 text-rose-700'
            }`}
          >
            {notice.text}
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIM, kode unik, atau divisi…"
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
            <button
              type="button"
              onClick={() => void loadCandidates()}
              disabled={candidatesLoading}
              className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${candidatesLoading ? 'animate-spin' : ''}`} />
              <span>Muat Ulang</span>
            </button>
          </div>

          {candidatesLoading ? (
            <div className="p-6 space-y-3 animate-pulse">
              <div className="h-10 bg-slate-100 rounded" />
              <div className="h-10 bg-slate-100 rounded" />
              <div className="h-10 bg-slate-100 rounded" />
            </div>
          ) : filteredCandidates.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-[#100c20]">
                {candidates.length === 0
                  ? 'Belum ada data peserta yang dapat dinilai'
                  : 'Tidak ada peserta yang cocok dengan pencarian atau filter divisi'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {filteredCandidates.map((c) => {
                const my = judge ? c.assessments?.[judge.id] : undefined;
                return (
                  <button
                    key={c.kodeUnik}
                    type="button"
                    onClick={() => openScoreModal(c)}
                    className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#100c20] truncate">{c.nama}</p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums truncate">
                        {c.kodeUnik} · NIM {c.nim} · {c.divisi}
                        {c.divisiAlternatif ? ` (alt. ${c.divisiAlternatif})` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {my ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-medium text-emerald-700">
                          <Check className="w-3.5 h-3.5" />
                          Skor {my.score}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500">
                          Belum dinilai
                        </span>
                      )}
                      <UserCheck className="w-4 h-4 text-slate-400" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="mt-6 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <a href="/" className="hover:text-[#100c20] inline-flex items-center gap-1">
            <span>Portal Pengumuman</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </a>
          <a href="/mimin?tab=judges" className="hover:text-[#100c20] inline-flex items-center gap-1">
            <span>Console Admin (panitia)</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </main>

      {selectedCandidate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="scoreModalTitle"
        >
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 id="scoreModalTitle" className="text-base font-bold text-[#100c20] truncate">
                  {selectedCandidate.nama}
                </h2>
                <p className="text-xs text-slate-500 font-mono tabular-nums truncate">
                  {selectedCandidate.kodeUnik} · NIM {selectedCandidate.nim}
                </p>
              </div>
              <button
                type="button"
                onClick={closeScoreModal}
                aria-label="Tutup dialog"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#100c20] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Divisi Pilihan Utama</p>
                  <p className="font-medium text-[#100c20] mt-0.5">{selectedCandidate.divisi}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Divisi Alternatif</p>
                  <p className="font-medium text-[#100c20] mt-0.5">
                    {selectedCandidate.divisiAlternatif || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Email</p>
                  <p className="text-[#100c20] mt-0.5 break-all">{selectedCandidate.email || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">No. HP</p>
                  <p className="text-[#100c20] mt-0.5">{selectedCandidate.noHp || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Tempat, Tanggal Lahir</p>
                  <p className="text-[#100c20] mt-0.5">{selectedCandidate.tempatTanggalLahir || '-'}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Angkatan</p>
                  <p className="text-[#100c20] mt-0.5">{selectedCandidate.angkatan || '-'}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-slate-500">Alamat Domisili</p>
                  <p className="text-[#100c20] mt-0.5">{selectedCandidate.alamatDomisili || '-'}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-slate-500">Motivasi Mengikuti HMPS TI</p>
                  <p className="text-[#100c20] mt-0.5 whitespace-pre-line leading-relaxed">
                    {selectedCandidate.motivasi || '-'}
                  </p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-slate-500">Alasan Memilih Divisi</p>
                  <p className="text-[#100c20] mt-0.5 whitespace-pre-line leading-relaxed">
                    {selectedCandidate.alasanDivisi || '-'}
                  </p>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-700 mb-2">Berkas Pendaftaran</p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      ['CV', selectedCandidate.cv],
                      ['Surat Kesanggupan', selectedCandidate.suratKesanggupan],
                      ['KTM/KHS', selectedCandidate.ktmKhs],
                      ['Portofolio Medinfo', selectedCandidate.portofolio],
                      ['Foto Formal', selectedCandidate.fotoFormal],
                      ['Bukti Follow IG', selectedCandidate.buktiFollow],
                    ] as const
                  ).map(([label, href]) =>
                    href && /^https?:\/\//i.test(href) ? (
                      <a
                        key={label}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                      >
                        <span>{label}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : null
                  )}
                </div>
              </div>

              {judge && (
                <form
                  onSubmit={handleSaveScore}
                  className="pt-4 border-t border-slate-200 space-y-4"
                >
                  <div>
                    <p className="text-sm font-semibold text-[#100c20]">
                      Penilaian Anda ({judge.name || judge.username})
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Skor 0–10. Penilaian tersimpan per akun penilai dan dapat diperbarui.
                    </p>
                  </div>

                  {scoreError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700"
                    >
                      {scoreError}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div>
                      <label
                        htmlFor="judgeScore"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Skor (0–10)
                      </label>
                      <input
                        id="judgeScore"
                        type="number"
                        required
                        min={LIMITS.SCORE_MIN}
                        max={LIMITS.SCORE_MAX}
                        step={1}
                        value={scoreInput}
                        onChange={(e) => setScoreInput(e.target.value)}
                        placeholder="0 - 10"
                        className="w-full px-3.5 py-2 rounded-lg border border-slate-200 text-sm font-mono tabular-nums text-[#100c20] focus:border-[#100c20] focus:outline-none"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="judgeNotes"
                          className="text-xs font-semibold text-slate-700"
                        >
                          Catatan Penilaian (Opsional)
                        </label>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {notesInput.length}/{LIMITS.NOTES_MAX}
                        </span>
                      </div>
                      <textarea
                        id="judgeNotes"
                        rows={3}
                        maxLength={LIMITS.NOTES_MAX}
                        value={notesInput}
                        onChange={(e) => setNotesInput(e.target.value)}
                        placeholder="Pertimbangan, kekuatan, atau hal yang perlu digali…"
                        className="w-full px-3.5 py-2 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={closeScoreModal}
                      className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Tutup
                    </button>
                    <button
                      type="submit"
                      disabled={savingScore}
                      className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-4 h-4" />
                      <span>{savingScore ? 'Menyimpan…' : 'Simpan Penilaian'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
