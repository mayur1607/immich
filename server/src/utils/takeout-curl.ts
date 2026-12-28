import { URL } from 'node:url';

/**
 * Parses a browser "Copy as cURL" paste into a minimal download request.
 *
 * Supported variants:
 *   - Chrome / Firefox, bash: curl 'URL' -H 'Header: value' -b 'cookie=val' --compressed
 *   - Chrome / Firefox, Windows cmd: curl "URL" -H "Header: value" -b "cookie=val"
 *   - $'...' ANSI-C quoting escapes
 *   - Line continuations with trailing backslash
 *
 * Only the URL, the Cookie header, and a minimal set of headers
 * (User-Agent, Accept, Referer) are retained. Everything else is dropped.
 */

const _reWhitespace = /\s+/;
const _reNewline = /\r\n|\r|\n/;

type ParsedCurlRequest = {
  url: string;
  headers: Record<string, string>;
  cookie: string | null;
};

type CurlToken = { type: 'flag' | 'value' | 'url'; value: string };

/** Tokenize a cURL command line respecting single, double, and $'...' quoting. */
function tokenize(input: string): CurlToken[] {
  const tokens: CurlToken[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i];

    // Skip whitespace
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    // Line continuation: backslash at end of line
    if (ch === '\\' && i + 1 < len && input[i + 1] === '\n') {
      i += 2;
      continue;
    }

    // $'...' ANSI-C quoting
    if (ch === '$' && i + 1 < len && input[i + 1] === "'") {
      const end = input.indexOf("'", i + 2);
      if (end === -1) {
        throw new Error('Unterminated $quote string');
      }
      tokens.push({ type: 'value', value: decodeAnsiC(input.slice(i + 2, end)) });
      i = end + 1;
      continue;
    }

    // Single-quoted string
    if (ch === "'") {
      const end = input.indexOf("'", i + 1);
      if (end === -1) {
        throw new Error('Unterminated single-quoted string');
      }
      tokens.push({ type: 'value', value: input.slice(i + 1, end) });
      i = end + 1;
      continue;
    }

    // Double-quoted string
    if (ch === '"') {
      const end = findDoubleQuoteEnd(input, i + 1);
      if (end === -1) {
        throw new Error('Unterminated double-quoted string');
      }
      tokens.push({ type: 'value', value: decodeDoubleQuoted(input.slice(i + 1, end)) });
      i = end + 1;
      continue;
    }

    // Bare token
    const start = i;
    while (i < len && input[i] !== ' ' && input[i] !== '\t' && input[i] !== '\r' && input[i] !== '\n') {
      i++;
    }
    const raw = input.slice(start, i);
    if (raw.startsWith('-')) {
      tokens.push({ type: 'flag', value: raw });
    } else {
      tokens.push({ type: 'url', value: raw });
    }
  }

  return tokens;
}

function findDoubleQuoteEnd(input: string, start: number): number {
  let i = start;
  while (i < input.length) {
    const ch = input[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') {
      return i;
    }
    i++;
  }
  return -1;
}

function decodeAnsiC(s: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      const next = s[i + 1];
      switch (next) {
        case 'n':
          out.push('\n');
          i += 2;
          continue;
        case 't':
          out.push('\t');
          i += 2;
          continue;
        case 'r':
          out.push('\r');
          i += 2;
          continue;
        case '\\':
          out.push('\\');
          i += 2;
          continue;
        case "'":
          out.push("'");
          i += 2;
          continue;
        default:
          out.push(ch, next);
          i += 2;
          continue;
      }
    }
    out.push(ch);
    i++;
  }
  return out.join('');
}

function decodeDoubleQuoted(s: string): string {
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < s.length) {
      const next = s[i + 1];
      switch (next) {
        case '"':
          out.push('"');
          i += 2;
          continue;
        case '\\':
          out.push('\\');
          i += 2;
          continue;
        case '$':
        case '`':
          // Inside double quotes, keep the escaped char literally
          out.push(next);
          i += 2;
          continue;
        case 'n':
          out.push('\n');
          i += 2;
          continue;
        case 't':
          out.push('\t');
          i += 2;
          continue;
        case 'r':
          out.push('\r');
          i += 2;
          continue;
        default:
          out.push(ch, next);
          i += 2;
          continue;
      }
    }
    out.push(ch);
    i++;
  }
  return out.join('');
}

/**
 * Parse cURL text into a minimal request. Throws on malformed input or
 * when no usable URL is present.
 */
