import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const backendDir = fileURLToPath(new URL('..', import.meta.url));
let child;
let baseUrl;
let tempDir;
let adminToken;
let workerToken;
let employeeId;
const desktopBridgeToken = 'test-desktop-bridge-token-with-at-least-64-characters-123456789';

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  await new Promise(resolve => server.close(resolve));
  return port;
}
async function request(path, options) {
  const config = options || {};
  const headers = Object.assign({}, config.token ? { Authorization: 'Bearer ' + config.token } : {}, config.bridgeToken ? { 'X-ASISTIA-Desktop-Bridge': config.bridgeToken } : {});
  if (config.body) headers['Content-Type'] = 'application/json';
  const response = await fetch(baseUrl + path, {
    method: config.method || 'GET',
    headers,
    body: config.body ? JSON.stringify(config.body) : undefined
  });
  const type = response.headers.get('content-type') || '';
  const data = type.includes('application/json') ? await response.json() : await response.text();
  return { status: response.status, data };
}

before(async () => {
  tempDir = await mkdtemp(join(tmpdir(), 'asistia-mobile-test-'));
  const port = await freePort();
  baseUrl = 'http://127.0.0.1:' + port;
  child = spawn(process.execPath, ['src/server.js'], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_ENV: 'test',
      HOST: '127.0.0.1',
      PORT: String(port),
      DATABASE_PATH: join(tempDir, 'mobile-test.sqlite'),
      JWT_SECRET: 'test-secret-for-asistia-mobile-with-at-least-32-characters',
      DESKTOP_BRIDGE_TOKEN: desktopBridgeToken,
      BOOTSTRAP_COMPANY_NAME: 'Empresa móvil QA',
      BOOTSTRAP_ADMIN_NAME: 'Admin móvil',
      BOOTSTRAP_ADMIN_EMAIL: 'admin-mobile@test.example',
      BOOTSTRAP_ADMIN_PASSWORD: 'Password-admin-movil-12345',
      CORS_ORIGIN: baseUrl
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let logs = '';
  child.stdout.on('data', chunk => { logs += chunk.toString(); });
  child.stderr.on('data', chunk => { logs += chunk.toString(); });
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('La API terminó antes de iniciar: ' + logs);
    try {
      const response = await fetch(baseUrl + '/api/health');
      if (response.ok) break;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  const health = await fetch(baseUrl + '/api/health').catch(() => null);
  assert.ok(health && health.ok, 'La API móvil no inició correctamente. ' + logs);

  const adminLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin-mobile@test.example', password: 'Password-admin-movil-12345' }
  });
  assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.data));
  adminToken = adminLogin.data.token;

  const employee = await request('/api/employees', {
    method: 'POST',
    token: adminToken,
    body: { employeeNumber: 'MOB-001', fullName: 'Empleado Móvil', branch: 'Principal' }
  });
  assert.equal(employee.status, 201, JSON.stringify(employee.data));
  employeeId = employee.data.employee.id;

  const user = await request('/api/users', {
    method: 'POST',
    token: adminToken,
    body: {
      name: 'Empleado Móvil',
      email: 'worker-mobile@test.example',
      password: 'Password-worker-mobile-12345',
      role: 'worker',
      employeeId: employeeId
    }
  });
  assert.equal(user.status, 201, JSON.stringify(user.data));

  const workerLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { email: 'worker-mobile@test.example', password: 'Password-worker-mobile-12345' }
  });
  assert.equal(workerLogin.status, 200, JSON.stringify(workerLogin.data));
  workerToken = workerLogin.data.token;

  const configured = await request('/api/mobile/settings', {
    method: 'PUT',
    token: adminToken,
    body: {
      branch: 'Principal',
      latitude: 19.700000,
      longitude: -103.460000,
      radiusM: 50,
      maxAccuracyM: 50,
      allowedCidrs: ['127.0.0.0/8']
    }
  });
  assert.equal(configured.status, 200, JSON.stringify(configured.data));
});

after(async () => {
  if (child && child.exitCode === null) {
    child.kill('SIGTERM');
    await new Promise(resolve => child.once('exit', resolve));
  }
  if (tempDir) await rm(tempDir, { recursive: true, force: true });
});

test('los procesos y mejoras de Electron conservan sintaxis válida', () => {
  const root = join(backendDir, '..');
  const files = [
    join(root, 'desktop', 'main.cjs'),
    join(root, 'desktop', 'preload.cjs'),
    join(root, 'desktop', 'desktop-enhancements.js'),
    join(backendDir, 'src', 'mobile', 'public', 'app.js'),
    join(backendDir, 'src', 'mobile', 'public', 'sw.js')
  ];
  for (const file of files) {
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, file + ': ' + (result.stderr || result.stdout));
  }
});

