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

/**
 * Builds a PDF with one image page per entry (pages may differ in size).
 * Object layout: 1 catalog, 2 page tree, 3 info, then 3 objects per page
 * (page, content stream, image).
 */
export function buildMultiPagePdf(pages: PdfImagePageOptions[], title?: string): Uint8Array {
  if (pages.length === 0) throw new Error('A PDF needs at least one page');
  const limit = 14400; // PDF viewers cap pages at 14400pt (200in)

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

  push('%PDF-1.4\n');
  push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));

  const pageObjectId = (i: number) => 4 + i * 3;
  beginObject(1);
  push('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  beginObject(2);
  push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObjectId(i)} 0 R`).join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  beginObject(3);
  push(`<< /Producer (Spiexel) /Creator (Spiexel) /Title (${pdfEscape(title || 'Untitled')}) >>\nendobj\n`);

  pages.forEach((opts, i) => {
    const factor = Math.min(1, limit / Math.max(opts.pageWidthPt, opts.pageHeightPt));
    const pageW = Math.max(1, opts.pageWidthPt * factor);
    const pageH = Math.max(1, opts.pageHeightPt * factor);
    const pageId = pageObjectId(i);
    const contentId = pageId + 1;
    const imageId = pageId + 2;

    beginObject(pageId);
    push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pageW)} ${fmt(pageH)}] ` +
        `/Resources << /XObject << /Im0 ${imageId} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    const content = `q\n${fmt(pageW)} 0 0 ${fmt(pageH)} 0 0 cm\n/Im0 Do\nQ\n`;
    beginObject(contentId);
    push(`<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
    beginObject(imageId);
    push(
      `<< /Type /XObject /Subtype /Image /Width ${opts.imageWidth} /Height ${opts.imageHeight} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${opts.jpeg.length} >>\nstream\n`,
    );
    push(opts.jpeg);
    push('\nendstream\nendobj\n');
  });

  const xrefStart = length;
  const count = offsets.length;
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) {
    xref += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  push(xref);
  push(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let cursor = 0;
  for (const chunk of chunks) {
    out.set(chunk, cursor);
    cursor += chunk.length;
  }
  return out;
}

export function buildImagePdf(opts: PdfImagePageOptions): Uint8Array {
  return buildMultiPagePdf([opts], opts.title);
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
 * Flattens a rendered raster (any browser-decodable data URL) onto white and
 * returns one PDF page description. Page size keeps the design's 1x size
 * (96 CSS px = 72pt scale); the image carries the chosen export resolution.
 */
export async function rasterToPdfPage(
  rasterDataUrl: string,
  opts: { designWidth: number; designHeight: number; quality: number },
): Promise<PdfImagePageOptions> {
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
  const page: PdfImagePageOptions = {
    jpeg: dataUrlToBytes(jpegUrl),
    imageWidth: canvas.width,
    imageHeight: canvas.height,
    pageWidthPt: opts.designWidth * 0.75,
    pageHeightPt: opts.designHeight * 0.75,
  };
  // Release the bitmap early; a multi-page export can hold many of these.
  canvas.width = 1;
  canvas.height = 1;
  return page;
}

/** Wraps one rendered raster in a single-page PDF. Transparent pixels print white. */
export async function rasterToPdf(
  rasterDataUrl: string,
  opts: { designWidth: number; designHeight: number; quality: number; title?: string },
): Promise<Uint8Array> {
  const page = await rasterToPdfPage(rasterDataUrl, opts);
  return buildImagePdf({ ...page, title: opts.title });
}
