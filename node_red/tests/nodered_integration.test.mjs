import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';

import {
  parseEnvFile,
  upsertEnvVars,
  bootstrapNodeRedEnv,
  loadBootstrappedSecrets,
} from '../scripts/bootstrap-nodered-env.mjs';
import {
  verifyCanonicalFlows,
  syncUserDir,
  ensureIsolatedInstall,
} from '../scripts/run-isolated-nodered.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const NODE_RED_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(NODE_RED_DIR, '..');
const BOOTSTRAP_SCRIPT = path.join(NODE_RED_DIR, 'scripts', 'bootstrap-nodered-env.mjs');
const RUNNER_SCRIPT = path.join(NODE_RED_DIR, 'scripts', 'run-isolated-nodered.mjs');

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function isPortListening(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;
    const done = (val) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(val);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function waitForChildExit(child, timeoutMs = 8000) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve({ code: child.exitCode, signal: child.signalCode });
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting ${timeoutMs}ms for child pid=${child.pid} to exit`));
    }, timeoutMs);
    child.once('exit', (code, signal) => {
      clearTimeout(timer);
      resolve({ code, signal });
    });
  });
}

function terminateChildForce(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  if (process.platform === 'win32' && child.pid) {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', shell: false });
  } else {
    try {
      child.kill('SIGKILL');
    } catch {
      // Ignore already exited.
    }
  }
}

function runNodeAsync(args, options = {}) {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, args, {
      cwd: options.cwd || REPO_ROOT,
      env: options.env || process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });
    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (d) => {
      stdout += d.toString('utf8');
    });
    proc.stderr.on('data', (d) => {
      stderr += d.toString('utf8');
    });
    proc.once('error', reject);
    proc.once('exit', (status, signal) => {
      resolve({ status, signal, stdout, stderr });
    });
  });
}

test('1. First-time bootstrap creates both env files with 64-hex CSPRNG secrets, restrictive perms, and zero stdout leakage', (t) => {
  const cleanEnv = { ...process.env };
  delete cleanEnv.NODERED_INGEST_SECRET;
  delete cleanEnv.NODERED_CREDENTIAL_SECRET;

  const tmpRoot = makeTempDir('nl-bs-1-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const res = spawnSync(process.execPath, [BOOTSTRAP_SCRIPT, '--root', tmpRoot], {
    encoding: 'utf8',
    shell: false,
    env: cleanEnv,
  });

  assert.equal(res.status, 0, `bootstrap CLI failed: ${res.stderr}`);
  const serverEnvPath = path.join(tmpRoot, 'server', '.env');
  const nrEnvPath = path.join(tmpRoot, 'node_red', '.env.local');
  assert.ok(fs.existsSync(serverEnvPath), 'server/.env should be created');
  assert.ok(fs.existsSync(nrEnvPath), 'node_red/.env.local should be created');

  const serverParsed = parseEnvFile(fs.readFileSync(serverEnvPath, 'utf8'));
  const nrParsed = parseEnvFile(fs.readFileSync(nrEnvPath, 'utf8'));

  assert.match(serverParsed.vars.NODERED_INGEST_SECRET, /^[0-9a-f]{64}$/);
  assert.match(nrParsed.vars.NODERED_INGEST_SECRET, /^[0-9a-f]{64}$/);
  assert.match(nrParsed.vars.NODERED_CREDENTIAL_SECRET, /^[0-9a-f]{64}$/);

  const combinedOut = `${res.stdout}\n${res.stderr}`;
  assert.ok(!combinedOut.includes(serverParsed.vars.NODERED_INGEST_SECRET), 'ingest secret must never appear in stdout/stderr');
  assert.ok(!combinedOut.includes(nrParsed.vars.NODERED_CREDENTIAL_SECRET), 'credential secret must never appear in stdout/stderr');
  assert.match(res.stdout, /server\/\.env: created/);
  assert.match(res.stdout, /node_red\/\.env\.local: created/);

  if (process.platform === 'win32') {
    const aclRes = spawnSync('icacls', [nrEnvPath], { encoding: 'utf8', shell: false });
    assert.equal(aclRes.status, 0);
    assert.match(aclRes.stdout, /\(F\)/);
  } else {
    const mode = fs.statSync(nrEnvPath).mode & 0o777;
    assert.equal(mode, 0o600);
  }
});

test('2. Bootstrap is idempotent (2nd run preserves exact byte contents and --check passes)', (t) => {
  const tmpRoot = makeTempDir('nl-bs-2-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const first = bootstrapNodeRedEnv({ rootDir: tmpRoot, env: {} });
  assert.equal(first.serverEnvStatus, 'created');
  assert.equal(first.nodeRedEnvStatus, 'created');

  const serverBytesBefore = fs.readFileSync(first.serverEnvPath);
  const nrBytesBefore = fs.readFileSync(first.nodeRedEnvPath);

  const second = bootstrapNodeRedEnv({ rootDir: tmpRoot, env: {} });
  assert.equal(second.serverEnvStatus, 'preserved');
  assert.equal(second.nodeRedEnvStatus, 'preserved');
  assert.equal(second.ingestSecret, first.ingestSecret);
  assert.equal(second.credentialSecret, first.credentialSecret);

  assert.ok(Buffer.compare(serverBytesBefore, fs.readFileSync(first.serverEnvPath)) === 0, 'server/.env bytes must be unchanged');
  assert.ok(Buffer.compare(nrBytesBefore, fs.readFileSync(first.nodeRedEnvPath)) === 0, 'node_red/.env.local bytes must be unchanged');

  const checkRes = bootstrapNodeRedEnv({ rootDir: tmpRoot, checkOnly: true, env: {} });
  assert.equal(checkRes.ok, true);
});

test('3. Bootstrap preserves existing secrets, unrelated env vars, comments, and line endings', (t) => {
  const tmpRoot = makeTempDir('nl-bs-3-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const serverEnvPath = path.join(tmpRoot, 'server', '.env');
  const nrEnvPath = path.join(tmpRoot, 'node_red', '.env.local');
  fs.mkdirSync(path.dirname(serverEnvPath), { recursive: true });
  fs.mkdirSync(path.dirname(nrEnvPath), { recursive: true });

  const existingIngest = 'a'.repeat(64);
  const initialServerContent =
    `# Keep this comment intact\r\n` +
    `PORT=4000\r\n` +
    `DATABASE_URL="postgresql://postgres:password@127.0.0.1:5432/pbl4_web"\r\n` +
    `NODERED_INGEST_SECRET=${existingIngest}\r\n`;
  fs.writeFileSync(serverEnvPath, initialServerContent, 'utf8');

  const initialNrContent = `# Custom Node-RED settings\nNODERED_PORT=1999\n`;
  fs.writeFileSync(nrEnvPath, initialNrContent, 'utf8');

  const res = bootstrapNodeRedEnv({ rootDir: tmpRoot, env: {} });
  assert.equal(res.serverEnvStatus, 'preserved');
  assert.equal(res.nodeRedEnvStatus, 'updated');
  assert.equal(res.ingestSecret, existingIngest);

  const serverAfter = fs.readFileSync(serverEnvPath, 'utf8');
  assert.equal(serverAfter, initialServerContent);

  const nrAfter = fs.readFileSync(nrEnvPath, 'utf8');
  assert.ok(nrAfter.startsWith(initialNrContent));
  const nrParsed = parseEnvFile(nrAfter);
  assert.equal(nrParsed.vars.NODERED_PORT, '1999');
  assert.equal(nrParsed.vars.NODERED_INGEST_SECRET, existingIngest);
  assert.match(nrParsed.vars.NODERED_CREDENTIAL_SECRET, /^[0-9a-f]{64}$/);
});

