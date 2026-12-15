'use strict';
(() => {
  const C = window.AsistiaCore;
  const root = document.getElementById('app');
  let session = null;
  let activeTab = 'inicio';
  let toastTimer = null;
  let idleTimer = null;

  function scheduleAutoLock(ms) {
    clearTimeout(idleTimer);
    if (!session) return;
    const delay = ms || (session.role === 'employee' ? 60000 : 120000);
    idleTimer = setTimeout(() => {
      session = null; activeTab = 'inicio'; clearInterval(window.__asistiaClock);
      render().then(() => notify('Sesión cerrada automáticamente por inactividad.', 'warning'));
    }, delay);
  }

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const fmtTime = value => new Intl.DateTimeFormat('es-MX', { hour:'2-digit', minute:'2-digit' }).format(new Date(value));
  const fmtDate = value => new Intl.DateTimeFormat('es-MX', { day:'2-digit', month:'short', year:'numeric' }).format(new Date(value));
  const fmtDateTime = value => new Intl.DateTimeFormat('es-MX', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit' }).format(new Date(value));
  const TYPES = { entrada:'Entrada', inicio_comida:'Inicio de comida', fin_comida:'Fin de comida', salida:'Salida' };
  const icons = { inicio:'⌂', empleados:'♙', registros:'◷', aclaraciones:'✎', seguridad:'⌑', ajustes:'⚙' };

  function notify(message, type='info') {
    let node = document.getElementById('toast');
    if (!node) { node = document.createElement('div'); node.id = 'toast'; node.className = 'toast'; document.body.appendChild(node); }
    node.className = 'toast ' + type;
    node.textContent = message;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 4200);
  }
  function card(title, body, extra='') {
    return '<section class="card ' + extra + '">' + (title ? '<h2>' + title + '</h2>' : '') + body + '</section>';
  }
  function shell(content, title='') {
    const isAdmin = session?.role === 'admin';
    const tabs = isAdmin
      ? [['inicio','Resumen'],['empleados','Personal'],['registros','Registros'],['aclaraciones','Aclaraciones'],['ajustes','Ajustes']]
      : [['inicio','Mi jornada'],['registros','Mis registros'],['seguridad','Seguridad']];
    root.innerHTML = '<div class="app-shell">' +
      '<header class="topbar"><div class="brand-lockup"><div class="brand-mark">A<span>.</span></div><div><div class="brand-name">ASISTIA</div><div class="brand-sub">' + (isAdmin ? 'PANEL ADMINISTRATIVO' : 'CONTROL DE ASISTENCIA') + '</div></div></div>' +
      '<div class="top-actions"><span class="local-pill"><i></i> LOCAL</span><button class="icon-btn" type="button" data-action="logout" aria-label="Cerrar sesión" title="Cerrar sesión">↗</button></div></header>' +
      (title ? '<div class="page-heading"><div class="eyebrow">ASISTIA MÓVIL</div><h1>' + title + '</h1></div>' : '') +
      '<main class="main-content">' + content + '</main>' +
      '<nav class="bottom-nav" aria-label="Navegación">' + tabs.map(([id,label]) => '<button type="button" data-tab="' + id + '" class="' + (activeTab === id ? 'active' : '') + '"><span class="nav-icon">' + icons[id] + '</span><span>' + label + '</span></button>').join('') + '</nav>' +
      '<footer class="footnote">ASISTIA · Tus datos permanecen en este dispositivo</footer></div>';
  }
  function gate(content, title='ASISTIA', intro='Control de asistencia') {
    root.innerHTML = '<div class="gate-wrap"><div class="gate-brand"><div class="brand-mark large">A<span>.</span></div><div class="brand-name">ASISTIA</div><div class="brand-sub">CONTROL DE ASISTENCIA</div></div>' +
      '<section class="gate-card"><div class="eyebrow">ASISTIA MÓVIL</div><h1>' + title + '</h1><p class="muted">' + intro + '</p>' + content + '</section>' +
      '<p class="gate-foot"><span class="secure-dot"></span> Datos locales · Sin GPS · Sin servidor</p></div>';
  }
  function field(label, id, type='text', placeholder='', attrs='') {
    return '<label for="' + id + '">' + label + '</label><input id="' + id + '" name="' + id + '" type="' + type + '" placeholder="' + placeholder + '" ' + attrs + '>';
  }
  function currentUserInfo() {
    return '<div class="user-chip"><div class="avatar">' + esc((session.employee?.name || 'A').slice(0,1).toUpperCase()) + '</div><div><b>' + esc(session.employee?.name || 'Administrador') + '</b><small>' + (session.role === 'admin' ? 'Administrador principal' : 'Empleado · ' + esc(session.employee.employeeNo)) + '</small></div></div>';
  }
  async function render() {
    if (!(await C.init())) return renderSetup();
    if (!session) return renderLogin();
    if (session.role === 'employee') return renderEmployee();
    return renderAdmin();
  }

  async function renderSetup() {
    gate('<form id="setup-form" class="form-stack">' +
      field('Nombre de la empresa', 'company', 'text', 'Nombre de tu empresa', 'maxlength="90" required autocomplete="organization"') +
      field('Crea el PIN del administrador', 'admin-pin', 'password', '6 dígitos', 'inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required autocomplete="new-password"') +
      field('Confirma el PIN', 'admin-pin-2', 'password', 'Repite los 6 dígitos', 'inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required autocomplete="new-password"') +
      '<div class="notice"><b>Importante:</b> este PIN controla el panel principal y la administración del personal. Guárdalo fuera del teléfono.</div>' +
      '<button class="btn primary full" type="submit">Crear espacio de trabajo <span>→</span></button></form>', 'Configura tu espacio', 'Un primer paso para organizar la asistencia de tu equipo.');
  }

  async function renderLogin() {
    const cfg = await C.settings();
    gate('<div class="company-line">' + esc(cfg?.companyName || 'Espacio de trabajo') + '</div>' +
      '<form id="employee-login" class="form-stack">' +
      field('Número de empleado', 'employee-no', 'text', 'Ej. EMP001', 'maxlength="20" autocomplete="username" autocapitalize="characters" required') +
      field('PIN personal', 'employee-pin', 'password', '6 dígitos', 'inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="current-password" required') +
      '<button class="btn primary full" type="submit">Entrar a mi jornada <span>→</span></button></form>' +
      '<div class="or-line"><span>o</span></div>' +
      '<form id="biometric-login" class="form-stack">' +
      field('Número de empleado', 'biometric-no', 'text', 'Ej. EMP001', 'maxlength="20" autocomplete="username" autocapitalize="characters" required') +
      '<button class="btn biometric full" type="submit"><span>◉</span> Desbloquear con biometría</button>' +
      '<p class="field-hint">Usa Face ID, huella o Windows Hello cuando el dispositivo lo admita y el empleado haya registrado una credencial.</p></form>' +
      '<button class="text-button" type="button" data-action="admin-login">Acceso de administrador</button>' +
      '<p class="privacy-line">La biometría se procesa en el dispositivo. ASISTIA no recibe ni almacena tu rostro o huella.</p>', 'Bienvenido', 'Inicia sesión con tus datos de empleado.');
  }

  async function adminLoginDialog() {
    const pin = await ask('Acceso administrativo', 'Introduce el PIN de 6 dígitos del administrador.', 'password', 'PIN de administrador');
    if (pin === null) return;
    if (!(await C.loginAdmin(pin))) return notify('PIN administrativo incorrecto.', 'error');
    session = { role:'admin' }; activeTab = 'inicio'; await render(); scheduleAutoLock();
  }

  async function renderEmployee() {
    const e = session.employee;
    const day = C.localDay();
    const records = await C.getDailyRecords(e.id, day);
    const actions = C.nextActions(records);
    const recent = await C.employeeRecords(e.id);
    const clarifications = await C.clarifications(e.id);
    const state = !records.length ? 'Jornada sin iniciar' : records[records.length - 1].type === 'salida' ? 'Jornada finalizada' : records[records.length - 1].type === 'inicio_comida' ? 'En descanso' : 'Jornada activa';
    let content = currentUserInfo();
    if (activeTab === 'inicio') {
      content += '<section class="hero-card"><div class="hero-top"><div><div class="eyebrow">HOY · ' + fmtDate(new Date()) + '</div><h2>' + state + '</h2></div><span class="status-dot ' + (state === 'Jornada activa' ? 'green' : '') + '"></span></div><div class="live-clock" id="clock"></div><div class="hero-caption">Hora local del dispositivo</div></section>';
      content += card('Registra tu movimiento', '<div class="action-grid">' + actions.map(type => '<button type="button" class="attendance-action ' + (type === 'salida' ? 'out' : '') + '" data-attendance="' + type + '"><span class="action-symbol">' + ({entrada:'↗',inicio_comida:'Ⅱ',fin_comida:'▶',salida:'↙'}[type]) + '</span><span>' + TYPES[type] + '</span></button>').join('') + '</div>' + (!actions.length ? '<p class="muted center">Tu jornada de hoy ya está cerrada.</p>' : '<p class="field-hint center">Cada movimiento se guarda como un registro nuevo y no puede editarse ni eliminarse.</p>'));
      content += card('Movimientos de hoy', records.length ? timeline(records) : '<div class="empty-state"><span>◷</span><b>Aún no hay movimientos</b><p>Tu primer registro aparecerá aquí.</p></div>');
      content += '<div class="notice subtle"><b>¿Necesitas corregir un dato?</b><br>Los registros no se modifican. Puedes enviar una aclaración para revisión administrativa.</div>';
    } else if (activeTab === 'registros') {
      content += card('Historial de asistencia', recent.length ? '<div class="record-list">' + recent.map(r => recordRow(r, false)).join('') + '</div>' : empty('Aún no tienes registros.'));
      content += card('Mis aclaraciones', clarifications.length ? '<div class="record-list">' + clarifications.map(c => clarificationRow(c)).join('') + '</div>' : empty('No has enviado aclaraciones.'));
    } else if (activeTab === 'seguridad') {
      const hasBio = !!(await C.employees()).find(x => x.id === e.id)?.hasBiometric;
      content += card('Seguridad de la cuenta', '<div class="security-status"><span class="security-icon">⌑</span><div><b>' + (hasBio ? 'Biometría configurada' : 'Biometría no configurada') + '</b><p>' + (hasBio ? 'Este dispositivo tiene una credencial de autenticación asociada a tu cuenta.' : 'Puedes registrar Face ID, huella o Windows Hello en este dispositivo.') + '</p></div></div>' +
        '<button class="btn ' + (hasBio ? 'secondary' : 'primary') + ' full" type="button" data-action="' + (hasBio ? 'remove-own-biometric' : 'register-biometric') + '">' + (hasBio ? 'Quitar biometría de este dispositivo' : 'Configurar biometría') + '</button>' +
        '<div class="notice warning"><b>Teléfono compartido:</b> Face ID o huella confirma a la persona autorizada por el sistema del teléfono; no compara automáticamente el rostro con el empleado registrado. En un teléfono compartido, una misma biometría del equipo no identifica a cada trabajador.</div>') ;
      content += card('Cambiar mi PIN', '<form id="change-employee-pin" class="form-stack compact">' + field('PIN actual','old-pin','password','6 dígitos','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + field('Nuevo PIN','new-pin','password','6 dígitos','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + field('Confirmar PIN','new-pin-2','password','Repite el nuevo PIN','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + '<button class="btn primary full" type="submit">Actualizar PIN</button></form>');
      content += card('Aclarar un registro', '<form id="clarification-form" class="form-stack compact"><label for="clar-record">Registro relacionado</label><select id="clar-record" required>' + recent.map(r => '<option value="' + esc(r.id) + '">' + TYPES[r.type] + ' · ' + fmtDateTime(r.createdAt) + '</option>').join('') + '</select>' + (recent.length ? '' : '<p class="field-hint">Primero necesitas tener un registro.</p>') + '<label for="clar-message">Descripción</label><textarea id="clar-message" rows="3" maxlength="700" placeholder="Explica qué ocurrió y qué necesitas aclarar..." required></textarea><button class="btn primary full" type="submit" ' + (!recent.length ? 'disabled' : '') + '>Enviar aclaración</button></form>');
    }
    shell(content, activeTab === 'inicio' ? 'Mi jornada' : activeTab === 'registros' ? 'Mis registros' : 'Seguridad');
    updateClock();
  }

  async function renderAdmin() {
    const cfg = await C.settings();
    const employees = await C.employees();
    const records = await C.allRecords();
    const clarifications = await C.clarifications();
    let content = currentUserInfo();
    if (activeTab === 'inicio') {
      const today = records.filter(r => r.day === C.localDay());
      const present = new Set(today.filter(r => r.type === 'entrada').map(r => r.employeeId)).size;
      const pending = clarifications.filter(c => c.status === 'pendiente').length;
      content += '<section class="hero-card admin-hero"><div class="eyebrow">RESUMEN DEL DÍA · ' + fmtDate(new Date()) + '</div><h2>' + esc(cfg?.companyName || 'Mi empresa') + '</h2><p>Control de asistencia en este dispositivo.</p><div class="stat-grid"><div><b>' + present + '</b><span>Con entrada hoy</span></div><div><b>' + employees.filter(e => e.active).length + '</b><span>Empleados activos</span></div><div><b>' + pending + '</b><span>Aclaraciones pendientes</span></div></div></section>';
      content += card('Actividad reciente', records.length ? '<div class="record-list">' + records.slice(0,7).map(r => recordRow(r, true)).join('') + '</div>' : empty('Todavía no hay actividad.'));
      content += '<div class="quick-grid"><button class="quick-card" data-tab="empleados" type="button"><span>♙</span><b>Administrar personal</b><small>Altas y accesos</small></button><button class="quick-card" data-tab="aclaraciones" type="button"><span>✎</span><b>Revisar aclaraciones</b><small>' + pending + ' pendientes</small></button></div>';
    } else if (activeTab === 'empleados') {
      content += card('Agregar empleado', '<form id="employee-form" class="form-stack compact">' + field('Número de empleado','new-employee-no','text','Ej. EMP001','maxlength="20" required autocapitalize="characters"') + field('Nombre completo','new-employee-name','text','Nombre y apellidos','maxlength="90" required') + field('PIN personal','new-employee-pin','password','6 dígitos','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + '<button class="btn primary full" type="submit">Registrar empleado</button></form>');
      content += card('Directorio de personal', employees.length ? '<div class="employee-list">' + employees.map(e => '<div class="employee-row"><div class="avatar">' + esc(e.name.slice(0,1).toUpperCase()) + '</div><div class="employee-info"><b>' + esc(e.name) + '</b><small>' + esc(e.employeeNo) + ' · ' + (e.active ? 'Activo' : 'Inactivo') + '</small><small class="bio-label ' + (e.hasBiometric ? 'bio-ready' : '') + '">' + (e.hasBiometric ? '● Credencial biométrica registrada' : '○ Sin credencial biométrica') + '</small></div><span class="state-pill ' + (e.active ? 'ok' : 'off') + '">' + (e.active ? 'ACTIVO' : 'INACTIVO') + '</span><button class="btn small ' + (e.hasBiometric ? 'secondary' : 'biometric') + '" type="button" data-employee-action="' + (e.hasBiometric ? 'remove-biometric' : 'register-biometric') + '" data-id="' + esc(e.id) + '">' + (e.hasBiometric ? 'Retirar biometría' : 'Agregar biometría') + '</button><button class="mini-btn" type="button" data-employee-action="reset-pin" data-id="' + esc(e.id) + '" title="Restablecer PIN">•••</button><button class="mini-btn" type="button" data-employee-action="toggle" data-active="' + e.active + '" data-id="' + esc(e.id) + '" title="' + (e.active ? 'Desactivar' : 'Activar') + '">' + (e.active ? 'Ⅱ' : '▶') + '</button></div>').join('') + '</div><div class="notice warning"><b>Privacidad biométrica:</b> ASISTIA almacena una credencial criptográfica del dispositivo, nunca fotografías ni plantillas del rostro o huella. Cada alta requiere el PIN del empleado y la confirmación biométrica del teléfono.</div>' : empty('Aún no has agregado empleados.'));
    } else if (activeTab === 'registros') {
      content += card('Registros de asistencia', '<div class="toolbar"><span class="field-hint">' + records.length + ' movimientos registrados</span><button type="button" class="btn small primary" data-action="export-pdf">Descargar reporte PDF</button></div>' + (records.length ? '<div class="record-list">' + records.map(r => recordRow(r, true)).join('') + '</div>' : empty('No hay registros todavía.')));
      content += card('Integridad de datos', '<div class="security-status"><span class="security-icon">✓</span><div><b>Historial de solo inserción</b><p>Los movimientos se agregan como eventos independientes. La interfaz no ofrece opciones para editarlos o eliminarlos.</p></div></div>');
    } else if (activeTab === 'aclaraciones') {
      content += card('Bandeja de aclaraciones', clarifications.length ? '<div class="record-list">' + clarifications.map(c => clarificationRow(c, true)).join('') + '</div>' : empty('No hay aclaraciones recibidas.'));
    } else if (activeTab === 'ajustes') {
      content += card('Empresa', '<div class="settings-line"><span>Nombre del espacio</span><b>' + esc(cfg?.companyName || 'Mi empresa') + '</b></div>');
      content += card('Respaldo cifrado', '<p class="muted">Exporta todos los datos a un archivo protegido con contraseña. Guarda el archivo y su contraseña en lugares distintos.</p><form id="backup-form" class="form-stack compact">' + field('Contraseña del respaldo (mínimo 10 caracteres)','backup-pass','password','Crea una contraseña segura','minlength="10" required autocomplete="new-password"') + '<button class="btn primary full" type="submit">Descargar respaldo cifrado</button></form><div class="divider"></div><form id="restore-form" class="form-stack compact"><label for="restore-file">Restaurar un respaldo</label><input id="restore-file" type="file" accept=".asistia,.json,application/json" required>' + field('Contraseña del respaldo','restore-pass','password','Contraseña de cifrado','required autocomplete="current-password"') + field('PIN del administrador','restore-admin-pin','password','6 dígitos','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + '<button class="btn danger full" type="submit">Reemplazar datos de este teléfono</button></form><p class="field-hint">Restaurar reemplaza todo el contenido local actual por el respaldo.</p>');
      content += card('Cambiar PIN administrador', '<form id="change-admin-pin" class="form-stack compact">' + field('PIN actual','admin-old-pin','password','6 dígitos','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + field('Nuevo PIN','admin-new-pin','password','6 dígitos','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + field('Confirmar PIN','admin-new-pin-2','password','Repite el nuevo PIN','inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" required') + '<button class="btn primary full" type="submit">Actualizar PIN</button></form>');
      content += card('Acerca de los datos', '<div class="notice warning"><b>Solo en este dispositivo.</b> Los datos viven en el almacenamiento del navegador. No se sincronizan con otros teléfonos y podrían perderse si borras los datos del navegador o cambias de equipo. Descarga respaldos cifrados periódicamente.</div><p class="field-hint">Sin GPS. Sin servidor externo. La hora depende del reloj del dispositivo.</p>');
    }
    shell(content, ({inicio:'Resumen',empleados:'Personal',registros:'Registros',aclaraciones:'Aclaraciones',ajustes:'Ajustes'})[activeTab] || 'ASISTIA');
  }

  function empty(message) { return '<div class="empty-state"><span>◌</span><b>' + esc(message) + '</b></div>'; }
  function timeline(records) {
    return '<div class="timeline">' + records.map(r => '<div class="timeline-item"><span class="timeline-mark ' + r.type + '"></span><div><b>' + TYPES[r.type] + '</b><small>' + fmtTime(r.createdAt) + '</small></div><span class="timeline-day">' + fmtDate(r.createdAt) + '</span></div>').join('') + '</div>';
  }
  function recordRow(r, showEmployee) {
    return '<div class="record-row"><span class="record-symbol ' + r.type + '">' + ({entrada:'↗',inicio_comida:'Ⅱ',fin_comida:'▶',salida:'↙'}[r.type]) + '</span><div class="record-info"><b>' + TYPES[r.type] + '</b><small>' + (showEmployee ? esc(r.employeeName) + ' · ' : '') + fmtDateTime(r.createdAt) + '</small></div><span class="record-day">' + esc(r.day) + '</span></div>';
  }
  function clarificationRow(c, admin=false) {
    return '<div class="clarification-card"><div class="clarification-head"><b>' + (admin ? esc(c.employeeNo) : 'Aclaración') + '</b><span class="state-pill ' + (c.status === 'pendiente' ? 'pending' : 'ok') + '">' + (c.status === 'pendiente' ? 'PENDIENTE' : 'REVISADA') + '</span></div><p>' + esc(c.message) + '</p><small>' + fmtDateTime(c.createdAt) + '</small>' +
      (c.review ? '<div class="review-note"><b>Revisión:</b> ' + esc(c.review.note || 'Revisada por administración') + '<small>' + fmtDateTime(c.review.at) + '</small></div>' : '') +
      (admin && c.status === 'pendiente' ? '<button type="button" class="btn small secondary" data-review="' + esc(c.id) + '">Marcar como revisada</button>' : '') + '</div>';
  }
  async function ask(title, description, type='text', placeholder='') {
    return new Promise(resolve => {
      const dialog = document.createElement('dialog');
      dialog.className = 'app-dialog';
      dialog.innerHTML = '<form method="dialog" id="ask-form"><h2>' + esc(title) + '</h2><p>' + esc(description) + '</p><input id="ask-value" type="' + type + '" placeholder="' + esc(placeholder) + '" ' + (type === 'password' ? 'inputmode="numeric" maxlength="6" minlength="6"' : '') + ' required><div class="dialog-actions"><button class="btn secondary" value="cancel">Cancelar</button><button class="btn primary" id="ask-ok" value="ok">Continuar</button></div></form>';
      document.body.appendChild(dialog);
      dialog.addEventListener('close', () => { resolve(dialog.returnValue === 'ok' ? dialog.querySelector('#ask-value').value : null); dialog.remove(); });
      dialog.showModal();
      dialog.querySelector('#ask-value').focus();
    });
  }
  function updateClock() {
    const clock = document.getElementById('clock');
    if (!clock) return;
    const tick = () => { const node = document.getElementById('clock'); if (node) node.textContent = new Intl.DateTimeFormat('es-MX', { hour:'2-digit', minute:'2-digit', second:'2-digit', hour12:false }).format(new Date()); };
    tick();
    clearInterval(window.__asistiaClock);
    window.__asistiaClock = setInterval(tick, 1000);
  }
  function download(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function canvasToJpeg(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) return reject(new Error('No se pudo crear la página del PDF.'));
        blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer))).catch(reject);
      }, 'image/jpeg', 0.94);
    });
  }

  function pdfAscii(value) {
    return new TextEncoder().encode(value);
  }

  function makeImagePdf(images, pixelWidth, pixelHeight) {
    const parts = [];
    let offset = 0;
    const offsets = [];
    const append = bytes => { parts.push(bytes); offset += bytes.length; };
    const text = value => append(pdfAscii(value));
    text('%PDF-1.4\n%ASISTIA\n');
    const objectCount = 2 + images.length * 3;
    offsets[1] = offset;
    text('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offsets[2] = offset;
    const kids = images.map((_,i) => (3 + i*3) + ' 0 R').join(' ');
    text('2 0 obj\n<< /Type /Pages /Kids [' + kids + '] /Count ' + images.length + ' >>\nendobj\n');
    images.forEach((jpeg,i) => {
      const pageId = 3 + i*3;
      const imageId = pageId + 1;
      const contentId = pageId + 2;
      offsets[pageId] = offset;
      text(pageId + ' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ' + imageId + ' 0 R >> >> /Contents ' + contentId + ' 0 R >>\nendobj\n');
      offsets[imageId] = offset;
      text(imageId + ' 0 obj\n<< /Type /XObject /Subtype /Image /Width ' + pixelWidth + ' /Height ' + pixelHeight + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + jpeg.length + ' >>\nstream\n');
      append(jpeg);
      text('\nendstream\nendobj\n');
      const stream = pdfAscii('q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n');
      offsets[contentId] = offset;
      text(contentId + ' 0 obj\n<< /Length ' + stream.length + ' >>\nstream\n');
      append(stream);
      text('endstream\nendobj\n');
    });
    const xrefOffset = offset;
    text('xref\n0 ' + (objectCount + 1) + '\n0000000000 65535 f \n');
    for (let i=1;i<=objectCount;i++) text(String(offsets[i]).padStart(10,'0') + ' 00000 n \n');
    text('trailer\n<< /Size ' + (objectCount + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF');
    return new Blob(parts, { type:'application/pdf' });
  }

  function drawReportPage(records, company, pageIndex, pageCount, summary) {
    const W=1240,H=1754,canvas=document.createElement('canvas');
    canvas.width=W; canvas.height=H;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#f1f5f9'; ctx.fillRect(0,0,W,H);
    const bg=ctx.createLinearGradient(0,0,W,320);
    bg.addColorStop(0,'#071a2d'); bg.addColorStop(.6,'#103b59'); bg.addColorStop(1,'#087c86');
    ctx.fillStyle=bg; ctx.fillRect(0,0,W,300);
    ctx.fillStyle='rgba(255,255,255,.08)'; ctx.beginPath(); ctx.arc(1120,20,250,0,Math.PI*2); ctx.fill();
    ctx.fillStyle='#0c2d48'; ctx.fillRect(58,54,72,72);
    ctx.strokeStyle='#5de0e1'; ctx.lineWidth=5; ctx.strokeRect(58,54,72,72);
    ctx.fillStyle='#f5fbff'; ctx.font='900 43px Arial'; ctx.fillText('A',78,106);
    ctx.fillStyle='#59d8df'; ctx.font='900 17px Arial'; ctx.fillText('.',106,110);
    ctx.fillStyle='#fff'; ctx.font='800 27px Arial'; ctx.fillText('ASISTIA',151,83);
    ctx.fillStyle='#b9d4e3'; ctx.font='700 13px Arial'; ctx.fillText('CONTROL DE ASISTENCIA',153,108);
    ctx.fillStyle='#fff'; ctx.font='800 39px Arial'; ctx.fillText('REPORTE DE ASISTENCIA',58,190);
    ctx.fillStyle='#d1e3ed'; ctx.font='18px Arial'; ctx.fillText(company||'Mi empresa',60,229);
    ctx.textAlign='right'; ctx.font='14px Arial'; ctx.fillText('EMITIDO '+fmtDateTime(new Date().toISOString()),1180,75);
    ctx.fillText('PÁGINA '+(pageIndex+1)+' DE '+pageCount,1180,101); ctx.textAlign='left';

    const metricY=260,metricW=355,metricH=80,gap=22;
    const metrics=[['MOVIMIENTOS',String(summary.total)],['EMPLEADOS',String(summary.people)],['PERIODO',summary.period||'Sin registros']];
    metrics.forEach((m,i)=>{
      const x=58+i*(metricW+gap);
      ctx.fillStyle='#fff'; ctx.fillRect(x,metricY,metricW,metricH);
      ctx.strokeStyle='#dce5ec'; ctx.lineWidth=1; ctx.strokeRect(x,metricY,metricW,metricH);
      ctx.fillStyle='#678095'; ctx.font='700 12px Arial'; ctx.fillText(m[0],x+18,metricY+27);
      ctx.fillStyle='#102c46'; ctx.font=i===2?'700 18px Arial':'800 30px Arial'; ctx.fillText(m[1],x+18,metricY+60);
    });

    const top=382,left=58,widths=[132,144,298,196,226,128];
    const labels=['FOLIO','NÚMERO','EMPLEADO','MOVIMIENTO','FECHA Y HORA','DÍA'];
    ctx.fillStyle='#102c46'; ctx.fillRect(left,top,W-left*2,53);
    let xx=left;
    labels.forEach((label,i)=>{ctx.fillStyle='#d8edf5';ctx.font='800 12px Arial';ctx.fillText(label,xx+12,top+32);xx+=widths[i];});
    const rowH=48;
    records.forEach((r,index)=>{
      const y=top+53+index*rowH;
      ctx.fillStyle=index%2===0?'#fff':'#eaf0f5'; ctx.fillRect(left,y,W-left*2,rowH);
      ctx.strokeStyle='#dce5ec';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(left,y+rowH);ctx.lineTo(W-left,y+rowH);ctx.stroke();
      const values=[String(r.id||'').slice(0,12),r.employeeNo||'',r.employeeName||'',TYPES[r.type]||r.type,fmtDateTime(r.createdAt),r.day||''];
      let x=left;
      values.forEach((value,col)=>{
        const max=widths[col]-22;
        ctx.save();ctx.beginPath();ctx.rect(x+10,y+5,widths[col]-17,rowH-10);ctx.clip();
        ctx.fillStyle=col===3?'#0c6579':'#243e53';
        ctx.font=col===2?'600 13px Arial':'13px Arial';
        let display=String(value);
        while(display.length>3&&ctx.measureText(display).width>max)display=display.slice(0,-2)+'…';
        ctx.fillText(display,x+12,y+29);ctx.restore();x+=widths[col];
      });
    });
    if(!records.length){ctx.fillStyle='#506b80';ctx.font='18px Arial';ctx.textAlign='center';ctx.fillText('No hay movimientos de asistencia para mostrar.',W/2,top+125);ctx.textAlign='left';}
    const footerY=1660;
    ctx.strokeStyle='#ccd8e1';ctx.beginPath();ctx.moveTo(58,footerY);ctx.lineTo(W-58,footerY);ctx.stroke();
    ctx.fillStyle='#536d80';ctx.font='13px Arial';ctx.fillText('Documento emitido por ASISTIA Móvil · Registro local de asistencia',58,footerY+30);
    ctx.textAlign='right';ctx.fillText('COPIA DE CONSULTA · CONTENIDO NO EDITABLE',W-58,footerY+30);ctx.textAlign='left';
    ctx.fillStyle='#91a5b5';ctx.font='11px Arial';ctx.fillText('La hora mostrada depende del reloj del dispositivo que realizó el registro.',58,footerY+54);
    return canvas;
  }

  async function exportAttendancePDF() {
    const [records,employees,cfg]=await Promise.all([C.allRecords(),C.employees(),C.settings()]);
    const sorted=records.slice().sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    const people=new Set(sorted.map(r=>r.employeeId)).size;
    const period=sorted.length?fmtDate(sorted[0].createdAt)+' – '+fmtDate(sorted[sorted.length-1].createdAt):'Sin registros';
    const summary={total:sorted.length,people,period};
    const rowsPerPage=23,pageCount=Math.max(1,Math.ceil(sorted.length/rowsPerPage)),images=[];
    for(let page=0;page<pageCount;page++){
      const canvas=drawReportPage(sorted.slice(page*rowsPerPage,(page+1)*rowsPerPage),cfg?.companyName||'Mi empresa',page,pageCount,summary);
      images.push(await canvasToJpeg(canvas));
    }
    const pdf=makeImagePdf(images,1240,1754);
    download('ASISTIA-reporte-asistencia-'+C.localDay()+'.pdf',pdf);
    notify('Reporte PDF no editable generado correctamente.','success');
  }

  root.addEventListener('click', async ev => {
    scheduleAutoLock();
    const tab = ev.target.closest('[data-tab]');
    if (tab) { activeTab = tab.dataset.tab; return render(); }
    const attendance = ev.target.closest('[data-attendance]');
    if (attendance) {
      try {
        const record = await C.recordAttendance(session.employee.id, attendance.dataset.attendance);
        notify(TYPES[record.type] + ' registrada a las ' + fmtTime(record.createdAt) + '.', 'success');
        await render(); scheduleAutoLock(12000); return;
      } catch (e) { return notify(e.message, 'error'); }
    }
    const action = ev.target.closest('[data-action]');
    if (action) {
      try {
        if (action.dataset.action === 'logout') { session = null; activeTab = 'inicio'; clearTimeout(idleTimer); clearInterval(window.__asistiaClock); return render(); }
        if (action.dataset.action === 'admin-login') return adminLoginDialog();
        if (action.dataset.action === 'register-biometric') {
          const pin = await ask('Confirmar identidad', 'Introduce tu PIN personal. El teléfono solicitará Face ID, huella o Windows Hello para asociar la credencial a tu cuenta.', 'password', 'PIN personal');
          if (pin === null) return;
          await C.registerBiometric(session.employee.id, pin);
          notify('Credencial biométrica registrada para tu cuenta.', 'success'); return render();
        }
        if (action.dataset.action === 'remove-own-biometric') {
          const adminPin = await ask('Desactivar biometría', 'El administrador debe confirmar esta acción con su PIN.', 'password', 'PIN de administrador');
          if (adminPin === null) return;
          await C.removeBiometric(session.employee.id, adminPin);
          notify('La credencial biométrica de este dispositivo fue desactivada.', 'success');
          return render();
        }
        if (action.dataset.action === 'export-pdf') {
          await exportAttendancePDF();
          return;
        }
      } catch (e) { return notify(e.message || 'No se pudo completar la operación.', 'error'); }
    }
    const empAction = ev.target.closest('[data-employee-action]');
    if (empAction) {
      try {
        const adminPin = await ask('Confirmación administrativa', 'Confirma el PIN del administrador para continuar.', 'password', 'PIN de administrador');
        if (adminPin === null) return;
        if (!(await C.loginAdmin(adminPin))) return notify('PIN administrativo incorrecto.', 'error');
        if (empAction.dataset.employeeAction === 'toggle') {
          await C.setEmployeeActive(empAction.dataset.id, empAction.dataset.active !== 'true', adminPin);
          notify('Estado del empleado actualizado.', 'success'); return render();
        }
        if (empAction.dataset.employeeAction === 'register-biometric') {
          const employee = (await C.employees()).find(e => e.id === empAction.dataset.id);
          const employeePin = await ask('Verificación del empleado', 'Pide a ' + (employee?.name || 'el empleado') + ' que introduzca su PIN personal y confirme con el autenticador biométrico del teléfono.', 'password', 'PIN del empleado');
          if (employeePin === null) return;
          await C.registerBiometric(empAction.dataset.id, employeePin);
          notify('Credencial biométrica asociada a la cuenta del empleado.', 'success'); return render();
        }
        if (empAction.dataset.employeeAction === 'remove-biometric') {
          await C.removeBiometric(empAction.dataset.id, adminPin);
          notify('Credencial biométrica retirada.', 'success'); return render();
        }
        if (empAction.dataset.employeeAction === 'reset-pin') {
          const pin = await ask('Restablecer PIN', 'Define un PIN nuevo de seis dígitos para el empleado.', 'password', 'Nuevo PIN');
          if (pin === null) return;
          await C.setEmployeePin(empAction.dataset.id, pin, adminPin);
          notify('PIN actualizado. La biometría anterior fue desactivada.', 'success'); return render();
        }
      } catch (e) { notify(e.message, 'error'); }
    }
    const review = ev.target.closest('[data-review]');
    if (review) {
      try {
        const pin = await ask('Revisar aclaración', 'Confirma el PIN administrativo. Puedes agregar una nota después.', 'password', 'PIN de administrador');
        if (pin === null) return;
        const note = await ask('Nota de revisión', 'Escribe una nota opcional para dejar constancia de la revisión.', 'text', 'Nota (opcional)');
        if (note === null) return;
        await C.reviewClarification(review.dataset.review, pin, note);
        notify('Aclaración marcada como revisada.', 'success'); return render();
      } catch (e) { notify(e.message, 'error'); }
    }
  });

  root.addEventListener('submit', async ev => {
    ev.preventDefault();
    scheduleAutoLock();
    const form = ev.target;
    try {
      if (form.id === 'setup-form') {
        const pin = form.querySelector('#admin-pin').value;
        if (pin !== form.querySelector('#admin-pin-2').value) throw new Error('Los PIN no coinciden.');
        await C.setup(form.querySelector('#company').value, pin);
        notify('Espacio de trabajo creado. Ahora registra a tu equipo.', 'success');
        session = { role:'admin' }; activeTab = 'empleados'; await render(); scheduleAutoLock(); return;
      }
      if (form.id === 'employee-login') {
        const no = form.querySelector('#employee-no').value;
        const pin = form.querySelector('#employee-pin').value;
        const employee = await C.verifyEmployee(no, pin);
        if (!employee) throw new Error('Número de empleado o PIN incorrecto.');
        session = { role:'employee', employee }; activeTab = 'inicio'; await render(); scheduleAutoLock(); return;
      }
      if (form.id === 'biometric-login') {
        const employee = await C.verifyBiometric(form.querySelector('#biometric-no').value);
        session = { role:'employee', employee }; activeTab = 'inicio'; await render(); scheduleAutoLock(); return;
      }
      if (form.id === 'employee-form') {
        await C.addEmployee(form.querySelector('#new-employee-no').value, form.querySelector('#new-employee-name').value, form.querySelector('#new-employee-pin').value);
        notify('Empleado registrado correctamente.', 'success'); return render();
      }
      if (form.id === 'clarification-form') {
        await C.addClarification(session.employee.id, form.querySelector('#clar-record').value, form.querySelector('#clar-message').value);
        notify('Aclaración enviada para revisión.', 'success'); return render();
      }
      if (form.id === 'change-employee-pin') {
        const a = form.querySelector('#new-pin').value, b = form.querySelector('#new-pin-2').value;
        if (a !== b) throw new Error('Los PIN nuevos no coinciden.');
        await C.changeEmployeePin(session.employee.id, form.querySelector('#old-pin').value, a);
        notify('PIN actualizado. Vuelve a iniciar sesión.', 'success'); session = null; clearTimeout(idleTimer); return render();
      }
      if (form.id === 'backup-form') {
        const backup = await C.backup(form.querySelector('#backup-pass').value);
        download('ASISTIA-respaldo-' + C.localDay() + '.asistia', new Blob([JSON.stringify(backup)], { type:'application/json' }));
        notify('Respaldo cifrado descargado.', 'success'); return;
      }
      if (form.id === 'restore-form') {
        const file = form.querySelector('#restore-file').files[0];
        if (!file) throw new Error('Selecciona un archivo de respaldo.');
        if (!confirm('Esto reemplazará todos los datos de ASISTIA en este teléfono. ¿Deseas continuar?')) return;
        await C.restoreBackup(await file.text(), form.querySelector('#restore-pass').value, form.querySelector('#restore-admin-pin').value);
        notify('Respaldo restaurado. La sesión se cerrará.', 'success'); session = null; clearTimeout(idleTimer); activeTab = 'inicio'; return render();
      }
      if (form.id === 'change-admin-pin') {
        const a = form.querySelector('#admin-new-pin').value, b = form.querySelector('#admin-new-pin-2').value;
        if (a !== b) throw new Error('Los PIN nuevos no coinciden.');
        await C.changeAdminPin(form.querySelector('#admin-old-pin').value, a);
        notify('PIN administrativo actualizado.', 'success'); return render();
      }
    } catch (e) { notify(e.message || 'No se pudo completar la operación.', 'error'); }
  });

  let hiddenAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session) {
      hiddenAt = Date.now();
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        if (session && document.hidden) {
          session = null; activeTab = 'inicio';
          clearInterval(window.__asistiaClock);
          render();
        }
      }, 15000);
    } else if (!document.hidden) {
      if (hiddenAt && Date.now() - hiddenAt >= 15000 && session) {
        session = null; activeTab = 'inicio'; render().then(() => notify('Sesión cerrada al salir de ASISTIA.', 'warning'));
      } else scheduleAutoLock();
      hiddenAt = 0;
    }
  });

  if (!window.indexedDB || !window.crypto?.subtle) {
    gate('<div class="notice warning">Este navegador no ofrece almacenamiento seguro o criptografía Web. Abre ASISTIA desde una versión reciente de Safari, Chrome o Edge mediante HTTPS.</div>', 'Navegador no compatible');
    return;
  }
  render().catch(e => { console.error(e); gate('<div class="notice warning">' + esc(e.message || 'No se pudo iniciar ASISTIA.') + '</div>', 'No se pudo iniciar'); });
})();