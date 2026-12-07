/**
 * Minimal, dependency-free PDF writer used by the Export dialog.
 *
 * Produces a valid single-page PDF 1.4 document that embeds one JPEG (DCT)
 * image. Everything runs locally, so it works offline in the browser, the PWA,
 * Electron and the Capacitor APK. No external libraries or network calls.
 */

export interface PdfImagePageOptions {
  /** Raw JPEG file bytes. */
  jpeg: Uint8Array;
  /** Pixel dimensions of the JPEG. */
  imageWidth: number;
  imageHeight: number;
  /** Page size in PDF points (1pt = 1/72in). The image is stretched to fill it. */
  pageWidthPt: number;
  pageHeightPt: number;
  title?: string;
}

const encoder = new TextEncoder();

function pdfEscape(text: string): string {
  // Keep metadata strings ASCII-safe for a plain (non-UTF16) PDF string.
  return text
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function fmt(n: number): string {
  return Number(n.toFixed(3)).toString();
}

export function buildImagePdf(opts: PdfImagePageOptions): Uint8Array {
  const { jpeg, imageWidth, imageHeight } = opts;
  // PDF viewers cap pages at 14400pt (200in); scale down proportionally if needed.
  const limit = 14400;
  const factor = Math.min(1, limit / Math.max(opts.pageWidthPt, opts.pageHeightPt));
  const pageW = Math.max(1, opts.pageWidthPt * factor);
  const pageH = Math.max(1, opts.pageHeightPt * factor);

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (data: Uint8Array | string) => {
    const bytes = typeof data === 'string' ? encoder.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const beginObject = (id: number) => {
    offsets[id] = length;
    push(`${id} 0 obj\n`);
  };

  // Header (the binary comment tells transfer tools this is a binary file).
  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  beginObject(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  beginObject(2);
  push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  beginObject(3);
  push(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] ` +
      '/Resources << /XObject << /Im0 5 0 R >> /ProcSet [/PDF /ImageC] >> /Contents 4 0 R >>\nendobj\n',
  );

  const content = `q\n${fmt(pageW)} 0 0 ${fmt(pageH)} 0 0 cm\n/Im0 Do\nQ\n`;
  beginObject(4);
  push(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);

  beginObject(5);
  push(
    `<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
  );
  push(jpeg);
  push('\nendstream\nendobj\n');

  beginObject(6);
  push(`<< /Producer (Spiexel) /Creator (Spiexel) /Title (${pdfEscape(opts.title || 'Untitled')}) >>\nendobj\n`);

  const xrefStart = length;
  const count = offsets.length; // ids 1..6 → length 7 including the free entry at 0
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) {
    xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  push(xref);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const comma = dataUrl.indexOf(',');
  const binary = atob(dataUrl.slice(comma + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('The rendered design could not be decoded for PDF export'));
    img.src = src;
  });
}

/**
 * Wraps a rendered raster (any browser-decodable data URL) in a PDF. Transparent
 * pixels are flattened onto white because PDF pages are opaque here.
 * The page keeps the design's 1x size (96 CSS px = 72pt scale); the embedded
 * image carries the chosen export resolution.
 */
export async function rasterToPdf(
  rasterDataUrl: string,
  opts: { designWidth: number; designHeight: number; quality: number; title?: string },
): Promise<Uint8Array> {
  const img = await loadImage(rasterDataUrl);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);
  const jpegUrl = canvas.toDataURL('image/jpeg', Math.min(1, Math.max(0.5, opts.quality)));
  return buildImagePdf({
    jpeg: dataUrlToBytes(jpegUrl),
    imageWidth: canvas.width,
    imageHeight: canvas.height,
    pageWidthPt: opts.designWidth * 0.75,
    pageHeightPt: opts.designHeight * 0.75,
    title: opts.title,
  });
}