test('4. Secret conflict and validation rules fail closed without leaking secrets', (t) => {
  const secretA = '1'.repeat(64);
  const secretB = '2'.repeat(64);

  // (a) Ingest mismatch across server/.env and node_red/.env.local
  {
    const tmpRoot = makeTempDir('nl-bs-4a-');
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    upsertEnvVars(path.join(tmpRoot, 'server', '.env'), { NODERED_INGEST_SECRET: secretA });
    upsertEnvVars(path.join(tmpRoot, 'node_red', '.env.local'), {
      NODERED_INGEST_SECRET: secretB,
      NODERED_CREDENTIAL_SECRET: '3'.repeat(64),
    });
    assert.throws(
      () => bootstrapNodeRedEnv({ rootDir: tmpRoot, env: {} }),
      (err) => {
        assert.match(err.message, /conflict/i);
        assert.ok(!err.message.includes(secretA) && !err.message.includes(secretB));
        return true;
      },
    );
  }

  // (b) Credential mismatch across process.env and node_red/.env.local
  {
    const tmpRoot = makeTempDir('nl-bs-4b-');
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    upsertEnvVars(path.join(tmpRoot, 'server', '.env'), { NODERED_INGEST_SECRET: secretA });
    upsertEnvVars(path.join(tmpRoot, 'node_red', '.env.local'), {
      NODERED_INGEST_SECRET: secretA,
      NODERED_CREDENTIAL_SECRET: secretB,
    });
    assert.throws(
      () =>
        bootstrapNodeRedEnv({
          rootDir: tmpRoot,
          env: { NODERED_CREDENTIAL_SECRET: '4'.repeat(64) },
        }),
      /NODERED_CREDENTIAL_SECRET conflict/i,
    );
  }

  // (c) NODERED_CREDENTIAL_SECRET present in server/.env -> reject
  {
    const tmpRoot = makeTempDir('nl-bs-4c-');
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    upsertEnvVars(path.join(tmpRoot, 'server', '.env'), {
      NODERED_INGEST_SECRET: secretA,
      NODERED_CREDENTIAL_SECRET: secretB,
    });
    assert.throws(
      () => bootstrapNodeRedEnv({ rootDir: tmpRoot, env: {} }),
      /must not be present in server\/\.env/i,
    );
  }

  // (d) NODERED_CREDENTIAL_SECRET === NODERED_INGEST_SECRET -> reject
  {
    const tmpRoot = makeTempDir('nl-bs-4d-');
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    upsertEnvVars(path.join(tmpRoot, 'server', '.env'), { NODERED_INGEST_SECRET: secretA });
    upsertEnvVars(path.join(tmpRoot, 'node_red', '.env.local'), {
      NODERED_INGEST_SECRET: secretA,
      NODERED_CREDENTIAL_SECRET: secretA,
    });
    assert.throws(
      () => bootstrapNodeRedEnv({ rootDir: tmpRoot, env: {} }),
      /must differ/i,
    );
  }

  // (e) Weak (< 16 chars) secret -> reject
  {
    const tmpRoot = makeTempDir('nl-bs-4e-');
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    upsertEnvVars(path.join(tmpRoot, 'server', '.env'), { NODERED_INGEST_SECRET: 'short-secret' });
    assert.throws(
      () => bootstrapNodeRedEnv({ rootDir: tmpRoot, env: {} }),
      /too short/i,
    );
  }

  // (f) --check on missing env -> exit non-zero and never creates files
  {
    const tmpRoot = makeTempDir('nl-bs-4f-');
    t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
    const cleanEnv = { ...process.env };
    delete cleanEnv.NODERED_INGEST_SECRET;
    delete cleanEnv.NODERED_CREDENTIAL_SECRET;
    const checkCli = spawnSync(process.execPath, [BOOTSTRAP_SCRIPT, '--check', '--root', tmpRoot], {
      encoding: 'utf8',
      shell: false,
      env: cleanEnv,
    });
    assert.notEqual(checkCli.status, 0);
    assert.ok(!fs.existsSync(path.join(tmpRoot, 'server', '.env')));
    assert.ok(!fs.existsSync(path.join(tmpRoot, 'node_red', '.env.local')));
  }
});

