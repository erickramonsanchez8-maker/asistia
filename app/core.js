'use strict';
(() => {
  const DB_NAME = 'asistia-mobile';
  const DB_VERSION = 1;
  const ITERATIONS = 210000;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();

  function openDB() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('employees')) {
          const s = db.createObjectStore('employees', { keyPath: 'id' });
          s.createIndex('employeeNo', 'employeeNo', { unique: true });
        }
        if (!db.objectStoreNames.contains('records')) {
          const s = db.createObjectStore('records', { keyPath: 'id' });
          s.createIndex('employeeId', 'employeeId', { unique: false });
          s.createIndex('day', 'day', { unique: false });
        }
        if (!db.objectStoreNames.contains('clarifications')) {
          const s = db.createObjectStore('clarifications', { keyPath: 'id' });
          s.createIndex('employeeId', 'employeeId', { unique: false });
        }
        if (!db.objectStoreNames.contains('audit')) db.createObjectStore('audit', { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('No se pudo abrir la base de datos local.'));
    });
  }

  async function requestResult(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Error de almacenamiento.'));
    });
  }

  async function get(store, key) {
    const db = await openDB();
    try {
      const tx = db.transaction(store, 'readonly');
      return await requestResult(tx.objectStore(store).get(key));
    } finally { db.close(); }
  }

  async function all(store) {
    const db = await openDB();
    try {
      const tx = db.transaction(store, 'readonly');
      return await requestResult(tx.objectStore(store).getAll());
    } finally { db.close(); }
  }

  async function put(store, value) {
    const db = await openDB();
    try {
      const tx = db.transaction(store, 'readwrite');
      const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      const request = requestResult(tx.objectStore(store).put(value));
      const [result] = await Promise.all([request, done]);
      return result;
    } finally { db.close(); }
  }

  async function add(store, value) {
    const db = await openDB();
    try {
      const tx = db.transaction(store, 'readwrite');
      const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      const request = requestResult(tx.objectStore(store).add(value));
      const [result] = await Promise.all([request, done]);
      return result;
    } finally { db.close(); }
  }

  async function remove(store, key) {
    const db = await openDB();
    try {
      const tx = db.transaction(store, 'readwrite');
      const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      tx.objectStore(store).delete(key);
      await done;
    } finally { db.close(); }
  }

  function randomBytes(length) {
    const bytes = new Uint8Array(length);
    crypto.getRandomValues(bytes);
    return bytes;
  }
  function toB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function fromB64(value) {
    const s = String(value).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(s + '='.repeat((4 - s.length % 4) % 4));
    return Uint8Array.from(raw, c => c.charCodeAt(0));
  }
  function concat(...parts) {
    const length = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(length);
    let offset = 0;
    for (const part of parts) { out.set(part, offset); offset += part.length; }
    return out;
  }
  async function hashSecret(secret, salt) {
    const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: ITERATIONS, hash: 'SHA-256' }, material, 256);
    return new Uint8Array(bits);
  }
  async function makePasswordRecord(pin) {
    if (!/^\d{6}$/.test(pin)) throw new Error('El PIN debe tener exactamente 6 dígitos.');
    const salt = randomBytes(16);
    const hash = await hashSecret(pin, salt);
    return { salt: toB64(salt), hash: toB64(hash), iterations: ITERATIONS };
  }
  async function verifyPasswordRecord(pin, record) {
    if (!record || !/^\d{6}$/.test(pin)) return false;
    const hash = await hashSecret(pin, fromB64(record.salt));
    const expected = fromB64(record.hash);
    if (hash.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i++) diff |= hash[i] ^ expected[i];
    return diff === 0;
  }
  function uuid() { return crypto.randomUUID ? crypto.randomUUID() : toB64(randomBytes(18)); }
  function localDay(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
  }
  async function init() { return !!(await get('meta', 'settings')); }
  async function settings() { return get('meta', 'settings'); }
  async function setup(companyName, adminPin) {
    if (await init()) throw new Error('ASISTIA ya está configurada en este dispositivo.');
    const credentials = await makePasswordRecord(adminPin);
    await put('meta', { key: 'settings', companyName: (companyName || 'Mi empresa').trim().slice(0, 90), admin: credentials, createdAt: new Date().toISOString(), schema: 1 });
    await logAudit('system_setup', 'Configuración inicial creada');
  }
  async function loginAdmin(pin) {
    const cfg = await settings();
    return !!(cfg && await verifyPasswordRecord(pin, cfg.admin));
  }
  async function changeAdminPin(currentPin, newPin) {
    const cfg = await settings();
    if (!cfg || !(await verifyPasswordRecord(currentPin, cfg.admin))) throw new Error('El PIN administrativo actual no es correcto.');
    cfg.admin = await makePasswordRecord(newPin);
    await put('meta', cfg);
    await logAudit('admin_pin_changed', 'Se actualizó el PIN del administrador');
  }
  async function addEmployee(employeeNo, name, pin) {
    employeeNo = String(employeeNo || '').trim().toUpperCase();
    name = String(name || '').trim().replace(/\s+/g, ' ');
    if (!/^[A-Z0-9._-]{2,20}$/.test(employeeNo)) throw new Error('El número debe tener entre 2 y 20 caracteres: letras, números, punto, guion o guion bajo.');
    if (name.length < 2 || name.length > 90) throw new Error('Escribe el nombre completo del empleado.');
    const duplicate = (await all('employees')).some(e => e.employeeNo === employeeNo);
    if (duplicate) throw new Error('Ese número de empleado ya existe.');
    const secret = await makePasswordRecord(pin);
    const employee = { id: uuid(), employeeNo, name, pin: secret, active: true, createdAt: new Date().toISOString(), biometric: null };
    await add('employees', employee);
    await logAudit('employee_created', 'Alta de empleado ' + employeeNo);
    return publicEmployee(employee);
  }
  function publicEmployee(employee) {
    if (!employee) return null;
    const { pin, biometric, ...safe } = employee;
    return { ...safe, hasBiometric: !!biometric };
  }
  async function employees() {
    return (await all('employees')).sort((a, b) => a.name.localeCompare(b.name, 'es')).map(publicEmployee);
  }
  async function employeeByNo(employeeNo) {
    const no = String(employeeNo || '').trim().toUpperCase();
    const list = await all('employees');
    return list.find(e => e.employeeNo === no && e.active) || null;
  }
  async function verifyEmployee(employeeNo, pin) {
    const employee = await employeeByNo(employeeNo);
    if (!employee || !(await verifyPasswordRecord(pin, employee.pin))) return null;
    return publicEmployee(employee);
  }
  async function setEmployeePin(employeeId, pin, adminPin) {
    if (!(await loginAdmin(adminPin))) throw new Error('PIN de administrador incorrecto.');
    const employee = await get('employees', employeeId);
    if (!employee) throw new Error('Empleado no encontrado.');
    employee.pin = await makePasswordRecord(pin);
    employee.biometric = null;
    await put('employees', employee);
    await logAudit('employee_pin_reset', 'Se restableció el PIN de ' + employee.employeeNo);
  }
  async function setEmployeeActive(employeeId, active, adminPin) {
    if (!(await loginAdmin(adminPin))) throw new Error('PIN de administrador incorrecto.');
    const employee = await get('employees', employeeId);
    if (!employee) throw new Error('Empleado no encontrado.');
    employee.active = !!active;
    await put('employees', employee);
    await logAudit(active ? 'employee_activated' : 'employee_deactivated', employee.employeeNo);
  }
  async function changeEmployeePin(employeeId, oldPin, newPin) {
    const employee = await get('employees', employeeId);
    if (!employee || !(await verifyPasswordRecord(oldPin, employee.pin))) throw new Error('El PIN actual no es correcto.');
    employee.pin = await makePasswordRecord(newPin);
    employee.biometric = null;
    await put('employees', employee);
    await logAudit('employee_pin_changed', 'El empleado ' + employee.employeeNo + ' actualizó su PIN');
  }

  async function getDailyRecords(employeeId, day = localDay()) {
    return (await all('records')).filter(r => r.employeeId === employeeId && r.day === day).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  function nextActions(records) {
    if (!records.length) return ['entrada'];
    const last = records[records.length - 1].type;
    if (last === 'entrada' || last === 'fin_comida') return ['inicio_comida', 'salida'];
    if (last === 'inicio_comida') return ['fin_comida'];
    return [];
  }
  async function recordAttendance(employeeId, type) {
    const employee = await get('employees', employeeId);
    if (!employee || !employee.active) throw new Error('Empleado inactivo o no encontrado.');
    const day = localDay();
    const record = {
      id: uuid(), employeeId, employeeNo: employee.employeeNo, employeeName: employee.name,
      type, day, createdAt: new Date().toISOString(),
      device: 'ASISTIA Móvil', immutable: true
    };
    const db = await openDB();
    try {
      const tx = db.transaction('records', 'readwrite');
      let validationError = null;
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(validationError || tx.error);
        tx.onabort = () => reject(validationError || tx.error || new Error('No se pudo guardar el movimiento.'));
      });
      const request = tx.objectStore('records').index('day').getAll(day);
      request.onsuccess = () => {
        const current = request.result.filter(r => r.employeeId === employeeId).sort((a,b) => a.createdAt.localeCompare(b.createdAt));
        if (!nextActions(current).includes(type)) {
          validationError = new Error('Ese movimiento no corresponde al estado actual de la jornada.');
          tx.abort();
          return;
        }
        tx.objectStore('records').add(record);
      };
      request.onerror = () => { validationError = request.error; tx.abort(); };
      await done;
    } finally { db.close(); }
    await logAudit('attendance_' + type, employee.employeeNo + ' · ' + record.createdAt, record.id);
    return record;
  }
  async function allRecords() {
    return (await all('records')).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async function employeeRecords(employeeId) {
    return (await all('records')).filter(r => r.employeeId === employeeId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async function addClarification(employeeId, recordId, message) {
    const record = await get('records', recordId);
    const employee = await get('employees', employeeId);
    if (!record || !employee || record.employeeId !== employeeId) throw new Error('No se encontró el registro seleccionado.');
    const clean = String(message || '').trim().slice(0, 700);
    if (clean.length < 8) throw new Error('Describe la aclaración con al menos 8 caracteres.');
    const item = { id: uuid(), employeeId, employeeNo: employee.employeeNo, recordId, message: clean, createdAt: new Date().toISOString(), status: 'pendiente', review: null };
    await add('clarifications', item);
    await logAudit('clarification_created', employee.employeeNo + ' · ' + clean.slice(0, 90), recordId);
    return item;
  }
  async function clarifications(employeeId) {
    const list = await all('clarifications');
    return list.filter(x => !employeeId || x.employeeId === employeeId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async function reviewClarification(id, adminPin, note) {
    if (!(await loginAdmin(adminPin))) throw new Error('PIN de administrador incorrecto.');
    const item = await get('clarifications', id);
    if (!item) throw new Error('Aclaración no encontrada.');
    item.status = 'revisada';
    item.review = { at: new Date().toISOString(), note: String(note || '').trim().slice(0, 300) };
    await put('clarifications', item);
    await logAudit('clarification_reviewed', item.employeeNo + ' · Aclaración revisada', item.recordId);
  }
  async function logAudit(action, detail, recordId = null) {
    await add('audit', { id: uuid(), action, detail, recordId, createdAt: new Date().toISOString() });
  }
  async function audit() { return (await all('audit')).sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }

  // WebAuthn: la plataforma solicita Face ID, huella o Windows Hello.
  // La aplicación guarda una clave pública, nunca datos biométricos.
  function cborDecode(bytes) {
    let pos = 0;
    function readLength(ai) {
      if (ai < 24) return ai;
      if (ai === 24) return bytes[pos++];
      if (ai === 25) { const n = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; return n; }
      if (ai === 26) { const n = new DataView(bytes.buffer, bytes.byteOffset + pos, 4).getUint32(0); pos += 4; return n; }
      if (ai === 27) { const n = new DataView(bytes.buffer, bytes.byteOffset + pos, 8).getBigUint64(0); pos += 8; return Number(n); }
      throw new Error('Formato biométrico no compatible.');
    }
    function item() {
      const first = bytes[pos++], major = first >> 5, ai = first & 31;
      if (major === 0) return readLength(ai);
      if (major === 1) return -1 - readLength(ai);
      if (major === 2) { const n = readLength(ai); const out = bytes.slice(pos, pos + n); pos += n; return out; }
      if (major === 3) { const n = readLength(ai); const out = decoder.decode(bytes.slice(pos, pos + n)); pos += n; return out; }
      if (major === 4) { const n = readLength(ai), out = []; for (let i = 0; i < n; i++) out.push(item()); return out; }
      if (major === 5) { const n = readLength(ai), out = new Map(); for (let i = 0; i < n; i++) out.set(item(), item()); return out; }
      if (major === 7 && ai === 20) return false;
      if (major === 7 && ai === 21) return true;
      if (major === 7 && ai === 22) return null;
      throw new Error('Estructura de autenticación no compatible.');
    }
    return item();
  }
  function derLen(n) { return n < 128 ? Uint8Array.of(n) : Uint8Array.of(0x81, n); }
  function derInt(bytes) {
    let b = bytes;
    while (b.length > 1 && b[0] === 0) b = b.slice(1);
    if (b[0] & 0x80) b = concat(Uint8Array.of(0), b);
    return concat(Uint8Array.of(2), derLen(b.length), b);
  }
  function derToRaw(sig) {
    if (sig.length === 64) return sig;
    let i = 2;
    if (sig[1] & 0x80) i = 3;
    if (sig[i++] !== 2) throw new Error('Firma biométrica inválida.');
    const rl = sig[i++], r = sig.slice(i, i + rl); i += rl;
    if (sig[i++] !== 2) throw new Error('Firma biométrica inválida.');
    const sl = sig[i++], s = sig.slice(i, i + sl);
    const pad = v => { let x = v; while (x.length > 32 && x[0] === 0) x = x.slice(1); const out = new Uint8Array(32); out.set(x.slice(-32), 32 - Math.min(32, x.length)); return out; };
    return concat(pad(r), pad(s));
  }
  function spkiP256(x, y) {
    const prefix = fromHex('3059301306072a8648ce3d020106082a8648ce3d03010703420004');
    return concat(prefix, x, y);
  }
  function fromHex(hex) { return Uint8Array.from(hex.match(/.{2}/g).map(x => parseInt(x, 16))); }
  async function registerBiometric(employeeId, employeePin) {
    if (!window.PublicKeyCredential || !navigator.credentials) throw new Error('Este navegador no permite autenticación biométrica segura.');
    const employee = await get('employees', employeeId);
    if (!employee || !employee.active) throw new Error('Empleado no disponible.');
    if (!employeePin || !(await verifyPasswordRecord(employeePin, employee.pin))) throw new Error('El empleado debe confirmar su identidad con su PIN actual antes de registrar la biometría.');
    const challenge = randomBytes(32);
    const credential = await navigator.credentials.create({ publicKey: {
      challenge, rp: { name: 'ASISTIA', id: location.hostname },
      user: { id: encoder.encode(employee.id), name: employee.employeeNo, displayName: employee.name },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
      timeout: 60000, attestation: 'none'
    } });
    if (!credential) throw new Error('No se completó el registro biométrico.');
    const att = cborDecode(new Uint8Array(credential.response.attestationObject));
    const authData = att.get('authData');
    if (!(authData instanceof Uint8Array) || authData.length < 55) throw new Error('No se pudo leer la credencial del dispositivo.');
    const flags = authData[32];
    if (!(flags & 0x01) || !(flags & 0x04) || !(flags & 0x40)) throw new Error('El dispositivo no confirmó verificación biométrica del usuario.');
    const idLength = (authData[53] << 8) | authData[54];
    const credId = authData.slice(55, 55 + idLength);
    const cose = cborDecode(authData.slice(55 + idLength));
    if (!(cose instanceof Map) || cose.get(1) !== 2 || cose.get(3) !== -7 || cose.get(-1) !== 1) throw new Error('El dispositivo no entregó una clave P-256 compatible.');
    const publicKey = spkiP256(cose.get(-2), cose.get(-3));
    employee.biometric = { credentialId: toB64(credId), publicKey: toB64(publicKey), signCount: 0, createdAt: new Date().toISOString() };
    await put('employees', employee);
    await logAudit('biometric_registered', 'Biometría del dispositivo activada para ' + employee.employeeNo);
    return true;
  }
  async function verifyBiometric(employeeNo) {
    if (!window.PublicKeyCredential || !navigator.credentials) throw new Error('La autenticación biométrica no está disponible en este navegador.');
    const employee = await employeeByNo(employeeNo);
    if (!employee || !employee.biometric) throw new Error('Este empleado no tiene biometría configurada.');
    const challenge = randomBytes(32);
    const credential = await navigator.credentials.get({ publicKey: {
      challenge, rpId: location.hostname,
      allowCredentials: [{ type: 'public-key', id: fromB64(employee.biometric.credentialId) }],
      userVerification: 'required', timeout: 60000
    } });
    if (!credential || toB64(new Uint8Array(credential.rawId)) !== employee.biometric.credentialId) throw new Error('La credencial del dispositivo no coincide.');
    const clientBytes = new Uint8Array(credential.response.clientDataJSON);
    const client = JSON.parse(decoder.decode(clientBytes));
    if (client.type !== 'webauthn.get' || client.origin !== location.origin || client.challenge !== toB64(challenge)) throw new Error('La verificación biométrica no corresponde a esta sesión.');
    const authData = new Uint8Array(credential.response.authenticatorData);
    const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(location.hostname)));
    for (let i = 0; i < 32; i++) if (authData[i] !== rpHash[i]) throw new Error('El dispositivo no corresponde a ASISTIA.');
    const flags = authData[32];
    if (!(flags & 0x01) || !(flags & 0x04)) throw new Error('El dispositivo no confirmó verificación del usuario.');
    const view = new DataView(authData.buffer, authData.byteOffset, authData.byteLength);
    const counter = view.getUint32(33);
    if (employee.biometric.signCount && counter && counter <= employee.biometric.signCount) throw new Error('La credencial no superó la comprobación de seguridad.');
    const key = await crypto.subtle.importKey('spki', fromB64(employee.biometric.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientBytes));
    const signedData = concat(authData, clientHash);
    const signature = derToRaw(new Uint8Array(credential.response.signature));
    const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, signature, signedData);
    if (!valid) throw new Error('La firma biométrica no es válida.');
    if (counter) employee.biometric.signCount = counter;
    await put('employees', employee);
    await logAudit('biometric_login', 'Acceso biométrico de ' + employee.employeeNo);
    return publicEmployee(employee);
  }
  async function removeBiometric(employeeId, adminPin) {
    if (!(await loginAdmin(adminPin))) throw new Error('PIN de administrador incorrecto.');
    const employee = await get('employees', employeeId);
    if (!employee) throw new Error('Empleado no encontrado.');
    employee.biometric = null;
    await put('employees', employee);
    await logAudit('biometric_removed', 'Se desactivó biometría de ' + employee.employeeNo);
  }

  async function backup(password) {
    if (String(password || '').length < 10) throw new Error('La contraseña del respaldo debe tener al menos 10 caracteres.');
    const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), meta: await all('meta'), employees: await all('employees'), records: await all('records'), clarifications: await all('clarifications'), audit: await all('audit') });
    const salt = randomBytes(16), iv = randomBytes(12);
    const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(payload));
    return { format: 'ASISTIA-MOBILE-BACKUP', version: 1, salt: toB64(salt), iv: toB64(iv), data: toB64(new Uint8Array(encrypted)) };
  }
  async function restoreBackup(fileText, password, adminPin) {
    if (!(await loginAdmin(adminPin))) throw new Error('PIN de administrador incorrecto.');
    let file;
    try { file = JSON.parse(fileText); } catch { throw new Error('El archivo de respaldo no es válido.'); }
    if (file.format !== 'ASISTIA-MOBILE-BACKUP' || file.version !== 1) throw new Error('Formato de respaldo no reconocido.');
    const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: fromB64(file.salt), iterations: 250000, hash: 'SHA-256' }, material, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    let data;
    try { data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(file.iv) }, key, fromB64(file.data)); } catch { throw new Error('Contraseña incorrecta o respaldo dañado.'); }
    const p = JSON.parse(decoder.decode(data));
    if (p.version !== 1 || !Array.isArray(p.meta) || !Array.isArray(p.employees) || !Array.isArray(p.records) || !Array.isArray(p.clarifications) || !Array.isArray(p.audit) || !p.meta.some(x => x.key === 'settings')) throw new Error('El respaldo no contiene una estructura ASISTIA válida.');
    const db = await openDB();
    try {
      const tx = db.transaction(['meta', 'employees', 'records', 'clarifications', 'audit'], 'readwrite');
      const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      for (const name of ['meta', 'employees', 'records', 'clarifications', 'audit']) {
        const store = tx.objectStore(name);
        store.clear();
        for (const item of p[name]) store.put(item);
      }
      await done;
    } finally { db.close(); }
    return true;
  }
  function exportJSON(value) { return JSON.stringify(value, null, 2); }

  window.AsistiaCore = {
    init, settings, setup, loginAdmin, changeAdminPin,
    addEmployee, employees, verifyEmployee, setEmployeePin, setEmployeeActive, changeEmployeePin,
    getDailyRecords, nextActions, recordAttendance, allRecords, employeeRecords,
    addClarification, clarifications, reviewClarification, audit,
    registerBiometric, verifyBiometric, removeBiometric,
    backup, restoreBackup, exportJSON, localDay, publicEmployee
  };
})();