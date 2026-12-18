import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import express, { type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';

z.config({ jitless: true });

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'meridian-vault.db');

// Cryptographic signing key: env override with CSPRNG per-process fallback
const SESSION_SECRET: Buffer = (() => {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret).digest();
  }
  return crypto.randomBytes(32);
})();

const TOKEN_TTL_SECONDS = 12 * 60 * 60; // 12 hours
const USERNAME_REGEX = /^[a-z0-9_.-]{3,32}$/;
const VAULT_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const BASE64_REGEX = /^[A-Za-z0-9+/=]{16,}$/;

// Ensure SQLite data directory exists with owner-only permissions where supported
fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });

const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS accounts (
    username TEXT PRIMARY KEY,
    kdf_salt TEXT NOT NULL,
    server_salt TEXT NOT NULL,
    verifier_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vaults (
    username TEXT NOT NULL,
    id TEXT NOT NULL,
    version INTEGER NOT NULL,
    algorithm TEXT NOT NULL,
    iv_base64 TEXT NOT NULL,
    ciphertext_base64 TEXT NOT NULL,
    byte_length INTEGER NOT NULL,
    updated_at TEXT NOT NULL,
    PRIMARY KEY (username, id),
    FOREIGN KEY (username) REFERENCES accounts(username) ON DELETE CASCADE
  );
`);

const stmtGetAccount = db.prepare(
  'SELECT username, kdf_salt, server_salt, verifier_hash, created_at FROM accounts WHERE username = ?'
);
const stmtInsertAccount = db.prepare(
  'INSERT INTO accounts (username, kdf_salt, server_salt, verifier_hash, created_at) VALUES (?, ?, ?, ?, ?)'
);
const stmtListVaults = db.prepare(
  'SELECT id, version, algorithm, iv_base64, ciphertext_base64, byte_length, updated_at FROM vaults WHERE username = ? ORDER BY updated_at DESC LIMIT 25'
);
const stmtUpsertVault = db.prepare(`
  INSERT INTO vaults (username, id, version, algorithm, iv_base64, ciphertext_base64, byte_length, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(username, id) DO UPDATE SET
    version = excluded.version,
    algorithm = excluded.algorithm,
    iv_base64 = excluded.iv_base64,
    ciphertext_base64 = excluded.ciphertext_base64,
    byte_length = excluded.byte_length,
    updated_at = excluded.updated_at
`);
const stmtDeleteVault = db.prepare(
  'DELETE FROM vaults WHERE username = ? AND id = ?'
);

// In-memory token revocation list & login rate limiter (keyed by IP + username)
const revokedTokenIds = new Map<string, number>();
const rateLimitMap = new Map<string, { count: number; resetAtMs: number }>();

function cleanupInMemoryStores(): void {
  const nowSec = Math.floor(Date.now() / 1000);
  for (const [jti, exp] of revokedTokenIds.entries()) {
    if (exp <= nowSec) revokedTokenIds.delete(jti);
  }
  const nowMs = Date.now();
  for (const [k, entry] of rateLimitMap.entries()) {
    if (entry.resetAtMs <= nowMs) rateLimitMap.delete(k);
  }
}

function checkRateLimit(bucketKey: string, maxRequests = 12, windowMs = 5 * 60_000): boolean {
  cleanupInMemoryStores();
  const now = Date.now();
  const existing = rateLimitMap.get(bucketKey);
  if (!existing || existing.resetAtMs <= now) {
    rateLimitMap.set(bucketKey, { count: 1, resetAtMs: now + windowMs });
    return true;
  }
  if (existing.count >= maxRequests) {
    return false;
  }
  existing.count += 1;
  return true;
}

function deriveAntiEnumerationSalt(username: string): string {
  const hmac = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(`meridian:pseudo-salt:v1:${username}`)
    .digest();
  return hmac.subarray(0, 16).toString('base64');
}

function hashVerifierWithScrypt(authVerifier: string, serverSalt: string): string {
  return crypto.scryptSync(authVerifier, serverSalt, 64, { N: 16384, r: 8, p: 1 }).toString('base64');
}

function verifyVerifierScrypt(
  authVerifier: string,
  serverSalt: string,
  expectedHashBase64: string
): boolean {
  const computed = crypto.scryptSync(authVerifier, serverSalt, 64, { N: 16384, r: 8, p: 1 });
  const expected = Buffer.from(expectedHashBase64, 'base64');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

interface SessionClaims {
  sub: string;
  jti: string;
  iat: number;
  exp: number;
}

function signSessionToken(username: string): { token: string; expiresAt: string } {
  const nowSec = Math.floor(Date.now() / 1000);
  const claims: SessionClaims = {
    sub: username,
    jti: crypto.randomUUID(),
    iat: nowSec,
    exp: nowSec + TOKEN_TTL_SECONDS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
  };
}

function verifySessionToken(token: string): SessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (expectedSig.length !== actualSig.length) return null;
  if (!crypto.timingSafeEqual(expectedSig, actualSig)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as Partial<SessionClaims>;
    if (
      typeof parsed.sub !== 'string' ||
      !USERNAME_REGEX.test(parsed.sub) ||
      typeof parsed.jti !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (parsed.exp <= nowSec) return null;
    if (revokedTokenIds.has(parsed.jti)) return null;
    return parsed as SessionClaims;
  } catch {
    return null;
  }
}

interface AuthenticatedRequest extends Request {
  auth?: SessionClaims;
}

function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const claims = verifySessionToken(token);
  if (!claims) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.auth = claims;
  next();
}

const RegisterSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(USERNAME_REGEX, 'Username must be 3-32 characters (a-z, 0-9, ., _, -).'),
    kdfSalt: z
      .string()
      .min(20)
      .max(64)
      .regex(BASE64_REGEX, 'Invalid KDF salt encoding.'),
    authVerifier: z
      .string()
      .min(32)
      .max(128)
      .regex(BASE64_REGEX, 'Invalid verifier encoding.'),
  })
  .strict();

const LoginSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(USERNAME_REGEX, 'Invalid username format.'),
    authVerifier: z
      .string()
      .min(32)
      .max(128)
      .regex(BASE64_REGEX, 'Invalid verifier encoding.'),
  })
  .strict();

const VaultPutSchema = z
  .object({
    version: z.literal(1),
    algorithm: z.literal('AES-256-GCM'),
    ivBase64: z.string().min(12).max(64).regex(BASE64_REGEX),
    ciphertextBase64: z.string().min(20).max(4_000_000).regex(BASE64_REGEX),
    updatedAt: z.string().max(64).optional(),
  })
  .strict();

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers for API and HTML responses
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(express.json({ limit: '4mb' }));

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, encryptedDatabase: true });
  });

  // Challenge salt lookup with anti-enumeration pseudo-salt for unknown usernames
  app.get('/api/auth/challenge', (req, res) => {
    const rawUsername = typeof req.query.username === 'string' ? req.query.username : '';
    const username = rawUsername.trim().toLowerCase();
    if (!USERNAME_REGEX.test(username)) {
      res.status(400).json({
        error: 'Username must be 3-32 characters using letters, numbers, dots, underscores, or hyphens.',
      });
      return;
    }

    const row = stmtGetAccount.get(username) as { kdf_salt: string } | undefined;
    const kdfSalt = row ? row.kdf_salt : deriveAntiEnumerationSalt(username);
    res.json({
      username,
      kdfSalt,
      iterations: 310_000,
    });
  });

  // Create new zero-knowledge account
  app.post('/api/auth/register', (req, res) => {
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`reg:${ip}`, 15, 10 * 60_000)) {
      res.status(429).json({ error: 'Too many account creation attempts. Please wait a few minutes.' });
      return;
    }

    const parsed = RegisterSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }

    const { username, kdfSalt, authVerifier } = parsed.data;
    const existing = stmtGetAccount.get(username);
    if (existing) {
      res.status(409).json({ error: 'That username is already taken. Sign in or pick another username.' });
      return;
    }

    const serverSalt = crypto.randomBytes(16).toString('base64');
    const verifierHash = hashVerifierWithScrypt(authVerifier, serverSalt);
    const createdAt = new Date().toISOString();

    try {
      stmtInsertAccount.run(username, kdfSalt, serverSalt, verifierHash, createdAt);
    } catch {
      res.status(409).json({ error: 'That username is already taken.' });
      return;
    }

    const session = signSessionToken(username);
    res.status(201).json({
      username,
      token: session.token,
      expiresAt: session.expiresAt,
      createdAt,
    });
  });

  // Verify scrypt verifier & issue short-lived HMAC Bearer token
  app.post('/api/auth/login', (req, res) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid username or password format.' });
      return;
    }

    const { username, authVerifier } = parsed.data;
    const ip = req.ip || 'unknown';
    if (!checkRateLimit(`login:${ip}:${username}`, 10, 5 * 60_000)) {
      res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait 5 minutes.' });
      return;
    }

    const account = stmtGetAccount.get(username) as
      | {
          username: string;
          server_salt: string;
          verifier_hash: string;
          created_at: string;
        }
      | undefined;

    if (!account) {
      // Perform dummy scrypt work to normalize timing against user enumeration
      verifyVerifierScrypt(
        authVerifier,
        crypto.randomBytes(16).toString('base64'),
        Buffer.alloc(64).toString('base64')
      );
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    const valid = verifyVerifierScrypt(authVerifier, account.server_salt, account.verifier_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    const session = signSessionToken(account.username);
    res.json({
      username: account.username,
      token: session.token,
      expiresAt: session.expiresAt,
      createdAt: account.created_at,
    });
  });

  // Revoke active Bearer token
  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.auth) {
      revokedTokenIds.set(req.auth.jti, req.auth.exp);
    }
    res.json({ ok: true });
  });

  // List encrypted vaults for the authenticated account (only ciphertext leaves/enters DB)
  app.get('/api/vault', requireAuth, (req: AuthenticatedRequest, res) => {
    const username = req.auth!.sub;
    const rows = stmtListVaults.all(username) as Array<{
      id: string;
      version: number;
      algorithm: string;
      iv_base64: string;
      ciphertext_base64: string;
      byte_length: number;
      updated_at: string;
    }>;

    res.json({
      username,
      vaults: rows.map((r) => ({
        id: r.id,
        version: r.version,
        algorithm: r.algorithm,
        ivBase64: r.iv_base64,
        ciphertextBase64: r.ciphertext_base64,
        byteLength: r.byte_length,
        updatedAt: r.updated_at,
      })),
    });
  });

  // Store or update AES-256-GCM encrypted vault envelope for the authenticated account
  app.put('/api/vault/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const vaultId = req.params.id;
    if (!vaultId || !VAULT_ID_REGEX.test(vaultId)) {
      res.status(400).json({ error: 'Invalid vault snapshot ID.' });
      return;
    }

    const parsed = VaultPutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid encrypted vault envelope.' });
      return;
    }

    const { version, algorithm, ivBase64, ciphertextBase64 } = parsed.data;
    const updatedAt = new Date().toISOString();
    const byteLength = Buffer.byteLength(ciphertextBase64, 'utf8');
    const username = req.auth!.sub;

    stmtUpsertVault.run(
      username,
      vaultId,
      version,
      algorithm,
      ivBase64,
      ciphertextBase64,
      byteLength,
      updatedAt
    );

    res.json({
      id: vaultId,
      version,
      algorithm,
      byteLength,
      updatedAt,
    });
  });

  // Delete a specific encrypted snapshot belonging to the authenticated account
  app.delete('/api/vault/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const vaultId = req.params.id;
    if (!vaultId || !VAULT_ID_REGEX.test(vaultId)) {
      res.status(400).json({ error: 'Invalid vault snapshot ID.' });
      return;
    }
    const username = req.auth!.sub;
    const info = stmtDeleteVault.run(username, vaultId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Encrypted vault snapshot not found.' });
      return;
    }
    res.json({ ok: true, id: vaultId });
  });

  // Catch unhandled /api/* paths cleanly
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const msg = err instanceof Error ? err.message : 'Internal server error.';
    if (!res.headersSent) {
      res.status(500).json({ error: msg });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.use((_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Meridian E2EE server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
