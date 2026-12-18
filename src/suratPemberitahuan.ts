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

  // Cover entire block where original placeholder rows and following lines are located (y from 360 to 520)
  page.drawRectangle({
    x: 40,
    y: 360,
    width: 520,
    height: 160,
    color: white,
  });

  const startX = 56.88;
  const colX = 130.71;
  let currentY = 472;
  const lineHeight = 16.5;

  // Draw Nama row
  page.drawText('Nama', { x: startX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(':', { x: 118, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(nama, { x: colX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  currentY -= lineHeight;

  // Draw NIM row
  page.drawText('NIM', { x: startX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(':', { x: 118, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(nim, { x: colX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  currentY -= lineHeight;

  // Draw Divisi row
  page.drawText('Divisi', { x: startX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(':', { x: 118, y: currentY, size: fontSize, font: fontRegular, color: ink });
  page.drawText(divisi, { x: colX, y: currentY, size: fontSize, font: fontRegular, color: ink });
  currentY -= (lineHeight + 4);

  // Draw Dinyatakan status row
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
