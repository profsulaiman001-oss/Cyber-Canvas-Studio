/** Offline QR / CODE128 / EAN-13 generation as pure vector geometry (no network). */
import qrcode from 'qrcode-generator';

export type QrDataType = 'url' | 'whatsapp' | 'phone' | 'email';
export interface CodeSpec {
  kind: 'qr' | 'barcode';
  fg: string;
  bg: string;
  transparent: boolean;
  dataType: QrDataType;
  url: string;
  phone: string;
  message: string;
  email: string;
  margin: number;
  level: 'L' | 'M' | 'Q' | 'H';
  rounded: boolean;
  format: 'CODE128' | 'EAN13';
  value: string;
  showText: boolean;
  barHeight: number;
}
export const DEFAULT_SPEC: CodeSpec = {
  kind: 'qr', fg: '#000000', bg: '#ffffff', transparent: false,
  dataType: 'url', url: '', phone: '', message: '', email: '', margin: 4, level: 'M', rounded: false,
  format: 'CODE128', value: '', showText: true, barHeight: 90,
};
export interface CodeGeometry {
  width: number;
  height: number;
  path: string;
  text?: { value: string; x: number; y: number; size: number };
}

export function qrPayload(s: CodeSpec): string {
  const digits = s.phone.replace(/\D/g, '');
  if (s.dataType === 'whatsapp') {
    const n = digits.replace(/^00/, '');
    return n ? `https://wa.me/${n}${s.message ? `?text=${encodeURIComponent(s.message)}` : ''}` : '';
  }
  if (s.dataType === 'phone') return digits ? `tel:${s.phone.trim().startsWith('+') ? '+' : ''}${digits}` : '';
  if (s.dataType === 'email') return s.email.trim() ? `mailto:${s.email.trim()}` : '';
  return s.url.trim();
}

function qrGeometry(s: CodeSpec): CodeGeometry {
  const data = qrPayload(s);
  if (!data) throw new Error('Enter content to generate a QR code.');
  const qr = qrcode(0, s.level);
  // UTF-8 for this call only, so Arabic, emoji, etc. scan correctly.
  const previous = qrcode.stringToBytes;
  try {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    qr.addData(data);
  } finally {
    qrcode.stringToBytes = previous;
  }
  try {
    qr.make();
  } catch {
    throw new Error('Too much content. Shorten it or lower error correction.');
  }
  const count = qr.getModuleCount();
  const unit = 240 / (count + s.margin * 2);
  const n = (v: number) => +v.toFixed(3);
  let path = '';
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (!qr.isDark(r, c)) continue;
      const x = n((c + s.margin) * unit);
      const y = n((r + s.margin) * unit);
      const u = n(unit);
      if (s.rounded) {
        const k = n(unit * 0.35);
        const i = n(unit - 2 * k);
        path += `M${n(x + k)} ${y}h${i}q${k} 0 ${k} ${k}v${i}q0 ${k} ${-k} ${k}h${-i}q${-k} 0 ${-k} ${-k}v${-i}q0 ${-k} ${k} ${-k}z`;
      } else path += `M${x} ${y}h${u}v${u}h${-u}z`;
    }
  }
  return { width: 240, height: 240, path };
}

const C128 = ('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');

/** Returns a 1/0 module string. Code set C for even-length digit strings, otherwise B. */
function code128(value: string): string {
  if (!value) throw new Error('Enter a value.');
  if (!/^[\x20-\x7e]+$/.test(value)) throw new Error('CODE128 supports English letters, digits and symbols only.');
  if (value.length > 60) throw new Error('Keep it to 60 characters or fewer.');
  const useC = /^(\d\d){2,}$/.test(value);
  const codes = useC
    ? [105, ...value.match(/\d\d/g)!.map(Number)]
    : [104, ...Array.from(value, (ch) => ch.charCodeAt(0) - 32)];
  const check = codes.reduce((sum, code, i) => sum + code * (i || 1), 0) % 103;
  return [...codes, check, 106]
    .map((code) => Array.from(C128[code], (w, i) => (i % 2 ? '0' : '1').repeat(+w)).join(''))
    .join('');
}

const EAN_L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
const EAN_PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

/** 12 digits get the check digit appended; 13 digits must carry the right one. */
export function ean13Digits(value: string): string {
  if (!/^\d*$/.test(value)) throw new Error('EAN-13 accepts digits only.');
  if (value.length !== 12 && value.length !== 13) {
    throw new Error(`EAN-13 needs 12 or 13 digits (you have ${value.length}).`);
  }
  const sum = Array.from(value.slice(0, 12), Number).reduce((a, d, i) => a + d * (i % 2 ? 3 : 1), 0);
  const check = (10 - (sum % 10)) % 10;
  if (value.length === 13 && +value[12] !== check) throw new Error(`Check digit should be ${check}.`);
  return value.slice(0, 12) + check;
}

function ean13(digits: string): string {
  const invert = (p: string) => p.replace(/./g, (b) => (b === '1' ? '0' : '1'));
  const left = Array.from({ length: 6 }, (_, i) => {
    const code = EAN_L[+digits[i + 1]];
    return EAN_PARITY[+digits[0]][i] === 'L' ? code : [...invert(code)].reverse().join('');
  }).join('');
  const right = Array.from(digits.slice(7), (d) => invert(EAN_L[+d])).join('');
  return `101${left}01010${right}101`;
}

function barcodeGeometry(s: CodeSpec): CodeGeometry {
  const isEan = s.format === 'EAN13';
  const label = isEan ? ean13Digits(s.value) : s.value;
  const bits = isEan ? ean13(label) : code128(label);
  const unit = 2.4;
  const quiet = 11 * unit;
  const width = +(bits.length * unit + quiet * 2).toFixed(2);
  let path = '';
  for (const run of bits.matchAll(/1+/g)) {
    const x = +(quiet + run.index * unit).toFixed(2);
    const w = +(run[0].length * unit).toFixed(2);
    path += `M${x} 10h${w}v${s.barHeight}h${-w}z`;
  }
  const size = 18;
  return {
    width,
    height: s.barHeight + 20 + (s.showText ? size + 6 : 0),
    path,
    text: s.showText ? { value: label, x: width / 2, y: s.barHeight + 16, size } : undefined,
  };
}

export const buildCode = (s: CodeSpec): CodeGeometry => (s.kind === 'qr' ? qrGeometry(s) : barcodeGeometry(s));
