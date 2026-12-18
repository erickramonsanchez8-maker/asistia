/* ==========================================================================
 * ASISTIA Face Scanner v1.0.0
 * --------------------------------------------------------------------------
 * Módulo autónomo de captura de descriptores faciales de 128 dimensiones.
 *   - Motor: face-api.js 0.22.2 (TinyFaceDetector + FaceLandmark68Net +
 *            FaceRecognitionNet), todo se ejecuta LOCALMENTE en el navegador.
 *   - No envía imágenes ni descriptores a ningún servidor.
 *   - No guarda fotografías ni plantillas (sin localStorage / IndexedDB /
 *     cookies). Los descriptores se ENTREGAN al sistema principal.
 *   - NO implementa prueba de vida (liveness): no distingue a una persona real
 *     de una foto o video. El PIN debe seguir disponible como alternativa.
 *
 * API pública: window.ASISTIAFaceScanner
 *   init, startCamera, stopCamera, loadModels, captureEnrollment,
 *   captureVerification, compareDescriptors, destroy
 *   (+ auxiliares: cancelCapture, getState, version)
 * ========================================================================== */
(function (global) {
  'use strict';

  /* ------------------------------------------------------------------------
   * 1. Configuración por defecto
   * ---------------------------------------------------------------------- */
  var VERSION = '1.0.0';

  var FACEAPI_SCRIPT_URLS = [
    'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/dist/face-api.min.js',
    'https://unpkg.com/face-api.js@0.22.2/dist/face-api.min.js'
  ];
  // Carpetas que deben contener los 7 archivos de modelos (ver documentación).
  var MODEL_BASE_URLS = [
    'https://justadudewhohacks.github.io/face-api.js/models/',
    'https://cdn.jsdelivr.net/gh/justadudewhohacks/face-api.js@master/weights/',
    'https://cdn.jsdelivr.net/npm/face-api.js@0.22.2/weights/'
  ];

  var DEFAULTS = {
    threshold: 0.45,            // distancia euclidiana máxima para considerar coincidencia
    matchStrategy: 'min',       // 'min' (mejor muestra) | 'mean' (promedio de muestras)
    minSamples: 5,              // muestras válidas mínimas para el registro
    inputSize: 320,             // TinyFaceDetector: 128,160,224,320,416,512,608
    scoreThreshold: 0.5,        // umbral interno del detector
    minDetectionScore: 0.7,     // confianza mínima para aceptar una muestra
    minFaceRatio: 0.30,         // ancho de rostro / lado menor del video (más bajo = demasiado lejos)
    maxFaceRatio: 0.85,         // más alto = demasiado cerca
    maxCenterOffset: 0.15,      // desviación máxima del centro (fracción de ancho/alto del video)
    maxYawRatioDeviation: 0.20, // |nariz − punto medio de ojos| / distancia interocular
    maxRollDegrees: 18,         // inclinación máxima de cabeza
    minBrightness: 45,          // luminancia media mínima (0-255)
    stableFramesRequired: 2,    // cuadros consecutivos estables antes de aceptar una muestra
    maxMovement: 0.12,          // movimiento máximo entre cuadros (fracción del ancho del rostro)
    sampleIntervalMs: 450,      // separación mínima entre muestras
    maxSampleSpread: 0.50,      // distancia máxima de una muestra al centroide (consistencia)
    enrollmentTimeoutMs: 35000,
    verificationTimeoutMs: 20000,
    previewIntervalMs: 300,     // frecuencia del análisis en vivo (solo detección)
    autoLoadModels: true,       // carga los modelos en segundo plano tras init()
    autoStopCamera: true,       // (solo flujo de la interfaz) libera la cámara al terminar
    keepEnrollmentInMemory: false, // (solo pruebas) conserva el último registro en RAM
    scriptUrls: FACEAPI_SCRIPT_URLS,
    modelBaseUrls: MODEL_BASE_URLS,
    getEnrolledDescriptors: null,  // async () => number[][]  (plantillas desde ASISTIA)
    onStateChange: null,        // ({camera, models, capturing, mode})
    onProgress: null,           // ({collected, target})
    onEnrollment: null,         // (resultado)
    onVerification: null,       // (resultado)
    onError: null,              // ({code, message})
    onUsePin: null,             // () => void
    postMessageOrigin: null     // origen del padre si la página está dentro de un iframe
  };

  var MESSAGES = {
    UNSUPPORTED: 'Este navegador no admite acceso a la cámara (getUserMedia).',
    INSECURE_CONTEXT: 'La cámara requiere HTTPS (o localhost). Abre la página desde una dirección segura.',
    PERMISSION_DENIED: 'Permiso de cámara denegado. Habilítalo en los ajustes del navegador/sitio y vuelve a intentar.',
    NO_CAMERA: 'No se encontró ninguna cámara en este dispositivo.',
    CAMERA_BUSY: 'La cámara está en uso por otra aplicación o pestaña. Ciérrala e intenta de nuevo.',
    CAMERA_ERROR: 'No se pudo iniciar la cámara.',
    CAMERA_TIMEOUT: 'La cámara no entregó imagen a tiempo. Intenta de nuevo.',
    CAMERA_LOST: 'Se perdió la señal de la cámara (otra app la tomó o se desconectó).',
    CAMERA_NOT_STARTED: 'La cámara no está activa. Llama primero a startCamera().',
    MODELS_NOT_LOADED: 'Los modelos de reconocimiento no están cargados.',
    MODELS_LOAD_FAILED: 'No se pudieron cargar los modelos de reconocimiento. Revisa tu conexión.',
    NOT_INITIALIZED: 'El módulo no está inicializado. Llama primero a init(container, options).',
    BUSY: 'Ya hay una captura en curso.',
    CANCELLED: 'Captura cancelada.',
    NO_FACE: 'No se detecta ningún rostro.',
    MULTIPLE_FACES: 'Hay más de un rostro en la imagen. Debe aparecer una sola persona.',
    TOO_FAR: 'Rostro demasiado lejos. Acércate al teléfono.',
    TOO_CLOSE: 'Rostro demasiado cerca. Aléjate un poco.',
    OFF_CENTER: 'Centra tu rostro dentro del óvalo.',
    LOW_CONFIDENCE: 'Detección poco clara. Mejora la iluminación y mira al frente.',
    NOT_FRONTAL: 'Mira de frente a la cámara y mantén la cabeza recta.',
    LOW_LIGHT: 'Hay muy poca luz. Busca un lugar más iluminado.',
    UNSTABLE: 'Mantente quieto un momento.',
    INSUFFICIENT_SAMPLES: 'No se obtuvieron suficientes muestras válidas.',
    INCONSISTENT_SAMPLES: 'Las muestras no son consistentes entre sí. Repite la captura.',
    INVALID_DESCRIPTOR: 'El descriptor debe ser un arreglo de 128 números.',
    INVALID_ENROLLMENT: 'La lista de descriptores registrados es inválida o está vacía.',
    INVALID_THRESHOLD: 'El umbral debe ser un número mayor que 0.',
    NO_ENROLLMENT: 'No hay un registro facial contra el cual comparar.',
    INFERENCE_FAILED: 'Falló el análisis facial en este dispositivo.'
  };

  var DESCRIPTOR_LENGTH = 128;

  /* ------------------------------------------------------------------------
   * 2. Estado interno (solo existe una instancia a la vez)
   * ---------------------------------------------------------------------- */
  var S = null; // se crea en init(), se pone en null en destroy()

  function newState(container, cfg) {
    return {
      cfg: cfg,
      container: container,
      ui: null,
      listeners: [],           // [target, type, fn, opts] para remover en destroy
      stream: null,
      video: null,
      cameraActive: false,
      cameraWanted: false,     // la cámara estaba activa cuando la pestaña se ocultó
      modelsState: 'idle',     // idle | loading | ready | error
      modelsPromise: null,
      capture: null,           // {cancelled, reason}
      inferring: false,
      previewTimer: null,
      brightnessCanvas: null,
      lastEnrollment: null,    // solo si keepEnrollmentInMemory
      mode: 'enroll',          // modo de la interfaz: enroll | verify
      uiBusy: false,
      cameraStarting: null,
      stopGen: 0,              // se incrementa en cada stopCamera() para anular arranques pendientes
      destroyed: false
    };
  }

  /* ------------------------------------------------------------------------
   * 3. Utilidades
   * ---------------------------------------------------------------------- */
  function fail(code, extra) {
    var err = { code: code, message: (extra && extra.message) || MESSAGES[code] || String(code) };
    if (extra) {
      for (var k in extra) { if (k !== 'message' && Object.prototype.hasOwnProperty.call(extra, k)) err[k] = extra[k]; }
    }
    return { success: false, error: err };
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function merge(base, extra) {
    var out = {}, k;
    for (k in base) { if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k]; }
    if (extra && typeof extra === 'object') {
      for (k in extra) { if (Object.prototype.hasOwnProperty.call(extra, k) && extra[k] !== undefined) out[k] = extra[k]; }
    }
    return out;
  }

  function safeCall(fn) {
    if (typeof fn !== 'function') return;
    try { fn.apply(null, Array.prototype.slice.call(arguments, 1)); } catch (e) { /* un callback del anfitrión no debe romper el módulo */ }
  }

  function addListener(target, type, fn, opts) {
    if (!S) return;
    target.addEventListener(type, fn, opts);
    S.listeners.push([target, type, fn, opts]);
  }

  function isDescriptor(d) {
    if (!d || typeof d.length !== 'number' || d.length !== DESCRIPTOR_LENGTH) return false;
    for (var i = 0; i < DESCRIPTOR_LENGTH; i++) {
      if (typeof d[i] !== 'number' || !isFinite(d[i])) return false;
    }
    return true;
  }

  function toPlainArray(d) {
    var out = new Array(DESCRIPTOR_LENGTH);
    for (var i = 0; i < DESCRIPTOR_LENGTH; i++) out[i] = Number(d[i]);
    return out;
  }

  function euclidean(a, b) {
    var sum = 0;
    for (var i = 0; i < DESCRIPTOR_LENGTH; i++) { var diff = a[i] - b[i]; sum += diff * diff; }
    return Math.sqrt(sum);
  }

  function round(n, p) { var f = Math.pow(10, p); return Math.round(n * f) / f; }

  function snapshot() {
    return {
      initialized: !!S,
      camera: !!(S && S.cameraActive),
      models: S ? S.modelsState : 'idle',
      capturing: !!(S && S.capture),
      mode: S ? S.mode : null
    };
  }

  function notifyState() {
    if (!S) return;
    renderBadges();
    safeCall(S.cfg.onStateChange, snapshot());
  }

  function notifyError(err) {
    if (!S) return;
    safeCall(S.cfg.onError, err);
    postToParent('error', err);
  }

  // Si la página vive dentro de un iframe, avisa al padre SOLO a un origen explícito
  // (nunca '*', porque el mensaje puede contener descriptores biométricos).
  function postToParent(type, payload) {
    try {
      if (!S || global.parent === global) return;
      var origin = S.cfg.postMessageOrigin || global.location.origin;
      if (!origin || origin === 'null') return;
      global.parent.postMessage({ source: 'ASISTIAFaceScanner', type: type, payload: payload }, origin);
    } catch (e) { /* ignorar */ }
  }

  /* ------------------------------------------------------------------------
   * 4. Interfaz
   * ---------------------------------------------------------------------- */
  function el(tag, cls, attrs) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (attrs) for (var k in attrs) { if (Object.prototype.hasOwnProperty.call(attrs, k)) n.setAttribute(k, attrs[k]); }
    return n;
  }

  function buildUI(container) {
    var root = el('div', 'asf-root');

    var header = el('div', 'asf-header');
    var title = el('h1', 'asf-title');
    title.innerHTML = '<span>ASISTIA</span> · Escáner facial';
    var badges = el('div', 'asf-badges');
    var bCam = el('span', 'asf-badge', { 'data-state': 'off' });
    bCam.innerHTML = '<i class="asf-dot"></i><span>Cámara apagada</span>';
    var bMod = el('span', 'asf-badge', { 'data-state': 'off' });
    bMod.innerHTML = '<i class="asf-dot"></i><span>Modelos: pendientes</span>';
    badges.appendChild(bCam); badges.appendChild(bMod);
    header.appendChild(title); header.appendChild(badges);

    var modes = el('div', 'asf-modes', { role: 'group', 'aria-label': 'Modo' });
    var mEnroll = el('button', 'asf-mode', { type: 'button', 'aria-pressed': 'true' }); mEnroll.textContent = 'Registro';
    var mVerify = el('button', 'asf-mode', { type: 'button', 'aria-pressed': 'false' }); mVerify.textContent = 'Verificación';
    modes.appendChild(mEnroll); modes.appendChild(mVerify);

    var stage = el('div', 'asf-stage', { 'data-tone': 'idle' });
    var video = el('video', 'asf-video', { playsinline: '', 'webkit-playsinline': '', autoplay: '', muted: '', 'aria-label': 'Vista previa de la cámara' });
    video.playsInline = true; video.muted = true; video.autoplay = true; video.hidden = true;
    var mask = el('div', 'asf-mask'); mask.appendChild(el('div', 'asf-oval'));
    var ph = el('div', 'asf-placeholder');
    ph.innerHTML = '<strong>Cámara apagada</strong><span>Pulsa «Iniciar escaneo». La imagen se procesa solo en tu dispositivo.</span>';
    stage.appendChild(video); stage.appendChild(mask); stage.appendChild(ph);

    var status = el('div', 'asf-status', { role: 'status', 'aria-live': 'polite', 'data-tone': 'idle' });
    status.innerHTML = '<i class="asf-dot"></i><span class="asf-status-text">Listo para comenzar</span>';
    var hint = el('p', 'asf-hint'); hint.textContent = 'Coloca tu rostro dentro del óvalo, de frente, con buena luz y sin otras personas detrás.';

    var progress = el('div', 'asf-progress', { hidden: '' });
    progress.innerHTML = '<div class="asf-progress-row"><span>Progreso del registro</span><span class="asf-progress-count">0/5</span></div>' +
      '<div class="asf-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>';

    var alertBox = el('div', 'asf-alert', { role: 'alert', hidden: '' });
    var result = el('div', 'asf-result', { hidden: '' });

    var actions = el('div', 'asf-actions');
    var bStart = el('button', 'asf-btn asf-btn-primary', { type: 'button' }); bStart.textContent = 'Iniciar escaneo';
    var bRetry = el('button', 'asf-btn', { type: 'button', hidden: '' }); bRetry.textContent = 'Repetir captura';
    var bPin = el('button', 'asf-btn asf-btn-pin', { type: 'button', hidden: '' }); bPin.textContent = 'Usar PIN en su lugar';
    actions.appendChild(bStart); actions.appendChild(bRetry); actions.appendChild(bPin);

    var privacy = el('p', 'asf-privacy');
    privacy.textContent = 'Privacidad: el análisis se hace en este dispositivo; no se envían ni guardan imágenes. ' +
      'Este módulo no incluye prueba de vida; el PIN sigue disponible como alternativa de acceso.';

    [header, modes, stage, status, hint, progress, alertBox, result, actions, privacy].forEach(function (n) { root.appendChild(n); });
    container.appendChild(root);

    return {
      root: root, video: video, stage: stage, placeholder: ph,
      status: status, statusText: status.querySelector('.asf-status-text'), hint: hint,
      progress: progress, progressCount: progress.querySelector('.asf-progress-count'),
      bar: progress.querySelector('.asf-bar'), barFill: progress.querySelector('.asf-bar > i'),
      alertBox: alertBox, result: result,
      bCam: bCam, bMod: bMod, mEnroll: mEnroll, mVerify: mVerify,
      bStart: bStart, bRetry: bRetry, bPin: bPin
    };
  }

  function setBadge(badge, state, text) {
    badge.setAttribute('data-state', state);
    badge.lastChild.textContent = text;
  }

  function renderBadges() {
    if (!S || !S.ui) return;
    setBadge(S.ui.bCam, S.cameraActive ? 'on' : 'off', S.cameraActive ? 'Cámara activa' : 'Cámara apagada');
    var m = S.modelsState;
    setBadge(S.ui.bMod,
      m === 'ready' ? 'on' : m === 'loading' ? 'busy' : m === 'error' ? 'error' : 'off',
      m === 'ready' ? 'Modelos listos' : m === 'loading' ? 'Cargando modelos…' : m === 'error' ? 'Error de modelos' : 'Modelos: pendientes');
    S.ui.video.hidden = !S.cameraActive;
    S.ui.placeholder.hidden = S.cameraActive;
  }

  function setStatus(tone, text) {
    if (!S || !S.ui) return;
    S.ui.status.setAttribute('data-tone', tone);
    S.ui.stage.setAttribute('data-tone', tone);
    if (S.ui.statusText.textContent !== text) S.ui.statusText.textContent = text;
  }

  function showError(err) {
    if (!S || !S.ui) return;
    S.ui.alertBox.textContent = err ? err.message : '';
    S.ui.alertBox.hidden = !err;
  }

  function showResult(tone, html) {
    if (!S || !S.ui) return;
    S.ui.result.setAttribute('data-tone', tone || 'ok');
    S.ui.result.innerHTML = html || '';
    S.ui.result.hidden = !html;
  }

  function setProgress(collected, target, visible) {
    if (!S || !S.ui) return;
    var pct = target > 0 ? Math.min(100, Math.round(collected / target * 100)) : 0;
    S.ui.progress.hidden = !visible;
    S.ui.progressCount.textContent = collected + '/' + target;
    S.ui.barFill.style.width = pct + '%';
    S.ui.bar.setAttribute('aria-valuenow', String(pct));
  }

  /* ------------------------------------------------------------------------
   * 5. Carga de librería y modelos
   * ---------------------------------------------------------------------- */
  function loadScript(url, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      var done = false;
      var timer = setTimeout(function () { finish(new Error('timeout')); }, timeoutMs || 25000);
      function finish(err) {
        if (done) return; done = true; clearTimeout(timer);
        s.onload = s.onerror = null;
        if (err) { if (s.parentNode) s.parentNode.removeChild(s); reject(err); } else resolve();
      }
      s.async = true; s.crossOrigin = 'anonymous'; s.referrerPolicy = 'no-referrer';
      s.onload = function () { finish(null); };
      s.onerror = function () { finish(new Error('network')); };
      s.src = url;
      document.head.appendChild(s);
    });
  }

  async function ensureFaceApiScript(urls) {
    if (global.faceapi && global.faceapi.nets) return;
    var lastErr = null;
    for (var i = 0; i < urls.length; i++) {
      try { await loadScript(urls[i]); if (global.faceapi && global.faceapi.nets) return; }
      catch (e) { lastErr = e; }
    }
    throw new Error('No se pudo descargar face-api.js (' + (lastErr ? lastErr.message : 'desconocido') + ').');
  }

  async function loadNetsFrom(base) {
    var f = global.faceapi;
    await Promise.all([
      f.nets.tinyFaceDetector.loadFromUri(base),
      f.nets.faceLandmark68Net.loadFromUri(base),
      f.nets.faceRecognitionNet.loadFromUri(base)
    ]);
    if (!f.nets.tinyFaceDetector.isLoaded || !f.nets.faceLandmark68Net.isLoaded || !f.nets.faceRecognitionNet.isLoaded) {
      throw new Error('Modelos incompletos');
    }
  }

  // Inferencia de calentamiento sobre un lienzo vacío. Si WebGL falla (algunos iOS/Android
  // antiguos), se cambia al backend CPU de TensorFlow.js, más lento pero funcional.
  async function warmUp() {
    var f = global.faceapi;
    var c = document.createElement('canvas'); c.width = c.height = 160;
    var run = function () { return f.detectAllFaces(c, new f.TinyFaceDetectorOptions({ inputSize: 160, scoreThreshold: 0.9 })); };
    try {
      if (f.tf && f.tf.ready) await f.tf.ready();
      await run();
    } catch (e) {
      if (f.tf && f.tf.setBackend) {
        await f.tf.setBackend('cpu');
        await f.tf.ready();
        await run();
      } else { throw e; }
    }
  }

  function loadModels() {
    if (!S) return Promise.resolve(fail('NOT_INITIALIZED'));
    var st = S;
    if (st.modelsState === 'ready') return Promise.resolve({ success: true, message: 'Modelos cargados' });
    if (st.modelsPromise) return st.modelsPromise;

    st.modelsState = 'loading'; notifyState();
    st.modelsPromise = (async function () {
      try {
        await ensureFaceApiScript(st.cfg.scriptUrls);
        var lastErr = null, ok = false, bases = st.cfg.modelBaseUrls;
        for (var i = 0; i < bases.length && !ok; i++) {
          try { await loadNetsFrom(bases[i]); ok = true; } catch (e) { lastErr = e; }
        }
        if (!ok) throw new Error('No se pudieron descargar los modelos (' + (lastErr ? lastErr.message : '') + ').');
        await warmUp();
        if (S === st) { st.modelsState = 'ready'; notifyState(); }
        return { success: true, message: 'Modelos cargados' };
      } catch (e) {
        st.modelsPromise = null;
        if (S === st) { st.modelsState = 'error'; notifyState(); }
        var res = fail('MODELS_LOAD_FAILED', { detail: String((e && e.message) || e) });
        if (S === st) notifyError(res.error);
        return res;
      }
    })();
    return st.modelsPromise;
  }

  /* ------------------------------------------------------------------------
   * 6. Cámara
   * ---------------------------------------------------------------------- */
  function mapCameraError(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') return 'PERMISSION_DENIED';
    if (n === 'NotFoundError' || n === 'DevicesNotFoundError') return 'NO_CAMERA';
    if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') return 'CAMERA_BUSY';
    return 'CAMERA_ERROR';
  }

  async function acquireStream() {
    var md = navigator.mediaDevices;
    var attempts = [
      { video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false },
      { video: { facingMode: 'user' }, audio: false },
      { video: true, audio: false }
    ];
    var lastErr = null;
    for (var i = 0; i < attempts.length; i++) {
      try { return await md.getUserMedia(attempts[i]); }
      catch (e) {
        lastErr = e;
        var code = mapCameraError(e);
        // Permiso denegado o cámara ocupada: reintentar con otras restricciones no ayuda.
        if (code === 'PERMISSION_DENIED' || code === 'CAMERA_BUSY') throw e;
      }
    }
    throw lastErr;
  }

  // Espera dimensiones reales y un fotograma reproducido.
  function waitForFirstFrame(video, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var start = Date.now();
      (function poll() {
        if (!S || S.video !== video) { reject(new Error('cancelled')); return; }
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && video.currentTime > 0) { resolve(); return; }
        if (Date.now() - start > timeoutMs) { reject(new Error('timeout')); return; }
        setTimeout(poll, 60);
      })();
    });
  }

  function releaseStream() {
    if (!S) return;
    var stream = S.stream;
    S.stream = null;
    if (stream) {
      stream.getTracks().forEach(function (t) {
        t.onended = null; t.onmute = null; t.onunmute = null;
        try { t.stop(); } catch (e) { /* ya detenida */ }
      });
    }
    if (S.video) {
      try { S.video.pause(); } catch (e) { /* ignorar */ }
      S.video.srcObject = null;
      S.video.removeAttribute('src');
      try { S.video.load(); } catch (e) { /* ignorar */ }
    }
    S.cameraActive = false;
  }

  async function startCamera() {
    if (!S) return fail('NOT_INITIALIZED');
    var st = S;
    if (st.cameraActive && st.stream) return { success: true, message: 'Cámara activa' };
    if (st.cameraStarting) return st.cameraStarting;

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      var r0 = fail(global.isSecureContext === false ? 'INSECURE_CONTEXT' : 'UNSUPPORTED'); notifyError(r0.error); return r0;
    }
    if (global.isSecureContext === false) { var r1 = fail('INSECURE_CONTEXT'); notifyError(r1.error); return r1; }

    st.cameraStarting = (async function () {
      try {
        var gen = st.stopGen;
        var stream = await acquireStream();
        if (S !== st || st.stopGen !== gen) { stream.getTracks().forEach(function (t) { t.stop(); }); return fail('CANCELLED'); }
        st.stream = stream;
        var video = st.video;
        video.muted = true; video.playsInline = true;
        video.setAttribute('playsinline', ''); video.setAttribute('muted', '');
        video.srcObject = stream;
        stream.getVideoTracks().forEach(function (t) {
          t.onended = function () { handleTrackLost(st); };
        });
        try { await video.play(); } catch (e) {
          if (e && e.name === 'NotAllowedError') throw e; // autoplay bloqueado: se reporta como permiso
        }
        await waitForFirstFrame(video, 8000);
        if (S !== st || st.stopGen !== gen) { releaseStream(); return fail('CANCELLED'); }
        st.cameraActive = true;
        st.cameraWanted = true;
        notifyState();
        schedulePreview();
        return { success: true, message: 'Cámara activa', width: video.videoWidth, height: video.videoHeight };
      } catch (e) {
        if (S === st) releaseStream();
        var code = (e && e.message === 'timeout') ? 'CAMERA_TIMEOUT' : (e && e.message === 'cancelled') ? 'CANCELLED' : mapCameraError(e);
        var res = fail(code, e && e.name ? { detail: e.name + (e.message ? ': ' + e.message : '') } : undefined);
        if (S === st) { notifyState(); if (code !== 'CANCELLED') notifyError(res.error); }
        return res;
      } finally {
        st.cameraStarting = null;
      }
    })();
    return st.cameraStarting;
  }

  function handleTrackLost(st) {
    if (S !== st || !st.stream) return;
    if (st.capture) { st.capture.cancelled = true; st.capture.reason = 'CAMERA_LOST'; }
    releaseStream();
    st.cameraWanted = false;
    notifyState();
    var err = { code: 'CAMERA_LOST', message: MESSAGES.CAMERA_LOST };
    notifyError(err);
    if (st.ui) { showError(err); setStatus('err', 'Cámara desconectada'); }
  }

  function stopCamera() {
    if (!S) return Promise.resolve({ success: true, message: 'Cámara detenida' });
    if (S.capture) { S.capture.cancelled = true; S.capture.reason = S.capture.reason || 'CANCELLED'; }
    clearTimeout(S.previewTimer); S.previewTimer = null;
    S.cameraWanted = false;
    S.stopGen++;
    releaseStream();
    notifyState();
    return Promise.resolve({ success: true, message: 'Cámara detenida' });
  }

  /* ------------------------------------------------------------------------
   * 7. Análisis de calidad
   * ---------------------------------------------------------------------- */
  function frameBrightness(video) {
    try {
      if (!S.brightnessCanvas) { S.brightnessCanvas = document.createElement('canvas'); S.brightnessCanvas.width = 32; S.brightnessCanvas.height = 32; }
      var ctx = S.brightnessCanvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0, 32, 32);
      var d = ctx.getImageData(0, 0, 32, 32).data, sum = 0;
      for (var i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      return sum / (d.length / 4);
    } catch (e) { return 255; } // si no se puede medir, no bloquea
  }

  function centerOf(points) {
    var x = 0, y = 0;
    for (var i = 0; i < points.length; i++) { x += points[i].x; y += points[i].y; }
    return { x: x / points.length, y: y / points.length };
  }

  // Devuelve null si la pose es aceptable; si no, 'NOT_FRONTAL'.
  function checkPose(landmarks, cfg) {
    try {
      var a = centerOf(landmarks.getLeftEye()), b = centerOf(landmarks.getRightEye());
      var nose = centerOf(landmarks.getNose());
      var eyeDist = Math.hypot(b.x - a.x, b.y - a.y);
      if (!eyeDist) return 'NOT_FRONTAL';
      var roll = Math.abs(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI);
      if (roll > 90) roll = 180 - roll;
      var mid = (a.x + b.x) / 2;
      var yaw = Math.abs(nose.x - mid) / eyeDist;
      if (roll > cfg.maxRollDegrees || yaw > cfg.maxYawRatioDeviation) return 'NOT_FRONTAL';
      return null;
    } catch (e) { return null; }
  }

  // Evalúa el conjunto de detecciones de un cuadro. `item` puede ser {detection, landmarks, descriptor}
  // o una FaceDetection simple.
  function evaluateFrame(items, video, cfg, requireLandmarks) {
    if (!items || items.length === 0) return { ok: false, code: 'NO_FACE' };
    if (items.length > 1) return { ok: false, code: 'MULTIPLE_FACES' };
    var item = items[0];
    var det = item.detection || item;
    var box = det.box;
    var vw = video.videoWidth, vh = video.videoHeight;
    var ratio = box.width / Math.min(vw, vh);
    if (ratio < cfg.minFaceRatio) return { ok: false, code: 'TOO_FAR', box: box };
    if (ratio > cfg.maxFaceRatio) return { ok: false, code: 'TOO_CLOSE', box: box };
    var offX = Math.abs((box.x + box.width / 2) - vw / 2) / vw;
    var offY = Math.abs((box.y + box.height / 2) - vh / 2) / vh;
    if (offX > cfg.maxCenterOffset || offY > cfg.maxCenterOffset) return { ok: false, code: 'OFF_CENTER', box: box };
    if (det.score < cfg.minDetectionScore) return { ok: false, code: 'LOW_CONFIDENCE', box: box };
    if (requireLandmarks && item.landmarks) {
      var pose = checkPose(item.landmarks, cfg);
      if (pose) return { ok: false, code: pose, box: box };
    }
    if (frameBrightness(video) < cfg.minBrightness) return { ok: false, code: 'LOW_LIGHT', box: box };
    return { ok: true, box: box, score: det.score };
  }

  function isStable(prev, box, cfg) {
    if (!prev) return false;
    var move = Math.hypot((box.x - prev.x) + (box.width - prev.width) / 2, (box.y - prev.y) + (box.height - prev.height) / 2) / box.width;
    var grow = Math.abs(box.width - prev.width) / box.width;
    return move <= cfg.maxMovement && grow <= cfg.maxMovement;
  }

  function detectorOptions() {
    var f = global.faceapi;
    return new f.TinyFaceDetectorOptions({ inputSize: S.cfg.inputSize, scoreThreshold: S.cfg.scoreThreshold });
  }

  /* ------------------------------------------------------------------------
   * 8. Vista previa en vivo (solo detección, sin descriptores: barata)
   * ---------------------------------------------------------------------- */
  function schedulePreview() {
    if (!S || S.previewTimer || document.hidden) return;
    var st = S;
    st.previewTimer = setTimeout(function () { st.previewTimer = null; previewTick(st); }, st.cfg.previewIntervalMs);
  }

  async function previewTick(st) {
    if (S !== st || !st.cameraActive || st.modelsState !== 'ready' || document.hidden) {
      if (S === st && st.cameraActive && st.modelsState !== 'ready' && st.ui && !st.capture) setStatus('warn', 'Cargando modelos…');
      if (S === st && st.cameraActive) schedulePreview();
      return;
    }
    if (st.capture || st.inferring) { schedulePreview(); return; }
    st.inferring = true;
    try {
      var dets = await global.faceapi.detectAllFaces(st.video, detectorOptions());
      if (S !== st || st.capture || !st.cameraActive) return;
      var ev = evaluateFrame(dets, st.video, st.cfg, false);
      if (ev.ok) setStatus('ok', 'Rostro detectado. Listo para escanear.');
      else setStatus(ev.code === 'NO_FACE' ? 'idle' : 'warn', MESSAGES[ev.code]);
    } catch (e) { /* un fallo puntual de la vista previa no es crítico */ }
    finally { st.inferring = false; schedulePreview(); }
  }

  /* ------------------------------------------------------------------------
   * 9. Captura de muestras
   * ---------------------------------------------------------------------- */
  function centroid(list) {
    var c = new Array(DESCRIPTOR_LENGTH).fill(0);
    list.forEach(function (d) { for (var i = 0; i < DESCRIPTOR_LENGTH; i++) c[i] += d[i]; });
    for (var j = 0; j < DESCRIPTOR_LENGTH; j++) c[j] /= list.length;
    return c;
  }

  // Motor común para registro y verificación.
  async function collect(opts) {
    if (!S) return fail('NOT_INITIALIZED');
    var st = S, cfg = st.cfg;
    if (st.capture) return fail('BUSY');
    if (!st.cameraActive || !st.stream) return fail('CAMERA_NOT_STARTED');

    var token = { cancelled: false, reason: null };
    st.capture = token;
    notifyState();
    if (st.ui) { showError(null); setStatus('warn', 'Preparando análisis…'); st.ui.stage.setAttribute('data-scanning', '1'); }

    try {
      var ml = await loadModels();
      if (!ml.success) return ml;
      if (token.cancelled) return fail(token.reason || 'CANCELLED');
      if (!st.cameraActive) return fail('CAMERA_NOT_STARTED');

      // Espera a que termine una inferencia de vista previa en curso (no se solapan).
      while (st.inferring && !token.cancelled) await sleep(20);

      var samples = [];
      var prevBox = null, stable = 0, lastSampleAt = 0;
      var lastReason = 'NO_FACE';
      var deadline = Date.now() + opts.timeoutMs;
      var f = global.faceapi;
      setProgress(0, opts.target, opts.showProgress);
      if (opts.showProgress) safeCall(cfg.onProgress, { collected: 0, target: opts.target });

      while (Date.now() < deadline) {
        if (token.cancelled) return fail(token.reason || 'CANCELLED');
        if (!st.cameraActive || S !== st) return fail('CAMERA_LOST');
        if (document.hidden) { await sleep(200); deadline += 200; continue; } // pausa si la pestaña no está visible

        var results;
        st.inferring = true;
        try {
          results = await f.detectAllFaces(st.video, detectorOptions()).withFaceLandmarks().withFaceDescriptors();
        } catch (e) {
          return fail('INFERENCE_FAILED', { detail: String((e && e.message) || e) });
        } finally { st.inferring = false; }
        if (token.cancelled) return fail(token.reason || 'CANCELLED');
        if (S !== st) return fail('CANCELLED');

        var ev = evaluateFrame(results, st.video, cfg, true);
        if (!ev.ok) {
          lastReason = ev.code; stable = 0; prevBox = ev.box || null;
          setStatus(ev.code === 'NO_FACE' ? 'err' : 'warn', MESSAGES[ev.code]);
          await sleep(60);
          continue;
        }

        if (isStable(prevBox, ev.box, cfg)) stable++; else { stable = 1; lastReason = 'UNSTABLE'; }
        prevBox = ev.box;
        if (stable < cfg.stableFramesRequired) { setStatus('warn', MESSAGES.UNSTABLE); continue; }

        var now = Date.now();
        if (now - lastSampleAt < cfg.sampleIntervalMs) { setStatus('ok', 'Rostro correcto. Mantén la posición…'); await sleep(40); continue; }

        var desc = results[0].descriptor;
        if (!isDescriptor(desc)) { lastReason = 'INFERENCE_FAILED'; continue; }
        samples.push(toPlainArray(desc));
        lastSampleAt = now; stable = 0;
        setStatus('ok', 'Muestra ' + Math.min(samples.length, opts.target) + ' de ' + opts.target + ' capturada');
        setProgress(Math.min(samples.length, opts.target), opts.target, opts.showProgress);
        if (opts.showProgress) safeCall(cfg.onProgress, { collected: Math.min(samples.length, opts.target), target: opts.target });

        if (opts.consistency && samples.length >= opts.target) {
          // Verifica consistencia: descarta muestras lejanas al centroide.
          var c = centroid(samples);
          var dists = samples.map(function (s) { return euclidean(s, c); });
          var inliers = samples.filter(function (s, i) { return dists[i] <= cfg.maxSampleSpread; });
          if (inliers.length >= opts.target) {
            var cc = centroid(inliers);
            return { ok: true, samples: inliers, spread: Math.max.apply(null, inliers.map(function (s) { return euclidean(s, cc); })) };
          }
          // Quita la muestra más alejada y sigue capturando.
          var worst = dists.indexOf(Math.max.apply(null, dists));
          samples.splice(worst, 1);
          lastReason = 'INCONSISTENT_SAMPLES';
          setProgress(samples.length, opts.target, opts.showProgress);
        } else if (!opts.consistency && samples.length >= opts.target) {
          return { ok: true, samples: samples.slice(0, opts.target), spread: 0 };
        }
      }

      // Tiempo agotado.
      var collected = samples.length;
      var reasonMsg = MESSAGES[lastReason] || '';
      if (lastReason === 'INCONSISTENT_SAMPLES') {
        return fail('INCONSISTENT_SAMPLES', { collected: collected, target: opts.target });
      }
      return fail('INSUFFICIENT_SAMPLES', {
        message: MESSAGES.INSUFFICIENT_SAMPLES + ' (' + collected + '/' + opts.target + '). ' + reasonMsg,
        reason: lastReason, collected: collected, target: opts.target
      });
    } finally {
      if (st.capture === token) st.capture = null;
      if (S === st) {
        if (st.ui) st.ui.stage.removeAttribute('data-scanning');
        notifyState();
        schedulePreview();
      }
    }
  }

  async function captureEnrollment() {
    if (!S) return fail('NOT_INITIALIZED');
    var cfg = S.cfg;
    var target = Math.max(5, Math.floor(cfg.minSamples) || 5);
    var r = await collect({ target: target, timeoutMs: cfg.enrollmentTimeoutMs, consistency: true, showProgress: true });
    var out;
    if (r.ok) {
      out = {
        success: true,
        descriptors: r.samples,
        sampleCount: r.samples.length,
        message: 'Registro facial completado',
        quality: { maxDistanceToCentroid: round(r.spread, 4), descriptorLength: DESCRIPTOR_LENGTH }
      };
    } else { out = r; }
    if (S) {
      if (!out.success && out.error.code !== 'CANCELLED') notifyError(out.error);
      safeCall(S.cfg.onEnrollment, out);
      postToParent('enrollment', out);
    }
    return out;
  }

  async function captureVerification() {
    if (!S) return fail('NOT_INITIALIZED');
    var cfg = S.cfg;
    var r = await collect({ target: 1, timeoutMs: cfg.verificationTimeoutMs, consistency: false, showProgress: false });
    var out;
    if (r.ok) {
      out = { success: true, descriptor: r.samples[0], message: 'Descriptor de verificación obtenido' };
    } else { out = r; }
    if (S && !out.success && out.error.code !== 'CANCELLED') notifyError(out.error);
    return out;
  }

  function cancelCapture() {
    if (S && S.capture) { S.capture.cancelled = true; S.capture.reason = 'CANCELLED'; }
    return { success: true };
  }

  /* ------------------------------------------------------------------------
   * 10. Comparación (distancia euclidiana)
   * ---------------------------------------------------------------------- */
  function compareDescriptors(probe, enrolledDescriptors, threshold) {
    var thr = (threshold === undefined || threshold === null) ? (S ? S.cfg.threshold : DEFAULTS.threshold) : Number(threshold);
    if (!isFinite(thr) || thr <= 0) return fail('INVALID_THRESHOLD');
    if (!isDescriptor(probe)) return fail('INVALID_DESCRIPTOR', { message: 'El descriptor a verificar debe ser un arreglo de 128 números.' });
    if (!enrolledDescriptors || typeof enrolledDescriptors.length !== 'number' || enrolledDescriptors.length === 0) return fail('INVALID_ENROLLMENT');
    var distances = [];
    for (var i = 0; i < enrolledDescriptors.length; i++) {
      if (!isDescriptor(enrolledDescriptors[i])) return fail('INVALID_ENROLLMENT', { message: 'El descriptor registrado #' + (i + 1) + ' no es válido (se esperan 128 números).' });
      distances.push(euclidean(probe, enrolledDescriptors[i]));
    }
    var min = Math.min.apply(null, distances);
    var mean = distances.reduce(function (a, b) { return a + b; }, 0) / distances.length;
    var strategy = (S && S.cfg.matchStrategy === 'mean') ? 'mean' : 'min';
    var distance = strategy === 'mean' ? mean : min;
    return {
      success: true,
      matched: distance <= thr,
      distance: distance,
      threshold: thr,
      strategy: strategy,
      minDistance: min,
      meanDistance: mean,
      distances: distances,
      bestIndex: distances.indexOf(min)
    };
  }

  /* ------------------------------------------------------------------------
   * 11. Flujo de la interfaz (botones)
   * ---------------------------------------------------------------------- */
  function setUiBusy(busy) {
    if (!S || !S.ui) return;
    S.uiBusy = busy;
    var u = S.ui;
    u.bStart.textContent = busy ? 'Detener' : 'Iniciar escaneo';
    u.bStart.setAttribute('data-danger', busy ? '1' : '0');
    u.mEnroll.disabled = u.mVerify.disabled = busy;
    u.bRetry.disabled = busy;
  }

  async function getTemplates() {
    var cfg = S.cfg;
    if (typeof cfg.getEnrolledDescriptors === 'function') {
      try { var list = await cfg.getEnrolledDescriptors(); if (list && list.length) return list; } catch (e) { /* cae al respaldo */ }
    }
    return S.lastEnrollment || null;
  }

  async function runUiFlow() {
    if (!S || !S.ui || S.uiBusy) return;
    var st = S, u = st.ui;
    setUiBusy(true);
    showError(null); showResult(null, '');
    u.bRetry.hidden = true;
    var mode = st.mode;
    setProgress(0, Math.max(5, st.cfg.minSamples), mode === 'enroll');
    try {
      if (mode === 'verify') {
        var tpl = await getTemplates();
        if (S !== st) return;
        if (!tpl) { var e0 = fail('NO_ENROLLMENT').error; showError(e0); setStatus('err', e0.message); return; }
      }

      if (st.modelsState !== 'ready') setStatus('warn', 'Cargando modelos de reconocimiento…');
      var ml = await loadModels();
      if (S !== st) return;
      if (!ml.success) { showError(ml.error); setStatus('err', 'Error al cargar modelos'); return; }

      setStatus('warn', 'Solicitando cámara…');
      var cam = await startCamera();
      if (S !== st) return;
      if (!cam.success) { if (cam.error.code !== 'CANCELLED') { showError(cam.error); setStatus('err', 'Cámara no disponible'); } return; }

      setStatus('idle', 'Centra tu rostro en el óvalo');
      var res, cmp;
      if (mode === 'enroll') {
        res = await captureEnrollment();
        if (S !== st) return;
        if (res.success) {
          if (st.cfg.keepEnrollmentInMemory) st.lastEnrollment = res.descriptors; // solo RAM, solo si se pidió
          setStatus('ok', 'Registro completado');
          showResult('ok', '<b>Registro facial completado.</b><br>Muestras: ' + res.sampleCount + ' · Descriptores de ' + DESCRIPTOR_LENGTH + ' valores entregados al sistema.');
        } else if (res.error.code !== 'CANCELLED') { showError(res.error); setStatus('err', 'No se pudo completar el registro'); }
        else setStatus('idle', 'Escaneo detenido');
      } else {
        res = await captureVerification();
        if (S !== st) return;
        if (res.success) {
          var templates = await getTemplates();
          cmp = compareDescriptors(res.descriptor, templates, st.cfg.threshold);
          if (cmp.success) {
            setStatus(cmp.matched ? 'ok' : 'err', cmp.matched ? 'Coincide con el registro' : 'No coincide con el registro');
            showResult(cmp.matched ? 'ok' : 'err',
              '<b>' + (cmp.matched ? 'Coincide' : 'No coincide') + '</b><br>Distancia: ' + cmp.distance.toFixed(4) +
              ' · Umbral: ' + cmp.threshold + ' (' + (cmp.strategy === 'mean' ? 'promedio' : 'mejor muestra') + ')');
            safeCall(st.cfg.onVerification, cmp);
            postToParent('verification', cmp);
          } else { showError(cmp.error); setStatus('err', 'No se pudo comparar'); safeCall(st.cfg.onVerification, cmp); }
        } else if (res.error.code !== 'CANCELLED') { showError(res.error); setStatus('err', 'No se pudo verificar'); safeCall(st.cfg.onVerification, res); }
        else setStatus('idle', 'Escaneo detenido');
      }
    } finally {
      if (S === st) {
        if (st.cfg.autoStopCamera) await stopCamera();
        setUiBusy(false);
        u.bRetry.hidden = false;
      }
    }
  }

  function onStartClick() {
    if (!S) return;
    if (S.uiBusy) { cancelCapture(); stopCamera(); setStatus('idle', 'Escaneo detenido'); return; }
    runUiFlow();
  }

  function onRetryClick() {
    if (!S || S.uiBusy) return;
    if (S.mode === 'enroll') S.lastEnrollment = null; // descarta el registro anterior en memoria
    showError(null); showResult(null, ''); setProgress(0, Math.max(5, S.cfg.minSamples), false);
    runUiFlow();
  }

  function setMode(mode) {
    if (!S || S.uiBusy) return;
    S.mode = mode;
    S.ui.mEnroll.setAttribute('aria-pressed', String(mode === 'enroll'));
    S.ui.mVerify.setAttribute('aria-pressed', String(mode === 'verify'));
    showError(null); showResult(null, ''); setProgress(0, Math.max(5, S.cfg.minSamples), false);
    S.ui.bRetry.hidden = true;
    setStatus('idle', mode === 'enroll' ? 'Listo para registrar' : 'Listo para verificar');
    S.ui.hint.textContent = mode === 'enroll'
      ? 'Se capturarán ' + Math.max(5, S.cfg.minSamples) + ' muestras. Mira de frente, con buena luz y sin otras personas detrás.'
      : 'Se tomará una muestra y se comparará con el registro facial existente.';
    notifyState();
  }

  /* ------------------------------------------------------------------------
   * 12. Ciclo de vida: init / destroy
   * ---------------------------------------------------------------------- */
  function onVisibility() {
    if (!S) return;
    if (document.hidden) {
      // Pestaña oculta: pausa el análisis. Si hay una captura, se cancela para no dar resultados a ciegas.
      clearTimeout(S.previewTimer); S.previewTimer = null;
      if (S.capture) { S.capture.cancelled = true; S.capture.reason = 'CANCELLED'; }
    } else if (S.cameraWanted || S.cameraActive) {
      var st = S;
      var tracks = st.stream ? st.stream.getVideoTracks() : [];
      var alive = tracks.length && tracks[0].readyState === 'live';
      if (!alive) { releaseStream(); notifyState(); startCamera(); }
      else { try { st.video.play(); } catch (e) { /* ignorar */ } schedulePreview(); }
    }
  }

  function onPageHide() { if (S) stopCamera(); } // libera la cámara al cerrar/navegar

  function onOrientation() {
    // El diseño es fluido (CSS). Solo reanudamos la reproducción por si iOS pausó el video al rotar.
    if (S && S.cameraActive) { try { S.video.play(); } catch (e) { /* ignorar */ } }
  }

  function init(container, options) {
    try {
      if (S) destroy();
      if (typeof container === 'string') container = document.querySelector(container);
      if (!container || container.nodeType !== 1) return Promise.resolve(fail('NOT_INITIALIZED', { message: 'init(): el contenedor no existe o no es un elemento HTML.' }));

      var cfg = merge(DEFAULTS, options);
      cfg.threshold = Number(cfg.threshold) > 0 ? Number(cfg.threshold) : DEFAULTS.threshold;
      cfg.minSamples = Math.max(5, Math.floor(Number(cfg.minSamples)) || 5);
      if (!Array.isArray(cfg.scriptUrls) || !cfg.scriptUrls.length) cfg.scriptUrls = FACEAPI_SCRIPT_URLS;
      if (!Array.isArray(cfg.modelBaseUrls) || !cfg.modelBaseUrls.length) cfg.modelBaseUrls = MODEL_BASE_URLS;
      cfg.modelBaseUrls = cfg.modelBaseUrls.map(function (u) { return /\/$/.test(u) ? u : u + '/'; });

      S = newState(container, cfg);
      S.ui = buildUI(container);
      S.video = S.ui.video;

      addListener(S.ui.bStart, 'click', onStartClick);
      addListener(S.ui.bRetry, 'click', onRetryClick);
      addListener(S.ui.mEnroll, 'click', function () { setMode('enroll'); });
      addListener(S.ui.mVerify, 'click', function () { setMode('verify'); });
      addListener(S.ui.bPin, 'click', function () { safeCall(S.cfg.onUsePin); postToParent('usePin', {}); });
      addListener(document, 'visibilitychange', onVisibility);
      addListener(global, 'pagehide', onPageHide);
      addListener(global, 'orientationchange', onOrientation);
      addListener(global, 'resize', onOrientation);

      if (typeof cfg.onUsePin === 'function' || global.parent !== global) S.ui.bPin.hidden = false;

      setMode('enroll');
      renderBadges();
      notifyState();

      // Carga en segundo plano: no bloquea la interfaz.
      if (cfg.autoLoadModels) { loadModels(); }

      return Promise.resolve({ success: true, message: 'Módulo inicializado', version: VERSION });
    } catch (e) {
      return Promise.resolve(fail('CAMERA_ERROR', { message: 'Error al inicializar el módulo.', detail: String((e && e.message) || e) }));
    }
  }

  function destroy() {
    if (!S) return { success: true, message: 'Nada que liberar' };
    var st = S;
    if (st.capture) { st.capture.cancelled = true; st.capture.reason = 'CANCELLED'; }
    clearTimeout(st.previewTimer); st.previewTimer = null;
    releaseStream();
    st.listeners.forEach(function (l) { try { l[0].removeEventListener(l[1], l[2], l[3]); } catch (e) { /* ignorar */ } });
    st.listeners = [];
    // Borra material biométrico en memoria.
    if (st.lastEnrollment) { st.lastEnrollment.forEach(function (d) { d.fill(0); }); st.lastEnrollment = null; }
    if (st.ui && st.ui.root && st.ui.root.parentNode) st.ui.root.parentNode.removeChild(st.ui.root);
    st.brightnessCanvas = null;
    st.destroyed = true;
    S = null;
    return { success: true, message: 'Módulo destruido y cámara liberada' };
  }

  /* ------------------------------------------------------------------------
   * 13. API pública
   * ---------------------------------------------------------------------- */
  global.ASISTIAFaceScanner = Object.freeze({
    version: VERSION,
    init: init,
    startCamera: startCamera,
    stopCamera: stopCamera,
    loadModels: loadModels,
    captureEnrollment: captureEnrollment,
    captureVerification: captureVerification,
    compareDescriptors: compareDescriptors,
    destroy: destroy,
    cancelCapture: cancelCapture,
    getState: snapshot
  });

  /* ------------------------------------------------------------------------
   * 14. Arranque autónomo (solo si la página trae el contenedor por defecto)
   * ---------------------------------------------------------------------- */
  function autoInit() {
    var root = document.getElementById('asistia-face-scanner-root');
    if (!root || root.getAttribute('data-manual') === 'true') return;
    var standalone = global.parent === global;
    // Abierto solo (pruebas): conserva el registro en RAM para poder probar la verificación.
    global.ASISTIAFaceScanner.init(root, { keepEnrollmentInMemory: standalone });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoInit);
  else autoInit();

})(window);
