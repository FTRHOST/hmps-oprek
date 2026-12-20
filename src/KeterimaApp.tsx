import { useEffect, useMemo, useState } from 'react';
import { Printer, RefreshCw, Search, X } from 'lucide-react';
import {
  DIVISIONS,
  subscribeAcceptedBoard,
  type AcceptedBoardData,
  type AcceptedEntry,
  type DivisionName,
} from './firebase';

const DIVISION_META: Record<DivisionName, { subtitle: string }> = {
  Humas: { subtitle: 'Public Image Department' },
  RnD: { subtitle: 'Research and Development' },
  Medinfo: { subtitle: 'Visual Communication' },
  PSDM: { subtitle: 'Talent Development' },
  Ecotif: { subtitle: 'Creative Economy' },
};

type DivisionFilter = 'ALL' | DivisionName;

function formatUpdatedAt(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return (
    date.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

export default function KeterimaApp() {
  const [board, setBoard] = useState<AcceptedBoardData>({ entries: [] });
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [retryToken, setRetryToken] = useState(0);

  const [searchQuery, setSearchQuery] = useState('');
  const [divisionFilter, setDivisionFilter] = useState<DivisionFilter>('ALL');

  useEffect(() => {
    setError('');
    const unsubscribe = subscribeAcceptedBoard(
      (data) => {
        setBoard(data);
        setLoaded(true);
        setError('');
      },
      (message) => {
        setError(message);
        setLoaded(true);
      }
    );
    return unsubscribe;
  }, [retryToken]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const groupedByDivision = useMemo(() => {
    const map: Record<DivisionName, AcceptedEntry[]> = {
      Humas: [],
      RnD: [],
      Medinfo: [],
      PSDM: [],
      Ecotif: [],
    };
    for (const entry of board.entries) {
      if (normalizedQuery) {
        const matchNama = entry.nama.toLowerCase().includes(normalizedQuery);
        const matchNim = entry.nim.toLowerCase().includes(normalizedQuery);
        const matchDiv = entry.divisi.toLowerCase().includes(normalizedQuery);
        if (!matchNama && !matchNim && !matchDiv) continue;
      }
      if (map[entry.divisi]) {
        map[entry.divisi].push(entry);
      }
    }
    for (const div of DIVISIONS) {
      map[div].sort((a, b) => a.nama.localeCompare(b.nama, 'id', { sensitivity: 'base' }));
    }
    return map;
  }, [board.entries, normalizedQuery]);

  const totalByDivision = useMemo(() => {
    const counts: Record<DivisionName, number> = {
      Humas: 0,
      RnD: 0,
      Medinfo: 0,
      PSDM: 0,
      Ecotif: 0,
    };
    for (const entry of board.entries) {
      if (counts[entry.divisi] !== undefined) {
        counts[entry.divisi] += 1;
      }
    }
    return counts;
  }, [board.entries]);

  const visibleDivisions = useMemo<readonly DivisionName[]>(
    () => (divisionFilter === 'ALL' ? DIVISIONS : [divisionFilter]),
    [divisionFilter]
  );

  const visibleTotal = useMemo(
    () => visibleDivisions.reduce((sum, div) => sum + groupedByDivision[div].length, 0),
    [visibleDivisions, groupedByDivision]
  );

  const maxRows = useMemo(
    () => visibleDivisions.reduce((max, div) => Math.max(max, groupedByDivision[div].length), 0),
    [visibleDivisions, groupedByDivision]
  );

  const updatedLabel = useMemo(() => formatUpdatedAt(board.updatedAt), [board.updatedAt]);

  function handleRetry() {
    setLoaded(false);
    setError('');
    setRetryToken((prev) => prev + 1);
  }

  return (
    <div className="min-h-dvh bg-[#fcfcfc] text-[#141123] flex flex-col print:bg-white">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-20 bg-[#100c20] text-white print:hidden">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
            className="text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#a9a5f3] focus-visible:outline-offset-2 rounded"
          >
            HMPS TI UIN SAGA
          </a>

          <nav
            aria-label="Navigasi utama"
            className="hidden sm:flex items-center gap-6 text-sm font-medium text-[#b7b5c6]"
          >
            <a
              href="/"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 py-1"
            >
              Beranda
            </a>
            <a
              href="/antrean"
              className="hover:text-white transition-colors whitespace-nowrap shrink-0 py-1"
            >
              Antrean
            </a>
            <a
              href="/keterima"
              aria-current="page"
              className="text-white border-b border-[#f8ec9e] whitespace-nowrap shrink-0 py-1"
            >
              Keterima
            </a>
          </nav>

          <a
            href="/"
            className="px-4 py-2 rounded-lg bg-[#a9a5f3] text-[#100c20] text-xs font-semibold hover:bg-[#f8ec9e] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-2"
          >
            Cek Hasil
          </a>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-5 sm:px-8 py-8 sm:py-10 print:p-0 print:max-w-none">
        {/* Heading & Quiet Unboxed Metadata */}
        <section className="mb-7 print:mb-5">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-[#100c20] [text-wrap:balance]">
            Daftar Peserta Diterima
          </h1>
          <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-[#5d5b66]">
            <span>Open Recruitment HMPS TI UIN Salatiga 2027</span>
            {loaded && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-[#141123]">
                  {board.entries.length} peserta diterima
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">5 divisi</span>
              </>
            )}
            {updatedLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>Diperbarui {updatedLabel}</span>
              </>
            )}
          </div>
        </section>

        {/* Mobile Nav Links */}
        <nav
          aria-label="Navigasi seluler"
          className="flex sm:hidden items-center gap-5 text-sm font-medium text-[#5d5b66] border-b border-slate-200 pb-3 mb-6 print:hidden"
        >
          <a href="/" className="hover:text-[#100c20] whitespace-nowrap shrink-0">
            Beranda
          </a>
          <a href="/antrean" className="hover:text-[#100c20] whitespace-nowrap shrink-0">
            Antrean
          </a>
          <a
            href="/keterima"
            aria-current="page"
            className="text-[#100c20] font-semibold whitespace-nowrap shrink-0"
          >
            Keterima
          </a>
        </nav>

        {/* Toolbar: Search, Division Filter Segmented Control, Print */}
        <section
          aria-label="Filter daftar peserta diterima"
          className="mb-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 print:hidden"
        >
          <div className="relative w-full lg:w-80 shrink-0">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama, NIM, atau divisi…"
              aria-label="Cari peserta diterima"
              className="w-full h-10 pl-10 pr-9 rounded-lg border border-slate-200 bg-white text-sm text-[#141123] placeholder:text-slate-400 focus:border-[#100c20] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#a9a5f3]/60"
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

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Filter divisi"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#e8e8e8] overflow-x-auto max-w-full"
            >
              <button
                type="button"
                onClick={() => setDivisionFilter('ALL')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  divisionFilter === 'ALL'
                    ? 'bg-[#100c20] text-white'
                    : 'text-[#141123] hover:bg-white/60'
                }`}
              >
                Semua ({board.entries.length})
              </button>
              {DIVISIONS.map((div) => (
                <button
                  key={div}
                  type="button"
                  onClick={() => setDivisionFilter(div)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    divisionFilter === div
                      ? 'bg-[#100c20] text-white'
                      : 'text-[#141123] hover:bg-white/60'
                  }`}
                >
                  {div} ({totalByDivision[div]})
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={!loaded || visibleTotal === 0}
              className="h-10 px-4 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#141123] hover:bg-slate-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Cetak Tabel</span>
            </button>
          </div>
        </section>

        {/* Error State */}
        {error && (
          <div
            role="alert"
            className="mb-5 p-4 rounded-xl border border-rose-200 bg-rose-50 text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3 print:hidden"
          >
            <span>Gagal memuat daftar peserta diterima: {error}</span>
            <button
              type="button"
              onClick={handleRetry}
              className="px-3.5 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-medium hover:bg-rose-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Coba Lagi</span>
            </button>
          </div>
        )}

        {/* Main Per-Division Column Table */}
        <section
          aria-label="Tabel peserta diterima per divisi"
          className="bg-white border border-slate-200 rounded-2xl overflow-hidden print:rounded-none print:border-slate-300"
        >
          {!loaded ? (
            <div className="overflow-x-auto" aria-busy="true" aria-label="Memuat tabel peserta diterima">
              <table className="w-full min-w-[920px] border-collapse table-fixed">
                <thead>
                  <tr className="bg-[#f4f4f6] border-b border-slate-200">
                    <th className="w-12 px-3 py-3.5 text-center text-xs font-semibold text-slate-500 border-r border-slate-200">
                      No
                    </th>
                    {DIVISIONS.map((div, idx) => (
                      <th
                        key={div}
                        className={`px-4 py-3.5 text-left align-top ${
                          idx < DIVISIONS.length - 1 ? 'border-r border-slate-200' : ''
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-[#100c20]">{div}</span>
                          <span className="h-3.5 w-6 bg-slate-200 rounded animate-pulse inline-block" />
                        </div>
                        <span className="block mt-1 text-xs font-normal text-slate-500">
                          {DIVISION_META[div].subtitle}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 6 }).map((_, rowIdx) => (
                    <tr key={rowIdx} className="border-b border-slate-100 last:border-b-0">
                      <td className="px-3 py-3 text-center font-mono text-xs text-slate-400 tabular-nums border-r border-slate-100">
                        {rowIdx + 1}
                      </td>
                      {DIVISIONS.map((div, colIdx) => (
                        <td
                          key={div}
                          className={`px-4 py-3 align-top ${
                            colIdx < DIVISIONS.length - 1 ? 'border-r border-slate-100' : ''
                          }`}
                        >
                          <div className="h-4 w-3/4 bg-slate-100 rounded animate-pulse" />
                          <div className="h-3 w-1/2 bg-slate-100 rounded animate-pulse mt-1.5" />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : board.entries.length === 0 ? (
            <div className="px-6 py-16 text-center max-w-md mx-auto">
              <h2 className="text-base font-semibold text-[#100c20]">
                Belum Ada Daftar Peserta Diterima
              </h2>
              <p className="text-sm text-[#5d5b66] mt-2 leading-relaxed">
                Panitia belum memublikasikan daftar peserta yang dinyatakan lolos seleksi. Silakan
                kembali beberapa saat lagi atau cek hasil menggunakan kode unik.
              </p>
              <a
                href="/"
                className="mt-5 inline-flex items-center px-4 py-2 rounded-lg bg-[#100c20] text-white text-xs font-semibold hover:bg-[#231b42] transition-colors"
              >
                Kembali ke Beranda
              </a>
            </div>
          ) : visibleTotal === 0 ? (
            <div className="px-6 py-14 text-center max-w-md mx-auto">
              <h2 className="text-base font-semibold text-[#100c20]">
                Tidak Ada Hasil yang Cocok
              </h2>
              <p className="text-sm text-[#5d5b66] mt-1.5">
                Tidak ditemukan peserta diterima untuk kata kunci &ldquo;{searchQuery.trim()}&rdquo;
                {divisionFilter !== 'ALL' ? ` di divisi ${divisionFilter}` : ''}.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setDivisionFilter('ALL');
                }}
                className="mt-4 px-4 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-[#100c20] hover:bg-slate-50 cursor-pointer"
              >
                Reset Filter
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table
                className={`w-full border-collapse table-fixed ${
                  visibleDivisions.length === 5 ? 'min-w-[980px]' : 'min-w-[320px]'
                }`}
              >
                <thead>
                  <tr className="bg-[#f4f4f6] border-b border-slate-200">
                    <th
                      scope="col"
                      className="w-12 px-3 py-3.5 text-center text-xs font-semibold text-slate-500 border-r border-slate-200 sticky left-0 bg-[#f4f4f6] z-10 print:static"
                    >
                      No
                    </th>
                    {visibleDivisions.map((div, idx) => (
                      <th
                        key={div}
                        scope="col"
                        className={`px-4 py-3.5 text-left align-top ${
                          idx < visibleDivisions.length - 1 ? 'border-r border-slate-200' : ''
                        }`}
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-sm font-semibold text-[#100c20]">{div}</span>
                          <span className="font-mono text-xs font-medium text-[#5d5b66] tabular-nums">
                            {groupedByDivision[div].length}
                          </span>
                        </div>
                        <span className="block mt-0.5 text-xs font-normal text-[#5d5b66] truncate">
                          {DIVISION_META[div].subtitle}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: maxRows }).map((_, rowIndex) => (
                    <tr
                      key={rowIndex}
                      className="border-b border-slate-100 last:border-b-0 hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="px-3 py-2.5 text-center font-mono text-xs text-slate-400 tabular-nums border-r border-slate-100 sticky left-0 bg-white z-10 print:static">
                        {rowIndex + 1}
                      </td>
                      {visibleDivisions.map((div, colIdx) => {
                        const entry = groupedByDivision[div][rowIndex];
                        return (
                          <td
                            key={div}
                            className={`px-4 py-2.5 align-top ${
                              colIdx < visibleDivisions.length - 1 ? 'border-r border-slate-100' : ''
                            }`}
                          >
                            {entry ? (
                              <div className="min-w-0">
                                <p className="text-sm font-medium text-[#141123] leading-snug break-words">
                                  {entry.nama}
                                </p>
                                {entry.nim ? (
                                  <p className="text-xs font-mono text-[#5d5b66] tabular-nums mt-0.5">
                                    {entry.nim}
                                  </p>
                                ) : null}
                              </div>
                            ) : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {loaded && board.entries.length > 0 && visibleTotal > 0 && (
          <p className="mt-3 text-xs text-[#5d5b66] tabular-nums">
            Menampilkan {visibleTotal} dari {board.entries.length} peserta diterima · Diurutkan
            berdasarkan abjad di setiap kolom divisi
          </p>
        )}
      </main>

      <footer className="border-t border-slate-200 bg-[#fcfcfc] print:hidden">
        <div className="max-w-[1440px] mx-auto px-5 sm:px-8 py-5 flex flex-wrap items-center justify-between gap-4 text-xs text-[#5d5b66]">
          <span>HMPS TI UIN Salatiga — Open Recruitment 2027</span>
          <div className="flex items-center gap-5">
            <a href="/" className="hover:text-[#100c20] transition-colors">
              Beranda
            </a>
            <a href="/antrean" className="hover:text-[#100c20] transition-colors">
              Antrean
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