test('la PWA y el manifiesto se sirven desde la API', async () => {
  const page = await fetch(baseUrl + '/mobile/');
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /ASISTIA Móvil/);
  assert.match(html, /asistia-logo\.svg/);
  assert.match(html, /employee-number/);
  const logo = await fetch(baseUrl + '/mobile/asistia-logo.svg');
  assert.equal(logo.status, 200);
  const manifest = await fetch(baseUrl + '/mobile/manifest.webmanifest');
  assert.equal(manifest.status, 200);
  const data = await manifest.json();
  assert.equal(data.display, 'standalone');
  assert.equal(data.start_url, '/mobile/');
});

test('el puente de escritorio conserva el ID del empleado y genera acceso móvil con su número', async () => {
  const denied = await request('/api/desktop/mobile-access', {
    method: 'POST',
    body: { id: 'emp_legacy_001', fullName: 'Empleado existente', employeeNumber: 'LEG-001' }
  });
  assert.equal(denied.status, 403);

  const created = await request('/api/desktop/mobile-access', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: { id: 'emp_legacy_001', fullName: 'Empleado existente', employeeNumber: 'LEG-001', branch: 'Principal', active: true }
  });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  assert.equal(created.data.employee.id, 'emp_legacy_001');
  assert.equal(created.data.access.login, 'LEG-001');
  assert.equal(created.data.access.temporary, true);

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { employeeNumber: 'LEG-001', password: created.data.access.password }
  });
  assert.equal(login.status, 200, JSON.stringify(login.data));
  assert.equal(login.data.user.role, 'worker');

  const synced = await request('/api/desktop/sync-employees', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: [{ id: 'emp_legacy_001', fullName: 'Empleado existente actualizado', employeeNumber: 'LEG-001', branch: 'Principal', active: false }]
  });
  assert.equal(synced.status, 200, JSON.stringify(synced.data));
  assert.equal(synced.data.synced, 1);

  const inactiveLogin = await request('/api/auth/login', {
    method: 'POST',
    body: { employeeNumber: 'LEG-001', password: created.data.access.password }
  });
  assert.equal(inactiveLogin.status, 401);
});

test('la configuración de sucursal puede administrarse desde el instalador local', async () => {
  const current = await request('/api/desktop/mobile-settings?branch=Principal', { bridgeToken: desktopBridgeToken });
  assert.equal(current.status, 200);
  assert.equal(current.data.configured, true);
  assert.equal(current.data.settings.branch, 'Principal');

  const saved = await request('/api/desktop/mobile-settings', {
    method: 'PUT',
    bridgeToken: desktopBridgeToken,
    body: {
      branch: 'Principal',
      latitude: 19.700100,
      longitude: -103.460100,
      radiusM: 75,
      maxAccuracyM: 40,
      allowedCidrs: ['192.168.1.0/24']
    }
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.data));
  assert.equal(saved.data.settings.radiusM, 75);

  const rejected = await request('/api/desktop/mobile-settings', {
    method: 'PUT',
    bridgeToken: desktopBridgeToken,
    body: {
      branch: 'Principal',
      latitude: 19.7,
      longitude: -103.46,
      radiusM: 50,
      maxAccuracyM: 50,
      allowedCidrs: ['8.8.8.0/24']
    }
  });
  assert.equal(rejected.status, 400);

  const restoreLocalTestNetwork = await request('/api/mobile/settings', {
    method: 'PUT',
    token: adminToken,
    body: {
      branch: 'Principal',
      latitude: 19.7,
      longitude: -103.46,
      radiusM: 50,
      maxAccuracyM: 50,
      allowedCidrs: ['127.0.0.0/8']
    }
  });
  assert.equal(restoreLocalTestNetwork.status, 200);
});
test('la cuenta de trabajador solo recibe su expediente y política de ubicación', async () => {
  const profile = await request('/api/mobile/me', { token: workerToken });
  assert.equal(profile.status, 200, JSON.stringify(profile.data));
  assert.equal(profile.data.employee.id, employeeId);
  assert.equal(profile.data.policy.wifiRequired, true);
  assert.equal(profile.data.policy.gpsRequired, true);
  const status = await request('/api/mobile/status', { token: workerToken });
  assert.equal(status.status, 200);
  assert.equal(status.data.nextEventType, 'clock_in');
});

