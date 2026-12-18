'use strict';
(() => {
  const C = window.AsistiaCore;
  const L = window.AsistiaCompliance;
  const root = document.getElementById('app');
  if (!C || !L || !root) return;
  let decorating = false;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const fmt = value => value ? new Intl.DateTimeFormat('es-MX',{day:'2-digit',month:'short',year:'numeric'}).format(new Date(value)) : '—';
  const fmtDateTime = value => value ? new Intl.DateTimeFormat('es-MX',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date(value)) : '—';
  const localInput = () => L.localDateTimeValue(new Date());
  const types = { entrada:'Entrada', inicio_comida:'Inicio de descanso', fin_comida:'Fin de descanso', salida:'Salida' };
  const incidentNames = { omision_marcacion:'Omisión de marcación', falla_tecnica:'Falla técnica', inasistencia_justificada:'Inasistencia justificada', vacaciones:'Vacaciones', incapacidad:'Incapacidad', comision:'Comisión de trabajo', descanso:'Descanso', otra:'Otra incidencia' };
  const toast = (message, type) => {
    let el = document.getElementById('toast');
    if (!el) { el=document.createElement('div'); el.id='toast'; el.className='toast'; document.body.appendChild(el); }
    el.className='toast '+(type||'info'); el.textContent=message; el.hidden=false;
    clearTimeout(window.__asistiaLegalToast);
    window.__asistiaLegalToast=setTimeout(()=>{el.hidden=true;},5000);
  };
  function download(name, blob) {
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a'); a.href=url; a.download=name; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function downloadJSON(name, data) {
    download(name,new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}));
  }
  function csvCell(value) {
    const s=String(value ?? '');
    return '"' + s.replace(/"/g,'""').replace(/\r?\n/g,' ') + '"';
  }
  function downloadCSV(bundle) {
    const headers=['Tipo','Fecha original','Fecha de captura','Empresa','RFC','Registro patronal','Centro de trabajo','Personas en el centro','Clasificación / fecha de aplicación','Número empleado','Nombre trabajador','CURP','Puesto','Movimiento/incidencia','Modalidad','Método de autenticación / actor','Origen','Motivo/observaciones','Horas trabajadas (min)','Horas ordinarias (min)','Horas extra estimadas (min)'];
    const rows=[headers];
    const emp=new Map(bundle.employees.map(e=>[e.id,e]));
    const prof=new Map(bundle.profiles.map(p=>[p.employeeId,p]));
    const findHours=(employeeId,day)=>bundle.hours.find(h=>h.employeeId===employeeId&&(h.day===day||h.endDay===day))||{};
    const add=(kind, employeeId, employeeNo, employeeName, day, at, captured, type, mode, authMethod, source, detail)=>{
      const p=prof.get(employeeId)||{};
      const h=kind==='Asistencia'?findHours(employeeId,day):{};
      rows.push([kind,at,captured,bundle.company.legalName,bundle.company.rfc,bundle.company.employerRegistration,bundle.company.workCenter,bundle.company.centerEmployeeCount||'',(bundle.applicability&&bundle.applicability.label||'')+(bundle.applicability&&bundle.applicability.effectiveDate?' · '+bundle.applicability.effectiveDate:''),employeeNo,employeeName,p.curp,p.position,type,mode,authMethod||'',source,detail,h.workedMinutes??'',h.ordinaryMinutes??'',h.overtimeMinutes??'']);
    };
    const mirrors=new Map((bundle.attendanceMirrors||[]).map(r=>[r.id,r]));
    bundle.records.forEach(r=>{const m=mirrors.get(r.id)||{};add('Asistencia',r.employeeId,r.employeeNo,r.employeeName,r.day,r.createdAt,r.createdAt,types[r.type]||r.type,m.workMode||'presencial',m.authenticationMethod||'PIN no identificado','Electrónico','');});
    bundle.alternatives.forEach(r=>add('Asistencia',r.employeeId,r.employeeNo,r.employeeName,r.originalDay,r.originalAt,r.capturedAt,types[r.type]||r.type,r.workMode,r.actor||'administración','Alternativo',r.reason));
    bundle.incidents.forEach(r=>add('Incidencia',r.employeeId,r.employeeNo,r.employeeName,r.startDate,r.startDate,r.createdAt,incidentNames[r.category]||r.category,'',r.actor||'administración','Incidencia',r.details+' · Hasta: '+r.endDate));
    (bundle.noticeAcknowledgements||[]).forEach(n=>add('Acuse de privacidad',n.employeeId,n.employeeNo,n.employeeName,n.deliveredAt.slice(0,10),n.deliveredAt,n.deliveredAt,'Recepción aviso · '+String(n.noticeHash||'').slice(0,12),'','trabajador:'+n.employeeNo,'Acuse individual','Versión '+n.noticeVersion));
    const csv='\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
    download('ASISTIA-registro-laboral-'+new Date().toISOString().slice(0,10)+'.csv',new Blob([csv],{type:'text/csv;charset=utf-8'}));
  }
  async function buildBundle() {
    const [company,employees,profiles,records,alternatives,incidents,clarifications,corrections,noticeAcknowledgements,privacyNotice,ledger,verification,hours,trainings,implementation,stats,audit,mirrors,applicability,retention] = await Promise.all([
      L.company(),C.employees(),L.profiles(),C.allRecords(),L.alternatives(),L.incidents(),C.clarifications(),L.corrections(),L.noticeAcknowledgements(),L.currentPrivacyNotice(),L.exportVaultItems().then(a=>a.filter(x=>x.kind==='ledger').map(x=>x.object)),
      L.verifyLedger(),L.hoursSummary(await C.allRecords()),L.trainings(),L.checklist(),L.stats(),C.audit(),L.attendanceMirrors(),L.registrationApplicability(),L.retentionSummary()
    ]);
    return { format:'ASISTIA-REGISTRO-LABORAL', schemaVersion:1, exportedAt:new Date().toISOString(), timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'local', timestampSource:'reloj del dispositivo; no es sello de tiempo externo', company, applicability, retention, employees, profiles, records, attendanceMirrors:mirrors, alternatives, incidents, clarifications, corrections, noticeAcknowledgements, privacyNotice, ledger, ledgerVerification:verification, hours, trainings, implementation, stats, audit };
  }
  async function buildIntegralBackup(password) {
    const coreBackup=await C.backup(password);
    const [vaultItems,ledger]=await Promise.all([L.exportVaultItems(),L.exportVaultItems().then(a=>a.filter(x=>x.kind==='ledger').map(x=>x.object))]);
    const bundle={format:'ASISTIA-INTEGRAL-BACKUP',version:1,createdAt:new Date().toISOString(),coreBackup,compliance:{vaultItems,ledger}};
    return L.addBackup(password,bundle);
  }
  function drawPdfPage(events, bundle, page, pages, totalRows) {
    const W=1240,H=1754,canvas=document.createElement('canvas'); canvas.width=W; canvas.height=H;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#f1f5f9';ctx.fillRect(0,0,W,H);
    const grad=ctx.createLinearGradient(0,0,W,280);grad.addColorStop(0,'#071a2d');grad.addColorStop(.65,'#103b59');grad.addColorStop(1,'#087c86');
    ctx.fillStyle=grad;ctx.fillRect(0,0,W,270);
    ctx.fillStyle='#fff';ctx.font='800 36px Arial';ctx.fillText('ASISTIA · REGISTRO ELECTRÓNICO',58,86);
    ctx.font='800 28px Arial';ctx.fillText('JORNADA LABORAL',58,145);
    ctx.fillStyle='#d4e8f2';ctx.font='17px Arial';ctx.fillText((bundle.company.legalName||'Persona empleadora')+' · RFC '+(bundle.company.rfc||'No capturado'),60,190);
    ctx.fillText('Registro patronal: '+(bundle.company.employerRegistration||'No capturado')+' · Centro: '+(bundle.company.workCenter||'No capturado'),60,220);
    ctx.fillText('Plantilla: '+(bundle.company.centerEmployeeCount||'No capturada')+' · '+(bundle.applicability&&bundle.applicability.label||'Clasificación pendiente')+(bundle.applicability&&bundle.applicability.effectiveDate?' · Aplicación '+bundle.applicability.effectiveDate:''),60,250);
    ctx.textAlign='right';ctx.fillStyle='#fff';ctx.font='14px Arial';ctx.fillText('EMITIDO '+fmtDateTime(bundle.exportedAt),1180,64);ctx.fillText('PÁGINA '+(page+1)+' DE '+pages,1180,91);ctx.textAlign='left';
    ctx.fillStyle='#102c46';ctx.fillRect(58,300,W-116,54);
    const widths=[90,100,185,160,120,145,90,105,129];
    const labels=['FECHA','NÚMERO','TRABAJADOR','CURP','PUESTO','EVENTO','HORA','ORD. HH:MM','EXTRA HH:MM'];
    let x=58;labels.forEach((s,i)=>{ctx.fillStyle='#d8edf5';ctx.font='800 12px Arial';ctx.fillText(s,x+9,333);x+=widths[i];});
    const profileMap=new Map(bundle.profiles.map(p=>[p.employeeId,p]));
    const rowH=74;
    events.forEach((e,i)=>{
      const y=354+i*rowH;ctx.fillStyle=i%2?'#e9f0f5':'#fff';ctx.fillRect(58,y,W-116,rowH);
      ctx.strokeStyle='#d6e1e8';ctx.beginPath();ctx.moveTo(58,y+rowH);ctx.lineTo(W-58,y+rowH);ctx.stroke();
      const p=profileMap.get(e.employeeId)||{};
      const eventDay=e.day||e.originalDay||e.startDate;const h=(e.source==='Electrónico'||e.source==='Alternativo')?(bundle.hours||[]).find(x=>x.employeeId===e.employeeId&&(x.day===eventDay||x.endDay===eventDay))||{}:{};
      const hm=n=>String(Math.floor((Number(n)||0)/60)).padStart(2,'0')+':'+String((Number(n)||0)%60).padStart(2,'0');
      const values=[fmt(e.day||e.originalDay||e.startDate),e.employeeNo||'',e.employeeName||'',p.curp||'Pendiente',p.position||'Pendiente',e.displayType||types[e.type]||incidentNames[e.category]||e.type,e.displayTime||new Intl.DateTimeFormat('es-MX',{hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(e.at||e.originalAt||e.createdAt)),hm(h.ordinaryMinutes),hm(h.overtimeMinutes)];
      let xx=58;
      values.forEach((v,j)=>{
        ctx.save();ctx.beginPath();ctx.rect(xx+6,y+6,widths[j]-12,rowH-12);ctx.clip();
        ctx.fillStyle=j===5?'#0c6579':'#243e53';ctx.font=j===2?'600 13px Arial':'12px Arial';
        let str=String(v);while(str.length>3&&ctx.measureText(str).width>widths[j]-20)str=str.slice(0,-2)+'…';
        ctx.fillText(str,xx+9,y+29);if(j===2||j===3||j===4){ctx.font='10px Arial';ctx.fillStyle='#657e91';}
        ctx.restore();xx+=widths[j];
      });
      if(e.source==='Alternativo'||e.source==='Incidencia'){
        ctx.fillStyle='#60798b';ctx.font='10px Arial';ctx.fillText((e.source||'')+' · '+String(e.detail||'').slice(0,115),67,y+54);
      } else {
        ctx.fillStyle='#60798b';ctx.font='10px Arial';ctx.fillText((e.workMode==='teletrabajo'?'Teletrabajo':'Presencial')+' · '+(e.source||'Electrónico')+' · auth: '+(e.authenticationMethod||e.actor||'no identificada')+' · '+(e.captureAt?'capturado '+fmtDateTime(e.captureAt):''),67,y+54);
      }
    });
    const fy=1645;ctx.strokeStyle='#cbd8e0';ctx.beginPath();ctx.moveTo(58,fy);ctx.lineTo(W-58,fy);ctx.stroke();
    ctx.fillStyle='#526c80';ctx.font='12px Arial';ctx.fillText('Registros incluidos: '+totalRows+' · Cadena criptográfica: '+(bundle.ledgerVerification.valid?'verificada':'REVISAR'),58,fy+28);
    ctx.fillText('El cálculo de horas es estimado según la jornada configurada y no sustituye la revisión de nómina/contrato.',58,fy+51);
    ctx.fillText('Hora de origen: reloj local del dispositivo · Zona: '+bundle.timezone,58,fy+74);
    return canvas;
  }
  function canvasJpeg(canvas) {
    return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?blob.arrayBuffer().then(buf=>resolve(new Uint8Array(buf))).catch(reject):reject(new Error('No se pudo generar el PDF.')),'image/jpeg',0.92));
  }
  function imagePdf(images) {
    const parts=[];let offset=0;const offsets=[];
    const append=b=>{parts.push(b);offset+=b.length;};
    const text=s=>append(new TextEncoder().encode(s));
    text('%PDF-1.4\n%ASISTIA\n');
    const count=2+images.length*3;offsets[1]=offset;text('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
    offsets[2]=offset;text('2 0 obj\n<< /Type /Pages /Kids ['+images.map((_,i)=>(3+i*3)+' 0 R').join(' ')+'] /Count '+images.length+' >>\nendobj\n');
    images.forEach((jpeg,i)=>{
      const p=3+i*3,im=p+1,co=p+2;offsets[p]=offset;text(p+' 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 '+im+' 0 R >> >> /Contents '+co+' 0 R >>\nendobj\n');
      offsets[im]=offset;text(im+' 0 obj\n<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');append(jpeg);text('\nendstream\nendobj\n');
      const stream=new TextEncoder().encode('q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ\n');offsets[co]=offset;text(co+' 0 obj\n<< /Length '+stream.length+' >>\nstream\n');append(stream);text('endstream\nendobj\n');
    });
    const xref=offset;text('xref\n0 '+(count+1)+'\n0000000000 65535 f \n');for(let i=1;i<=count;i++)text(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    text('trailer\n<< /Size '+(count+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
    return new Blob(parts,{type:'application/pdf'});
  }
  async function downloadPDF(bundle) {
    const mirrorMap=new Map((bundle.attendanceMirrors||[]).map(r=>[r.id,r]));
    const records=bundle.records.map(r=>{const m=mirrorMap.get(r.id)||{};return {employeeId:r.employeeId,employeeNo:r.employeeNo,employeeName:r.employeeName,day:r.day,type:r.type,at:r.createdAt,captureAt:r.createdAt,workMode:m.workMode||'presencial',authenticationMethod:m.authenticationMethod||'PIN no identificado',source:'Electrónico'};})
      .concat(bundle.alternatives.map(r=>({employeeId:r.employeeId,employeeNo:r.employeeNo,employeeName:r.employeeName,day:r.originalDay,type:r.type,at:r.originalAt,captureAt:r.capturedAt,workMode:r.workMode,source:'Alternativo',detail:r.reason})))
      .concat(bundle.incidents.map(r=>({employeeId:r.employeeId,employeeNo:r.employeeNo,employeeName:r.employeeName,day:r.startDate,type:r.category,at:r.startDate+'T00:00:00',captureAt:r.createdAt,source:'Incidencia',detail:r.details+' · Hasta '+r.endDate})))
      .concat((bundle.noticeAcknowledgements||[]).map(n=>({employeeId:n.employeeId,employeeNo:n.employeeNo,employeeName:n.employeeName,day:n.deliveredAt.slice(0,10),type:'privacy_notice',at:n.deliveredAt,captureAt:n.deliveredAt,source:'Acuse de privacidad',detail:'Versión '+n.noticeVersion+' · SHA-256 '+n.noticeHash})))
      .sort((a,b)=>String(a.at).localeCompare(String(b.at)));
    const events=records.map(r=>Object.assign({},r,{displayType:r.type==='incidencia'?incidentNames[r.category]:types[r.type]||incidentNames[r.type]||r.type,displayTime:r.source==='Incidencia'?'—':fmtDateTime(r.at)}));
    const perPage=16,pages=Math.max(1,Math.ceil(events.length/perPage)),images=[];
    for(let i=0;i<pages;i++) images.push(await canvasJpeg(drawPdfPage(events.slice(i*perPage,(i+1)*perPage),bundle,i,pages,events.length)));
    download('ASISTIA-registro-electronico-'+new Date().toISOString().slice(0,10)+'.pdf',imagePdf(images));
  }
  async function downloadPrivacyNotice(company) {
    const html='<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Aviso de privacidad integral</title><style>body{font:15px/1.6 Arial,sans-serif;color:#162a3b;max-width:850px;margin:40px auto;padding:0 24px}h1,h2{color:#103b59}h1{font-size:26px}h2{font-size:18px;margin-top:26px}.draft{padding:14px;background:#fff4d8;border:1px solid #d5a94f}li{margin:7px 0}footer{margin-top:40px;border-top:1px solid #ccd8e1;padding-top:15px;color:#526b7e}@media print{body{margin:0;max-width:none}.draft{background:#fff}}</style></head><body>'+
    '<div class="draft"><b>BORRADOR PARA VALIDACIÓN:</b> Revisa que el contenido corresponda exactamente a las operaciones, proveedores, finalidades y plazos de tu empresa. Somételo a revisión de privacidad/laboral antes de entregarlo.</div>'+
    '<h1>Aviso de privacidad integral — control de jornada laboral</h1>'+
    '<p><b>Responsable:</b> '+esc(company.legalName||'[RAZÓN SOCIAL]')+'. <b>RFC o registro patronal:</b> '+esc(company.rfc||company.employerRegistration||'[RFC/REGISTRO]')+'. <b>Domicilio:</b> '+esc(company.address||'[DOMICILIO COMPLETO]')+'. <b>Centro de trabajo:</b> '+esc(company.workCenter||'[CENTRO DE TRABAJO]')+'.</p>'+
    '<h2>1. Datos personales tratados</h2><p>Datos de identificación y contacto laboral (nombre, número de empleado, CURP, puesto o categoría, fecha de ingreso), datos de jornada y asistencia (fecha y hora de entrada, descansos, salida, horas ordinarias y extraordinarias, incidencias y aclaraciones), modalidad de trabajo y datos técnicos de operación. Cuando el trabajador elija usar reconocimiento facial, se tratará una plantilla biométrica derivada de su rostro, considerada dato personal sensible. ASISTIA no conserva fotografía ni vídeo en el flujo descrito; sí genera y conserva una plantilla matemática cifrada en el dispositivo.</p>'+
    '<h2>2. Finalidades</h2><ul><li>Registrar, consultar y documentar la jornada laboral.</li><li>Identificar individualmente a las personas trabajadoras y administrar incidencias y aclaraciones.</li><li>Calcular estimaciones de tiempo ordinario y extraordinario para revisión administrativa.</li><li>Conservar y exportar los registros para atender obligaciones laborales y requerimientos de autoridad competente.</li><li>Finalidad biométrica opcional: autenticar 1:1 la identidad de quien solicita marcar asistencia. No se utiliza para vigilancia, emociones, productividad ni otros fines.</li></ul>'+
    '<h2>3. Consentimiento y alternativa al reconocimiento facial</h2><p>El reconocimiento facial es opcional dentro de ASISTIA. El trabajador puede utilizar el número de empleado y PIN. La plantilla facial sólo debe registrarse después de poner a disposición este aviso y obtener el consentimiento expreso, informado y por escrito mediante un mecanismo de autenticación válido. No condicione la relación laboral a utilizar biometría sin un análisis jurídico específico. La persona puede retirar el consentimiento biométrico mediante el siguiente procedimiento: '+esc(company.privacyRevocationProcedure||'[PROCEDIMIENTO DE REVOCACIÓN]')+'.</p>'+
    '<h2>4. Transferencias y destinatarios</h2><p>Los registros podrán ponerse a disposición de autoridades laborales o jurisdiccionales competentes cuando exista obligación o requerimiento legal. ' + esc(company.privacyTransfers||'[DESCRIBIR TRANSFERENCIAS Y DESTINATARIOS]') + '. La versión local de ASISTIA almacena los registros en el dispositivo y los respaldos se descargan bajo control de la empresa.</p>'+
    '<h2>5. Conservación y seguridad</h2><p>Los registros de jornada se conservarán conforme a los plazos laborales aplicables, incluyendo como mínimo el periodo de conservación legal que corresponda. ' + esc(company.privacyRetention||'[PLAZOS DE CONSERVACIÓN]') + ' <b>Conservación biométrica:</b> ' + esc(company.privacyBiometricRetention||'[PLAZO BIOMÉTRICO]') + '. Se aplican medidas de control de acceso por PIN, cifrado de plantillas biométricas y respaldos cifrados. La empresa debe proteger físicamente el teléfono, controlar el acceso, custodiar respaldos y gestionar incidentes de seguridad.</p>'+
    '<h2>6. Derechos ARCO y revocación</h2><p>Para ejercer acceso, rectificación, cancelación u oposición, o revocar el consentimiento cuando proceda, comuníquese con '+esc(company.privacyContact||'[NOMBRE/ÁREA RESPONSABLE]')+' al correo '+esc(company.privacyEmail||'[CORREO]')+' y teléfono '+esc(company.privacyPhone||'[TELÉFONO]')+', en el domicilio '+esc(company.address||'[DOMICILIO/UNIDAD DE PRIVACIDAD]')+'. Indique su nombre, derecho que desea ejercer, datos para localizar la información y documentos de identidad o representación que sean necesarios. El procedimiento de atención deberá respetar los plazos legales aplicables. La solicitud debe identificar a la persona titular y precisar el derecho que desea ejercer.</p>'+
    '<h2>7. Limitación de uso o divulgación</h2><p>Para limitar el uso o divulgación de sus datos, utilice '+esc(company.privacyLimits||'[MEDIOS Y PROCEDIMIENTO]')+'. El acceso a los registros debe limitarse al personal autorizado y a las finalidades informadas.</p>'+
    '<h2>8. Cambios al aviso</h2><p>Las modificaciones se comunicarán mediante '+esc(company.privacyChanges||'[MEDIOS DE COMUNICACIÓN]')+'. La versión vigente estará disponible en '+esc(company.workCenter||'[CENTRO DE TRABAJO]')+'.</p>'+
    '<h2>9. Responsable de privacidad</h2><p>Nombre y cargo: '+esc(company.privacyContact||'[NOMBRE]')+'. Correo: '+esc(company.privacyEmail||'[CORREO]')+'. Teléfono: '+esc(company.privacyPhone||'[TELÉFONO]')+'. Fecha de última actualización: '+new Date().toLocaleDateString('es-MX')+'.</p>'+
    '<footer>Este documento es un formato de trabajo. El patrón debe completarlo, adaptarlo a sus operaciones y validarlo con asesoría jurídica y de privacidad antes de publicarlo o recabar datos personales.</footer></body></html>';
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(html));
    const hash=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('');
    html=html.replace('<footer>','<p><b>Huella SHA-256 de control del borrador:</b> '+hash+'</p><footer>');
    await L.registerPrivacyNoticeHash(hash,{fileName:'ASISTIA-aviso-privacidad-'+hash.slice(0,12)+'.html',mimeType:'text/html',fileSize:new Blob([html]).size,source:'plantilla-generada'});
    download('ASISTIA-aviso-privacidad-'+hash.slice(0,12)+'.html',new Blob([html],{type:'text/html;charset=utf-8'}));
  }
  function options(employees) {
    return employees.map(e=>'<option value="'+esc(e.id)+'">'+esc(e.employeeNo+' · '+e.name)+'</option>').join('');
  }
  function injectCard(main, title, body, id) {
    const el=document.createElement('section');el.className='card legal-panel';el.id=id||'legal-panel';el.innerHTML='<div class="legal-card-head"><span class="legal-kicker">ASISTIA · CUMPLIMIENTO</span><h2>'+title+'</h2></div>'+body;main.appendChild(el);
  }
  function employerPanel(company, checklist) {
    const count=Number(company.centerEmployeeCount)||0;
    const applicability=count===0?'Captura el número de personas del centro para calcular el calendario.':count<=10?'Microcentro (1–10): exceptuado del registro electrónico obligatorio.':count<=50?'Pequeño (11–50): implementación obligatoria desde 1 de enero de 2030.':count<=250?'Mediano (51–250): implementación obligatoria desde 1 de enero de 2029.':'Grande (251 o más): implementación obligatoria desde 1 de mayo de 2027.';
    return '<form id="legal-company-form" class="form-stack compact">'+
      '<label for="legal-name">Razón social o nombre de la persona empleadora</label><input id="legal-name" maxlength="160" required value="'+esc(company.legalName)+'" placeholder="Razón social registrada">'+
      '<label for="legal-rfc">RFC</label><input id="legal-rfc" maxlength="13" value="'+esc(company.rfc)+'" placeholder="RFC del patrón">'+
      '<label for="legal-reg">Registro patronal (IMSS), cuando corresponda</label><input id="legal-reg" maxlength="30" value="'+esc(company.employerRegistration)+'" placeholder="Registro patronal">'+
      '<label for="legal-center">Centro de trabajo / sucursal</label><input id="legal-center" required maxlength="150" value="'+esc(company.workCenter)+'" placeholder="Nombre del centro de trabajo">'+
      '<label for="legal-center-count">Personas trabajadoras en este centro</label><input id="legal-center-count" type="number" min="1" max="100000" value="'+esc(company.centerEmployeeCount||'')+'" placeholder="Número total del centro"><p class="field-hint">'+esc(applicability)+'</p>'+
      '<label for="legal-address">Domicilio del centro de trabajo</label><input id="legal-address" required maxlength="240" value="'+esc(company.address)+'" placeholder="Domicilio completo">'+
      '<label for="legal-state">Entidad federativa</label><input id="legal-state" maxlength="80" value="'+esc(company.state)+'" placeholder="Estado">'+
      '<label for="legal-privacy-contact">Responsable / área de privacidad</label><input id="legal-privacy-contact" required maxlength="120" value="'+esc(company.privacyContact||'')+'" placeholder="Nombre o área responsable">'+
      '<label for="legal-privacy-email">Correo para derechos ARCO</label><input id="legal-privacy-email" type="email" required maxlength="160" value="'+esc(company.privacyEmail||'')+'" placeholder="privacidad@empresa.com">'+
      '<label for="legal-privacy-phone">Teléfono para derechos ARCO</label><input id="legal-privacy-phone" required maxlength="30" value="'+esc(company.privacyPhone||'')+'" placeholder="Teléfono de contacto">'+
      '<label for="legal-privacy-retention">Conservación de registros</label><textarea id="legal-privacy-retention" required maxlength="1200">'+esc(company.privacyRetention||'')+'</textarea>'+
      '<label for="legal-privacy-biometrics">Conservación de plantillas biométricas</label><textarea id="legal-privacy-biometrics" required maxlength="900">'+esc(company.privacyBiometricRetention||'')+'</textarea>'+
      '<label for="legal-privacy-transfers">Transferencias y destinatarios</label><textarea id="legal-privacy-transfers" required maxlength="900">'+esc(company.privacyTransfers||'')+'</textarea>'+
      '<label for="legal-privacy-limits">Medios para limitar uso o divulgación</label><textarea id="legal-privacy-limits" required maxlength="700">'+esc(company.privacyLimits||'')+'</textarea>'+
      '<label for="legal-privacy-changes">Cómo comunicar cambios al aviso</label><textarea id="legal-privacy-changes" required maxlength="700">'+esc(company.privacyChanges||'')+'</textarea>'+
      '<label for="legal-privacy-revocation">Procedimiento para retirar consentimiento biométrico</label><textarea id="legal-privacy-revocation" required maxlength="700">'+esc(company.privacyRevocationProcedure||'')+'</textarea>'
      '<button class="btn primary full" type="submit">Guardar datos patronales</button></form>'+
      '<div class="divider"></div><h3>Implementación en el centro de trabajo</h3>'+
      '<p class="field-hint">Marca cada punto sólo cuando exista evidencia fuera de la aplicación.</p>'+
      '<form id="legal-checklist-form" class="form-stack compact">'+
      '<label class="legal-check"><input type="checkbox" id="legal-contract" '+(checklist.contractUpdated?'checked':'')+'> Contratos y reglamento actualizados para describir el sistema.</label>'+
      '<label class="legal-check"><input type="checkbox" id="legal-privacy" '+(checklist.privacyNoticeDelivered?'checked':'')+'> Aviso de privacidad entregado a las personas trabajadoras.</label>'+
      '<label class="legal-check"><input type="checkbox" id="legal-training" '+(checklist.trainingCompleted?'checked':'')+'> Personal capacitado para registrar, consultar e informar incidencias.</label>'+
      '<label class="legal-check"><input type="checkbox" id="legal-alternative" '+(checklist.alternateProcedureDefined?'checked':'')+'> Procedimiento alternativo comunicado para fallas o imposibilidad de marcar.</label>'+
      '<label class="legal-check"><input type="checkbox" id="legal-backup" '+(checklist.backupResponsibleAssigned?'checked':'')+'> Responsable y frecuencia de respaldos definidos.</label>'+
      '<button class="btn secondary full" type="submit">Guardar lista de implementación</button></form>'+
      '<div class="notice warning"><b>El software no sustituye estos actos patronales.</b> La modificación de contratos, la entrega del aviso de privacidad y la capacitación deben realizarse y conservarse con evidencia real.</div>'+
      '<div class="divider"></div><h3>Aviso de privacidad</h3><p class="field-hint">Genera el borrador, revisa su contenido y, si asesoría modifica el documento, sube la versión final ya aprobada para registrar su huella exacta antes de entregarla.</p><button class="btn secondary full" type="button" data-legal-action="privacy-notice">Generar borrador de aviso de privacidad</button><form id="legal-privacy-final-form" class="form-stack compact"><label>Documento final aprobado (PDF, HTML, DOCX u otro)</label><input name="file" type="file" required><button class="btn secondary full" type="submit">Registrar huella del aviso final</button></form>'+
      '<div class="notice subtle"><b>Tratamiento biométrico:</b> si se activa reconocimiento facial, informa expresamente que la plantilla biométrica es dato personal sensible, explica su finalidad exclusiva de autenticación para asistencia, almacenamiento, acceso, conservación y derechos de la persona. No utilices la plantilla para otros fines.</div>'+
      '<div class="divider"></div><h3>Respaldo integral cifrado</h3>'+
      '<form id="legal-backup-form" class="form-stack compact"><label>Contraseña (mínimo 12 caracteres)</label><input name="password" type="password" minlength="12" required autocomplete="new-password"><button class="btn primary full" type="submit">Crear respaldo integral</button></form>'+
      '<form id="legal-restore-form" class="form-stack compact"><label>Archivo .asistia-integral</label><input name="file" type="file" accept=".asistia-integral,application/json" required><label>Contraseña del respaldo</label><input name="password" type="password" required><label>PIN administrativo</label><input name="pin" type="password" inputmode="numeric" minlength="6" maxlength="6" required><button class="btn danger full" type="submit">Restaurar respaldo integral</button></form>'+
      '<p class="field-hint">El respaldo integral incluye la base de asistencia y la bóveda de cumplimiento. Conserva el archivo y la contraseña por separado.</p>';
  }
  function profilePanel(employees, profiles) {
    const map=new Map(profiles.map(p=>[p.employeeId,p]));
    if(!employees.length) return '<p class="muted">Registra primero a tu personal en la sección Personal.</p>';
    return '<p class="field-hint">La CURP y el puesto son campos del expediente laboral. Completa una ficha por persona.</p>'+employees.map(e=>{
      const p=map.get(e.id)||{};
      return '<form class="legal-profile-form" data-employee-id="'+esc(e.id)+'"><div class="legal-profile-title"><b>'+esc(e.name)+'</b><small>'+esc(e.employeeNo)+'</small></div>'+
        '<label>CURP</label><input name="curp" maxlength="18" autocapitalize="characters" value="'+esc(p.curp||'')+'" placeholder="18 caracteres">'+
        '<label>Puesto o categoría</label><input name="position" maxlength="100" value="'+esc(p.position||'')+'" placeholder="Puesto de trabajo">'+
        '<label>Fecha de ingreso</label><input name="hireDate" type="date" value="'+esc(p.hireDate||'')+'">'+
        '<label>Minutos ordinarios programados por día</label><input name="dailyMinutes" type="number" min="0" max="1440" value="'+esc(p.dailyMinutes??480)+'">'+
        '<label>Centro o modalidad habitual</label><input name="workCenter" maxlength="120" value="'+esc(p.workCenter||'')+'" placeholder="Sucursal / equipo">'+
        '<label>Tipo de contrato</label><input name="contractType" maxlength="80" value="'+esc(p.contractType||'')+'" placeholder="Indeterminado, temporal, etc.">'+
        '<label>Fecha de terminación (si aplica)</label><input name="separationDate" type="date" value="'+esc(p.separationDate||'')+'"><p class="field-hint">Al guardar una fecha igual o anterior a hoy, la baja requiere PIN administrativo; el sistema desactiva el acceso y elimina la plantilla facial. Los registros se conservan durante la relación y al menos un año después.</p>'+
        '<label>Excepción al registro electrónico (si aplica)</label><select name="exemptionReason"><option value="">Sin excepción documentada</option>'+[['buques','Trabajo en buques'],['tripulaciones_aeronauticas','Tripulación aeronáutica'],['ferrocarrilero','Trabajo ferrocarrilero'],['autotransporte','Autotransporte'],['maniobras_servicio_publico','Maniobras de servicio público'],['deportistas_profesionales','Deportistas profesionales'],['artistas_interpretes','Artistas, intérpretes o ejecutantes'],['trabajo_domicilio','Trabajo a domicilio'],['trabajadoras_hogar','Personas trabajadoras del hogar'],['industria_familiar','Industria familiar'],['mineria_prospeccion_preparacion','Minería en prospección/preparación'],['plataformas_maritimas','Plataformas marítimas'],['agentes_comercio_exterior','Agentes de comercio, seguros, vendedores y promotores fuera del domicilio patronal'],['confianza_autonomia','Personal de confianza con autonomía efectiva']].map(x=>'<option value="'+x[0]+'" '+(p.exemptionReason===x[0]?'selected':'')+'>'+x[1]+'</option>').join('')+'</select>'+
        '<label>Fundamento y evidencia de la excepción</label><textarea name="exceptionEvidence" maxlength="500" placeholder="Describe el supuesto aplicable y la evidencia documental">'+esc(p.exceptionEvidence||'')+'</textarea>'+
        '<label class="legal-check"><input type="checkbox" name="autonomyConfirmed" '+(p.autonomyConfirmed?'checked':'')+'> Para personal de confianza, confirmo autonomía efectiva para organizar, distribuir, interrumpir y reanudar el tiempo de trabajo.</label>'+
        '<label class="legal-check"><input type="checkbox" name="voluntaryElectronicRecord" '+(p.voluntaryElectronicRecord?'checked':'')+'> Aunque exista excepción, esta persona utilizará voluntariamente ASISTIA.</label>'+
        '<button class="btn secondary full" type="submit">Guardar ficha laboral</button></form>';
    }).join('<div class="divider"></div>');
  }
  function recordsPanel(employees, stats, verification, trainings) {
    const applicability=stats.applicability||{label:'Pendiente de clasificar',effectiveDate:null};
    const retention=stats.retention||{active:0,postTermination:0,reviewEligible:0,missingSeparationDate:0};
    return '<div class="legal-export-grid">'+
      '<button class="btn primary" type="button" data-legal-export="pdf">PDF laboral</button>'+
      '<button class="btn secondary" type="button" data-legal-export="json">Exportar JSON</button>'+
      '<button class="btn secondary" type="button" data-legal-export="csv">Exportar CSV</button>'+
      '<button class="btn secondary" type="button" data-legal-action="verify">Verificar integridad</button></div>'+
      '<div class="legal-stats"><span><b>'+stats.ledgerCount+'</b> eventos firmados</span><span><b>'+stats.alternativeCount+'</b> alternativos</span><span><b>'+stats.incidentCount+'</b> incidencias</span></div>'+
      '<div class="notice subtle"><b>Calendario STPS:</b> '+esc(applicability.label)+(applicability.effectiveDate?' · fecha de implementación: '+fmt(applicability.effectiveDate):'')+'. La excepción de microcentros no elimina otras obligaciones laborales.</div>'+
      '<div class="notice subtle"><b>Conservación mínima:</b> durante toda la relación laboral y al menos un año después de su terminación. Expedientes activos: '+retention.active+' · dentro del periodo posterior: '+retention.postTermination+' · revisión de conservación: '+retention.reviewEligible+' · bajas sin fecha: '+retention.missingSeparationDate+'. ASISTIA no elimina automáticamente registros históricos.</div>'+
      '<div class="notice '+(verification.valid?'':'warning')+'"><b>Cadena de integridad:</b> '+(verification.valid?'verificada · '+verification.count+' eventos':'requiere revisión · '+(verification.brokenAt||'sin detalle'))+'. Las firmas son locales y no equivalen a un sello de tiempo certificado externo.</div>'+
      '<div class="divider"></div><h3>Registro alternativo por contingencia</h3>'+
      '<p class="field-hint">Utilízalo cuando una persona no pudo registrar en el sistema. Conserva la hora original y la hora de captura posterior como datos distintos. Requiere autorización administrativa.</p>'+
      '<form id="legal-alt-form" class="form-stack compact"><label>Persona trabajadora</label><select name="employeeId" required><option value="">Selecciona</option>'+options(employees)+'</select>'+
      '<label>Movimiento original</label><select name="type" required><option value="entrada">Entrada</option><option value="inicio_comida">Inicio de descanso</option><option value="fin_comida">Fin de descanso</option><option value="salida">Salida</option></select>'+
      '<label>Fecha y hora en que ocurrió</label><input name="originalAt" type="datetime-local" value="'+localInput()+'" required>'+
      '<label>Causa y evidencia disponible</label><textarea name="reason" maxlength="500" required placeholder="Describe la falla, omisión o imposibilidad y la evidencia que la respalda."></textarea>'+
      '<button class="btn primary full" type="submit">Guardar registro alternativo</button></form>'+
      '<div class="divider"></div><h3>Registrar incidencia laboral</h3>'+
      '<form id="legal-incident-form" class="form-stack compact"><label>Persona trabajadora</label><select name="employeeId" required><option value="">Selecciona</option>'+options(employees)+'</select>'+
      '<label>Tipo de incidencia</label><select name="category" required>'+Object.keys(incidentNames).map(k=>'<option value="'+k+'">'+incidentNames[k]+'</option>').join('')+'</select>'+
      '<label>Fecha inicial</label><input name="startDate" type="date" required><label>Fecha final</label><input name="endDate" type="date" required>'+
      '<label>Detalle / referencia documental</label><textarea name="details" maxlength="700" required placeholder="Describe la incidencia y, si existe, referencia del documento soporte."></textarea>'+
      '<button class="btn primary full" type="submit">Guardar incidencia</button></form>'+
      '<div class="divider"></div><h3>Capacitación del personal</h3>'+
      '<form id="legal-training-form" class="form-stack compact"><label>Tema impartido</label><input name="title" maxlength="120" required placeholder="Uso del registro, incidencias y consulta">'+
      '<label>Persona instructora</label><input name="instructor" maxlength="100" required><label>Fecha</label><input name="date" type="date" required>'+
      '<label>Personas capacitadas</label><select name="employeeIds" multiple size="5" required>'+employees.map(e=>'<option value="'+esc(e.id)+'">'+esc(e.employeeNo+' · '+e.name)+'</option>').join('')+'</select>'+
      '<button class="btn secondary full" type="submit">Guardar evidencia de capacitación</button></form>'+
      '<p class="field-hint">'+trainings.length+' sesiones de capacitación registradas.</p>';
  }
  async function decorate() {
    const main=root.querySelector('.main-content');
    const nav=root.querySelector('.bottom-nav');
    if(!main||!nav||main.querySelector('.legal-panel')||decorating) return;
    const active=nav.querySelector('button.active');
    const tab=active&&active.dataset.tab;
    const admin=!!nav.querySelector('[data-tab="ajustes"]');
    decorating=true;
    try {
      if(admin&&tab==='ajustes') {
        const [company,checklist]=await Promise.all([L.company(),L.checklist()]);
        if(main.isConnected&&!main.querySelector('.legal-panel')) injectCard(main,'Datos patronales y puesta en marcha',employerPanel(company,checklist),'legal-employer-panel');
      } else if(admin&&tab==='empleados') {
        const [employees,profiles]=await Promise.all([C.employees(),L.profiles()]);
        if(main.isConnected&&!main.querySelector('.legal-panel')) injectCard(main,'Expediente laboral',profilePanel(employees,profiles),'legal-profile-panel');
      } else if(admin&&tab==='registros') {
        const [employees,stats,verification,trainings]=await Promise.all([C.employees(),L.stats(),L.verifyLedger(),L.trainings()]);
        if(main.isConnected&&!main.querySelector('.legal-panel')) injectCard(main,'Herramientas de cumplimiento y exportación',recordsPanel(employees,stats,verification,trainings),'legal-records-panel');
      } else if(admin&&tab==='aclaraciones') {
        const items=await C.clarifications();
        const pending=items.filter(x=>x.status==='pendiente');
        const body=pending.length ? '<form id="legal-correction-form" class="form-stack compact"><label>Solicitud</label><select name="clarificationId" required>'+pending.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.employeeNo+' · '+fmt(x.createdAt)+' · '+x.message.slice(0,70))+'</option>').join('')+'</select><label>Resolución</label><select name="decision" required><option value="aceptada">Aclaración aceptada</option><option value="no_procede">No procede</option></select><label>Resolución / detalle de corrección</label><textarea name="details" minlength="8" maxlength="700" required placeholder="Explica la corrección o los motivos de improcedencia. No se modifica el registro original."></textarea><button class="btn primary full" type="submit">Registrar resolución inalterable</button></form>' : '<p class="field-hint">No hay solicitudes pendientes de resolución.</p>';
        if(main.isConnected&&!main.querySelector('.legal-panel')) injectCard(main,'Resolución de aclaraciones',body,'legal-correction-panel');
      } else if(!admin&&tab==='inicio') {
        const employeeNo=root.querySelector('.user-chip small')?.textContent||'';
        const employeeId=window.__asistiaLoggedEmployeeId||null;
        const sessionName=root.querySelector('.user-chip b')?.textContent||'';
        const emps=await C.employees();
        const employee=emps.find(e=>e.name===sessionName)||emps.find(e=>employeeNo.includes(e.employeeNo));
        if(employee&&main.isConnected&&!main.querySelector('.legal-panel')) {
          const mode=await L.workMode(employee.id);
          const ack=await L.hasNoticeAcknowledged(employee.id);
          const noticeBody=ack?'<div class="notice subtle">Aviso de privacidad recibido y registrado el '+fmt((await L.noticeAcknowledgements()).find(x=>x.employeeId===employee.id)?.deliveredAt)+'.</div>':'<div class="notice warning"><b>Antes de marcar asistencia:</b> la empresa debe haberte entregado su aviso de privacidad. Léelo y confirma su recepción. Esta confirmación no es consentimiento para reconocimiento facial ni condiciona tu acceso al PIN.</div><form id="legal-notice-ack-form" data-employee-id="'+esc(employee.id)+'" class="form-stack compact"><label class="legal-check"><input type="checkbox" name="acknowledged" required> Confirmo que recibí y leí el aviso de privacidad de mi empleador.</label><button class="btn primary full" type="submit">Registrar recepción del aviso</button></form>';
          const modeBody='<p class="field-hint">Selecciona modalidad presencial o teletrabajo. No se utiliza GPS.</p><label for="legal-workmode">Modalidad de la jornada</label><select id="legal-workmode" data-employee-id="'+esc(employee.id)+'"><option value="presencial" '+(mode==='presencial'?'selected':'')+'>Presencial</option><option value="teletrabajo" '+(mode==='teletrabajo'?'selected':'')+'>Teletrabajo</option></select><p class="field-hint">La modalidad queda asociada a los movimientos posteriores.</p>';
          injectCard(main,'Aviso de privacidad y modalidad',noticeBody+modeBody,'legal-workmode-panel');
        }
      }
    } catch(error) { console.warn('ASISTIA: no se pudo mostrar el panel de cumplimiento.',error); }
    decorating=false;
  }
  const observer=new MutationObserver(()=>{ if(!decorating) decorate(); });
  observer.observe(root,{childList:true,subtree:true});
  decorate();

  document.addEventListener('change',async ev=>{
    const select=ev.target.closest('#legal-workmode');
    if(select){
      try{await L.setWorkMode(select.dataset.employeeId,select.value);toast('Modalidad de trabajo guardada.','success');}
      catch(error){toast(error.message,'error');}
    }
  });
  document.addEventListener('submit',async ev=>{
    const form=ev.target;
    if(!form.id.startsWith('legal-')&&!form.classList.contains('legal-profile-form')) return;
    ev.preventDefault();
    try{
      if(form.id==='legal-privacy-final-form'){
        const file=form.elements.file.files[0];if(!file)throw new Error('Selecciona el aviso final aprobado.');
        const digest=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
        const hash=Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('');
        await L.registerPrivacyNoticeHash(hash,{fileName:file.name,mimeType:file.type||'application/octet-stream',fileSize:file.size,source:'documento-final-cargado'});
        toast('Huella SHA-256 del aviso final registrada: '+hash.slice(0,16)+'… Se debe volver a marcar la entrega de esta versión y pedir un nuevo acuse a cada trabajador.','success');form.reset();
        const panel=root.querySelector('#legal-employer-panel');if(panel)panel.remove();return decorate();
      }
      if(form.id==='legal-notice-ack-form'){
        const employeeId=form.dataset.employeeId;
        if(!form.elements.acknowledged.checked) throw new Error('Confirma primero que recibiste el aviso.');
        await L.acknowledgePrivacyNotice(employeeId);
        toast('Recepción del aviso registrada en la bitácora.','success');
        const panel=root.querySelector('#legal-workmode-panel');if(panel)panel.remove();return decorate();
      }
      if(form.id==='legal-company-form'){
        await L.saveCompany({legalName:form.querySelector('#legal-name').value,rfc:form.querySelector('#legal-rfc').value,employerRegistration:form.querySelector('#legal-reg').value,workCenter:form.querySelector('#legal-center').value,centerEmployeeCount:form.querySelector('#legal-center-count').value,address:form.querySelector('#legal-address').value,state:form.querySelector('#legal-state').value,privacyContact:form.querySelector('#legal-privacy-contact').value,privacyEmail:form.querySelector('#legal-privacy-email').value,privacyPhone:form.querySelector('#legal-privacy-phone').value,privacyRetention:form.querySelector('#legal-privacy-retention').value,privacyBiometricRetention:form.querySelector('#legal-privacy-biometrics').value,privacyTransfers:form.querySelector('#legal-privacy-transfers').value,privacyLimits:form.querySelector('#legal-privacy-limits').value,privacyChanges:form.querySelector('#legal-privacy-changes').value,privacyRevocationProcedure:form.querySelector('#legal-privacy-revocation').value});
        toast('Datos patronales guardados. Si cambiaron datos descritos en el aviso, se exigirá generar y entregar una nueva versión.','success');
        const panel=root.querySelector('#legal-employer-panel');if(panel)panel.remove();return decorate();
      }
      if(form.id==='legal-checklist-form'){
        await L.saveChecklist({contractUpdated:form.querySelector('#legal-contract').checked,privacyNoticeDelivered:form.querySelector('#legal-privacy').checked,trainingCompleted:form.querySelector('#legal-training').checked,alternateProcedureDefined:form.querySelector('#legal-alternative').checked,backupResponsibleAssigned:form.querySelector('#legal-backup').checked});
        toast('Lista de implementación guardada. Conserva evidencia documental de cada punto.','success');return;
      }
      if(form.classList.contains('legal-profile-form')){
        const employeeId=form.dataset.employeeId;const employee=(await C.employees()).find(e=>e.id===employeeId);
        const data=Object.fromEntries(new FormData(form).entries());
        data.autonomyConfirmed=!!form.querySelector('[name="autonomyConfirmed"]')?.checked;
        data.voluntaryElectronicRecord=!!form.querySelector('[name="voluntaryElectronicRecord"]')?.checked;
        const now=new Date();const today=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0')+'-'+String(now.getDate()).padStart(2,'0');
        const separationDue=!!(data.separationDate&&data.separationDate<=today&&employee&&employee.active);
        let adminPin=null;
        if(separationDue){adminPin=prompt('La fecha de terminación ya llegó. Confirma el PIN administrativo para desactivar el acceso y eliminar la plantilla facial, si existe.');if(adminPin===null)return;if(!(await C.loginAdmin(adminPin)))throw new Error('PIN administrativo incorrecto.');}
        await L.saveProfile(employeeId,data,employee);
        if(separationDue) await C.setEmployeeActive(employeeId,false,adminPin);
        toast(separationDue?'Baja registrada: acceso desactivado y plantilla facial eliminada si existía.':'Expediente laboral actualizado.','success');
        const panel=root.querySelector('#legal-profile-panel');if(panel)panel.remove();return decorate();
      }
      if(form.id==='legal-alt-form'){
        const pin=prompt('Confirma el PIN administrativo para autorizar el registro alternativo.');
        if(pin===null)return;
        if(!(await C.loginAdmin(pin)))throw new Error('PIN administrativo incorrecto.');
        const employee=(await C.employees()).find(e=>e.id===form.elements.employeeId.value);
        await L.addAlternative({originalAt:form.elements.originalAt.value,type:form.elements.type.value,reason:form.elements.reason.value},employee,'administración');
        toast('Registro alternativo guardado con hora original y hora de captura.','success');form.reset();return decorate();
      }
      if(form.id==='legal-incident-form'){
        const pin=prompt('Confirma el PIN administrativo para registrar la incidencia.');
        if(pin===null)return;
        if(!(await C.loginAdmin(pin)))throw new Error('PIN administrativo incorrecto.');
        const employee=(await C.employees()).find(e=>e.id===form.elements.employeeId.value);
        await L.addIncident({category:form.elements.category.value,startDate:form.elements.startDate.value,endDate:form.elements.endDate.value,details:form.elements.details.value},employee,'administración');
        toast('Incidencia agregada a la bitácora.','success');form.reset();return decorate();
      }
      if(form.id==='legal-backup-form'){
        const pin=prompt('Confirma el PIN administrativo para crear el respaldo integral.');
        if(pin===null)return;
        if(!(await C.loginAdmin(pin)))throw new Error('PIN administrativo incorrecto.');
        const file=await buildIntegralBackup(form.elements.password.value);
        download('ASISTIA-integral-'+new Date().toISOString().slice(0,10)+'.asistia-integral',new Blob([JSON.stringify(file)],{type:'application/json'}));
        toast('Respaldo integral cifrado generado. Guarda el archivo y la contraseña por separado.','success');form.reset();return;
      }
      if(form.id==='legal-restore-form'){
        const file=form.elements.file.files[0];if(!file)throw new Error('Selecciona el respaldo integral.');
        const pin=form.elements.pin.value;if(!(await C.loginAdmin(pin)))throw new Error('PIN administrativo incorrecto.');
        if(!confirm('La restauración reemplazará los datos de asistencia y cumplimiento de este teléfono. ¿Continuar?'))return;
        const backupText=await file.text();
        const outer=await L.readIntegralBackup(backupText,form.elements.password.value);
        if(!outer.coreBackup)throw new Error('El archivo no contiene el respaldo principal de asistencia.');
        await C.restoreBackup(JSON.stringify(outer.coreBackup),form.elements.password.value,pin);
        await L.restoreIntegralBackup(backupText,form.elements.password.value);
        toast('Respaldo integral restaurado. Cierra sesión y vuelve a entrar.','success');form.reset();return;
      }
      if(form.id==='legal-correction-form'){
        const pin=prompt('Confirma el PIN administrativo para resolver la solicitud.');
        if(pin===null)return;
        if(!(await C.loginAdmin(pin)))throw new Error('PIN administrativo incorrecto.');
        const decision=form.elements.decision.value;
        const details=form.elements.details.value.trim();
        await C.reviewClarification(form.elements.clarificationId.value,pin,'Resolución: '+(decision==='aceptada'?'Aceptada. ':'No procede. ')+details);
        await L.addCorrection(form.elements.clarificationId.value,decision,details,'administración');
        toast('Resolución registrada sin modificar la marcación original.','success');
        return decorate();
      }
      if(form.id==='legal-training-form'){
        const pin=prompt('Confirma el PIN administrativo para registrar la capacitación.');
        if(pin===null)return;
        if(!(await C.loginAdmin(pin)))throw new Error('PIN administrativo incorrecto.');
        const ids=Array.from(form.elements.employeeIds.selectedOptions).map(o=>o.value);
        await L.addTraining({title:form.elements.title.value,instructor:form.elements.instructor.value,date:form.elements.date.value,employeeIds:ids},await C.employees(),'administración');
        toast('Capacitación registrada. Conserva listas de asistencia y materiales como evidencia.','success');form.reset();return decorate();
      }
    }catch(error){toast(error.message||'No se pudo completar la operación.','error');}
  });
  document.addEventListener('click',async ev=>{
    const btn=ev.target.closest('[data-legal-export],[data-legal-action]');
    if(!btn)return;
    try{
      if(btn.dataset.legalAction==='verify'){
        const result=await L.verifyLedger();
        toast(result.valid?'Cadena verificada: '+result.count+' eventos.':'Integridad no válida; revisar secuencia '+result.brokenAt+'.',result.valid?'success':'error');return;
      }
      const pin=prompt('Confirma el PIN administrativo para continuar.');
      if(pin===null)return;
      if(!(await C.loginAdmin(pin)))throw new Error('PIN administrativo incorrecto.');
      await L.appendLedger('compliance_export_created',{type:btn.dataset.legalExport,createdAt:new Date().toISOString()},'administración');
      if(btn.dataset.legalAction==='privacy-notice'){await downloadPrivacyNotice(await L.company());toast('Borrador generado y huella registrada. Completa y valida todos los campos antes de entregarlo.','warning');return;}
      const bundle=await buildBundle();
      if(btn.dataset.legalExport==='json') downloadJSON('ASISTIA-registro-laboral-'+new Date().toISOString().slice(0,10)+'.json',bundle);
      else if(btn.dataset.legalExport==='csv') downloadCSV(bundle);
      else if(btn.dataset.legalExport==='pdf') await downloadPDF(bundle);
      toast('Documento de cumplimiento generado. Conserva una copia junto con los contratos y avisos correspondientes.','success');
    }catch(error){toast(error.message||'No se pudo generar el documento.','error');}
  });
})();