import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowUpRight,
  ExternalLink,
  Lock,
  LogOut,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import {
  checkAdminAccess,
  createAcceptedBoardSession,
  DIVISIONS,
  getActiveAcceptedBoardSession,
  getActiveJudgeSession,
  getActiveQueueAdminSession,
  listAllCandidates,
  signOutAcceptedBoard,
  subscribeAuthState,
  type CandidateData,
  type DivisionName,
} from './firebase';

const DIVISION_META: Record<DivisionName, { subtitle: string }> = {
  Humas: { subtitle: 'Public Image Department' },
  RnD: { subtitle: 'Research and Development' },
  Medinfo: { subtitle: 'Visual Communication' },
  PSDM: { subtitle: 'Talent Development' },
  Ecotif: { subtitle: 'Creative Economy' },
};

type AppState = 'loading' | 'login' | 'ready';
type StatusFilter = 'DITERIMA' | 'CADANGAN' | 'ALL';
type AccessRole = 'password' | 'admin' | 'judge' | 'queue_admin';

function accessRoleMeta(role: AccessRole): { label: string; backHref: string; backLabel: string } {
  if (role === 'admin') return { label: 'Akses otomatis · Admin', backHref: '/mimin', backLabel: 'Ke Console Admin' };
  if (role === 'judge') return { label: 'Akses otomatis · Penilai', backHref: '/penilai', backLabel: 'Ke Portal Penilai' };
  if (role === 'queue_admin') return { label: 'Akses otomatis · Admin Antrean', backHref: '/antrean', backLabel: 'Ke Antrean' };
  return { label: 'Data Divisi Sementara', backHref: '/', backLabel: 'Beranda' };
}

function extractReadableError(err: unknown, isLogin = false): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/admin-restricted-operation')) {
    return 'Login belum dapat digunakan: aktifkan provider Anonymous di Firebase Console → Authentication → Sign-in method.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Anonymous sign-in belum diaktifkan di Firebase Console.';
  }
  if (
    raw.toLowerCase().includes('permission') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('Missing or insufficient permissions')
  ) {
    return isLogin
      ? 'Password salah. Silakan periksa kembali.'
      : 'Akses ditolak. Silakan masuk kembali dengan password yang benar.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Kuota harian Firestore tercapai. Coba lagi besok.';
      }
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return isLogin
          ? 'Password salah. Silakan periksa kembali.'
          : 'Akses ditolak. Silakan masuk kembali dengan password yang benar.';
      }
      return parsed.error;
    }
  } catch {
    // plain message
  }
  return raw || 'Terjadi kesalahan yang tidak terduga.';
}

function statusShortLabel(status: string): string {
  if (status === 'DITERIMA') return 'Diterima';
  if (status === 'CADANGAN') return 'Cadangan';
  return 'Belum Lolos';
}

