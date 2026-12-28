import { describe, expect, it } from 'vitest';
import { redactHeaders, redactUrl, redactText, sanitizeError } from 'src/utils/takeout-redaction.js';

describe(redactHeaders.name, () => {
  it('redacts cookie and authorization headers', () => {
    const headers = {
      'User-Agent': 'Mozilla/5.0',
      'Cookie': 'session=abc123; token=secret',
      'Authorization': 'Bearer xyz789',
      'Accept': '*/*',
    };
    const out = redactHeaders(headers);
    expect(out['User-Agent']).toBe('Mozilla/5.0');
    expect(out['Accept']).toBe('*/*');
    expect(out['Cookie']).toBe('[REDACTED]');
    expect(out['Authorization']).toBe('[REDACTED]');
  });

  it('redacts headers containing token/key/secret/auth', () => {
    const headers = { 'X-Api-Key': 'sk-123', 'X-Custom-Token': 'abc', 'Normal': 'ok' };
    const out = redactHeaders(headers);
    expect(out['X-Api-Key']).toBe('[REDACTED]');
    expect(out['X-Custom-Token']).toBe('[REDACTED]');
    expect(out['Normal']).toBe('ok');
  });
});

describe(redactUrl.name, () => {
  it('redacts signed Google query params', () => {
    const out = redactUrl('https://download.google.com/takeout.zip?rapt=secret&user=123&foo=bar');
    expect(out).toContain('rapt=[REDACTED]');
    expect(out).toContain('user=[REDACTED]');
    expect(out).toContain('foo=bar');
  });

  it('returns placeholder for invalid URLs', () => {
    expect(redactUrl('not-a-url')).toBe('[REDACTED]');
  });
});

describe(redactText.name, () => {
  it('redacts cookies and bearer tokens in arbitrary text', () => {
    const out = redactText('Error: Cookie: session=abc123 failed with Bearer xyz789 token');
    expect(out).not.toContain('abc123');
    expect(out).not.toContain('xyz789');
    expect(out).toContain('[REDACTED]');
  });

  it('redacts rapt and user query params in text', () => {
    const out = redactText('Failed https://download.google.com/x?rapt=secret&user=123');
    expect(out).not.toContain('rapt=secret');
    expect(out).not.toContain('user=123');
  });
});

describe(sanitizeError.name, () => {
  it('sanitizes error messages', () => {
    const err = new Error('Connection failed Cookie: session=abc123');
    const out = sanitizeError(err);
    expect(out.message).not.toContain('abc123');
    expect(out.message).toContain('[REDACTED]');
  });
});
