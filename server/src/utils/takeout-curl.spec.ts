import { describe, expect, it } from 'vitest';
import { parseCurl, isAllowedHost, extractPartInfo, derivePartUrl } from 'src/utils/takeout-curl.js';

describe(parseCurl.name, () => {
  it('parses a Chrome bash cURL with cookie and headers', () => {
    const input = `curl 'https://download.google.com/takeout-20240101T000000Z-001.zip' \\
  -H 'User-Agent: Mozilla/5.0' \\
  -H 'Accept: */*' \\
  -H 'Referer: https://takeout.google.com/' \\
  -b 'cookie=abc123; session=def456' \\
  --compressed`;

    const result = parseCurl(input);
    expect(result.url).toBe('https://download.google.com/takeout-20240101T000000Z-001.zip');
    expect(result.cookie).toBe('cookie=abc123; session=def456');
    expect(result.headers['User-Agent']).toBe('Mozilla/5.0');
    expect(result.headers['Accept']).toBe('*/*');
    expect(result.headers['Referer']).toBe('https://takeout.google.com/');
    expect(result.headers['Cookie']).toBe('cookie=abc123; session=def456');
  });

  it('parses a Firefox Windows cmd cURL', () => {
    const input = `curl "https://download.google.com/takeout-20240101T000000Z-002.zip" -H "User-Agent: Firefox/120" -b "sess=xyz" --compressed`;

    const result = parseCurl(input);
    expect(result.url).toBe('https://download.google.com/takeout-20240101T000000Z-002.zip');
    expect(result.cookie).toBe('sess=xyz');
  });

  it('parses $quote escapes', () => {
    const input = `curl $'https://download.google.com/takeout-20240101T000000Z-003.zip' -H $'Cookie: token=abc\\ndef'`;

    const result = parseCurl(input);
    expect(result.url).toBe('https://download.google.com/takeout-20240101T000000Z-003.zip');
    expect(result.cookie).toBe('token=abc\ndef');
  });

  it('rejects non-HTTPS URLs', () => {
    expect(() => parseCurl("curl 'http://evil.com/file.zip' -b 'cookie=x'")).toThrow();
  });

  it('rejects missing cookie', () => {
    expect(() => parseCurl("curl 'https://download.google.com/file.zip' -H 'User-Agent: x'")).toThrow();
  });

  it('rejects empty input', () => {
    expect(() => parseCurl('')).toThrow();
    expect(() => parseCurl('   ')).toThrow();
  });
});

describe(isAllowedHost.name, () => {
  it('allows known Google download hosts', () => {
    expect(isAllowedHost('https://download.google.com/takeout.zip')).toBe(true);
    expect(isAllowedHost('https://lh3.googleusercontent.com/x')).toBe(true);
  });

  it('rejects unknown hosts', () => {
    expect(isAllowedHost('https://evil.com/takeout.zip')).toBe(false);
    expect(isAllowedHost('https://download.google.com.evil.com/x')).toBe(false);
  });
});

describe(extractPartInfo.name, () => {
  it('extracts part index and base name', () => {
    const info = extractPartInfo('https://download.google.com/takeout-20240101T000000Z-005.zip');
    expect(info).toEqual({ partIndex: 5, baseName: '/takeout-20240101T000000Z' });
  });

  it('returns null for non-Takeout URLs', () => {
    expect(extractPartInfo('https://download.google.com/other.zip')).toBe(null);
  });
});

describe(derivePartUrl.name, () => {
  it('derives a later part URL', () => {
    const derived = derivePartUrl(
      'https://download.google.com/takeout-20240101T000000Z-001.zip',
      3,
    );
    expect(derived).toBe('https://download.google.com/takeout-20240101T000000Z-003.zip');
  });

  it('returns null for non-Takeout URLs', () => {
    expect(derivePartUrl('https://download.google.com/other.zip', 2)).toBe(null);
  });
});
