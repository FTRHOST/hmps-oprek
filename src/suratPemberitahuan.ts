import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const TEMPLATE_PDF_URL =
  '/assets/aistudio/003_SPb_HMPS-TI-IV_UIN_SLTG_B_I_2027.docx__1__fb74e074.pdf';

const DIVISION_READABLE: Record<string, string> = {
  Humas: 'Humas (Public Image Department)',
  RnD: 'RnD (Research and Development)',
  Medinfo: 'Medinfo (Visual Communication)',
  PSDM: 'PSDM (Talent Development)',
  Ecotif: 'Ecotif (Creative Economy Department)',
};

let cachedTemplateBytes: ArrayBuffer | null = null;

function sanitizeWinAnsi(input: string): string {
  return String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function getTemplateBytes(): Promise<ArrayBuffer> {
  if (cachedTemplateBytes) {
    return cachedTemplateBytes.slice(0);
  }
  const res = await fetch(TEMPLATE_PDF_URL);
  if (!res.ok) {
    throw new Error(`Gagal memuat template surat (${res.status}).`);
  }
  cachedTemplateBytes = await res.arrayBuffer();
  return cachedTemplateBytes.slice(0);
}

export interface SuratCandidateInput {
  kodeUnik?: string;
  nim?: string;
  nama: string;
  divisi: string;
  status: string;
}

export async function downloadSuratPemberitahuan(
  candidate: SuratCandidateInput
): Promise<void> {
  const bytes = await getTemplateBytes();
  const pdfDoc = await PDFDocument.load(bytes);
  const page = pdfDoc.getPages()[0];

  const fontRegular = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const fontBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);

  const fontSize = 12;
  const ink = rgb(0, 0, 0);
  const white = rgb(1, 1, 1);

  const nama = sanitizeWinAnsi(candidate.nama) || '-';
  const nim = sanitizeWinAnsi(candidate.nim || '-') || '-';
  const divisi =
    sanitizeWinAnsi(DIVISION_READABLE[candidate.divisi] || candidate.divisi) || '-';

  let statusLabel = 'BELUM LOLOS';
  let statusTail = ' pada seleksi penerimaan calon anggota HMPS TI 2027.';

  if (candidate.status === 'DITERIMA') {
    statusLabel = 'LOLOS SELEKSI';
    statusTail = ' dan diterima sebagai bagian dari kepengurusan HMPS TI 2027.';
  } else if (candidate.status === 'CADANGAN') {
    statusLabel = 'CADANGAN';
    statusTail = ' dalam daftar cadangan calon anggota kepengurusan HMPS TI 2027.';
  }

  // Posisi baris placeholder pada template (koordinat dari atas halaman).
  // Area putih hanya menutup baris placeholder, bukan paragraf di sekitarnya.
  const pageHeight = page.getHeight();
  const TEMPLATE_ROWS = {
    nama: { top: 346.315556, bottom: 359.604618 },
    nim: { top: 360.114376, bottom: 373.403438 },
    divisi: { top: 373.913206, bottom: 387.202268 },
    dinyatakan: { top: 387.712036, bottom: 401.001098 },
  } as const;

  function coverTemplateRow(row: { top: number; bottom: number }) {
    const inset = 0.15;
    const yBottom = pageHeight - row.bottom + inset;
    const yTop = pageHeight - row.top - inset;
    page.drawRectangle({
      x: 54,
      y: yBottom,
      width: 490,
      height: yTop - yBottom,
      color: white,
    });
  }

  function baselineFor(row: { top: number }) {
    // Baseline teks template (Times New Roman 12pt, ascent 0.891em).
    return pageHeight - (row.top + fontSize * 0.891);
  }

  coverTemplateRow(TEMPLATE_ROWS.nama);
  coverTemplateRow(TEMPLATE_ROWS.nim);
  coverTemplateRow(TEMPLATE_ROWS.divisi);
  coverTemplateRow(TEMPLATE_ROWS.dinyatakan);

  const labelX = 92.88;
  const colonX = 124.38;
  const valueX = 130.714;

  // Draw Nama row
  let currentY = baselineFor(TEMPLATE_ROWS.nama);
  page.drawText('Nama', { x: labelX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(':', { x: colonX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(nama, { x: valueX, y: currentY, size: fontSize, font: fontRegular, color: ink });

  // Draw NIM row
  currentY = baselineFor(TEMPLATE_ROWS.nim);
  page.drawText('NIM', { x: labelX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(':', { x: colonX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(nim, { x: valueX, y: currentY, size: fontSize, font: fontRegular, color: ink });

  // Draw Divisi row
  currentY = baselineFor(TEMPLATE_ROWS.divisi);
  page.drawText('Divisi', { x: labelX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(':', { x: colonX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(divisi, { x: valueX, y: currentY, size: fontSize, font: fontRegular, color: ink });

  // Draw Dinyatakan status row
  currentY = baselineFor(TEMPLATE_ROWS.dinyatakan);
  const startX = 56.88;
  const prefix = 'Dinyatakan ';
  page.drawText(prefix, { x: startX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  const prefixWidth = fontRegular.widthOfTextAtSize(prefix, fontSize);

  page.drawText(statusLabel, { x: startX + prefixWidth, y: currentY, size: fontSize, font: fontBold, color: ink });
  const statusWidth = fontBold.widthOfTextAtSize(statusLabel, fontSize);

  page.drawText(statusTail, { x: startX + prefixWidth + statusWidth, y: currentY, size: fontSize, font: fontRegular, color: ink });

  const outBytes = await pdfDoc.save();
  const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
  const blobUrl = URL.createObjectURL(blob);

  const safeCode = sanitizeWinAnsi(candidate.kodeUnik || nim).replace(/[^a-zA-Z0-9_-]+/g, '-');
  const safeName = nama.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  const filename = `Surat_Pemberitahuan_${safeCode}_${safeName || 'Peserta'}.pdf`;

  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
}
