/**
 * Strict redaction & allowlist logging helper ensuring plaintext viewing keys, Zcash addresses,
 * salts, seeds, and EVM private keys are NEVER written to watcher/keeper logs (ZK-RT-07).
 */

const SENSITIVE_PATTERNS: readonly RegExp[] = [
  // Unified keys & addresses (mainnet, testnet, regtest)
  /\buivk(?:test|regtest)?1[0-9a-z]{16,}\b/gi,
  /\bufvk(?:test|regtest)?1[0-9a-z]{16,}\b/gi,
  /\bu(?:test|regtest)?1[0-9a-z]{16,}\b/gi,
  // Sapling & Sprout extended keys / viewing keys / addresses
  /\bsecret-extended-key-(?:main|test)1[0-9a-z]{16,}\b/gi,
  /\bzxviews1[0-9a-z]{16,}\b/gi,
  /\bzxviewtestsapling1[0-9a-z]{16,}\b/gi,
  /\bzs1[0-9a-z]{16,}\b/gi,
  /\bztestsapling1[0-9a-z]{16,}\b/gi,
  // Plain, JSON-quoted, camelCase, and snake_case key-value secrets (ZK-RT-07)
  /["']?\b(?:private_?key|release_?private_?key|salt(?:_?hex)?|uivk|ufvk|viewing_?key|spending_?key|mnemonic|seed|secret|memo)\b["']?\s*[:=]\s*["']?[^\s,"'}]+["']?/gi,
];

export function redactSensitiveText(input: string): string {
  let out = input;
  for (const pat of SENSITIVE_PATTERNS) {
    out = out.replace(pat, '[REDACTED]');
  }
  return out;
}

export interface LogEntry {
  level: 'info' | 'warn' | 'error';
  message: string;
  fields?: Record<string, string | number | boolean>;
}

export interface SafeLogger {
  info(message: string, fields?: Record<string, string | number | boolean>): void;
  warn(message: string, fields?: Record<string, string | number | boolean>): void;
  error(message: string, fields?: Record<string, string | number | boolean>): void;
}

/** Explicit allowlist of public operational metadata keys permitted in structured logs (ZK-RT-07). */
const ALLOWED_FIELD_KEYS = new Set([
  'orderid',
  'blockheight',
  'openheight',
  'validuntil',
  'mode',
  'status',
  'reason',
  'chainid',
  'txversion',
  'branchid',
  'error',
]);

const BLOCKED_FIELD_KEYS = new Set([
  'uivk',
  'ufvk',
  'ivk',
  'fvk',
  'viewingkey',
  'salt',
  'salthex',
  'privatekey',
  'releaseprivatekey',
  'spendingkey',
  'sk',
  'secret',
  'seed',
  'mnemonic',
  'memo',
  'receiverua',
  'receiver43',
  'address',
  'zcashaddress',
]);

function normalizeFieldKey(key: string): string {
  return key.toLowerCase().replace(/[_-]/g, '');
}

export function sanitizeFields(
  fields?: Record<string, string | number | boolean>,
): Record<string, string | number | boolean> | undefined {
  if (!fields) return undefined;
  const clean: Record<string, string | number | boolean> = {};
  for (const [k, v] of Object.entries(fields)) {
    const norm = normalizeFieldKey(k);
    if (BLOCKED_FIELD_KEYS.has(norm) || !ALLOWED_FIELD_KEYS.has(norm)) {
      clean[k] = '[REDACTED]';
    } else if (typeof v === 'string') {
      clean[k] = redactSensitiveText(v);
    } else {
      clean[k] = v;
    }
  }
  return clean;
}

export function createMemoryLogger(): { logger: SafeLogger; entries: LogEntry[] } {
  const entries: LogEntry[] = [];
  const push = (level: LogEntry['level'], message: string, fields?: Record<string, string | number | boolean>) => {
    const clean = sanitizeFields(fields);
    entries.push({
      level,
      message: redactSensitiveText(message),
      ...(clean ? { fields: clean } : {}),
    });
  };
  return {
    entries,
    logger: {
      info: (m, f) => push('info', m, f),
      warn: (m, f) => push('warn', m, f),
      error: (m, f) => push('error', m, f),
    },
  };
}
