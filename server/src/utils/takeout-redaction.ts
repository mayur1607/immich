import { URL } from 'node:url';

/**
 * Central redaction for Google Takeout import logs, errors, and API responses.
 *
 * Removes:
 *   - Cookie header values
 *   - Authorization header values
 *   - Signed query parameters (rapt, user, etc. on Google Takeout URLs)
 *   - Any header containing "token", "key", "secret", "auth"
 */

const _sensitiveHeaderNames = new Set([
  'cookie',
  'authorization',
  'x-api-key',
  'x-immich-user-token',
  'x-immich-session-token',
  'set-cookie',
]);

const _signedQueryParams = new Set([
  'rapt',
  'user',
  'authuser',
  'oauth_token',
  'oauth_consumer_key',
  'signin',
  'continue',
]);

type RedactionOptions = {
  /** Replace secret values with this placeholder (default '[REDACTED]') */
  placeholder?: string;
};

const defaultPlaceholder = '[REDACTED]';

function isSensitiveHeader(name: string): boolean {
  const lower = name.toLowerCase();
  if (_sensitiveHeaderNames.has(lower)) {
    return true;
  }
  return lower.includes('token') || lower.includes('key') || lower.includes('secret') || lower.includes('auth');
}

function redactSignedParams(search: string): string {
  if (!search) {
    return search;
  }
  const url = new URL(`https://example.com${search.startsWith('?') ? search : '?' + search}`);
  for (const param of _signedQueryParams) {
    if (url.searchParams.has(param)) {
      url.searchParams.set(param, defaultPlaceholder);
    }
  }
  return url.search.toString();
}

/**
 * Redact a single header map. Returns a new object with sensitive values replaced.
 */
export function redactHeaders(headers: Record<string, string>, options: RedactionOptions = {}): Record<string, string> {
  const placeholder = options.placeholder ?? defaultPlaceholder;
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    if (isSensitiveHeader(name)) {
      out[name] = placeholder;
    } else {
      out[name] = value;
    }
  }
  return out;
}

/**
 * Redact a URL string: signed query parameters are replaced.
 */
export function redactUrl(urlString: string): string {
  try {
    const url = new URL(urlString);
    url.search = redactSignedParams(url.search);
    return url.toString();
  } catch {
    return defaultPlaceholder;
  }
}

/**
 * Redact an arbitrary string by replacing cookie-like and signed-URL patterns.
 * Used as a safety net for log lines and error messages.
 */
export function redactText(text: string): string {
  if (!text) {
    return text;
  }

  let out = text;

  // Redact Cookie: header values
  out = out.replace(/(Cookie|cookie)\s*:\s*[^;,\n\r]+/gi, '$1: [REDACTED]');
  out = out.replace(/(Cookie|cookie)=[^;,\n\r]+/gi, '$1=[REDACTED]');

  // Redact Authorization header values
  out = out.replace(/(Authorization|authorization)\s*:\s*\S+/gi, '$1: [REDACTED]');

  // Redact Bearer tokens
  out = out.replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]');

  // Redact signed Google Takeout query params (rapt, user, etc.)
  out = out.replace(/([?&])(rapt|user|authuser|oauth_token|oauth_consumer_key|signin|continue)=[^&]+/gi, '$1$2=[REDACTED]');

  return out;
}

/**
 * Sanitize an error message so it never contains secrets or signed URLs.
 */
export function sanitizeError(error: unknown): { message: string; code?: string } {
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  return {
    message: redactText(rawMessage),
    code: error instanceof Error ? (error as any).code : undefined,
  };
}

/**
 * Sanitize a log message.
 */
export function sanitizeLog(message: string): string {
  return redactText(message);
}
