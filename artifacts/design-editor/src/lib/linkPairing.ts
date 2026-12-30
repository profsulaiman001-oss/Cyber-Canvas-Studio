export interface Pairing { ip: string; port: number; token: string }

const PRIVATE = /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)[\d.]+$/;

export const pairingUri = (ip: string, port: number, token: string) =>
  `spiexel-link://pair?ip=${ip}&port=${port}&token=${token}`;

/** Accepts the pairing QR, the server's http URL, or "ip[:port] code". */
export function parsePairing(input: string): Pairing | null {
  const text = input.trim();
  let ip = '', port = '', token = '';
  const url = /^(spiexel-link:\/\/pair|http:\/\/([\d.]+):(\d+)\/?)\?(.*)$/i.exec(text);
  if (url) {
    const query = new URLSearchParams(url[4]);
    ip = url[2] ?? query.get('ip') ?? '';
    port = url[3] ?? query.get('port') ?? '';
    token = query.get('token') ?? '';
  } else {
    const typed = /^([\d.]+)(?::(\d+))?\s+([A-Za-z0-9]{6})$/.exec(text);
    if (typed) [, ip, port = '47822', token] = typed;
  }
  const n = Number(port);
  return PRIVATE.test(ip) && n > 0 && n < 65536 && /^[A-Za-z0-9]{6}$/.test(token) ? { ip, port: n, token: token.toUpperCase() } : null;
}