test('la configuración solo acepta rangos LAN privados IPv4', async () => {
  for (const invalidCidr of ['example.com', '8.8.8.0/24', '0.0.0.0/0']) {
    const invalid = await request('/api/mobile/settings', {
      method: 'PUT',
      token: adminToken,
      body: {
        branch: 'Otra sucursal',
        latitude: 19.7,
        longitude: -103.46,
        radiusM: 50,
        maxAccuracyM: 50,
        allowedCidrs: [invalidCidr]
      }
    });
    assert.equal(invalid.status, 400, 'Debe rechazar ' + invalidCidr);
  }
  const sameOrigin = await fetch(baseUrl + '/api/mobile/me', {
    headers: { Authorization: 'Bearer ' + workerToken, Origin: baseUrl }
  });
  assert.equal(sameOrigin.status, 200, 'La PWA debe poder llamar a su API same-origin.');
});

test('GPS fuera de radio o sin precisión suficiente no genera eventos', async () => {
  const outside = await request('/api/mobile/attendance', {
    method: 'POST',
    token: workerToken,
    body: {
      eventType: 'clock_in',
      latitude: 19.71,
      longitude: -103.46,
      accuracyM: 10,
      clientRequestId: randomUUID()
    }
  });
  assert.equal(outside.status, 403);
  const inaccurate = await request('/api/mobile/attendance', {
    method: 'POST',
    token: workerToken,
    body: {
      eventType: 'clock_in',
      latitude: 19.700001,
      longitude: -103.460001,
      accuracyM: 100,
      clientRequestId: randomUUID()
    }
  });
  assert.equal(inaccurate.status, 422);
  const status = await request('/api/mobile/status', { token: workerToken });
  assert.equal(status.data.nextEventType, 'clock_in');
});

test('solo la red LAN configurada puede usar la aplicación móvil', async () => {
  const changed = await request('/api/mobile/settings', {
    method: 'PUT',
    token: adminToken,
    body: {
      branch: 'Principal',
      latitude: 19.7,
      longitude: -103.46,
      radiusM: 50,
      maxAccuracyM: 50,
      allowedCidrs: ['10.0.0.0/8']
    }
  });
  assert.equal(changed.status, 200);
  const denied = await request('/api/mobile/me', { token: workerToken });
  assert.equal(denied.status, 403);
  const restored = await request('/api/mobile/settings', {
    method: 'PUT',
    token: adminToken,
    body: {
      branch: 'Principal',
      latitude: 19.7,
      longitude: -103.46,
      radiusM: 50,
      maxAccuracyM: 50,
      allowedCidrs: ['127.0.0.0/8']
    }
  });
  assert.equal(restored.status, 200);
});

test('los registros GPS válidos se guardan en la bitácora canónica de la API', async () => {
  const requestId = randomUUID();
  const entry = await request('/api/mobile/attendance', {
    method: 'POST',
    token: workerToken,
    body: {
      eventType: 'clock_in',
      latitude: 19.700001,
      longitude: -103.460001,
      accuracyM: 10,
      clientRequestId: requestId
    }
  });
  assert.equal(entry.status, 201, JSON.stringify(entry.data));
  assert.equal(entry.data.event.source, 'mobile');
  assert.equal(entry.data.validation.wifi, 'accepted');
  assert.equal(entry.data.validation.gps, 'accepted');

  const duplicate = await request('/api/mobile/attendance', {
    method: 'POST',
    token: workerToken,
    body: {
      eventType: 'clock_in',
      latitude: 19.700001,
      longitude: -103.460001,
      accuracyM: 10,
      clientRequestId: requestId
    }
  });
  assert.equal(duplicate.status, 409);

  const exit = await request('/api/mobile/attendance', {
    method: 'POST',
    token: workerToken,
    body: {
      eventType: 'clock_out',
      latitude: 19.700001,
      longitude: -103.460001,
      accuracyM: 10,
      clientRequestId: randomUUID()
    }
  });
  assert.equal(exit.status, 201, JSON.stringify(exit.data));

  const beforeClarification = await request('/api/attendance/events', { token: adminToken });
  const originalBefore = beforeClarification.data.events.find(event => event.id === entry.data.event.id);
  const clarification = await request('/api/mobile/clarifications', {
    method: 'POST',
    token: workerToken,
    body: { eventId: entry.data.event.id, note: 'La entrada quedó registrada correctamente; dejo esta nota de prueba.' }
  });
  assert.equal(clarification.status, 201, JSON.stringify(clarification.data));
  assert.equal(clarification.data.originalRecordChanged, false);

  const history = await request('/api/mobile/history', { token: workerToken });
  assert.equal(history.status, 200, JSON.stringify(history.data));
  const clarifiedEvent = history.data.events.find(event => event.id === entry.data.event.id);
  assert.equal(clarifiedEvent.clarifications.length, 1);
  assert.match(clarifiedEvent.clarifications[0].note, /nota de prueba/);

  const afterClarification = await request('/api/attendance/events', { token: adminToken });
  const originalAfter = afterClarification.data.events.find(event => event.id === entry.data.event.id);
  assert.equal(originalAfter.occurredAt, originalBefore.occurredAt);
  assert.equal(originalAfter.eventHash, originalBefore.eventHash);
  assert.equal(originalAfter.adjustedAt, null);
  const direct = new Database(join(tempDir, 'mobile-test.sqlite'));
  try {
    assert.throws(() => direct.prepare('UPDATE attendance_clarifications SET note=? WHERE id=?').run('Nota modificada', clarification.data.clarification.id));
    assert.throws(() => direct.prepare('DELETE FROM attendance_clarifications WHERE id=?').run(clarification.data.clarification.id));
  } finally { direct.close(); }
  const integrity = spawnSync(process.execPath, ['src/verify-integrity.js'], {
    cwd: backendDir,
    env: { ...process.env, DATABASE_PATH: join(tempDir, 'mobile-test.sqlite') },
    encoding: 'utf8'
  });
  assert.equal(integrity.status, 0, integrity.stderr || integrity.stdout);


  const events = await request('/api/attendance/events', { token: adminToken });
  assert.equal(events.status, 200);
  const mobileEvents = events.data.events.filter(event => event.employeeId === employeeId && event.source === 'mobile');
  assert.equal(mobileEvents.length, 2);

  const recent = await request('/api/mobile/recent', { token: adminToken });
  assert.equal(recent.status, 200);
  assert.equal(recent.data.records.length, 2);
  const desktopRecent = await request('/api/desktop/mobile-recent', { bridgeToken: desktopBridgeToken });
  assert.equal(desktopRecent.status, 200);
  assert.equal(desktopRecent.data.records.length, 2);
  assert.equal('latitude' in recent.data.records[0], false);
  assert.equal('longitude' in recent.data.records[0], false);
});