export function parseCurl(text: string): ParsedCurlRequest {
  if (!text || text.trim().length === 0) {
    throw new Error('Empty cURL text');
  }

  // Strip the leading `curl` command word if present
  const cleaned = text.trim().replace(/^curl\s+/i, '');

  const tokens = tokenize(cleaned);

  const urlToken = tokens.find((t) => t.type === 'url');
  if (!urlToken) {
    throw new Error('No download URL found in cURL text');
  }

  let url = urlToken.value;
  // Strip surrounding quotes if tokenizer missed them
  if ((url.startsWith("'") && url.endsWith("'")) || (url.startsWith('"') && url.endsWith('"'))) {
    url = url.slice(1, -1);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new Error('Invalid download URL in cURL text');
  }

  if (parsedUrl.protocol !== 'https:') {
    throw new Error('Download URL must use HTTPS');
  }

  const headers: Record<string, string> = {};
  let cookie: string | null = null;

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (tok.type !== 'flag') continue;

    const flag = tok.value.toLowerCase();

    if (flag === '-h' || flag === '--header' || flag === '-h') {
      const next = tokens[i + 1];
      if (next && next.type === 'value') {
        const header = parseHeader(next.value);
        if (header) {
          headers[header.name] = header.value;
          if (header.name.toLowerCase() === 'cookie') {
            cookie = header.value;
          }
        }
        i++;
      }
      continue;
    }

    if (flag === '-b' || flag === '--cookie') {
      const next = tokens[i + 1];
      if (next && next.type === 'value') {
        cookie = next.value;
        headers['Cookie'] = next.value;
      }
      i++;
      continue;
    }

    // Drop everything else (--compressed, -X, -d, etc.)
  }

  // Keep only the minimal headers we actually forward
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (
      lower === 'user-agent' ||
      lower === 'accept' ||
      lower === 'referer' ||
      lower === 'cookie'
    ) {
      kept[name] = value;
    }
  }

  if (!cookie) {
    throw new Error('No Cookie header found in cURL text');
  }

  return { url: parsedUrl.toString(), headers: kept, cookie };
}

type Header = { name: string; value: string };

function parseHeader(raw: string): Header | null {
  const colon = raw.indexOf(':');
  if (colon === -1) {
    return null;
  }
  const name = raw.slice(0, colon).trim();
  const value = raw.slice(colon + 1).trim();
  if (!name) {
    return null;
  }
  return { name, value };
}

/**
 * Small set of Google Takeout download hosts observed in practice.
 * The exact list should be confirmed against a real export in M0/M7.
 */
export const GOOGLE_DOWNLOAD_HOST_ALLOWLIST = new Set([
  'download.google.com',
  'download.docs.google.com',
  'lh3.googleusercontent.com',
  'photos.google.com',
  'content.googleapis.com',
]);

/**
 * Validate that a URL host is on the allowlist.
 */
export function isAllowedHost(urlString: string): boolean {
  try {
    const url = new URL(urlString);
    return GOOGLE_DOWNLOAD_HOST_ALLOWLIST.has(url.hostname);
  } catch {
    return false;
  }
}

/**
 * Extract the part filename pattern from a Takeout download URL.
 * Takeout URLs typically contain a fragment like `takeout-20240101T000000Z-001.zip`
 * where the three-digit suffix is the part index.
 */
const _reTakeoutPart = /-(\d{3})(\.[^?#]*)?$/;

export function extractPartInfo(urlString: string): { partIndex: number; baseName: string } | null {
  try {
    const url = new URL(urlString);
    const pathname = url.pathname;
    const match = pathname.match(_reTakeoutPart);
    if (!match) {
      return null;
    }
    const partIndex = parseInt(match[1], 10);
    const baseName = pathname.slice(0, match.index);
    return { partIndex, baseName };
  } catch {
    return null;
  }
}

/**
 * Derive the URL for a later part by replacing the three-digit part suffix.
 */
export function derivePartUrl(baseUrl: string, partIndex: number): string | null {
  try {
    const url = new URL(baseUrl);
    const match = url.pathname.match(_reTakeoutPart);
    if (!match) {
      return null;
    }
    const suffix = match[2] ?? '.zip';
    const newPathname = url.pathname.slice(0, match.index) + `-${String(partIndex).padStart(3, '0')}` + suffix;
    url.pathname = newPathname;
    return url.toString();
  } catch {
    return null;
  }
}
