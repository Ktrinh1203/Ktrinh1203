#!/usr/bin/env node
/**
 * Isolated Node-RED v5.0.12 runtime launcher, health probe, and cleanup helper.
 * Installs ONLY node-red@5.0.12 (zero contrib nodes) into an external temp/caller dir
 * outside the repository, copies settings.js & flows.json into an isolated userDir,
 * and fails closed if NODERED_INGEST_SECRET or NODERED_CREDENTIAL_SECRET is unset.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

const NODE_RED_VERSION = '5.0.12';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NODE_RED_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(NODE_RED_DIR, '..');

function parseArgs(argv) {
  const opts = {
    mode: 'start',
    installDir: (process.env.NODERED_ISOLATED_DIR || '').trim() || path.join(os.tmpdir(), `nl-nodered-${NODE_RED_VERSION}`),
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--mode' && i + 1 < argv.length) {
      opts.mode = String(argv[++i]).trim();
    } else if (arg.startsWith('--mode=')) {
      opts.mode = arg.slice('--mode='.length).trim();
    } else if (arg === '--dir' && i + 1 < argv.length) {
      opts.installDir = path.resolve(String(argv[++i]).trim());
    } else if (arg.startsWith('--dir=')) {
      opts.installDir = path.resolve(arg.slice('--dir='.length).trim());
    } else if (arg === '-h' || arg === '--help') {
      opts.help = true;
    }
  }
  return opts;
}

function assertOutsideRepo(targetDir) {
  const resolved = path.resolve(targetDir);
  const rel = path.relative(REPO_ROOT, resolved);
  if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
    throw new Error(`Isolated Node-RED directory must be outside repository root (${REPO_ROOT}): ${resolved}`);
  }
  return resolved;
}

function requireEnvSecret(name) {
  const val = (process.env[name] || '').trim();
  if (!val) {
    throw new Error(`Missing required environment variable ${name} (fail closed; no default secret).`);
  }
  return val;
}

function getRuntimeConfig() {
  const host = (process.env.NODERED_HOST || '').trim() || '127.0.0.1';
  const rawPort = Number.parseInt(process.env.NODERED_PORT || '1880', 10);
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 1880;
  const enableAdmin = (process.env.NODERED_ENABLE_ADMIN || '').trim() === 'true' ? 'true' : 'false';
  return { host, port, enableAdmin };
}

function ensureIsolatedInstall(installDir) {
  fs.mkdirSync(installDir, { recursive: true });
  const nodeRedEntry = path.join(installDir, 'node_modules', 'node-red', 'red.js');
  if (fs.existsSync(nodeRedEntry)) {
    return nodeRedEntry;
  }

  const pkgPath = path.join(installDir, 'package.json');
  if (!fs.existsSync(pkgPath)) {
    fs.writeFileSync(
      pkgPath,
      JSON.stringify(
        {
          name: 'neurolink-isolated-nodered',
          version: '1.0.0',
          private: true,
          dependencies: {
            'node-red': NODE_RED_VERSION,
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
  }

  console.log(`[isolated-nodered] Installing node-red@${NODE_RED_VERSION} into ${installDir} (zero contrib nodes)...`);
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const res = spawnSync(
    npmCmd,
    ['install', '--no-audit', '--no-fund', '--omit=dev', '--save-exact', `node-red@${NODE_RED_VERSION}`],
    {
      cwd: installDir,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    },
  );
  if (res.status !== 0 || !fs.existsSync(nodeRedEntry)) {
    throw new Error(`Failed to install node-red@${NODE_RED_VERSION} into ${installDir} (exit=${res.status ?? 'unknown'})`);
  }
  return nodeRedEntry;
}

function syncUserDir(installDir) {
  const userDir = path.join(installDir, 'userDir');
  fs.mkdirSync(userDir, { recursive: true });
  fs.copyFileSync(path.join(NODE_RED_DIR, 'settings.js'), path.join(userDir, 'settings.js'));
  fs.copyFileSync(path.join(NODE_RED_DIR, 'flows.json'), path.join(userDir, 'flows.json'));
  return userDir;
}

function runStart(installDir) {
  const ingestSecret = requireEnvSecret('NODERED_INGEST_SECRET');
  const credentialSecret = requireEnvSecret('NODERED_CREDENTIAL_SECRET');
  const cfg = getRuntimeConfig();
  const safeInstallDir = assertOutsideRepo(installDir);
  const nodeRedEntry = ensureIsolatedInstall(safeInstallDir);
  const userDir = syncUserDir(safeInstallDir);

  const env = {
    ...process.env,
    NODERED_HOST: cfg.host,
    NODERED_PORT: String(cfg.port),
    NODERED_ENABLE_ADMIN: cfg.enableAdmin,
    NODERED_INGEST_SECRET: ingestSecret,
    NODERED_CREDENTIAL_SECRET: credentialSecret,
  };

  console.log(`[isolated-nodered] Starting Node-RED ${NODE_RED_VERSION} on http://${cfg.host}:${cfg.port} (userDir=${userDir})`);
  const child = spawn(
    process.execPath,
    [nodeRedEntry, '-u', userDir, '-s', path.join(userDir, 'settings.js'), '--no-telemetry'],
    {
      cwd: safeInstallDir,
      env,
      stdio: 'inherit',
    },
  );

  let shuttingDown = false;
  function forwardSignal(sig) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[isolated-nodered] Received ${sig}; stopping child Node-RED process...`);
    if (!child.killed) {
      child.kill(sig);
    }
  }

  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('exit', (code, signal) => {
    if (signal) {
      process.exit(0);
    }
    process.exit(typeof code === 'number' ? code : 1);
  });
}

async function runHealth() {
  const ingestSecret = requireEnvSecret('NODERED_INGEST_SECRET');
  const cfg = getRuntimeConfig();
  const probeHost = cfg.host === '0.0.0.0' ? '127.0.0.1' : cfg.host;
  const url = `http://${probeHost}:${cfg.port}/gateway/status`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'x-nodered-secret': ingestSecret,
      },
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }

    if (!res.ok || !parsed || parsed.status !== 'online') {
      console.error(`[isolated-nodered] Health check failed: HTTP ${res.status} (${url})`);
      process.exit(1);
    }

    console.log(
      JSON.stringify({
        ok: true,
        status: parsed.status,
        runtime: parsed.runtime,
        uptimeSec: parsed.uptimeSec,
        wsPath: parsed.wsPath,
      }),
    );
    process.exit(0);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[isolated-nodered] Health probe error for ${url}: ${msg}`);
    process.exit(1);
  } finally {
    clearTimeout(timer);
  }
}

function runStopNote(installDir) {
  const safeInstallDir = assertOutsideRepo(installDir);
  console.log(
    [
      `[isolated-nodered] Stop & Cleanup Instructions:`,
      `  1. Send SIGINT (Ctrl+C) or SIGTERM to the running Node-RED process for graceful shutdown.`,
      `  2. Verify port is released and remove the external temp runtime directory when finished:`,
      `     - Windows PowerShell: Remove-Item -Recurse -Force "${safeInstallDir}"`,
      `     - POSIX shell:        rm -rf "${safeInstallDir}"`,
    ].join('\n'),
  );
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('Usage: node node_red/scripts/run-isolated-nodered.mjs --mode <start|health|stop-note> [--dir <external-temp-dir>]');
    process.exit(0);
  }

  if (opts.mode === 'start') {
    runStart(opts.installDir);
  } else if (opts.mode === 'health') {
    await runHealth();
  } else if (opts.mode === 'stop-note') {
    runStopNote(opts.installDir);
  } else {
    throw new Error(`Unsupported --mode "${opts.mode}". Expected start | health | stop-note.`);
  }
}

main().catch((err) => {
  console.error(`[isolated-nodered] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