test('el quiosco de escritorio escribe en el mismo historial central que ASISTIA Móvil', async () => {
  const employee = {
    id: 'emp_desktop_bridge_001',
    fullName: 'Empleado Escritorio',
    employeeNumber: 'DSK-001',
    branch: 'Principal',
    active: true
  };
  const synced = await request('/api/desktop/sync-employees', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: [employee]
  });
  assert.equal(synced.status, 200, JSON.stringify(synced.data));

  const clockIn = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const clockOut = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const entry = await request('/api/desktop/record-attendance', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: { ...employee, eventType: 'clock_in', occurredAt: clockIn }
  });
  assert.equal(entry.status, 201, JSON.stringify(entry.data));
  assert.equal(entry.data.event.source, 'kiosk');
  const exit = await request('/api/desktop/record-attendance', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: { ...employee, eventType: 'clock_out', occurredAt: clockOut }
  });
  assert.equal(exit.status, 201, JSON.stringify(exit.data));

  const history = await request('/api/attendance/events', { token: adminToken });
  const desktopEvents = history.data.events.filter(event => event.employeeId === employee.id);
  assert.equal(desktopEvents.length, 2);
  assert.deepEqual(desktopEvents.map(event => event.eventType).sort(), ['clock_in', 'clock_out']);

  const unified = await request('/api/desktop/mobile-events', { bridgeToken: desktopBridgeToken });
  const unifiedEvents = unified.data.events.filter(event => event.employeeId === employee.id);
  assert.equal(unifiedEvents.length, 2);
  assert.ok(unifiedEvents.every(event => event.source === 'kiosk'));
});

test('la importación de jornadas existentes conserva historial y es idempotente', async () => {
  const employee = {
    id: 'emp_legacy_import_001',
    fullName: 'Empleado Histórico',
    employeeNumber: 'OLD-001',
    branch: 'Principal',
    active: true
  };
  const synced = await request('/api/desktop/sync-employees', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: [employee]
  });
  assert.equal(synced.status, 200, JSON.stringify(synced.data));

  const clockIn = new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString();
  const clockOut = new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString();
  const payload = [{ id: 'legacy-session-001', employeeId: employee.id, clockIn, clockOut }];
  const first = await request('/api/desktop/sync-sessions', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: payload
  });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  assert.equal(first.data.imported, 2);
  assert.equal(first.data.skipped, 0);

  const second = await request('/api/desktop/sync-sessions', {
    method: 'POST',
    bridgeToken: desktopBridgeToken,
    body: payload
  });
  assert.equal(second.status, 200, JSON.stringify(second.data));
  assert.equal(second.data.imported, 0);
  assert.equal(second.data.skipped, 0);

  const history = await request('/api/attendance/events', { token: adminToken });
  const imported = history.data.events.filter(event => event.employeeId === employee.id);
  assert.equal(imported.length, 2);
  assert.ok(imported.every(event => event.source === 'legacy_migration'));
});