test('5. Shared NODERED_INGEST_SECRET and separate Node-RED-only NODERED_CREDENTIAL_SECRET', (t) => {
  const tmpRoot = makeTempDir('nl-bs-5-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const loaded = loadBootstrappedSecrets({ rootDir: tmpRoot, env: {} });
  const serverParsed = parseEnvFile(fs.readFileSync(loaded.serverEnvPath, 'utf8'));
  const nrParsed = parseEnvFile(fs.readFileSync(loaded.nodeRedEnvPath, 'utf8'));

  assert.equal(serverParsed.vars.NODERED_INGEST_SECRET, nrParsed.vars.NODERED_INGEST_SECRET);
  assert.equal(serverParsed.keys.has('NODERED_CREDENTIAL_SECRET'), false);
  assert.equal(nrParsed.keys.has('NODERED_CREDENTIAL_SECRET'), true);
  assert.notEqual(loaded.ingestSecret, loaded.credentialSecret);
});

test('6. Git secret exclusion ignores server/.env and node_red/.env.local', () => {
  const res = spawnSync('git', ['check-ignore', '-v', 'server/.env', 'node_red/.env.local'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    shell: false,
  });
  assert.equal(res.status, 0, `git check-ignore failed: ${res.stderr}`);
  assert.match(res.stdout, /server\/\.env/);
  assert.match(res.stdout, /node_red\/\.env\.local/);
});

test('7. Canonical flows.json has all 4 tabs and SHA-256 sync never mutates canonical files', (t) => {
  const tabs = verifyCanonicalFlows();
  for (const required of [
    'ESP32 Hardware Gateway',
    'Edge AI & Alert Router',
    'qEEG Epoch Forwarder',
    'ESP32 Test Simulator',
  ]) {
    assert.ok(tabs.includes(required), `Missing required tab: ${required}`);
  }

  const canonicalFlows = path.join(NODE_RED_DIR, 'flows.json');
  const canonicalSettings = path.join(NODE_RED_DIR, 'settings.js');
  const flowsHashBefore = sha256File(canonicalFlows);
  const settingsHashBefore = sha256File(canonicalSettings);

  const extDir = makeTempDir('nl-sync-7-');
  t.after(() => fs.rmSync(extDir, { recursive: true, force: true }));

  const firstSync = syncUserDir(extDir);
  assert.equal(firstSync.flowsCopied, true);
  assert.equal(firstSync.settingsCopied, true);
  assert.equal(sha256File(path.join(firstSync.userDir, 'flows.json')), flowsHashBefore);
  assert.equal(sha256File(path.join(firstSync.userDir, 'settings.js')), settingsHashBefore);

  const secondSync = syncUserDir(extDir);
  assert.equal(secondSync.flowsCopied, false);
  assert.equal(secondSync.settingsCopied, false);

  assert.equal(sha256File(canonicalFlows), flowsHashBefore);
  assert.equal(sha256File(canonicalSettings), settingsHashBefore);

  // Reject install dir inside repository root
  assert.throws(() => syncUserDir(path.join(REPO_ROOT, 'node_red', 'bad-dir')), /outside repository root/i);
});

test('8. Isolated runtime installs node-red@5.0.12 outside repo, reuses on 2nd run, and fails closed on version mismatch', (t) => {
  const install1 = spawnSync(process.execPath, [RUNNER_SCRIPT, '--mode', 'install'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    shell: false,
  });
  assert.equal(install1.status, 0, `--mode install failed: ${install1.stderr}\n${install1.stdout}`);
  const summary1 = JSON.parse(install1.stdout.trim().split(/\r?\n/).pop());
  assert.equal(summary1.ok, true);
  assert.equal(summary1.version, '5.0.12');

  const nrPkg = JSON.parse(fs.readFileSync(path.join(summary1.installDir, 'node_modules', 'node-red', 'package.json'), 'utf8'));
  assert.equal(nrPkg.version, '5.0.12');

  // 2nd run must reuse without npm install
  const install2 = spawnSync(process.execPath, [RUNNER_SCRIPT, '--mode', 'install'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    shell: false,
  });
  assert.equal(install2.status, 0, `--mode install (2nd run) failed: ${install2.stderr}`);
  const summary2 = JSON.parse(install2.stdout.trim().split(/\r?\n/).pop());
  assert.equal(summary2.reused, true);
  assert.equal(summary2.version, '5.0.12');

  // Mismatched version in external dir fails closed
  const badDir = makeTempDir('nl-badver-8-');
  t.after(() => fs.rmSync(badDir, { recursive: true, force: true }));
  const badPkgDir = path.join(badDir, 'node_modules', 'node-red');
  fs.mkdirSync(badPkgDir, { recursive: true });
  fs.writeFileSync(path.join(badPkgDir, 'package.json'), JSON.stringify({ name: 'node-red', version: '4.0.0' }), 'utf8');
  fs.writeFileSync(path.join(badPkgDir, 'red.js'), '// stub\n', 'utf8');
  assert.throws(() => ensureIsolatedInstall(badDir), /version mismatch/i);
});

test('9. Real Node-RED startup on ephemeral port, auth/admin checks, --mode health, mock Express connectivity, and graceful shutdown', async (t) => {
  const tmpRoot = makeTempDir('nl-rt-9-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

  const secrets = loadBootstrappedSecrets({ rootDir: tmpRoot, env: {} });
  const mockExpressPort = await getFreePort();
  const nrPort = await getFreePort();

  const capturedVerifyAuthHeaders = [];
  const mockServer = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      if (req.method === 'GET' && req.url === '/api/health/live') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true, status: 'live' }));
        return;
      }
      if (req.method === 'POST' && req.url === '/api/devices/gateway/verify-auth') {
        const hdr = req.headers['x-nodered-secret'];
        capturedVerifyAuthHeaders.push(hdr);
        if (hdr === secrets.ingestSecret) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: true, verified: true, deviceCode: 'NL-TEST-01' }));
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }));
        }
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  await new Promise((resolve) => mockServer.listen(mockExpressPort, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => mockServer.close(() => resolve())));

  const cleanEnv = { ...process.env };
  delete cleanEnv.NODERED_INGEST_SECRET;
  delete cleanEnv.NODERED_CREDENTIAL_SECRET;

  const child = spawn(
    process.execPath,
    [
      RUNNER_SCRIPT,
      '--mode',
      'start',
      '--host',
      '127.0.0.1',
      '--port',
      String(nrPort),
      '--root',
      tmpRoot,
    ],
    {
      cwd: REPO_ROOT,
      env: {
        ...cleanEnv,
        NEUROLINK_API_URL: `http://127.0.0.1:${mockExpressPort}`,
        NEUROLINK_QEEG_URL: `http://127.0.0.1:${mockExpressPort}`,
      },
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      shell: false,
    },
  );
  t.after(() => terminateChildForce(child));

  let stdoutLog = '';
  let stderrLog = '';
  child.stdout.on('data', (d) => {
    stdoutLog += d.toString('utf8');
  });
  child.stderr.on('data', (d) => {
    stderrLog += d.toString('utf8');
  });

  // Poll until ready line or /gateway/status 200
  const deadline = Date.now() + 25000;
  let gatewayReady = false;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      assert.fail(`Node-RED launcher exited unexpectedly (code=${child.exitCode}):\nSTDOUT:\n${stdoutLog}\nSTDERR:\n${stderrLog}`);
    }
    try {
      const r = await fetch(`http://127.0.0.1:${nrPort}/gateway/status`, {
        headers: { 'x-nodered-secret': secrets.ingestSecret },
      });
      if (r.status === 200) {
        const body = await r.json();
        if (body.status === 'online') {
          gatewayReady = true;
          assert.equal(body.wsPath, '/ws/hardware');
          assert.ok(typeof body.gatewayBootId === 'string' && body.gatewayBootId.length > 0);
          break;
        }
      }
    } catch {
      // Still starting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  assert.ok(gatewayReady, `Node-RED did not become ready on port ${nrPort}:\n${stdoutLog}\n${stderrLog}`);

  // Unauthenticated /gateway/status -> 401
  const unauthRes = await fetch(`http://127.0.0.1:${nrPort}/gateway/status`);
  assert.equal(unauthRes.status, 401);

  // Admin Editor disabled -> 404 on /red and /
  const adminRedRes = await fetch(`http://127.0.0.1:${nrPort}/red`);
  assert.equal(adminRedRes.status, 404);
  const adminRootRes = await fetch(`http://127.0.0.1:${nrPort}/`);
  assert.equal(adminRootRes.status, 404);

  // --mode health passes and confirms expressReachable: true (async spawn so in-process mockServer event loop is not blocked)
  const healthCli = await runNodeAsync(
    [
      RUNNER_SCRIPT,
      '--mode',
      'health',
      '--host',
      '127.0.0.1',
      '--port',
      String(nrPort),
      '--root',
      tmpRoot,
      '--require-express',
    ],
    {
      cwd: REPO_ROOT,
      env: {
        ...cleanEnv,
        NEUROLINK_API_URL: `http://127.0.0.1:${mockExpressPort}`,
        NEUROLINK_QEEG_URL: `http://127.0.0.1:${mockExpressPort}`,
      },
    },
  );
  assert.equal(healthCli.status, 0, `--mode health failed: ${healthCli.stderr}\n${healthCli.stdout}`);
  const healthJson = JSON.parse(healthCli.stdout.trim());
  assert.equal(healthJson.ok, true);
  assert.equal(healthJson.status, 'online');
  assert.equal(healthJson.wsPath, '/ws/hardware');
  assert.equal(healthJson.expressReachable, true);
  assert.equal(healthJson.adminDisabled, true);

  // Node-RED -> mock Express connectivity over /ws/hardware first-frame auth
  const authReply = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${nrPort}/ws/hardware`);
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error('Timed out waiting for Node-RED WS auth_result'));
    }, 6000);

    ws.addEventListener('open', () => {
      ws.send(JSON.stringify({ type: 'auth', deviceCode: 'NL-TEST-01', deviceKey: 'test-device-key' }));
    });
    ws.addEventListener('message', (evt) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(String(evt.data));
        ws.close();
        resolve(parsed);
      } catch (err) {
        ws.close();
        reject(err);
      }
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });

  assert.equal(authReply.type, 'auth_result');
  assert.equal(authReply.ok, true);
  assert.equal(authReply.deviceCode, 'NL-TEST-01');
  assert.ok(
    capturedVerifyAuthHeaders.includes(secrets.ingestSecret),
    'Node-RED must forward matching x-nodered-secret to Express verify-auth',
  );

  // Verify zero secret leakage in Node-RED stdout/stderr logs
  const fullLogs = `${stdoutLog}\n${stderrLog}`;
  assert.ok(!fullLogs.includes(secrets.ingestSecret), 'ingestSecret leaked in logs');
  assert.ok(!fullLogs.includes(secrets.credentialSecret), 'credentialSecret leaked in logs');

  // Graceful shutdown: IPC disconnect on Windows (since TerminateProcess skips SIGTERM handlers) / SIGTERM on POSIX
  if (process.platform === 'win32' && child.connected) {
    child.disconnect();
  } else {
    child.kill('SIGTERM');
  }
  const exitInfo = await waitForChildExit(child, 10000);
  assert.equal(exitInfo.code, 0, `Expected clean exit 0 on graceful shutdown, got code=${exitInfo.code} signal=${exitInfo.signal}`);

  // Wait briefly for OS socket release
  let stillListening = true;
  for (let i = 0; i < 15; i++) {
    stillListening = await isPortListening('127.0.0.1', nrPort, 200);
    if (!stillListening) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  assert.equal(stillListening, false, `Port ${nrPort} must be released after shutdown`);
});

test('10. Port conflict detection exits 2 without killing the unrelated TCP listener', async (t) => {
  const tmpRoot = makeTempDir('nl-port-10-');
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  loadBootstrappedSecrets({ rootDir: tmpRoot, env: {} });

  const busyServer = net.createServer((sock) => sock.end());
  await new Promise((resolve) => busyServer.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => busyServer.close(() => resolve())));
  const busyPort = busyServer.address().port;

  const cleanEnv = { ...process.env };
  delete cleanEnv.NODERED_INGEST_SECRET;
  delete cleanEnv.NODERED_CREDENTIAL_SECRET;

  const res = spawnSync(
    process.execPath,
    [
      RUNNER_SCRIPT,
      '--mode',
      'start',
      '--host',
      '127.0.0.1',
      '--port',
      String(busyPort),
      '--root',
      tmpRoot,
    ],
    {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      shell: false,
      env: cleanEnv,
    },
  );

  assert.equal(res.status, 2, `Expected exit 2 on port conflict, got ${res.status}: ${res.stderr}`);
  assert.match(res.stderr, /already in use/i);
  assert.equal(await isPortListening('127.0.0.1', busyPort), true, 'Unrelated TCP listener must stay alive');
});
