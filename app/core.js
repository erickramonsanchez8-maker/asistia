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

  const ENCRYPTED_STORES = new Set(['employees','records','clarifications','audit']);
  let coreDataKeyPromise = null;
  async function coreDataKey() {
    if (coreDataKeyPromise) return coreDataKeyPromise;
    coreDataKeyPromise = (async () => {
      const saved = await get('meta','core-data-key');
      if (saved && saved.value) return saved.value;
      const value = await crypto.subtle.generateKey({ name:'AES-GCM', length:256 }, false, ['encrypt','decrypt']);
      await put('meta',{ key:'core-data-key', value });
      return value;
    })().catch(error => { coreDataKeyPromise = null; throw error; });
    return coreDataKeyPromise;
  }
  function indexedFields(store, value) {
    const fields = { id:value.id };
    // Keep only the minimum index metadata required for daily sequencing and store indexes.
    if (store === 'records') {
      fields.employeeId=value.employeeId;
      fields.day=value.day;
      fields.type=value.type;
      fields.createdAt=value.createdAt;
    } else if (store === 'clarifications') {
      fields.employeeId=value.employeeId;
    }
    return fields;
  }
  async function encodeStored(store, value) {
    if (!ENCRYPTED_STORES.has(store)) return value;
    const key=await coreDataKey();
    const iv=randomBytes(12);
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,encoder.encode(JSON.stringify(value)));
    return Object.assign(indexedFields(store,value),{
      __asistiaEncrypted:true,
      encryptionVersion:1,
      iv:toB64(iv),
      ciphertext:toB64(new Uint8Array(data))
    });
  }
  async function decodeStored(store, value) {
    if (!ENCRYPTED_STORES.has(store) || !value || value.__asistiaEncrypted!==true) return value;
    const key=await coreDataKey();
    let plain;
    try {
      plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:fromB64(value.iv)},key,fromB64(value.ciphertext));
      return JSON.parse(decoder.decode(plain));
    } catch (_) {
      throw new Error('No se pudo descifrar la base local de ASISTIA. No borres los datos del sitio; restaura un respaldo válido.');
    }
  }
  async function writeRaw(store, method, value) {
    const db=await openDB();
    try {
      const tx=db.transaction(store,'readwrite');
      const done=new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
      const req=requestResult(tx.objectStore(store)[method](value));
      const [result]=await Promise.all([req,done]);
      return result;
    } finally { db.close(); }
  }
  async function get(store, key) {
    const db = await openDB();
    let stored;
    try {
      const tx = db.transaction(store, 'readonly');
      stored = await requestResult(tx.objectStore(store).get(key));
    } finally { db.close(); }
    const value=await decodeStored(store,stored);
    // One-time migration of legacy plaintext entries to encrypted envelopes.
    if (stored && ENCRYPTED_STORES.has(store) && stored.__asistiaEncrypted!==true) await put(store,value);
    return value;
  }
  async function all(store) {
    const db = await openDB();
    let stored;
    try {
      const tx = db.transaction(store, 'readonly');
      stored = await requestResult(tx.objectStore(store).getAll());
    } finally { db.close(); }
    const values=await Promise.all(stored.map(item=>decodeStored(store,item)));
    if (ENCRYPTED_STORES.has(store)) {
      const legacy=stored.filter(item=>item && item.__asistiaEncrypted!==true);
      for (const item of legacy) await put(store,item);
    }
    return values;
  }
  async function put(store, value) {
    const stored=await encodeStored(store,value);
    return writeRaw(store,'put',stored);
  }
  async function add(store, value) {
    const stored=await encodeStored(store,value);
    return writeRaw(store,'add',stored);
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
    const key='admin-login-attempts';
    const state=await get('meta',key)||{attempts:0,lockUntil:0};
    const now=Date.now();
    if(state.lockUntil>now)throw new Error('Acceso administrativo temporalmente bloqueado por intentos fallidos. Espera cinco minutos.');
    const cfg=await settings();
    const valid=!!(cfg&&await verifyPasswordRecord(pin,cfg.admin));
    if(valid){await put('meta',{key,attempts:0,lockUntil:0,updatedAt:new Date().toISOString()});return true;}
    const attempts=(Number(state.attempts)||0)+1;
    const locked=attempts>=5;
    await put('meta',{key,attempts:locked?0:attempts,lockUntil:locked?now+5*60*1000:0,updatedAt:new Date().toISOString()});
    if(locked)throw new Error('Acceso administrativo bloqueado durante cinco minutos por cinco intentos fallidos.');
    return false;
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
    const { pin, biometric, faceTemplate, ...safe } = employee;
    return { ...safe, hasFaceRecognition: !!(faceTemplate && (faceTemplate.encrypted === true || (Array.isArray(faceTemplate.descriptors) && faceTemplate.descriptors.length >= 3))) };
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
    const no=String(employeeNo||'').trim().toUpperCase();
    const key='employee-login-attempts:'+no;
    const state=await get('meta',key)||{attempts:0,lockUntil:0};
    const now=Date.now();
    if(state.lockUntil>now)throw new Error('Acceso temporalmente bloqueado por intentos fallidos. Espera cinco minutos.');
    const employee=await employeeByNo(no);
    const valid=!!(employee&&await verifyPasswordRecord(pin,employee.pin));
    if(valid){await put('meta',{key,attempts:0,lockUntil:0,updatedAt:new Date().toISOString()});return publicEmployee(employee);}
    const attempts=(Number(state.attempts)||0)+1;
    const locked=attempts>=5;
    await put('meta',{key,attempts:locked?0:attempts,lockUntil:locked?now+5*60*1000:0,updatedAt:new Date().toISOString()});
    if(locked)throw new Error('Acceso de este número de empleado bloqueado durante cinco minutos por cinco intentos fallidos.');
    return null;
  }
  async function setEmployeePin(employeeId, pin, adminPin) {
    if (!(await loginAdmin(adminPin))) throw new Error('PIN de administrador incorrecto.');
    const employee = await get('employees', employeeId);
    if (!employee) throw new Error('Empleado no encontrado.');
    employee.pin = await makePasswordRecord(pin);
    employee.biometric = null;
    employee.faceTemplate = null;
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
    employee.faceTemplate = null;
    await put('employees', employee);
    await logAudit('employee_pin_changed', 'El empleado ' + employee.employeeNo + ' actualizó su PIN');
  }

  async function getDailyRecords(employeeId, day = localDay()) {
    return (await all('records')).filter(r => r.employeeId === employeeId && r.day === day).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  function nextActions(records) {
    if (!records.length) return ['entrada'];
    const last = records.slice().sort((a,b)=>new Date(a.createdAt||a.originalAt)-new Date(b.createdAt||b.originalAt)).at(-1).type;
    if (last === 'salida') return ['entrada'];
    if (last === 'entrada' || last === 'fin_comida') return ['inicio_comida', 'salida'];
    if (last === 'inicio_comida') return ['fin_comida'];
    return [];
  }
  async function recordAttendance(employeeId, type) {
    const employee = await get('employees', employeeId);
    if (!employee || !employee.active) throw new Error('Empleado inactivo o no encontrado.');
    const instant = new Date();
    const day = localDay(instant);
    const record = {
      id: uuid(), employeeId, employeeNo: employee.employeeNo, employeeName: employee.name,
      type, day, createdAt: instant.toISOString(),
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'local',
      utcOffsetMinutes: instant.getTimezoneOffset(), clockSource: 'reloj del dispositivo',
      device: 'ASISTIA Móvil', immutable: true
    };
    const storedRecord = await encodeStored('records', record);
    const alternativeRecords = window.AsistiaCompliance && typeof window.AsistiaCompliance.alternatives === 'function'
      ? (await window.AsistiaCompliance.alternatives()).filter(item=>item.employeeId===employeeId)
      : [];
    const db = await openDB();
    try {
      const tx = db.transaction('records', 'readwrite');
      let validationError = null;
      const done = new Promise((resolve, reject) => {
        tx.oncomplete = resolve;
        tx.onerror = () => reject(validationError || tx.error);
        tx.onabort = () => reject(validationError || tx.error || new Error('No se pudo guardar el movimiento.'));
      });
      const request = tx.objectStore('records').index('employeeId').getAll(employeeId);
      request.onsuccess = () => {
        const current = request.result
          .concat(alternativeRecords.map(item=>Object.assign({},item,{createdAt:item.originalAt,day:item.originalDay,alternative:true})))
          .sort((a,b) => a.createdAt.localeCompare(b.createdAt));
        const latest=current[current.length-1];
        if(latest && Date.parse(record.createdAt)<=Date.parse(latest.createdAt)){
          validationError=new Error('La hora del dispositivo no avanza respecto de la última marcación. Corrige el reloj antes de registrar o documenta la incidencia por el procedimiento alternativo.');
          tx.abort();
          return;
        }
        if (!nextActions(current).includes(type)) {
          validationError = new Error('Ese movimiento no corresponde al estado actual de la jornada.');
          tx.abort();
          return;
        }
        tx.objectStore('records').add(storedRecord);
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
    let record = await get('records', recordId);
    if (!record && window.AsistiaCompliance) {
      const alternatives = await window.AsistiaCompliance.alternatives();
      const alt = alternatives.find(x => x.id === recordId);
      if (alt) record = Object.assign({}, alt, { createdAt:alt.originalAt, day:alt.originalDay });
    }
    const employee = await get('employees', employeeId);
    if (!record || !employee || record.employeeId !== employeeId) throw new Error('No se encontró el registro seleccionado.');
    const recordDate = new Date(record.createdAt);
    const deadline = new Date(recordDate.getFullYear(),recordDate.getMonth(),recordDate.getDate()+15,23,59,59,999).getTime();
    const now = Date.now();
    if (!Number.isFinite(recordDate.getTime()) || now < recordDate.getTime() || now > deadline) throw new Error('El plazo de 15 días siguientes para solicitar aclaración de este registro ha concluido.');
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

  // Reconocimiento facial local: se guardan descriptores numéricos, nunca fotos ni vídeo.
  // La comparación se realiza 1:1 contra el número de empleado indicado.
  function faceDistance(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 128 || b.length !== 128) return Infinity;
    let sum = 0;
    for (let i = 0; i < 128; i++) { const d = Number(a[i]) - Number(b[i]); sum += d * d; }
    return Math.sqrt(sum);
  }

  async function biometricEncryptionKey() {
    const saved = await get('meta', 'biometric-encryption-key');
    if (saved && saved.value) return saved.value;
    const key = await crypto.subtle.generateKey({ name:'AES-GCM', length:256 }, false, ['encrypt','decrypt']);
    await put('meta', { key:'biometric-encryption-key', value:key });
    return key;
  }
  async function encryptFaceTemplate(template) {
    const key = await biometricEncryptionKey();
    const iv = randomBytes(12);
    const plaintext = encoder.encode(JSON.stringify(template));
    const ciphertext = await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, plaintext);
    return { version:2, encrypted:true, algorithm:'AES-GCM-256', iv:toB64(iv), data:toB64(new Uint8Array(ciphertext)), enrolledAt:template.enrolledAt, consentAt:template.consentAt, consentNoticeVersion:template.consentNoticeVersion, purpose:template.purpose, model:template.model };
  }
  async function decryptFaceTemplate(stored) {
    if (!stored) return null;
    if (!stored.encrypted) return stored; // Legacy template: retained only for migration compatibility.
    const key = await biometricEncryptionKey();
    const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:fromB64(stored.iv) }, key, fromB64(stored.data));
    return JSON.parse(decoder.decode(plain));
  }

  async function registerFace(employeeId, descriptors, employeePin, noticeInfo = null) {
    const employee = await get('employees', employeeId);
    if (!employee || !employee.active) throw new Error('Empleado no disponible.');
    if (!employeePin || !(await verifyPasswordRecord(employeePin, employee.pin))) {
      throw new Error('El empleado debe confirmar su identidad con su PIN actual.');
    }
    if (!Array.isArray(descriptors) || descriptors.length !== 4) {
      throw new Error('El registro facial debe contener exactamente cuatro muestras.');
    }
    const clean = descriptors.map(d => Array.from(d || [], Number));
    if (clean.some(d => d.length !== 128 || d.some(n => !Number.isFinite(n)))) {
      throw new Error('Las muestras faciales no tienen un formato válido. Intenta registrarlas otra vez.');
    }
    for (let i = 0; i < clean.length; i++) for (let j = i + 1; j < clean.length; j++) {
      if (faceDistance(clean[i], clean[j]) > 0.58) {
        throw new Error('Las muestras no parecen corresponder al mismo rostro. Repite el registro con buena iluminación.');
      }
    }
    const now = new Date().toISOString();
    employee.faceTemplate = await encryptFaceTemplate({ version:1, descriptors:clean, threshold:0.52, enrolledAt:now, consentAt:now, consentNoticeVersion:String(noticeInfo && noticeInfo.version || 'ASISTIA-AVISO-BIOMETRICO-2026-12-17'), consentNoticeHash:String(noticeInfo && noticeInfo.hash || ''), purpose:'Autenticación 1:1 para registro de jornada laboral', model:'face-api.js-0.22.2' });
    employee.biometric = null;
    await put('employees', employee);
    await logAudit('face_registered', 'Plantilla facial local registrada para ' + employee.employeeNo);
    return true;
  }

  async function verifyFace(employeeNo, descriptor) {
    const employee = await employeeByNo(employeeNo);
    if (!employee || !employee.faceTemplate || !(employee.faceTemplate.encrypted === true || employee.faceTemplate.version === 1)) {
      throw new Error('Este empleado no tiene un rostro registrado. Entra con tu PIN o solicita el alta facial.');
    }
    const probe = Array.from(descriptor || [], Number);
    if (probe.length !== 128 || probe.some(n => !Number.isFinite(n))) throw new Error('No se pudo leer el rostro. Intenta de nuevo.');
    const template = await decryptFaceTemplate(employee.faceTemplate);
    const refs = template && template.descriptors || [];
    const best = refs.reduce((min, ref) => Math.min(min, faceDistance(probe, ref)), Infinity);
    const threshold = Number(template && template.threshold) || 0.52;
    if (best > threshold) {
      await logAudit('face_login_rejected', 'Intento facial no coincidente para ' + employee.employeeNo);
      throw new Error('El rostro no coincide con el empleado. Ajusta la luz o utiliza tu PIN personal.');
    }
    await logAudit('face_login', 'Acceso facial verificado para ' + employee.employeeNo);
    return publicEmployee(employee);
  }

  async function removeFace(employeeId, adminPin) {
    if (!(await loginAdmin(adminPin))) throw new Error('PIN de administrador incorrecto.');
    const employee = await get('employees', employeeId);
    if (!employee) throw new Error('Empleado no encontrado.');
    employee.faceTemplate = null; employee.biometric = null;
    await put('employees', employee);
    await logAudit('face_removed', 'Se eliminó la plantilla facial de ' + employee.employeeNo);
  }

  async function removeOwnFace(employeeId, employeePin) {
    const employee = await get('employees', employeeId);
    if (!employee || !(await verifyPasswordRecord(employeePin, employee.pin))) throw new Error('PIN personal incorrecto.');
    employee.faceTemplate = null; employee.biometric = null;
    await put('employees', employee);
    await logAudit('face_removed_by_employee', 'El empleado eliminó su plantilla facial: ' + employee.employeeNo);
  }

  async function backup(password) {
    if (String(password || '').length < 10) throw new Error('La contraseña del respaldo debe tener al menos 10 caracteres.');
    const [meta, storedEmployees, records, clarifications, audit] = await Promise.all([all('meta'), all('employees'), all('records'), all('clarifications'), all('audit')]);
    const safeMeta = meta.filter(x => !['biometric-encryption-key','core-data-key'].includes(x.key));
    const employees = await Promise.all(storedEmployees.map(async employee => {
      const copy = Object.assign({}, employee);
      if (copy.faceTemplate && copy.faceTemplate.encrypted) copy.faceTemplate = await decryptFaceTemplate(copy.faceTemplate);
      return copy;
    }));
    const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), meta:safeMeta, employees, records, clarifications, audit });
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
    // Preserve or create device-local, non-exportable keys. Backups contain plaintext only inside the password-encrypted payload.
    await biometricEncryptionKey();
    await coreDataKey();
    const localBiometricKey = await get('meta', 'biometric-encryption-key');
    const localCoreKey = await get('meta', 'core-data-key');
    p.meta = p.meta.filter(x => !['biometric-encryption-key','core-data-key'].includes(x.key));
    if (localBiometricKey) p.meta.push(localBiometricKey);
    if (localCoreKey) p.meta.push(localCoreKey);
    p.employees = await Promise.all(p.employees.map(async employee => {
      const copy = Object.assign({}, employee);
      if (copy.faceTemplate && !copy.faceTemplate.encrypted) copy.faceTemplate = await encryptFaceTemplate(copy.faceTemplate);
      return copy;
    }));
    const stored = {
      meta:p.meta,
      employees:await Promise.all(p.employees.map(item=>encodeStored('employees',item))),
      records:await Promise.all(p.records.map(item=>encodeStored('records',item))),
      clarifications:await Promise.all(p.clarifications.map(item=>encodeStored('clarifications',item))),
      audit:await Promise.all(p.audit.map(item=>encodeStored('audit',item)))
    };
    const db = await openDB();
    try {
      const tx = db.transaction(['meta', 'employees', 'records', 'clarifications', 'audit'], 'readwrite');
      const done = new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      for (const name of ['meta', 'employees', 'records', 'clarifications', 'audit']) {
        const store = tx.objectStore(name);
        store.clear();
        for (const item of stored[name]) store.put(item);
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
    registerFace, verifyFace, removeFace, removeOwnFace,
    backup, restoreBackup, exportJSON, localDay, publicEmployee
  };
})();