export default function KeterimaApp() {
  const [appState, setAppState] = useState<AppState>('loading');
  const [accessRole, setAccessRole] = useState<AccessRole>('password');
  const [authError, setAuthError] = useState('');

  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [candidates, setCandidates] = useState<CandidateData[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('DITERIMA');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);

  const loadCandidates = useCallback(async () => {
    setCandidatesLoading(true);
    setLoadError('');
    try {
      const rows = await listAllCandidates(300);
      setCandidates(rows);
    } catch (err) {
      setLoadError(extractReadableError(err));
    } finally {
      setCandidatesLoading(false);
    }
  }, []);

  const checkSession = useCallback(async (currentUser: Parameters<typeof checkAdminAccess>[0]) => {
    setAppState('loading');
    setAuthError('');
    try {
      if (!currentUser) {
        setAccessRole('password');
        setAppState('login');
        return;
      }

      if (!currentUser.isAnonymous) {
        const access = await checkAdminAccess(currentUser);
        if (access.isAdmin) {
          setAccessRole('admin');
          setAppState('ready');
          return;
        }
        setAccessRole('password');
        setAppState('login');
        return;
      }

      const [acceptedActive, judgeSession, queueAdminSession] = await Promise.all([
        getActiveAcceptedBoardSession(),
        getActiveJudgeSession(),
        getActiveQueueAdminSession(),
      ]);

      if (acceptedActive) {
        setAccessRole('password');
        setAppState('ready');
        return;
      }
      if (judgeSession) {
        setAccessRole('judge');
        setAppState('ready');
        return;
      }
      if (queueAdminSession) {
        setAccessRole('queue_admin');
        setAppState('ready');
        return;
      }

      setAccessRole('password');
      setAppState('login');
    } catch (err) {
      setAuthError(extractReadableError(err));
      setAccessRole('password');
      setAppState('login');
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeAuthState((user) => {
      void checkSession(user);
    });
    return unsub;
  }, [checkSession]);

  useEffect(() => {
    if (appState === 'ready') {
      void loadCandidates();
    }
  }, [appState, loadCandidates]);

  useEffect(() => {
    if (!selectedCode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedCode(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedCode]);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setLoginError('');
    if (!password.trim()) {
      setLoginError('Password wajib diisi.');
      return;
    }

    setLoginBusy(true);
    try {
      await createAcceptedBoardSession(password);
      setPassword('');
      setAccessRole('password');
      setAppState('ready');
    } catch (err) {
      setLoginError(extractReadableError(err, true));
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await signOutAcceptedBoard();
    } catch {
      // reset local state even if session doc already gone
    }
    setCandidates([]);
    setSelectedCode(null);
    setPassword('');
    setSearchQuery('');
    setLoadError('');
    setAppState('login');
  }

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const statusCounts = useMemo(() => {
    let diterima = 0;
    let cadangan = 0;
    for (const c of candidates) {
      if (c.status === 'DITERIMA') diterima += 1;
      else if (c.status === 'CADANGAN') cadangan += 1;
    }
    return { diterima, cadangan, all: candidates.length };
  }, [candidates]);

  const groupedByDivision = useMemo(() => {
    const map: Record<DivisionName, CandidateData[]> = {
      Humas: [],
      RnD: [],
      Medinfo: [],
      PSDM: [],
      Ecotif: [],
    };
    for (const c of candidates) {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) continue;
      if (normalizedQuery) {
        const matchNama = c.nama.toLowerCase().includes(normalizedQuery);
        const matchNim = c.nim.toLowerCase().includes(normalizedQuery);
        const matchKode = c.kodeUnik.toLowerCase().includes(normalizedQuery);
        const matchDiv = (c.divisi || '').toLowerCase().includes(normalizedQuery);
        if (!matchNama && !matchNim && !matchKode && !matchDiv) continue;
      }
      if (c.divisi in map) {
        map[c.divisi as DivisionName].push(c);
      }
    }
    for (const div of DIVISIONS) {
      map[div].sort((a, b) => a.nama.localeCompare(b.nama, 'id', { sensitivity: 'base' }));
    }
    return map;
  }, [candidates, statusFilter, normalizedQuery]);

  const visibleTotal = useMemo(
    () => DIVISIONS.reduce((sum, div) => sum + groupedByDivision[div].length, 0),
    [groupedByDivision]
  );

  const selectedCandidate = useMemo(
    () => (selectedCode ? candidates.find((c) => c.kodeUnik === selectedCode) || null : null),
    [candidates, selectedCode]
  );

  if (appState === 'loading') {
    return (
      <div className="min-h-dvh bg-[#fcfcfc] flex items-center justify-center p-6">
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
              <p className="text-xs text-slate-500">Memeriksa akses halaman…</p>
            </div>
          </div>
          <div className="space-y-3 animate-pulse">
            <div className="h-4 bg-slate-100 rounded w-3/4" />
            <div className="h-10 bg-slate-100 rounded-lg mt-4" />
          </div>
        </div>
      </div>
    );
  }

  if (appState === 'login') {
    return (
      <div className="min-h-dvh bg-[#fcfcfc] flex items-center justify-center p-6">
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
                Data Divisi Sementara
              </h1>
              <p className="text-xs text-slate-500">
                Open Recruitment HMPS TI UIN Salatiga
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed mb-6">
            Halaman ini bersifat terbatas. Masukkan password khusus untuk melihat daftar peserta
            per divisi sementara.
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
              <label
                htmlFor="keterimaPassword"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Password Akses
              </label>
              <div className="relative">
                <Lock
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="keterimaPassword"
                  type="password"
                  autoComplete="current-password"
                  required
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={loginBusy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {loginBusy ? 'Memverifikasi…' : 'Buka Data Divisi'}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
            <a href="/" className="hover:text-[#100c20] transition-colors inline-flex items-center gap-1">
              <span>Portal Pengumuman</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
            <span>Akses khusus</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#fcfcfc] p-2.5 sm:p-4 text-[#141123] print:p-0 print:bg-white">
      <div className="min-h-[calc(100dvh-2rem)] bg-[#100c20] rounded-[24px] sm:rounded-[30px] p-3 sm:p-5 flex flex-col gap-3 print:min-h-0 print:bg-white print:p-0 print:rounded-none">
        {/* Top Bar inside Dark Frame (clean 3-zone structure) */}
        <header className="flex items-center justify-between gap-4 px-2 sm:px-3 py-1 text-white print:hidden">
          <a
            href="/"
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#a9a5f3] focus-visible:outline-offset-2 rounded"
          >
            <span className="w-8 h-8 rounded-full bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
              <img
                src="/assets/aistudio/logoti_ff2eb8f1.png"
                alt="Logo HMPS TI UIN SAGA"
                className="w-full h-full object-contain"
                referrerPolicy="no-referrer"
              />
            </span>
            <span className="text-sm sm:text-[15px] font-medium tracking-tight text-white">
              HMPS TI UIN SAGA
            </span>
          </a>

          <span className="hidden sm:inline text-xs font-medium text-[#b7b5c6] whitespace-nowrap">
            {accessRoleMeta(accessRole).label}
          </span>

          {accessRole === 'password' ? (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-3.5 py-2 rounded-full border border-white/30 text-xs font-medium text-white hover:bg-[#a9a5f3] hover:border-[#a9a5f3] hover:text-[#100c20] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Keluar</span>
            </button>
          ) : (
            <a
              href={accessRoleMeta(accessRole).backHref}
              className="px-3.5 py-2 rounded-full border border-white/30 text-xs font-medium text-white hover:bg-[#a9a5f3] hover:border-[#a9a5f3] hover:text-[#100c20] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <span>{accessRoleMeta(accessRole).backLabel}</span>
            </a>
          )}
        </header>

        {/* Inner Light Stage matching portal screenshot */}
        <main className="flex-1 bg-[#e8e8e8] rounded-[20px] sm:rounded-[28px] p-4 sm:p-7 flex flex-col gap-5 print:bg-white print:p-0 print:rounded-none">
          {/* Title & quiet unboxed metadata */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#100c20] [text-wrap:balance]">
                Data Divisi Sementara
              </h1>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-[#45415a]">
                <span>Open Recruitment HMPS TI UIN Salatiga 2027</span>
                {!candidatesLoading && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-[#141123]">
                      {visibleTotal} peserta ditampilkan
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">5 divisi</span>
                  </>
                )}
              </div>
            </div>
            <p className="text-xs text-[#5d5b66] print:hidden">
              Klik nama peserta untuk melihat detail berkas
            </p>
          </div>

          {/* Toolbar */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
            <div className="relative w-full lg:w-80 shrink-0">
              <Search
                className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari nama, NIM, atau kode…"
                aria-label="Cari peserta"
                className="w-full h-10 pl-10 pr-9 rounded-lg border border-slate-300 bg-white text-sm text-[#141123] placeholder:text-slate-400 focus:border-[#100c20] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="p-1.5 rounded-md text-slate-400 hover:text-[#100c20] hover:bg-slate-100 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter status peserta"
                className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#d8d8de]"
              >
                <button
                  type="button"
                  onClick={() => setStatusFilter('DITERIMA')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    statusFilter === 'DITERIMA'
                      ? 'bg-[#100c20] text-white'
                      : 'text-[#141123] hover:bg-white/60'
                  }`}
                >
                  Diterima ({statusCounts.diterima})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('CADANGAN')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    statusFilter === 'CADANGAN'
                      ? 'bg-[#100c20] text-white'
                      : 'text-[#141123] hover:bg-white/60'
                  }`}
                >
                  Cadangan ({statusCounts.cadangan})
                </button>
                <button
                  type="button"
                  onClick={() => setStatusFilter('ALL')}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    statusFilter === 'ALL'
                      ? 'bg-[#100c20] text-white'
                      : 'text-[#141123] hover:bg-white/60'
                  }`}
                >
                  Semua ({statusCounts.all})
                </button>
              </div>

              <button
                type="button"
                onClick={() => void loadCandidates()}
                disabled={candidatesLoading}
                className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-[#141123] hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${candidatesLoading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Muat Ulang</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                disabled={candidatesLoading || visibleTotal === 0}
                className="h-10 px-3.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-[#141123] hover:bg-slate-50 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cetak</span>
              </button>
            </div>
          </div>

          {loadError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl border border-rose-200 bg-rose-50 text-xs text-rose-700 flex flex-wrap items-center justify-between gap-3"
            >
              <span>{loadError}</span>
              <button
                type="button"
                onClick={() => void loadCandidates()}
                className="px-3 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-medium hover:bg-rose-800 cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {/* Boxed Division Columns matching the attached sketch */}
          {candidatesLoading && candidates.length === 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 items-start">
              {DIVISIONS.map((div) => (
                <div
                  key={div}
                  className="bg-white border border-slate-300/80 rounded-2xl overflow-hidden"
                >
                  <div className="px-4 py-3.5 border-b border-slate-200 bg-[#f8f8fb]">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-bold text-[#100c20]">{div}</span>
                      <span className="h-3.5 w-5 bg-slate-200 rounded animate-pulse inline-block" />
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">{DIVISION_META[div].subtitle}</p>
                  </div>
                  <div className="p-4 space-y-3 animate-pulse">
                    <div className="h-4 w-4/5 bg-slate-100 rounded" />
                    <div className="h-4 w-3/5 bg-slate-100 rounded" />
                    <div className="h-4 w-2/3 bg-slate-100 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4 items-start print:grid-cols-5 print:gap-2">
              {DIVISIONS.map((div) => {
                const members = groupedByDivision[div];
                return (
                  <section
                    key={div}
                    aria-label={`Divisi ${div}`}
                    className="bg-white border border-slate-300/80 rounded-2xl overflow-hidden print:rounded-lg print:border-slate-400 break-inside-avoid"
                  >
                    <div className="px-4 py-3.5 border-b border-slate-200 bg-[#f8f8fb] print:px-2.5 print:py-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <h2 className="text-sm font-bold tracking-tight text-[#100c20]">{div}</h2>
                        <span className="font-mono text-xs font-medium text-[#5d5b66] tabular-nums">
                          {members.length}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#5d5b66] mt-0.5 truncate">
                        {DIVISION_META[div].subtitle}
                      </p>
                    </div>

                    {members.length === 0 ? (
                      <div className="px-4 py-8 text-center">
                        <p className="text-xs text-slate-400">Belum ada peserta</p>
                      </div>
                    ) : (
                      <ul className="divide-y divide-slate-100">
                        {members.map((person, idx) => (
                          <li key={person.kodeUnik}>
                            <button
                              type="button"
                              onClick={() => setSelectedCode(person.kodeUnik)}
                              className="w-full text-left px-4 py-3 hover:bg-[#f3f2fc] focus-visible:bg-[#f3f2fc] focus-visible:outline-none transition-colors cursor-pointer group print:px-2.5 print:py-2"
                            >
                              <div className="flex items-start gap-2.5">
                                <span className="text-[11px] font-mono text-slate-400 tabular-nums pt-0.5 shrink-0 w-4">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-medium text-[#141123] group-hover:text-[#100c20] leading-snug break-words print:text-xs">
                                    {person.nama}
                                  </p>
                                  <p className="text-[11px] font-mono text-[#5d5b66] tabular-nums mt-0.5 truncate">
                                    {person.nim}
                                    {statusFilter === 'ALL' ? ` · ${statusShortLabel(person.status)}` : ''}
                                  </p>
                                </div>
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                );
              })}
            </div>
          )}
        </main>

        {/* Footer inside Dark Frame */}
        <footer className="px-2 sm:px-3 py-1 flex items-center justify-between text-xs text-[#b7b5c6] print:hidden">
          <span>HMPS TI UIN Salatiga — Data Divisi Sementara</span>
          <a href="/" className="text-[#a9a5f3] hover:text-[#f8ec9e] underline underline-offset-3">
            Beranda
          </a>
        </footer>
      </div>

      {/* Candidate Detail Modal — mirrors /penilai detail modal WITHOUT score & notes */}
      {selectedCandidate && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4 print:hidden"
          role="dialog"
          aria-modal="true"
          aria-labelledby="candidateDetailTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedCode(null);
          }}
        >
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-2xl overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2
                  id="candidateDetailTitle"
                  className="text-base font-bold text-[#100c20] truncate"
                >
                  {selectedCandidate.nama}
                </h2>
                <p className="text-xs text-slate-500 font-mono tabular-nums truncate">
                  {selectedCandidate.kodeUnik} · NIM {selectedCandidate.nim}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCode(null)}
                aria-label="Tutup dialog"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#100c20] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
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
                  <p className="text-[#100c20] mt-0.5">
                    {selectedCandidate.tempatTanggalLahir || '-'}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Angkatan</p>
                  <p className="text-[#100c20] mt-0.5">{selectedCandidate.angkatan || '-'}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-slate-500">Alamat Domisili</p>
                  <p className="text-[#100c20] mt-0.5">
                    {selectedCandidate.alamatDomisili || '-'}
                  </p>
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
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    ) : null
                  )}
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  onClick={() => setSelectedCode(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
