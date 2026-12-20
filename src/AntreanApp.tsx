import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Lock,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Volume2,
  X,
} from 'lucide-react';
import {
  createQueueAdminSession,
  getActiveQueueAdminSession,
  getQueueAdminProfile,
  listAllCandidates,
  saveQueueState,
  signOutQueueAdmin,
  subscribeAuthState,
  subscribeQueueState,
  type CandidateData,
  type QueueAdminProfile,
  type QueueEntry,
  type QueueStateData,
} from './firebase';
import './antrean.css';

function syncUnit() {
  const w = document.documentElement.clientWidth || window.innerWidth;
  const h = document.documentElement.clientHeight || window.innerHeight;
  const u =
    w <= 820
      ? Math.min(w / 390, Math.max(h / 780, 0.72), 1.35)
      : Math.min(w / 1440, h / 860);
  document.documentElement.style.setProperty('--u', `${u}px`);
}

function entryFromCandidate(candidate: CandidateData): QueueEntry {
  return {
    kodeUnik: candidate.kodeUnik,
    nama: candidate.nama,
    nim: candidate.nim,
    divisi: candidate.divisi,
  };
}

function extractReadableError(err: unknown, isLogin = false): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/admin-restricted-operation')) {
    return 'Login belum dapat digunakan: minta admin mengaktifkan provider Anonymous di Firebase Console → Authentication → Sign-in method.';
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
      ? 'Username atau password admin antrean salah, atau akun admin antrean belum dibuat.'
      : 'Akses ditolak. Pastikan aturan Firestore terbaru sudah dideploy dan Anda masuk sebagai admin antrean.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: string };
    if (parsed?.error) {
      if (parsed.error.includes('Quota exceeded')) {
        return 'Kuota harian Firestore tercapai. Coba lagi besok.';
      }
      return parsed.error;
    }
  } catch {
    // plain error message
  }
  return raw || 'Terjadi kesalahan yang tidak terduga.';
}

