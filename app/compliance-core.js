'use strict';
(() => {
  const DB_NAME = 'asistia-mobile-compliance';
  const DB_VERSION = 1;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let dbPromise;
  let ledgerQueue = Promise.resolve();

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('vault')) db.createObjectStore('vault', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('No se pudo abrir la bóveda de cumplimiento.'));
    });
    return dbPromise;
  }
  async function request(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Error de almacenamiento seguro.'));
    });
  }
  async function metaGet(key) {
    const db = await openDB();
    return request(db.transaction('meta', 'readonly').objectStore('meta').get(key));
  }
  async function metaPut(value) {
    const db = await openDB();
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put(value);
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  }
  let vaultKeyPromise = null;
  let signingKeysPromise = null;
  async function vaultKey() {
    if (vaultKeyPromise) return vaultKeyPromise;
    vaultKeyPromise = (async () => {
      const saved = await metaGet('vault-key');
      if (saved && saved.value) return saved.value;
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await metaPut({ key: 'vault-key', value: key });
      return key;
    })().catch(error => { vaultKeyPromise = null; throw error; });
    return vaultKeyPromise;
  }
  async function signingKeys() {
    if (signingKeysPromise) return signingKeysPromise;
    signingKeysPromise = (async () => {
      const saved = await metaGet('signing-keys');
      if (saved && saved.privateKey && saved.publicKey && saved.publicKeyBytes) return saved;
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      const publicBytes = new Uint8Array(await crypto.subtle.exportKey('spki', pair.publicKey));
      const record = { key: 'signing-keys', privateKey: pair.privateKey, publicKey: pair.publicKey, publicKeyBytes: toB64(publicBytes) };
      await metaPut(record);
      return record;
    })().catch(error => { signingKeysPromise = null; throw error; });
    return signingKeysPromise;
  }
  function randomBytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b; }
  function toB64(bytes) {
    let raw = '';
    for (let i = 0; i < bytes.length; i++) raw += String.fromCharCode(bytes[i]);
    return btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }
  function fromB64(value) {
    const raw = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    const s = atob(raw + '='.repeat((4 - raw.length % 4) % 4));
    return Uint8Array.from(s, c => c.charCodeAt(0));
  }
  async function save(kind, object) {
    const id = kind + ':' + (object.id || object.employeeId || object.key || crypto.randomUUID());
    const payload = JSON.stringify({ kind, object: Object.assign({}, object, { id: object.id || id }) });
    const iv = randomBytes(12);
    const key = await vaultKey();
    const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, enc.encode(payload));
    const db = await openDB();
    const tx = db.transaction('vault', 'readwrite');
    tx.objectStore('vault').put({ id, iv: toB64(iv), ciphertext: toB64(new Uint8Array(ciphertext)), savedAt: new Date().toISOString() });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
    return id;
  }
  async function list(kind) {
    const db = await openDB();
    const raw = await request(db.transaction('vault', 'readonly').objectStore('vault').getAll());
    const key = await vaultKey();
    const result = [];
    for (const row of raw) {
      try {
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(row.iv) }, key, fromB64(row.ciphertext));
        const item = JSON.parse(dec.decode(plain));
        if (!kind || item.kind === kind) result.push(item.object);
      } catch (error) {
        throw new Error('La bóveda detectó un dato ilegible o alterado. No se exportará como íntegro.');
      }
    }
    return result;
  }
  async function get(kind, id) {
    const items = await list(kind);
    return items.find(x => x.id === id || x.employeeId === id || x.key === id) || null;
  }
  async function removeAll() {
    const db = await openDB();
    const tx = db.transaction('vault', 'readwrite');
    tx.objectStore('vault').clear();
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
  }
  function localDateTimeValue(date) {
    const d = date || new Date();
    const p = n => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function validCurp(value) {
    return /^[A-Z][AEIOUX][A-Z]{2}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[HM][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/.test(String(value || '').trim().toUpperCase());
  }
  async function appendLedger(action, payload, actor) {
    ledgerQueue = ledgerQueue.catch(() => {}).then(async () => {
      const current = (await list('ledger')).sort((a, b) => a.seq - b.seq);
      const keys = await signingKeys();
      const event = { action: String(action), payload: payload || {}, actor: actor || 'sistema' };
      const body = { seq: current.length + 1, previousHash: current.length ? current[current.length - 1].hash : 'GENESIS', event, createdAt: new Date().toISOString() };
      const hash = toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(body)))));
      const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, enc.encode(hash));
      const entry = Object.assign({}, body, { hash, signature: toB64(new Uint8Array(signature)), publicKey: keys.publicKeyBytes });
      await save('ledger', entry);
      return entry;
    });
    return ledgerQueue;
  }
  async function verifyLedger() {
    const entries = (await list('ledger')).sort((a, b) => a.seq - b.seq);
    let previous = 'GENESIS';
    const results = [];
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const body = { seq: e.seq, previousHash: e.previousHash, event: e.event, createdAt: e.createdAt };
      const computed = toB64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(JSON.stringify(body)))));
      let validSignature = false;
      try {
        const key = await crypto.subtle.importKey('spki', fromB64(e.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
        validSignature = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, fromB64(e.signature), enc.encode(e.hash));
      } catch (_) { validSignature = false; }
      const valid = e.seq === i + 1 && e.previousHash === previous && e.hash === computed && validSignature;
      results.push({ seq: e.seq, valid, validSignature, action: e.event && e.event.action, createdAt: e.createdAt });
      previous = e.hash;
    }
    return { valid: results.every(x => x.valid), count: entries.length, brokenAt: (results.find(x => !x.valid) || {}).seq || null, results };
  }
  async function company() { return await get('company', 'company') || { id: 'company', legalName: '', rfc: '', employerRegistration: '', workCenter: '', address: '', state: '', privacyContact:'', privacyEmail:'', privacyPhone:'', privacyRetention:'Los registros de jornada se conservarán como mínimo durante el último año y un año después de terminar la relación laboral. Los demás datos se conservarán por el plazo legal aplicable y se bloquearán o suprimirán al concluir su finalidad, sujeto a las responsabilidades y prescripciones legales.', privacyBiometricRetention:'La plantilla biométrica se conservará sólo mientras sea necesaria para la finalidad, exista relación laboral y se mantenga el consentimiento. Se eliminará al revocarse el consentimiento o concluir la finalidad, salvo obligación legal específica.', privacyTransfers:'No se realizan transferencias ordinarias mediante la aplicación. Los registros podrán entregarse a autoridades laborales, jurisdiccionales o competentes cuando exista obligación o requerimiento legal.', privacyLimits:'Para limitar uso o divulgación, envíe solicitud al contacto de privacidad señalado en este aviso.', privacyChanges:'Los cambios se comunicarán mediante correo electrónico y aviso interno; la versión vigente estará disponible en el centro de trabajo.', privacyRevocationProcedure:'Para retirar el consentimiento biométrico, comuníquese con el área de privacidad por correo o teléfono. La revocación no impide utilizar el número de empleado y PIN.', privacyNoticeVersion: 'ASISTIA-AVISO-PRIVACIDAD-2026-12-17' }; }
  async function saveCompany(data) {
    const previousCompany = await company();
    const v = Object.assign({}, previousCompany, data || {});
    v.legalName = String(v.legalName || '').trim().slice(0, 160);
    v.rfc = String(v.rfc || '').trim().toUpperCase();
    v.employerRegistration = String(v.employerRegistration || '').trim().toUpperCase();
    v.workCenter = String(v.workCenter || '').trim().slice(0,150);
    v.centerEmployeeCount = v.centerEmployeeCount === '' || v.centerEmployeeCount === null || v.centerEmployeeCount === undefined ? null : Math.floor(Number(v.centerEmployeeCount));
    if (v.centerEmployeeCount !== null && (!Number.isInteger(v.centerEmployeeCount) || v.centerEmployeeCount < 1 || v.centerEmployeeCount > 100000)) throw new Error('Indica un número válido de 1 a 100,000 personas trabajadoras en este centro.');
    v.address = String(v.address || '').trim().slice(0,240);
    for (const key of ['privacyContact','privacyEmail','privacyPhone','privacyRetention','privacyBiometricRetention','privacyTransfers','privacyLimits','privacyChanges','privacyRevocationProcedure']) v[key] = String(v[key] || '').trim();
    if (!v.legalName) throw new Error('Captura la razón social o nombre de la persona empleadora.');
    if (!v.rfc && !v.employerRegistration) throw new Error('Captura el RFC o el registro patronal.');
    if (!v.workCenter) throw new Error('Captura el centro de trabajo que aparecerá en el aviso de privacidad.');
    if (!v.address) throw new Error('Captura el domicilio del responsable del tratamiento.');
    if (!v.privacyContact || !v.privacyEmail || !v.privacyPhone) throw new Error('Completa el contacto responsable de privacidad, correo y teléfono para los derechos ARCO.');
    if (['privacyRetention','privacyBiometricRetention','privacyTransfers','privacyLimits','privacyChanges','privacyRevocationProcedure'].some(key=>!v[key])) throw new Error('Completa todos los apartados de conservación, transferencias, limitación, cambios y revocación del aviso.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.privacyEmail)) throw new Error('El correo de privacidad no tiene un formato válido.');
    if (v.rfc && !/^[A-Z&Ñ]{3,4}\d{6}[A-Z0-9]{3}$/.test(v.rfc)) throw new Error('El RFC no tiene un formato válido.');
    v.updatedAt = new Date().toISOString();
    await save('company', v);
    await appendLedger('company_profile_updated', { legalName: v.legalName, rfc: v.rfc, employerRegistration: v.employerRegistration });
    const noticeFields=['legalName','rfc','employerRegistration','workCenter','address','privacyContact','privacyEmail','privacyPhone','privacyRetention','privacyBiometricRetention','privacyTransfers','privacyLimits','privacyChanges','privacyRevocationProcedure'];
    if (noticeFields.some(key=>String(previousCompany[key]||'')!==String(v[key]||''))) await invalidatePrivacyNotice('Cambió la información del responsable o el tratamiento descrito en el aviso.');
    return v;
  }
  async function profile(employeeId) { return await get('employee-profile', employeeId) || { id: employeeId, employeeId, curp: '', position: '', hireDate: '', dailyMinutes: 480, workCenter: '', contractType: '', separationDate: '' }; }
  async function saveProfile(employeeId, data, employee) {
    const old = await profile(employeeId);
    const v = Object.assign(old, data || {});
    v.employeeId = employeeId;
    v.employeeNo = employee && employee.employeeNo || v.employeeNo || '';
    v.employeeName = employee && employee.name || v.employeeName || '';
    v.curp = String(v.curp || '').trim().toUpperCase();
    v.position = String(v.position || '').trim().slice(0, 100);
    v.hireDate = String(v.hireDate || '');
    v.dailyMinutes = Math.max(0, Math.min(1440, Number(v.dailyMinutes) || 480));
    v.separationDate = String(v.separationDate || '');
    v.exemptionReason = String(v.exemptionReason || '');
    v.exceptionEvidence = String(v.exceptionEvidence || '').trim().slice(0,500);
    v.autonomyConfirmed = data && (data.autonomyConfirmed === true || data.autonomyConfirmed === 'on') ? true : false;
    v.voluntaryElectronicRecord = data && (data.voluntaryElectronicRecord === true || data.voluntaryElectronicRecord === 'on') ? true : false;
    const allowedExemptions=['buques','tripulaciones_aeronauticas','ferrocarrilero','autotransporte','maniobras_servicio_publico','deportistas_profesionales','artistas_interpretes','trabajo_domicilio','trabajadoras_hogar','industria_familiar','mineria_prospeccion_preparacion','plataformas_maritimas','agentes_comercio_exterior','confianza_autonomia'];
    if(v.exemptionReason && !allowedExemptions.includes(v.exemptionReason)) throw new Error('La excepción seleccionada no es válida.');
    if(v.exemptionReason && v.exceptionEvidence.length<8) throw new Error('Documenta el fundamento y evidencia de la excepción (mínimo 8 caracteres).');
    if(v.exemptionReason==='confianza_autonomia' && !v.autonomyConfirmed) throw new Error('La excepción de confianza exige confirmar autonomía efectiva para organizar el tiempo de trabajo.');
    if(v.exemptionReason && !v.voluntaryElectronicRecord) v.electronicRegistrationStatus='excepted';
    else v.electronicRegistrationStatus=v.exemptionReason?'voluntary':'required';
    if (v.curp && !validCurp(v.curp)) throw new Error('La CURP no tiene el formato de 18 caracteres esperado.');
    if (v.position.length > 100) throw new Error('El puesto es demasiado largo.');
    v.updatedAt = new Date().toISOString();
    await save('employee-profile', v);
    await appendLedger('employee_legal_profile_updated', { employeeId, employeeNo: v.employeeNo, hasCurp: !!v.curp, position: v.position });
    return v;
  }
  async function profiles() { return list('employee-profile'); }
  async function currentPrivacyNotice() {
    const item=await get('privacy-notice-current','privacy-notice-current');
    return item && /^[a-f0-9]{64}$/.test(String(item.hash||'')) ? item : null;
  }
  async function invalidatePrivacyNotice(reason) {
    const previous=await currentPrivacyNotice();
    if(!previous) return false;
    await save('privacy-notice-current',{id:'privacy-notice-current',hash:'',version:previous.version,invalidatedAt:new Date().toISOString(),reason:String(reason||'Actualización del aviso')});
    const checklistData=await checklist();
    checklistData.privacyNoticeDelivered=false;
    checklistData.privacyNoticeDeliveredAt=null;
    checklistData.privacyNoticeHash=null;
    await save('implementation',checklistData);
    await appendLedger('privacy_notice_invalidated',{previousHash:previous.hash,reason:String(reason||'Actualización del aviso')},'administración');
    return true;
  }
  async function registerPrivacyNoticeHash(hash, metadata = {}) {
    const clean=String(hash||'').toLowerCase();
    if(!/^[a-f0-9]{64}$/.test(clean)) throw new Error('La huella del aviso de privacidad no es válida.');
    const previous=await currentPrivacyNotice();
    if(previous && previous.hash!==clean) await invalidatePrivacyNotice('Se sustituyó el documento de aviso de privacidad.');
    const item={id:'privacy-notice-current',hash:clean,version:'ASISTIA-AVISO-PRIVACIDAD',generatedAt:new Date().toISOString(),fileName:String(metadata.fileName||'aviso-privacidad'),mimeType:String(metadata.mimeType||'text/html'),fileSize:Number(metadata.fileSize)||0,source:String(metadata.source||'documento-final')};
    await save('privacy-notice-current',item);
    await appendLedger('privacy_notice_draft_generated',item,'administración');
    return item;
  }
  async function noticeAcknowledgements() { return list('notice-ack'); }
  async function hasNoticeAcknowledged(employeeId) {
    const [listItems,current] = await Promise.all([list('notice-ack'),currentPrivacyNotice()]);
    return !!(current && listItems.some(x=>x.employeeId===employeeId&&x.noticeHash===current.hash));
  }
  async function acknowledgePrivacyNotice(employeeId) {
    const employer = await company();
    const setup = await checklist();
    if (!employer.legalName || (!employer.rfc && !employer.employerRegistration) || !employer.address || !employer.privacyContact || !employer.privacyEmail || !employer.privacyPhone) throw new Error('Administración debe completar la identidad y el contacto de privacidad antes de confirmar la entrega.');
    const currentNotice = await currentPrivacyNotice();
    if (!setup.privacyNoticeDelivered || !currentNotice) throw new Error('Genera el aviso completo, entrégalo y registra la entrega en Ajustes antes de solicitar acuse individual.');
    const auth = window.__asistiaAuthContext;
    if (!auth || auth.employeeId !== employeeId || !['PIN','facial'].includes(auth.method)) throw new Error('Vuelve a identificarte con tu PIN antes de confirmar la recepción del aviso.');
    const already = await hasNoticeAcknowledged(employeeId);
    if (already) return true;
    const C = window.AsistiaCore;
    const employee = (await C.employees()).find(x=>x.id===employeeId);
    if (!employee) throw new Error('No se encontró a la persona trabajadora.');
    const item = { id:crypto.randomUUID(), employeeId, employeeNo:employee.employeeNo, employeeName:employee.name, noticeVersion:currentNotice.version, noticeHash:currentNotice.hash, deliveredAt:new Date().toISOString(), acknowledgementMethod:'sesión autenticada con PIN + confirmación expresa', status:'recibido' };
    await save('notice-ack',item);
    await appendLedger('privacy_notice_acknowledged',item,'trabajador:'+employee.employeeNo);
    return true;
  }
    async function workMode(employeeId) { const v = await get('work-mode', employeeId); return v && v.mode || 'presencial'; }
  async function setWorkMode(employeeId, mode) {
    if (!['presencial', 'teletrabajo'].includes(mode)) throw new Error('Modalidad de trabajo no válida.');
    const v = { id: employeeId, employeeId, mode, updatedAt: new Date().toISOString() };
    await save('work-mode', v);
    await appendLedger('work_mode_changed', v, 'trabajador');
    return v;
  }
  async function addAlternative(data, employee, actor) {
    if (!employee || !employee.id) throw new Error('Selecciona una persona trabajadora válida.');
    const originalAt = new Date(data.originalAt);
    if (!Number.isFinite(originalAt.getTime())) throw new Error('La fecha y hora original no son válidas.');
    const type = String(data.type || '');
    if (!['entrada', 'inicio_comida', 'fin_comida', 'salida'].includes(type)) throw new Error('Tipo de movimiento alternativo no válido.');
    if (originalAt.getTime() > Date.now()) throw new Error('La hora original no puede estar en el futuro.');
    const C = window.AsistiaCore;
    const day = originalAt.getFullYear()+'-'+String(originalAt.getMonth()+1).padStart(2,'0')+'-'+String(originalAt.getDate()).padStart(2,'0');
    const timeline = (await C.employeeRecords(employee.id)).slice().sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    const duplicate = timeline.some(e=>new Date(e.createdAt||e.originalAt).getTime()===originalAt.getTime());
    if (duplicate) throw new Error('Ya existe un movimiento en esa fecha y hora. Utiliza una aclaración para documentar el caso.');
    if (timeline.some(e=>new Date(e.createdAt||e.originalAt).getTime()>originalAt.getTime())) throw new Error('No se puede insertar el registro alternativo antes de movimientos ya registrados. Utiliza una aclaración para documentar el caso.');
    const preceding = timeline.filter(e=>new Date(e.createdAt||e.originalAt).getTime()<originalAt.getTime());
    if (!C.nextActions(preceding).includes(type)) throw new Error('El movimiento alternativo no corresponde a la secuencia de la jornada, incluidos los turnos que cruzan medianoche.');
    const reason = String(data.reason || '').trim();
    if (reason.length < 10) throw new Error('Explica la causa del registro alternativo (mínimo 10 caracteres).');
    const item = {
      id: crypto.randomUUID(), employeeId: employee.id, employeeNo: employee.employeeNo, employeeName: employee.name,
      type, originalAt: originalAt.toISOString(), originalDay: originalAt.getFullYear() + '-' + String(originalAt.getMonth()+1).padStart(2,'0') + '-' + String(originalAt.getDate()).padStart(2,'0'),
      capturedAt: new Date().toISOString(), reason, actor: actor || 'administración',
      method: 'registro alternativo', workMode: await workMode(employee.id), immutable: true
    };
    await save('alternative', item);
    await appendLedger('alternative_record_added', item, actor || 'administración');
    return item;
  }
  async function addIncident(data, employee, actor) {
    if (!employee || !employee.id) throw new Error('Selecciona una persona trabajadora.');
    const startDate = String(data.startDate || '');
    const endDate = String(data.endDate || startDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || endDate < startDate) throw new Error('Revisa el periodo de la incidencia.');
    const category = String(data.category || '');
    const allowed = ['omision_marcacion','falla_tecnica','inasistencia_justificada','vacaciones','incapacidad','comision','descanso','otra'];
    if (!allowed.includes(category)) throw new Error('Selecciona una categoría de incidencia.');
    const details = String(data.details || '').trim();
    if (details.length < 5) throw new Error('Describe la incidencia con al menos 5 caracteres.');
    const item = { id: crypto.randomUUID(), employeeId: employee.id, employeeNo: employee.employeeNo, employeeName: employee.name, category, startDate, endDate, details, createdAt: new Date().toISOString(), actor: actor || 'administración', immutable: true };
    await save('incident', item);
    await appendLedger('incident_registered', item, actor || 'administración');
    return item;
  }
  async function addCorrection(clarificationId, decision, details, actor) {
    const C = window.AsistiaCore;
    const clarification = (await C.clarifications()).find(x=>x.id===clarificationId);
    if(!clarification) throw new Error('No se encontró la solicitud de aclaración.');
    const note=String(details||'').trim();
    if(note.length<8) throw new Error('Describe la resolución o corrección (mínimo 8 caracteres).');
    if(!['aceptada','no_procede'].includes(decision)) throw new Error('Selecciona una resolución válida.');
    const record=(await C.allRecords()).find(x=>x.id===clarification.recordId);
    const item={id:crypto.randomUUID(),clarificationId,recordId:clarification.recordId,employeeId:clarification.employeeId,employeeNo:clarification.employeeNo,decision,details:note,originalRecordPreserved:true,originalRecordCreatedAt:record&&record.createdAt||null,createdAt:new Date().toISOString(),actor:actor||'administración'};
    await save('correction',item);
    await appendLedger('clarification_correction_added',item,actor||'administración');
    return item;
  }
  async function corrections() { return list('correction'); }
  async function addTraining(data, employees, actor) {
    const title = String(data.title || '').trim();
    const instructor = String(data.instructor || '').trim();
    const date = String(data.date || '');
    const employeeIds = Array.isArray(data.employeeIds) ? data.employeeIds : [];
    if (title.length < 4 || instructor.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !employeeIds.length) throw new Error('Completa tema, instructor, fecha y al menos una persona capacitada.');
    const people = employees.filter(e => employeeIds.includes(e.id)).map(e => ({ id: e.id, employeeNo: e.employeeNo, name: e.name }));
    const item = { id: crypto.randomUUID(), title, instructor, date, employees: people, createdAt: new Date().toISOString(), actor: actor || 'administración', immutable: true };
    await save('training', item);
    await appendLedger('training_registered', item, actor || 'administración');
    return item;
  }
  async function checklist() { return await get('implementation', 'implementation') || { id: 'implementation', contractUpdated: false, privacyNoticeDelivered: false, trainingCompleted: false, alternateProcedureDefined: false, backupResponsibleAssigned: false, lastReviewedAt: null }; }
  async function saveChecklist(data) {
    const v = Object.assign(await checklist(), data || {});
    if (v.privacyNoticeDelivered) {
      const currentNotice = await currentPrivacyNotice();
      if (!currentNotice) throw new Error('Genera primero el aviso de privacidad personalizado y descárgalo desde Ajustes.');
      const employer = await company();
      if (!employer.legalName || (!employer.rfc && !employer.employerRegistration) || !employer.address || !employer.privacyContact || !employer.privacyEmail || !employer.privacyPhone) throw new Error('Completa identidad patronal, domicilio y contacto de privacidad antes de marcar el aviso como entregado.');
      v.privacyNoticeVersion = currentNotice.version;
      v.privacyNoticeHash = currentNotice.hash;
      v.privacyNoticeDeliveredAt = new Date().toISOString();
    }
    v.lastReviewedAt = new Date().toISOString();
    await save('implementation', v);
    await appendLedger('implementation_checklist_updated', v);
    return v;
  }
  function minutesWorked(events, now) {
    const sorted = events.slice().sort((a,b) => new Date(a.at) - new Date(b.at));
    let open = null, total = 0;
    for (const e of sorted) {
      const t = new Date(e.at).getTime();
      if (e.type === 'entrada' || e.type === 'fin_comida') open = t;
      else if ((e.type === 'inicio_comida' || e.type === 'salida') && open !== null) {
        total += Math.max(0, t - open);
        open = null;
      }
    }
    if (open !== null) {
      const last = sorted[sorted.length - 1];
      const dayEnd = last && last.day ? new Date(last.day + 'T23:59:59.999').getTime() : (now || Date.now());
      total += Math.max(0, Math.min(now || Date.now(), dayEnd) - open);
    }
    return Math.floor(total / 60000);
  }
  async function hoursSummary(attendanceRecords) {
    const [profilesList, alternatives, mirrors] = await Promise.all([profiles(), list('alternative'), list('attendance-mirror')]);
    const mirrorById = new Map(mirrors.map(r => [r.id, r]));
    const profileById = new Map(profilesList.map(p => [p.employeeId, p]));
    const allEvents = (attendanceRecords || []).map(r => {
      const m=mirrorById.get(r.id);
      return { employeeId:r.employeeId, employeeNo:r.employeeNo, employeeName:r.employeeName, type:r.type, at:r.createdAt, source:'electrónico', workMode:m && m.workMode || 'presencial' };
    }).concat(alternatives.map(r => ({
      employeeId:r.employeeId, employeeNo:r.employeeNo, employeeName:r.employeeName,
      type:r.type, at:r.originalAt, source:'alternativo', workMode:r.workMode || 'presencial'
    })));
    const byEmployee=new Map();
    for(const event of allEvents){
      if(!byEmployee.has(event.employeeId))byEmployee.set(event.employeeId,[]);
      byEmployee.get(event.employeeId).push(event);
    }
    const now=Date.now(), sessions=[];
    for(const [employeeId,events] of byEmployee){
      events.sort((a,b)=>new Date(a.at)-new Date(b.at));
      let session=null, workStart=null;
      const closeSession=(endAt,incomplete)=>{
        if(!session)return;
        if(workStart!==null){
          session.workedMs+=Math.max(0,new Date(endAt).getTime()-new Date(workStart).getTime());
          workStart=null;
        }
        const profile=profileById.get(employeeId);
        const target=Math.max(0,Math.min(1440,Number(profile&&profile.dailyMinutes)||480));
        const worked=Math.floor(session.workedMs/60000);
        const start=new Date(session.startAt);
        sessions.push({
          employeeId,employeeNo:session.employeeNo,employeeName:session.employeeName,
          day:start.getFullYear()+'-'+String(start.getMonth()+1).padStart(2,'0')+'-'+String(start.getDate()).padStart(2,'0'),
          startAt:session.startAt,endAt:incomplete?null:endAt,
          endDay:incomplete?null:(()=>{const d=new Date(endAt);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');})(),
          workMode:session.workMode,
          workedMinutes:worked,ordinaryMinutes:Math.min(worked,target),
          overtimeMinutes:Math.max(0,worked-target),scheduledMinutes:target,incomplete
        });
        session=null;
      };
      for(const event of events){
        const at=new Date(event.at).getTime();
        if(!Number.isFinite(at))continue;
        if(event.type==='entrada'){
          if(session)closeSession(event.at,true);
          session={employeeNo:event.employeeNo,employeeName:event.employeeName,startAt:event.at,workMode:event.workMode,workedMs:0};
          workStart=event.at;
        }else if(event.type==='inicio_comida'&&session&&workStart!==null){
          session.workedMs+=Math.max(0,at-new Date(workStart).getTime());
          workStart=null;
        }else if(event.type==='fin_comida'&&session&&workStart===null){
          workStart=event.at;
        }else if(event.type==='salida'&&session){
          closeSession(event.at,false);
        }
      }
      if(session)closeSession(new Date(now).toISOString(),true);
    }
    return sessions.sort((a,b)=>b.startAt.localeCompare(a.startAt)||String(a.employeeName).localeCompare(b.employeeName));
  }
  async function addBackup(password, bundle) {
    if (String(password || '').length < 12) throw new Error('Usa una contraseña de al menos 12 caracteres para el respaldo integral.');
    const salt = randomBytes(16), iv = randomBytes(12);
    const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name:'PBKDF2', salt, iterations:300000, hash:'SHA-256' }, material, { name:'AES-GCM', length:256 }, false, ['encrypt']);
    const cipher = await crypto.subtle.encrypt({ name:'AES-GCM', iv }, key, enc.encode(JSON.stringify(bundle)));
    return { format:'ASISTIA-INTEGRAL-BACKUP', version:1, kdf:'PBKDF2-SHA256-300000', salt:toB64(salt), iv:toB64(iv), data:toB64(new Uint8Array(cipher)) };
  }
  async function readIntegralBackup(text, password) {
    let file;
    try { file = JSON.parse(text); } catch (_) { throw new Error('El archivo de respaldo no es JSON válido.'); }
    if (file.format !== 'ASISTIA-INTEGRAL-BACKUP' || file.version !== 1) throw new Error('No es un respaldo integral de ASISTIA.');
    const material = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name:'PBKDF2', salt:fromB64(file.salt), iterations:300000, hash:'SHA-256' }, material, { name:'AES-GCM', length:256 }, false, ['decrypt']);
    let data;
    try { data = await crypto.subtle.decrypt({ name:'AES-GCM', iv:fromB64(file.iv) }, key, fromB64(file.data)); }
    catch (_) { throw new Error('Contraseña incorrecta o respaldo dañado.'); }
    let bundle;
    try { bundle = JSON.parse(dec.decode(data)); } catch (_) { throw new Error('El contenido del respaldo no es JSON válido.'); }
    if (!bundle || bundle.format !== 'ASISTIA-INTEGRAL-BACKUP' || !bundle.coreBackup || !bundle.compliance || !Array.isArray(bundle.compliance.ledger) || !Array.isArray(bundle.compliance.vaultItems)) {
      throw new Error('El respaldo no contiene todas las estructuras de ASISTIA.');
    }
    if (!bundle.coreBackup.format || bundle.coreBackup.format !== 'ASISTIA-MOBILE-BACKUP') throw new Error('Falta el respaldo principal de asistencia.');
    if (bundle.compliance.vaultItems.some(x=>!x || typeof x.kind!=='string' || !x.object || typeof x.object!=='object')) throw new Error('La bóveda del respaldo contiene elementos inválidos.');
    return bundle;
  }
  async function restoreIntegralBackup(text, password) {
    const bundle = await readIntegralBackup(text, password);
    await removeAll();
    for (const pair of bundle.compliance.vaultItems) await save(pair.kind, pair.object);
    await appendLedger('integral_backup_restored', { restoredAt:new Date().toISOString(), previousLedgerCount:bundle.compliance.ledger.length });
    return bundle;
  }
  async function exportVaultItems() {
    const db = await openDB();
    const rows = await request(db.transaction('vault', 'readonly').objectStore('vault').getAll());
    const key = await vaultKey();
    const result = [];
    for (const row of rows) {
      const plain = await crypto.subtle.decrypt({ name:'AES-GCM', iv:fromB64(row.iv) }, key, fromB64(row.ciphertext));
      const item = JSON.parse(dec.decode(plain));
      result.push({ kind:item.kind, object:item.object });
    }
    return result;
  }
  async function registrationApplicability() {
    const employer=await company();
    const count=Number(employer.centerEmployeeCount)||0;
    if(!count)return {status:'pending',count:null,label:'Pendiente de clasificar',effectiveDate:null,mandatory:false,exempt:false};
    if(count<=10)return {status:'micro',count,label:'Microcentro de trabajo · 1 a 10 personas',effectiveDate:null,mandatory:false,exempt:true};
    if(count<=50)return {status:'small',count,label:'Pequeño · 11 a 50 personas',effectiveDate:'2030-01-01',mandatory:true,exempt:false};
    if(count<=250)return {status:'medium',count,label:'Mediano · 51 a 250 personas',effectiveDate:'2029-01-01',mandatory:true,exempt:false};
    return {status:'large',count,label:'Grande · 251 o más personas',effectiveDate:'2027-05-01',mandatory:true,exempt:false};
  }
  async function retentionSummary() {
    const [profilesList,employeesList]=await Promise.all([profiles(),window.AsistiaCore?window.AsistiaCore.employees():[]]);
    const profileById=new Map(profilesList.map(p=>[p.employeeId,p]));
    const today=localDateTimeValue().slice(0,10);
    const rows=employeesList.map(employee=>{
      const p=profileById.get(employee.id)||{};
      if(!p.separationDate)return {employeeId:employee.id,employeeNo:employee.employeeNo,employeeName:employee.name,status:employee.active?'active':'missing_separation_date',minimumRetentionUntil:null,retain:true};
      const date=new Date(p.separationDate+'T12:00:00');
      date.setFullYear(date.getFullYear()+1);
      const until=date.getFullYear()+'-'+String(date.getMonth()+1).padStart(2,'0')+'-'+String(date.getDate()).padStart(2,'0');
      return {employeeId:employee.id,employeeNo:employee.employeeNo,employeeName:employee.name,status:'separated',minimumRetentionUntil:until,retain:today<=until};
    });
    return {rule:'Conservar durante toda la relación laboral y al menos un año después de su terminación.',active:rows.filter(x=>x.status==='active').length,postTermination:rows.filter(x=>x.status==='separated'&&x.retain).length,reviewEligible:rows.filter(x=>x.status==='separated'&&!x.retain).length,missingSeparationDate:rows.filter(x=>x.status==='missing_separation_date').length,rows};
  }
  async function stats() {
    const [ledger, alt, incidents, trainings, profilesList, companyData, impl, applicabilityData, retention] = await Promise.all([list('ledger'),list('alternative'),list('incident'),list('training'),profiles(),company(),checklist(),registrationApplicability(),retentionSummary()]);
    return { ledgerCount:ledger.length, alternativeCount:alt.length, incidentCount:incidents.length, trainingCount:trainings.length, profileCount:profilesList.length, company:companyData, implementation:impl, applicability:applicabilityData, retention };
  }

  const api = { company, saveCompany, profile, profiles, saveProfile, workMode, setWorkMode, registerPrivacyNoticeHash, currentPrivacyNotice, invalidatePrivacyNotice, acknowledgePrivacyNotice, hasNoticeAcknowledged, noticeAcknowledgements, addAlternative, alternatives:() => list('alternative'), addIncident, incidents:() => list('incident'), addCorrection, corrections, addTraining, trainings:() => list('training'), checklist, saveChecklist, appendLedger, verifyLedger, hoursSummary, registrationApplicability, retentionSummary, addBackup, restoreIntegralBackup, exportVaultItems, attendanceMirrors:() => list('attendance-mirror'), readIntegralBackup, stats, localDateTimeValue, validCurp };
  window.AsistiaCompliance = api;

  const C = window.AsistiaCore;
  if (C) {
    const originalClarificationsList = C.clarifications.bind(C);
    C.clarifications = async employeeId => {
      const [items, correctionList] = await Promise.all([originalClarificationsList(employeeId), corrections()]);
      return items.map(item => Object.assign({},item,{ correction:correctionList.filter(c=>c.clarificationId===item.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt))[0]||null }));
    };
    const originalRegisterFace = C.registerFace.bind(C);
    C.registerFace = async (employeeId, descriptors, employeePin) => {
      const employer = await company();
      const setup = await checklist();
      if (!employer.legalName || (!employer.rfc && !employer.employerRegistration) || !employer.address || !employer.privacyContact || !employer.privacyEmail || !employer.privacyPhone) throw new Error('Completa primero la identidad patronal y el contacto de privacidad.');
      if (!setup.privacyNoticeDelivered || !(await hasNoticeAcknowledged(employeeId))) throw new Error('Antes de registrar biometría, entrega el aviso de privacidad y pide al trabajador confirmar su recepción en Mi jornada.');
      const employee = (await C.employees()).find(x=>x.id===employeeId);
      const notice = await currentPrivacyNotice();
      const result = await originalRegisterFace(employeeId, descriptors, employeePin, { version:notice.version, hash:notice.hash });
      await appendLedger('biometric_consent_recorded', {
        employeeId, employeeNo:employee && employee.employeeNo || '',
        consentAt:new Date().toISOString(),
        noticeVersion:notice.version,
        noticeHash:notice.hash,
        purpose:'Autenticación 1:1 para registro de jornada laboral',
        method:'PIN individual + confirmación expresa en pantalla',
        alternative:'PIN disponible'
      }, 'trabajador');
      return result;
    };
    const originalVerifyEmployee = C.verifyEmployee.bind(C);
    C.verifyEmployee = async (employeeNo, pin) => {
      const employee = await originalVerifyEmployee(employeeNo, pin);
      if (employee) window.__asistiaAuthContext = { employeeId:employee.id, employeeNo:employee.employeeNo, method:'PIN', verifiedAt:new Date().toISOString() };
      return employee;
    };
    const originalDailyRecords = C.getDailyRecords.bind(C);
    const originalEmployeeRecords = C.employeeRecords.bind(C);
    const mergeAlternative = item => Object.assign({}, item, { createdAt:item.originalAt, day:item.originalDay, source:'alternativo', immutable:true });
    C.getDailyRecords = async (employeeId, day) => {
      const [regular, alt, allRegular] = await Promise.all([originalDailyRecords(employeeId, day), list('alternative'), originalEmployeeRecords(employeeId)]);
      const employeeAlternatives=alt.filter(x=>x.employeeId===employeeId).map(mergeAlternative);
      const today=regular.concat(employeeAlternatives.filter(x=>x.originalDay===day)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
      if(today.length)return today;
      const timeline=allRegular.concat(employeeAlternatives).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
      if(!timeline.length||timeline[timeline.length-1].type==='salida')return today;
      const lastEntry=timeline.map((r,i)=>({r,i})).filter(x=>x.r.type==='entrada').at(-1);
      return lastEntry?timeline.slice(lastEntry.i):today;
    };
    C.employeeRecords = async employeeId => {
      const [regular, alt] = await Promise.all([originalEmployeeRecords(employeeId), list('alternative')]);
      return regular.concat(alt.filter(x=>x.employeeId===employeeId).map(mergeAlternative)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    };
    const originalAttendance = C.recordAttendance.bind(C);
    C.recordAttendance = async (employeeId, type) => {
      const timeline = (await C.employeeRecords(employeeId)).slice().sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
      if (!C.nextActions(timeline).includes(type)) throw new Error('Ese movimiento no corresponde al estado actual de la jornada, incluidos los registros alternativos y los turnos que cruzan medianoche.');
      const employee = (await C.employees()).find(x=>x.id===employeeId);
      const employer = await company();
      const legalProfile = await profile(employeeId);
      if(!employer.legalName || (!employer.rfc && !employer.employerRegistration) || !employer.address || !employer.privacyContact || !employer.privacyEmail || !employer.privacyPhone) throw new Error('Antes de marcar, administración debe completar los datos patronales y contacto de privacidad en Ajustes.');
      if(!employee || !legalProfile.curp || !validCurp(legalProfile.curp) || !legalProfile.position) throw new Error('Antes de marcar, administración debe completar CURP y puesto del trabajador en Personal.');
      if(legalProfile.exemptionReason && !legalProfile.voluntaryElectronicRecord) throw new Error('Este trabajador está documentado como exceptuado del registro electrónico. Si el centro desea usar ASISTIA voluntariamente, activa esa opción en su expediente.');
      if(!(await hasNoticeAcknowledged(employeeId))) throw new Error('Antes de marcar, confirma que recibiste el aviso de privacidad en Mi jornada.');
      const record = await originalAttendance(employeeId, type);
      const mode = await workMode(employeeId);
      const auth = window.__asistiaAuthContext && window.__asistiaAuthContext.employeeId === employeeId ? window.__asistiaAuthContext : null;
      const authenticationMethod = auth ? auth.method : 'sesion-local-no-identificada';
      try {
        await save('attendance-mirror', Object.assign({}, record, { workMode:mode, authenticationMethod, source:'electrónico' }));
        await appendLedger('attendance_' + type, Object.assign({}, record, { workMode:mode, authenticationMethod }), auth ? ('trabajador:' + auth.employeeNo + ':' + auth.method) : 'trabajador-sesion-local');
      } catch (error) {
        await save('ledger-exception', { id:crypto.randomUUID(), eventId:record.id, message:String(error.message || error), createdAt:new Date().toISOString() });
      }
      return Object.assign({}, record, { workMode:mode });
    };
    const originalClarification = C.addClarification.bind(C);
    C.addClarification = async (employeeId, recordId, message) => {
      let record = (await C.allRecords()).find(r => r.id === recordId);
      if (!record) { const alt=(await alternatives()).find(r=>r.id===recordId); if(alt) record=Object.assign({},alt,{createdAt:alt.originalAt}); }
      if (!record) throw new Error('No se encontró el registro seleccionado.');
      const recordDate = new Date(record.createdAt);
      const deadline = new Date(recordDate.getFullYear(),recordDate.getMonth(),recordDate.getDate()+15,23,59,59,999).getTime();
      const now = Date.now();
      if (!Number.isFinite(recordDate.getTime()) || now < recordDate.getTime() || now > deadline) throw new Error('El plazo de 15 días siguientes para solicitar aclaración de este registro ha concluido.');
      const item = await originalClarification(employeeId, recordId, message);
      await appendLedger('clarification_requested', item, 'trabajador:'+(item.employeeNo||employeeId));
      return item;
    };
    const originalReview = C.reviewClarification.bind(C);
    C.reviewClarification = async (id, pin, note) => {
      await originalReview(id, pin, note);
      const item = (await C.clarifications()).find(x => x.id === id);
      if (item) await appendLedger('clarification_reviewed', item, 'administración');
    };
    const originalAddEmployee = C.addEmployee.bind(C);
    C.addEmployee = async (...args) => {
      const employer = await company();
      const setup = await checklist();
      if (!employer.legalName || (!employer.rfc && !employer.employerRegistration) || !employer.address || !employer.privacyEmail || !employer.privacyContact || !employer.privacyPhone || !setup.privacyNoticeDelivered) {
        throw new Error('Completa primero los datos patronales y el contacto de privacidad en Ajustes.');
      }
      const employee = await originalAddEmployee(...args);
      await saveProfile(employee.id, { employeeNo:employee.employeeNo, employeeName:employee.name }, employee);
      await appendLedger('employee_created', { id:employee.id, employeeNo:employee.employeeNo, name:employee.name }, 'administración');
      return employee;
    };
    const originalRemoveFace = C.removeFace.bind(C);
    C.removeFace = async (employeeId, adminPin) => {
      const employee = (await C.employees()).find(x=>x.id===employeeId);
      const result = await originalRemoveFace(employeeId, adminPin);
      await appendLedger('biometric_template_removed', { employeeId, employeeNo:employee && employee.employeeNo || '', reason:'eliminación administrativa' }, 'administración');
      return result;
    };
    const originalRemoveOwnFace = C.removeOwnFace.bind(C);
    C.removeOwnFace = async (employeeId, employeePin) => {
      const employee = (await C.employees()).find(x=>x.id===employeeId);
      const result = await originalRemoveOwnFace(employeeId, employeePin);
      await appendLedger('biometric_consent_withdrawn', { employeeId, employeeNo:employee && employee.employeeNo || '', reason:'retiro de consentimiento por trabajador' }, 'trabajador');
      return result;
    };
    const originalSetActive = C.setEmployeeActive.bind(C);
    C.setEmployeeActive = async (...args) => {
      let profileData=null, todayLocal=null;
      if(args[1]===false){
        profileData=await profile(args[0]);
        const today=new Date();
        todayLocal=today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+String(today.getDate()).padStart(2,'0');
        if(!profileData.separationDate) throw new Error('Antes de dar de baja a la persona, registra su fecha efectiva de terminación en el expediente laboral.');
        if(profileData.separationDate>todayLocal) throw new Error('La fecha de terminación es futura. Desactiva el acceso cuando llegue la fecha efectiva de baja.');
      }
      const result = await originalSetActive(...args);
      await appendLedger('employee_status_changed', { employeeId:args[0], active:args[1] }, 'administración');
      if (args[1] === false) {
        const employee = (await C.employees()).find(x=>x.id===args[0]);
        if (employee && employee.hasFaceRecognition) await C.removeFace(args[0], args[2]);
        await appendLedger('employee_separated', { employeeId:args[0], separationDate:profileData.separationDate, biometricRemoved:!!(employee && employee.hasFaceRecognition), minimumRecordRetentionUntil:(()=>{const d=new Date(profileData.separationDate+'T12:00:00');d.setFullYear(d.getFullYear()+1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');})() }, 'administración');
      }
      return result;
    };
    const originalVerifyEmployee = C.verifyEmployee.bind(C);
    C.verifyEmployee = async (...args) => {
      const employee = await originalVerifyEmployee(...args);
      if (employee) await appendLedger('employee_authenticated', { employeeId:employee.id, employeeNo:employee.employeeNo, method:'PIN', verifiedAt:new Date().toISOString() }, 'trabajador:'+employee.employeeNo+':PIN');
      return employee;
    };
    const originalVerifyFace = C.verifyFace.bind(C);
    C.verifyFace = async (...args) => {
      const employee = await originalVerifyFace(...args);
      if (!(await hasNoticeAcknowledged(employee.id))) throw new Error('Primero inicia con PIN y confirma la recepción del aviso de privacidad.');
      window.__asistiaAuthContext = { employeeId:employee.id, employeeNo:employee.employeeNo, method:'facial', verifiedAt:new Date().toISOString() };
      await appendLedger('facial_authentication', { employeeId:employee.id, employeeNo:employee.employeeNo }, 'sistema');
      return employee;
    };
    const originalBackup = C.backup.bind(C);
    C.backup = async (...args) => {
      await appendLedger('legacy_backup_created', { at:new Date().toISOString() }, 'administración');
      return originalBackup(...args);
    };
    // Importa registros previos como legado; la firma se genera durante la migración, no retroactivamente.
    C.allRecords().then(async records => {
      const mirrored = await list('attendance-mirror');
      const seen = new Set(mirrored.map(x => x.id));
      for (const record of records) if (!seen.has(record.id)) {
        await save('attendance-mirror', Object.assign({}, record, { workMode:'presencial', source:'legado-no-firmado-en-origen' }));
        await appendLedger('legacy_attendance_migrated', { id:record.id, employeeNo:record.employeeNo, createdAt:record.createdAt, legacy:true }, 'migración');
      }
    }).catch(error => console.warn('ASISTIA: no se pudo conciliar el registro de legado.', error));
  }
})();