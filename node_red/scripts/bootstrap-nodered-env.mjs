#!/usr/bin/env node
/**
 * Cross-platform, fail-closed secret bootstrapper for NeuroLink Node-RED v5 integration.
 *
 * Manages:
 *  - NODERED_INGEST_SECRET     (shared between server/.env and node_red/.env.local)
 *  - NODERED_CREDENTIAL_SECRET (Node-RED-only in node_red/.env.local; NEVER in server/.env)
 *
 * Pure Node.js built-ins only. Never prints secret values to stdout or stderr.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..', '..');
const MIN_SECRET_LENGTH = 16;

function generateHexSecret(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

export function parseEnvFile(content) {
  const raw = typeof content === 'string' ? content : '';
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.length === 0 ? [] : raw.split(/\r?\n/);
  const vars = Object.create(null);
  const keys = new Set();

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const match = trimmed.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) {
      continue;
    }
    const key = match[1];
    let value = match[2].trim();

    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      // Strip inline comment only when preceded by whitespace on unquoted values.
      value = value.replace(/\s+#.*$/, '').trim();
    }

    keys.add(key);
    vars[key] = value;
  }

  return { vars, keys, eol, lineCount: lines.length };
}

function getWindowsPrincipalCandidates() {
  const candidates = [];
  const domain = (process.env.USERDOMAIN || '').trim();
  const user = (process.env.USERNAME || '').trim();
  if (domain && user) {
    candidates.push(`${domain}\\${user}`);
  }
  if (user) {
    candidates.push(user);
  }
  if (candidates.length === 0) {
    const whoami = spawnSync('whoami', [], { shell: false, encoding: 'utf8' });
    if (whoami.status === 0 && whoami.stdout && whoami.stdout.trim()) {
      candidates.push(whoami.stdout.trim());
    }
  }
  return [...new Set(candidates)];
}

function verifyFileReadable(filePath) {
  fs.accessSync(filePath, fs.constants.R_OK | fs.constants.W_OK);
  // Read back a small slice / full env file to prove DACL allows owner access.
  fs.readFileSync(filePath, 'utf8');
}

export function applyRestrictivePermissions(filePath) {
  const target = path.resolve(filePath);
  if (process.platform !== 'win32') {
    fs.chmodSync(target, 0o600);
    verifyFileReadable(target);
    return;
  }

  const principals = getWindowsPrincipalCandidates();
  if (principals.length === 0) {
    throw new Error(`Cannot determine Windows user principal to secure ${path.basename(target)}.`);
  }

  let lastErr = '';
  for (const principal of principals) {
    const grantRes = spawnSync(
      'icacls',
      [target, '/inheritance:r', '/grant:r', `${principal}:(F)`],
      { shell: false, encoding: 'utf8' },
    );
    if (grantRes.status === 0) {
      const checkRes = spawnSync('icacls', [target], { shell: false, encoding: 'utf8' });
      const hasGrant = checkRes.status === 0 && /\([A-Z,]*F[A-Z,]*\)/i.test(checkRes.stdout || '');
      try {
        verifyFileReadable(target);
        if (hasGrant) {
          return;
        }
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    } else {
      lastErr = (grantRes.stderr || grantRes.stdout || `icacls exit ${grantRes.status}`).trim();
    }

    // Never leave an empty D:PAI DACL behind if /inheritance:r failed mid-way.
    spawnSync('icacls', [target, '/reset'], { shell: false, encoding: 'utf8' });
  }

  throw new Error(`Failed to apply restrictive Windows ACL on ${path.basename(target)}: ${lastErr}`);
}

function writeFileAtomically(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.tmp-${process.pid}-${crypto.randomUUID()}`);

  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    applyRestrictivePermissions(tmpPath);
    fs.renameSync(tmpPath, filePath);
    applyRestrictivePermissions(filePath);
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // Best-effort temp cleanup.
    }
    throw err;
  }
}

export function upsertEnvVars(filePath, updates, options = {}) {
  const resolved = path.resolve(filePath);
  const entries = Object.entries(updates || {});
  const exists = fs.existsSync(resolved);

  if (!exists) {
    const eol = options.eol || '\n';
    const outLines = [];
    if (options.headerComment) {
      for (const commentLine of String(options.headerComment).split(/\r?\n/)) {
        outLines.push(commentLine.startsWith('#') || commentLine === '' ? commentLine : `# ${commentLine}`);
      }
    }
    for (const [k, v] of entries) {
      outLines.push(`${k}=${v}`);
    }
    const content = outLines.join(eol) + eol;
    writeFileAtomically(resolved, content);
    return { status: 'created', addedKeys: entries.map(([k]) => k), filePath: resolved };
  }

  const rawContent = fs.readFileSync(resolved, 'utf8');
  const parsed = parseEnvFile(rawContent);
  const missingEntries = entries.filter(([k]) => !parsed.keys.has(k));

  if (missingEntries.length === 0) {
    if (options.ensurePermissions !== false) {
      applyRestrictivePermissions(resolved);
    }
    return { status: 'preserved', addedKeys: [], filePath: resolved };
  }

  const eol = rawContent.includes('\r\n') ? '\r\n' : '\n';
  let prefix = rawContent;
  if (prefix.length > 0 && !prefix.endsWith('\n') && !prefix.endsWith('\r\n')) {
    prefix += eol;
  }
  const appended = missingEntries.map(([k, v]) => `${k}=${v}`).join(eol) + eol;
  writeFileAtomically(resolved, prefix + appended);

  return { status: 'updated', addedKeys: missingEntries.map(([k]) => k), filePath: resolved };
}

function validatePresentSecret(varName, sourceLabel, isPresent, rawValue) {
  if (!isPresent) {
    return null;
  }
  const val = typeof rawValue === 'string' ? rawValue.trim() : '';
  if (!val) {
    throw new Error(`${varName} is empty in ${sourceLabel} (fail closed).`);
  }
  if (val.length < MIN_SECRET_LENGTH) {
    throw new Error(`${varName} in ${sourceLabel} is too short (< ${MIN_SECRET_LENGTH} chars; fail closed).`);
  }
  return val;
}

function resolveAndCheckConsistency(varName, sources) {
  const validated = [];
  for (const src of sources) {
    const val = validatePresentSecret(varName, src.label, src.present, src.value);
    if (val !== null) {
      validated.push({ label: src.label, value: val });
    }
  }
  if (validated.length === 0) {
    return null;
  }
  const canonical = validated[0].value;
  for (let i = 1; i < validated.length; i++) {
    if (validated[i].value !== canonical) {
      throw new Error(
        `${varName} conflict between ${validated[0].label} and ${validated[i].label} (values redacted; fail closed).`,
      );
    }
  }
  return canonical;
}

export function bootstrapNodeRedEnv(options = {}) {
  const rootDir = path.resolve(options.rootDir || DEFAULT_ROOT_DIR);
  const serverEnvPath = path.resolve(options.serverEnvPath || path.join(rootDir, 'server', '.env'));
  const nodeRedEnvPath = path.resolve(options.nodeRedEnvPath || path.join(rootDir, 'node_red', '.env.local'));
  const checkOnly = Boolean(options.checkOnly);
  const env = options.env || process.env;

  const serverExists = fs.existsSync(serverEnvPath);
  const nodeRedExists = fs.existsSync(nodeRedEnvPath);

  const serverParsed = parseEnvFile(serverExists ? fs.readFileSync(serverEnvPath, 'utf8') : '');
  const nodeRedParsed = parseEnvFile(nodeRedExists ? fs.readFileSync(nodeRedEnvPath, 'utf8') : '');

  // Strict rule: NODERED_CREDENTIAL_SECRET must NEVER be placed in server/.env.
  if (serverParsed.keys.has('NODERED_CREDENTIAL_SECRET')) {
    throw new Error(
      'NODERED_CREDENTIAL_SECRET must not be present in server/.env (must stay separate & Node-RED-only).',
    );
  }

  const hasEnvIngest = Object.prototype.hasOwnProperty.call(env, 'NODERED_INGEST_SECRET');
  const hasEnvCred = Object.prototype.hasOwnProperty.call(env, 'NODERED_CREDENTIAL_SECRET');

  let ingestSecret = resolveAndCheckConsistency('NODERED_INGEST_SECRET', [
    { label: 'process.env', present: hasEnvIngest, value: env.NODERED_INGEST_SECRET },
    { label: 'server/.env', present: serverParsed.keys.has('NODERED_INGEST_SECRET'), value: serverParsed.vars.NODERED_INGEST_SECRET },
    { label: 'node_red/.env.local', present: nodeRedParsed.keys.has('NODERED_INGEST_SECRET'), value: nodeRedParsed.vars.NODERED_INGEST_SECRET },
  ]);

  let credentialSecret = resolveAndCheckConsistency('NODERED_CREDENTIAL_SECRET', [
    { label: 'process.env', present: hasEnvCred, value: env.NODERED_CREDENTIAL_SECRET },
    { label: 'node_red/.env.local', present: nodeRedParsed.keys.has('NODERED_CREDENTIAL_SECRET'), value: nodeRedParsed.vars.NODERED_CREDENTIAL_SECRET },
  ]);

  if (ingestSecret && credentialSecret && ingestSecret === credentialSecret) {
    throw new Error('NODERED_CREDENTIAL_SECRET must differ from NODERED_INGEST_SECRET (fail closed).');
  }

  if (checkOnly) {
    if (!serverExists || !serverParsed.keys.has('NODERED_INGEST_SECRET')) {
      throw new Error('NODERED_INGEST_SECRET is missing from server/.env (--check failed).');
    }
    if (!nodeRedExists || !nodeRedParsed.keys.has('NODERED_INGEST_SECRET') || !nodeRedParsed.keys.has('NODERED_CREDENTIAL_SECRET')) {
      throw new Error('Required Node-RED secrets are missing from node_red/.env.local (--check failed).');
    }
    return {
      ok: true,
      checkOnly: true,
      serverEnvPath,
      nodeRedEnvPath,
      serverEnvStatus: 'ok',
      nodeRedEnvStatus: 'ok',
      ingestSecret,
      credentialSecret,
      noderedVars: { ...nodeRedParsed.vars },
    };
  }

  if (!ingestSecret) {
    ingestSecret = generateHexSecret(32);
  }
  if (!credentialSecret) {
    do {
      credentialSecret = generateHexSecret(32);
    } while (credentialSecret === ingestSecret);
  }
  if (ingestSecret === credentialSecret) {
    throw new Error('NODERED_CREDENTIAL_SECRET must differ from NODERED_INGEST_SECRET (fail closed).');
  }

  const serverResult = upsertEnvVars(serverEnvPath, {
    NODERED_INGEST_SECRET: ingestSecret,
  });

  const nodeRedUpdates = nodeRedExists
    ? {
        NODERED_INGEST_SECRET: ingestSecret,
        NODERED_CREDENTIAL_SECRET: credentialSecret,
      }
    : {
        NODERED_INGEST_SECRET: ingestSecret,
        NODERED_CREDENTIAL_SECRET: credentialSecret,
        NODERED_HOST: '127.0.0.1',
        NODERED_PORT: '1880',
        NEUROLINK_API_URL: 'http://127.0.0.1:4000',
        NEUROLINK_QEEG_URL: 'http://127.0.0.1:4000',
      };

  const nodeRedResult = upsertEnvVars(nodeRedEnvPath, nodeRedUpdates, {
    headerComment: nodeRedExists
      ? undefined
      : 'Auto-generated local Node-RED gateway configuration (do not commit)',
  });

  const refreshedNodeRedVars = parseEnvFile(fs.readFileSync(nodeRedEnvPath, 'utf8')).vars;

  return {
    ok: true,
    checkOnly: false,
    serverEnvPath,
    nodeRedEnvPath,
    serverEnvStatus: serverResult.status,
    nodeRedEnvStatus: nodeRedResult.status,
    ingestSecret,
    credentialSecret,
    noderedVars: { ...refreshedNodeRedVars },
  };
}

export function loadBootstrappedSecrets(options = {}) {
  const result = bootstrapNodeRedEnv({
    ...options,
    quiet: true,
  });
  return {
    ingestSecret: result.ingestSecret,
    credentialSecret: result.credentialSecret,
    noderedVars: result.noderedVars,
    serverEnvStatus: result.serverEnvStatus,
    nodeRedEnvStatus: result.nodeRedEnvStatus,
    serverEnvPath: result.serverEnvPath,
    nodeRedEnvPath: result.nodeRedEnvPath,
  };
}

function parseCliArgs(argv) {
  const opts = {
    checkOnly: false,
    quiet: false,
    help: false,
    rootDir: DEFAULT_ROOT_DIR,
    serverEnvPath: undefined,
    nodeRedEnvPath: undefined,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--check') {
      opts.checkOnly = true;
    } else if (arg === '--quiet' || arg === '-q') {
      opts.quiet = true;
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg === '--root' && i + 1 < argv.length) {
      opts.rootDir = path.resolve(argv[++i]);
    } else if (arg.startsWith('--root=')) {
      opts.rootDir = path.resolve(arg.slice('--root='.length));
    } else if (arg === '--server-env' && i + 1 < argv.length) {
      opts.serverEnvPath = path.resolve(argv[++i]);
    } else if (arg.startsWith('--server-env=')) {
      opts.serverEnvPath = path.resolve(arg.slice('--server-env='.length));
    } else if (arg === '--nodered-env' && i + 1 < argv.length) {
      opts.nodeRedEnvPath = path.resolve(argv[++i]);
    } else if (arg.startsWith('--nodered-env=')) {
      opts.nodeRedEnvPath = path.resolve(arg.slice('--nodered-env='.length));
    } else {
      throw new Error(`Unknown CLI argument: ${arg}`);
    }
  }
  return opts;
}

function runCli() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(
      'Usage: node node_red/scripts/bootstrap-nodered-env.mjs [--check] [--quiet] [--root <dir>] [--server-env <path>] [--nodered-env <path>]',
    );
    process.exit(0);
  }

  const res = bootstrapNodeRedEnv(opts);
  if (!opts.quiet) {
    console.log(
      `[nodered-bootstrap] server/.env: ${res.serverEnvStatus} | node_red/.env.local: ${res.nodeRedEnvStatus} | status: ok`,
    );
  }
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectExecution) {
  try {
    runCli();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[nodered-bootstrap] ERROR: ${msg}`);
    process.exit(1);
  }
}