export default function AntreanApp() {
  const [queueState, setQueueState] = useState<QueueStateData>({ current: null, queue: [] });
  const [queueLoaded, setQueueLoaded] = useState(false);
  const [queueError, setQueueError] = useState('');

  const [adminProfile, setAdminProfile] = useState<QueueAdminProfile | null>(null);
  const [adminChecked, setAdminChecked] = useState(false);

  const [panelOpen, setPanelOpen] = useState(false);
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [actionBusy, setActionBusy] = useState(false);
  const [panelNotice, setPanelNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const [candidates, setCandidates] = useState<CandidateData[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesLoaded, setCandidatesLoaded] = useState(false);
  const [candidateQuery, setCandidateQuery] = useState('');
  const [manualName, setManualName] = useState('');

  // Audio notifikasi pergantian giliran (Web Audio API, tanpa file aset).
  const audioCtxRef = useRef<AudioContext | null>(null);
  const [soundReady, setSoundReady] = useState(false);
  const stageRef = useRef<{
    initialized: boolean;
    currentKode: string | null;
    nextKode: string | null;
  }>({ initialized: false, currentKode: null, nextKode: null });

  const getAudioContext = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtxRef.current) {
      audioCtxRef.current = new Ctor();
    }
    return audioCtxRef.current;
  }, []);

  const playNotificationBeep = useCallback(async () => {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (ctx.state !== 'running') return;
      setSoundReady(true);

      const now = ctx.currentTime;
      const master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);

      // Tiga beep singkat bergaya chime untuk menandakan tahap screening berganti.
      const tones = [
        { freq: 880, start: 0, dur: 0.16 },
        { freq: 880, start: 0.24, dur: 0.16 },
        { freq: 1318.51, start: 0.48, dur: 0.28 },
      ];
      for (const tone of tones) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = tone.freq;
        const startAt = now + tone.start;
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(1, startAt + 0.02);
        gain.gain.setValueAtTime(1, startAt + tone.dur - 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + tone.dur);
        osc.connect(gain);
        gain.connect(master);
        osc.start(startAt);
        osc.stop(startAt + tone.dur + 0.03);
      }
      window.setTimeout(() => {
        try {
          master.disconnect();
        } catch {
          // Node sudah tidak terhubung.
        }
      }, 1200);
    } catch {
      // Browser menolak audio sebelum ada interaksi pengguna.
    }
  }, [getAudioContext]);

  // Buka kunci audio pada interaksi pertama agar beep realtime tidak diblokir autoplay.
  useEffect(() => {
    const unlock = () => {
      const ctx = getAudioContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        void ctx
          .resume()
          .then(() => setSoundReady(true))
          .catch(() => {});
      } else if (ctx.state === 'running') {
        setSoundReady(true);
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, [getAudioContext]);

  async function handleEnableSound() {
    const ctx = getAudioContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') await ctx.resume();
      setSoundReady(ctx.state === 'running');
    } catch {
      // Biarkan pengguna mencoba lagi.
    }
    await playNotificationBeep();
  }

  useEffect(() => {
    syncUnit();
    const onResize = () => syncUnit();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const unsub = subscribeQueueState(
      (state) => {
        setQueueState(state);
        setQueueLoaded(true);
        setQueueError('');
      },
      (message) => {
        setQueueError(message);
        setQueueLoaded(true);
      }
    );
    return unsub;
  }, []);

  // Deteksi realtime pergantian tahap: peserta sekarang berganti atau peserta
  // berikutnya baru tersedia -> bunyikan beep agar orang di sekitar layar notice.
  useEffect(() => {
    if (!queueLoaded) return;
    const currentKode = queueState.current?.kodeUnik || null;
    const nextKode = queueState.queue[0]?.kodeUnik || null;
    const prev = stageRef.current;
    stageRef.current = { initialized: true, currentKode, nextKode };
    if (!prev.initialized) return;

    const turnChanged = prev.currentKode !== currentKode && currentKode !== null;
    const nextAppeared = prev.nextKode === null && nextKode !== null;
    if (turnChanged || nextAppeared) {
      void playNotificationBeep();
    }
  }, [queueLoaded, queueState, playNotificationBeep]);

  const loadAdminSession = useCallback(async () => {
    try {
      const session = await getActiveQueueAdminSession();
      if (!session) {
        setAdminProfile(null);
        return;
      }
      const profile = await getQueueAdminProfile();
      setAdminProfile(profile);
    } catch {
      setAdminProfile(null);
    } finally {
      setAdminChecked(true);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeAuthState(() => {
      void loadAdminSession();
    });
    return unsub;
  }, [loadAdminSession]);

  const loadCandidatesForPanel = useCallback(async () => {
    setCandidatesLoading(true);
    try {
      const rows = await listAllCandidates(300);
      setCandidates(rows);
      setCandidatesLoaded(true);
    } catch (err) {
      setPanelNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setCandidatesLoading(false);
    }
  }, []);

  const current = queueState.current;
  const waiting = queueState.queue;
  const nextUp = waiting[0] || null;

  const filteredCandidates = useMemo(() => {
    const q = candidateQuery.trim().toLowerCase();
    if (!q) return candidates;
    return candidates.filter(
      (c) =>
        c.nama.toLowerCase().includes(q) ||
        c.nim.toLowerCase().includes(q) ||
        c.kodeUnik.toLowerCase().includes(q) ||
        (c.divisi || '').toLowerCase().includes(q)
    );
  }, [candidates, candidateQuery]);

  function openPanel() {
    setPanelOpen(true);
    setPanelNotice(null);
    setLoginError('');
    setConfirmReset(false);
    if (adminProfile && !candidatesLoaded && !candidatesLoading) {
      void loadCandidatesForPanel();
    }
  }

  function closePanel() {
    setPanelOpen(false);
    setLoginError('');
    setPanelNotice(null);
    setConfirmReset(false);
  }

  async function handleAdminLogin(e: FormEvent) {
    e.preventDefault();
    setLoginError('');
    const username = loginUsername.trim().toLowerCase();
    const password = loginPassword.trim();
    if (!username || !password) {
      setLoginError('Username dan password admin antrean wajib diisi.');
      return;
    }

    setLoginBusy(true);
    try {
      await createQueueAdminSession(username, password);
      const profile = await getQueueAdminProfile();
      if (!profile) {
        throw new Error('Akun admin antrean belum dibuat oleh panitia.');
      }
      setAdminProfile(profile);
      setLoginUsername('');
      setLoginPassword('');
      setPanelNotice({
        type: 'ok',
        text: `Masuk sebagai ${profile.name || profile.username}.`,
      });
      if (!candidatesLoaded) {
        void loadCandidatesForPanel();
      }
    } catch (err) {
      setLoginError(extractReadableError(err, true));
    } finally {
      setLoginBusy(false);
      setAdminChecked(true);
    }
  }

  async function handleAdminLogout() {
    try {
      await signOutQueueAdmin();
    } catch {
      // State lokal tetap direset walaupun sesi sudah tidak ada.
    }
    setAdminProfile(null);
    setPanelOpen(false);
    setLoginPassword('');
    setPanelNotice(null);
    setConfirmReset(false);
  }

  async function applyState(
    nextCurrent: QueueEntry | null,
    nextQueue: QueueEntry[],
    successText: string
  ) {
    setActionBusy(true);
    setPanelNotice(null);
    try {
      await saveQueueState(nextCurrent, nextQueue);
      setPanelNotice({ type: 'ok', text: successText });
    } catch (err) {
      setPanelNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setActionBusy(false);
    }
  }

  async function handlePrimaryCall() {
    if (!current && waiting.length === 0) {
      setPanelNotice({
        type: 'err',
        text: 'Antrean masih kosong. Tambahkan peserta terlebih dahulu.',
      });
      return;
    }
    if (!current) {
      const [first, ...rest] = waiting;
      await applyState(first, rest, `Memanggil ${first.nama}.`);
      return;
    }
    if (waiting.length > 0) {
      const [first, ...rest] = waiting;
      await applyState(
        first,
        rest,
        `Screening ${current.nama} selesai. Memanggil ${first.nama}.`
      );
      return;
    }
    await applyState(null, [], `Screening ${current.nama} selesai.`);
  }

  async function handleClearCurrent() {
    if (!current) return;
    await applyState(null, waiting, `Panggilan untuk ${current.nama} dikosongkan.`);
  }

  async function handleAddCandidateToQueue(c: CandidateData) {
    const entry = entryFromCandidate(c);
    if (current?.kodeUnik === entry.kodeUnik) {
      setPanelNotice({ type: 'err', text: `${c.nama} sedang berada di ruang screening.` });
      return;
    }
    if (waiting.some((item) => item.kodeUnik === entry.kodeUnik)) {
      setPanelNotice({ type: 'err', text: `${c.nama} sudah ada di antrean.` });
      return;
    }
    await applyState(current, [...waiting, entry], `${c.nama} ditambahkan ke antrean.`);
  }

  async function handleCallCandidateNow(c: CandidateData) {
    const entry = entryFromCandidate(c);
    const rest = waiting.filter((item) => item.kodeUnik !== entry.kodeUnik);
    await applyState(entry, rest, `Memanggil ${c.nama} sekarang.`);
  }

  async function handleAddManual() {
    const nama = manualName.trim();
    if (!nama) {
      setPanelNotice({ type: 'err', text: 'Nama peserta manual wajib diisi.' });
      return;
    }
    if (nama.length > 120) {
      setPanelNotice({ type: 'err', text: 'Nama peserta maksimal 120 karakter.' });
      return;
    }
    const entry: QueueEntry = {
      kodeUnik: `MANUAL-${Date.now().toString(36).toUpperCase()}`,
      nama,
      nim: '',
      divisi: '',
    };
    await applyState(current, [...waiting, entry], `${nama} ditambahkan ke antrean.`);
    setManualName('');
  }

  async function handleMoveQueueItem(index: number, dir: -1 | 1) {
    const target = index + dir;
    if (target < 0 || target >= waiting.length) return;
    const next = [...waiting];
    [next[index], next[target]] = [next[target], next[index]];
    await applyState(current, next, 'Urutan antrean diperbarui.');
  }

  async function handleRemoveQueueItem(index: number) {
    const item = waiting[index];
    if (!item) return;
    const next = waiting.filter((_, i) => i !== index);
    await applyState(current, next, `${item.nama} dihapus dari antrean.`);
  }

  async function handleResetQueue() {
    setActionBusy(true);
    setPanelNotice(null);
    try {
      await saveQueueState(null, []);
      setConfirmReset(false);
      setPanelNotice({ type: 'ok', text: 'Antrean dan panggilan saat ini berhasil direset.' });
    } catch (err) {
      setPanelNotice({ type: 'err', text: extractReadableError(err) });
    } finally {
      setActionBusy(false);
    }
  }

  const currentName = !queueLoaded
    ? 'Memuat antrean…'
    : current?.nama || 'Belum ada peserta yang dipanggil';

  const nextName = !queueLoaded
    ? 'Memuat…'
    : nextUp?.nama || 'Belum ada peserta berikutnya';

  const nextHint = !queueLoaded
    ? ''
    : nextUp
    ? 'Mohon bersiap di ruang tunggu screening.'
    : waiting.length === 0 && current
    ? 'Ini peserta terakhir dalam antrean saat ini.'
    : 'Tambahkan peserta melalui panel admin antrean.';

  return (
    <div className="antrean-page">
      <header className="hero-frame">
        <div className="hero-stage">
          <a className="tab-logo" href="/" aria-label="HMPS TI UIN SAGA Beranda">
            <span className="logo-mark" aria-hidden="true">
              <img
                src="/assets/aistudio/logoti_ff2eb8f1.png"
                alt="Logo HMPS TI UIN SAGA"
                referrerPolicy="no-referrer"
              />
            </span>
            <span className="logo-word">HMPS TI UIN SAGA</span>
          </a>

          <div className="tab-right">
            <button type="button" className="pill-portal" onClick={openPanel}>
              <span>{adminProfile ? 'Panel Admin Antrean' : 'Admin Antrean'}</span>
              <span className="pill-portal-circle" aria-hidden="true">
                {adminProfile ? (
                  <UserCheck className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
              </span>
            </button>
          </div>

          <div className="fillet fillet-tl-right" aria-hidden="true"></div>
          <div className="fillet fillet-tl-bottom" aria-hidden="true"></div>
          <div className="fillet fillet-tr-left" aria-hidden="true"></div>
          <div className="fillet fillet-tr-bottom" aria-hidden="true"></div>

          <div className="nav-pill-wrap">
            <nav className="nav-pill" aria-label="Navigasi utama">
              <a href="/" className="nav-link">
                Beranda
              </a>
              <span className="nav-link is-active" aria-current="page">
                Antrean
              </span>
              <a href="/keterima" className="nav-link">
                Keterima
              </a>
            </nav>
          </div>

          <div className="stage-view-host">
            <div className="stage-view stage-view--antrean is-active">
              <div className="hero-logo-stage" aria-hidden="true">
                <div className="hero-logo-aura"></div>
                <div className="logo-float logo-float--ti">
                  <img
                    src="/assets/aistudio/logoti_ff2eb8f1.png"
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                </div>
                <div className="logo-float logo-float--kabinet">
                  <img
                    src="/assets/aistudio/kabinet_2accdc5c.png"
                    alt=""
                    referrerPolicy="no-referrer"
                  />
                </div>
              </div>

              <div className="hero-copy">
                <h1 className="hero-h1">
                  <span>Antrean</span>
                  <span className="hero-h1-line2">
                    <img
                      className="layers-icon"
                      src="/assets/aistudio/kabinet_2accdc5c.png"
                      alt="Logo Kabinet HMPS TI UIN SAGA"
                      referrerPolicy="no-referrer"
                    />
                    <span>Screening Peserta</span>
                  </span>
                </h1>

                <div className="antrean-now" aria-live="polite">
                  <div className="antrean-label-row">
                    <span className="antrean-badge">Sedang Screening</span>
                    <span className="antrean-count">
                      {queueLoaded
                        ? `Menunggu: ${waiting.length} peserta`
                        : 'Memuat antrean…'}
                    </span>
                  </div>

                  <div className="antrean-name-panel">
                    <p className="antrean-name-caption">Nama Peserta Saat Ini</p>
                    <p className={`antrean-name${current ? '' : ' is-empty'}`}>{currentName}</p>
                    {current && (current.nim || current.divisi) && (
                      <p className="antrean-name-meta">
                        {current.nim ? <span>NIM {current.nim}</span> : null}
                        {current.divisi ? <span>Divisi {current.divisi}</span> : null}
                      </p>
                    )}
                  </div>
                </div>

                <div className="antrean-next">
                  <span className="antrean-next-label">Persiapan orang selanjutnya</span>
                  <span className="antrean-next-name">{nextName}</span>
                  {nextHint ? <span className="antrean-next-hint">{nextHint}</span> : null}
                </div>
              </div>
            </div>
          </div>

          <footer className="vault-footer">
            <span>HMPS TI UIN Salatiga — Antrean Screening</span>
            <div className="footer-links">
              <button
                type="button"
                className="footer-sound"
                onClick={() => void handleEnableSound()}
                title="Beep berbunyi saat giliran screening berganti"
              >
                <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{soundReady ? 'Suara Aktif' : 'Aktifkan Suara'}</span>
              </button>
              <a href="/">Beranda</a>
              <a href="/keterima">Keterima</a>
            </div>
          </footer>
        </div>
      </header>

      {panelOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="antreanPanelTitle"
        >
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-2xl overflow-hidden max-h-[92vh] flex flex-col text-[#100c20]">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <h2 id="antreanPanelTitle" className="text-base font-bold truncate">
                  Panel Admin Antrean
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  {adminProfile
                    ? `Masuk sebagai ${adminProfile.name || adminProfile.username} (@${adminProfile.username})`
                    : 'Khusus admin antrean'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {adminProfile && (
                  <button
                    type="button"
                    onClick={() => void handleAdminLogout()}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={closePanel}
                  aria-label="Tutup panel"
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-[#100c20] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              {queueError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700"
                >
                  Gagal memuat antrean: {queueError}
                </div>
              )}

              {!adminChecked ? (
                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
                  Memeriksa sesi admin antrean…
                </div>
              ) : !adminProfile ? (
                <div className="space-y-5">
                  <div className="p-3.5 rounded-xl border border-sky-200 bg-sky-50 text-xs text-sky-900 leading-relaxed">
                    Masuk dengan akun admin antrean yang dibuat panitia melalui console admin (tab{' '}
                    <strong>Admin Antrean</strong>). Panel ini hanya untuk mengatur giliran
                    screening di halaman <span className="font-mono">/antrean</span>.
                  </div>

                  {loginError && (
                    <div
                      role="alert"
                      className="p-3 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-700"
                    >
                      {loginError}
                    </div>
                  )}

                  <form onSubmit={handleAdminLogin} className="space-y-4">
                    <div>
                      <label
                        htmlFor="antreanAdminUsername"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Username
                      </label>
                      <input
                        id="antreanAdminUsername"
                        type="text"
                        autoComplete="username"
                        required
                        value={loginUsername}
                        onChange={(e) => setLoginUsername(e.target.value)}
                        placeholder="username admin antrean"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="antreanAdminPassword"
                        className="block text-xs font-semibold text-slate-700 mb-1.5"
                      >
                        Password
                      </label>
                      <input
                        id="antreanAdminPassword"
                        type="password"
                        autoComplete="current-password"
                        required
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-sm font-mono text-[#100c20] focus:border-[#100c20] focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={loginBusy}
                      className="w-full py-2.5 px-4 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      {loginBusy ? 'Memverifikasi…' : 'Masuk sebagai Admin Antrean'}
                    </button>
                  </form>

                  <p className="text-[11px] text-slate-500">
                    Catatan: jika browser ini sedang login sebagai admin Google di console,
                    gunakan jendela privat agar sesi tidak bentrok.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {panelNotice && (
                    <div
                      role="status"
                      className={`p-3 rounded-lg border text-xs ${
                        panelNotice.type === 'ok'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                          : 'border-rose-200 bg-rose-50 text-rose-700'
                      }`}
                    >
                      {panelNotice.text}
                    </div>
                  )}

                  {/* Kontrol giliran saat ini */}
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                    <div>
                      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                        Giliran Saat Ini
                      </p>
                      <p className="text-lg font-semibold text-[#100c20] mt-1 break-words">
                        {current ? current.nama : 'Belum ada peserta dipanggil'}
                      </p>
                      {current && (current.nim || current.divisi) && (
                        <p className="text-xs text-slate-500 font-mono mt-0.5">
                          {[current.nim ? `NIM ${current.nim}` : '', current.divisi]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handlePrimaryCall()}
                        className="px-4 py-2 rounded-lg bg-[#100c20] text-white text-sm font-medium hover:bg-[#1f183d] disabled:opacity-60 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Play className="w-4 h-4" />
                        <span>
                          {!current
                            ? 'Panggil Peserta Pertama'
                            : waiting.length > 0
                            ? 'Selesai & Panggil Berikutnya'
                            : 'Selesaikan Screening'}
                        </span>
                      </button>
                      {current && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleClearCurrent()}
                          className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 cursor-pointer"
                        >
                          Kosongkan Panggilan
                        </button>
                      )}
                    </div>
                    {nextUp && (
                      <p className="text-xs text-slate-500">
                        Berikutnya:{' '}
                        <strong className="text-[#100c20]">{nextUp.nama}</strong>
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Antrean menunggu */}
                    <div className="space-y-3">
                      <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                        Antrean Menunggu ({waiting.length})
                      </h3>
                      {waiting.length === 0 ? (
                        <p className="text-xs text-slate-500 p-4 rounded-xl border border-dashed border-slate-200">
                          Belum ada peserta yang menunggu. Tambahkan dari daftar peserta atau
                          input manual.
                        </p>
                      ) : (
                        <ol className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                          {waiting.map((item, index) => (
                            <li
                              key={`${item.kodeUnik}-${index}`}
                              className="px-3 py-2.5 flex items-center gap-2"
                            >
                              <span className="w-5 text-[11px] font-mono text-slate-400 tabular-nums shrink-0">
                                {index + 1}
                              </span>
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium text-[#100c20] truncate">
                                  {item.nama}
                                </p>
                                <p className="text-[11px] text-slate-500 font-mono truncate">
                                  {[item.nim, item.divisi].filter(Boolean).join(' · ') ||
                                    item.kodeUnik}
                                </p>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  disabled={actionBusy || index === 0}
                                  onClick={() => void handleMoveQueueItem(index, -1)}
                                  aria-label={`Naikkan ${item.nama}`}
                                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                >
                                  <ArrowUp className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy || index === waiting.length - 1}
                                  onClick={() => void handleMoveQueueItem(index, 1)}
                                  aria-label={`Turunkan ${item.nama}`}
                                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                >
                                  <ArrowDown className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => void handleRemoveQueueItem(index)}
                                  aria-label={`Hapus ${item.nama} dari antrean`}
                                  className="p-1.5 rounded-lg border border-slate-200 text-rose-600 hover:bg-rose-50 disabled:opacity-40 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </li>
                          ))}
                        </ol>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleAddManual();
                        }}
                        className="flex items-center gap-2 pt-1"
                      >
                        <input
                          type="text"
                          maxLength={120}
                          value={manualName}
                          onChange={(e) => setManualName(e.target.value)}
                          placeholder="Tambah nama manual…"
                          className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={actionBusy || !manualName.trim()}
                          className="px-3 py-2 rounded-lg bg-[#100c20] text-white text-xs font-medium hover:bg-[#1f183d] disabled:opacity-60 inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Tambah</span>
                        </button>
                      </form>
                    </div>

                    {/* Daftar peserta */}
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wide">
                          Tambah dari Peserta ({candidates.length})
                        </h3>
                        <button
                          type="button"
                          onClick={() => void loadCandidatesForPanel()}
                          disabled={candidatesLoading}
                          className="px-2.5 py-1 rounded-md border border-slate-200 text-xs text-slate-700 hover:bg-slate-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${candidatesLoading ? 'animate-spin' : ''}`}
                          />
                          <span>Muat</span>
                        </button>
                      </div>
                      <div className="relative">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={candidateQuery}
                          onChange={(e) => setCandidateQuery(e.target.value)}
                          placeholder="Cari nama, NIM, kode, divisi…"
                          className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm text-[#100c20] focus:border-[#100c20] focus:outline-none"
                        />
                      </div>
                      {candidatesLoading && candidates.length === 0 ? (
                        <div className="h-24 bg-slate-100 rounded-xl animate-pulse" />
                      ) : filteredCandidates.length === 0 ? (
                        <p className="text-xs text-slate-500 p-4 rounded-xl border border-dashed border-slate-200">
                          {candidates.length === 0
                            ? 'Belum ada data peserta. Muat ulang atau gunakan tambah manual.'
                            : 'Tidak ada peserta yang cocok dengan pencarian.'}
                        </p>
                      ) : (
                        <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-y-auto max-h-72">
                          {filteredCandidates.map((c) => {
                            const inCurrent = current?.kodeUnik === c.kodeUnik;
                            const inQueue = waiting.some((item) => item.kodeUnik === c.kodeUnik);
                            return (
                              <div key={c.kodeUnik} className="px-3 py-2.5 flex items-center gap-2">
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-medium text-[#100c20] truncate">
                                    {c.nama}
                                  </p>
                                  <p className="text-[11px] text-slate-500 font-mono truncate">
                                    {c.kodeUnik} · NIM {c.nim} · {c.divisi}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    disabled={actionBusy || inCurrent || inQueue}
                                    onClick={() => void handleAddCandidateToQueue(c)}
                                    className="px-2 py-1 rounded-md border border-slate-200 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                                    title="Tambahkan ke antrean"
                                  >
                                    {inCurrent ? 'Aktif' : inQueue ? 'Di antrean' : '+ Antrean'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actionBusy || inCurrent}
                                    onClick={() => void handleCallCandidateNow(c)}
                                    className="px-2 py-1 rounded-md bg-[#100c20] text-white text-[11px] font-medium hover:bg-[#1f183d] disabled:opacity-40 cursor-pointer"
                                    title="Panggil sekarang"
                                  >
                                    Panggil
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Reset */}
                  <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">
                      Reset akan mengosongkan peserta yang sedang dipanggil dan seluruh antrean
                      menunggu.
                    </p>
                    {confirmReset ? (
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={() => void handleResetQueue()}
                          className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-medium hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                        >
                          Ya, Reset Antrean
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmReset(false)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmReset(true)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-rose-600 hover:bg-rose-50 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Reset Antrean</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
