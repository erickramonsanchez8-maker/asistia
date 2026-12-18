'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { indexedDB } = require('fake-indexeddb');

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function readStore(name) {
  const db = await requestResult(indexedDB.open('asistia-mobile', 1));
  try {
    return await requestResult(db.transaction(name, 'readonly').objectStore(name).getAll());
  } finally { db.close(); }
}
function loadCore() {
  const window = {};
  const context = {
    window, indexedDB, crypto: webcrypto, TextEncoder, TextDecoder,
    Uint8Array, ArrayBuffer, Date, Math, Intl, JSON, Object, String,
    Number, Boolean, Promise, Error, RegExp, Set, Map, Array,
    console, btoa, atob
  };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('app/core.js', 'utf8'), context, { filename: 'app/core.js' });
  return window.AsistiaCore;
}

test('core: encrypted concurrent employee writes, immutable attendance sequence and backup restore', async () => {
  const C = loadCore();
  await C.setup('Empresa de prueba', '123456');

  const employees = await Promise.all([
    C.addEmployee('T001', 'Trabajador Uno', '111111'),
    C.addEmployee('T002', 'Trabajador Dos', '222222')
  ]);
  assert.equal((await C.employees()).length, 2, 'all concurrent employees must decrypt with the same device key');
  for(let i=0;i<4;i++) assert.equal(await C.verifyEmployee('T001','999999'),null);
  await assert.rejects(()=>C.verifyEmployee('T001','999999'),/bloqueado/i);
  await assert.rejects(()=>C.verifyEmployee('T001','111111'),/bloqueado/i);

  const employee = employees[0];
  const entry = await C.recordAttendance(employee.id, 'entrada');
  await assert.rejects(() => C.recordAttendance(employee.id, 'entrada'), /no corresponde/i);
  await C.recordAttendance(employee.id, 'inicio_comida');
  await C.recordAttendance(employee.id, 'fin_comida');
  await C.recordAttendance(employee.id, 'salida');
  await C.recordAttendance(employee.id, 'entrada');

  const records = await C.employeeRecords(employee.id);
  assert.equal(records.length, 5);
  assert.equal(records.at(-1).id, entry.id);

  const rawEmployees = await readStore('employees');
  const rawRecords = await readStore('records');
  assert.ok(rawEmployees.every(row => row.__asistiaEncrypted === true && typeof row.ciphertext === 'string'));
  assert.ok(rawRecords.every(row => row.__asistiaEncrypted === true && typeof row.ciphertext === 'string'));
  assert.equal(rawEmployees.some(row => 'name' in row || 'employeeNo' in row || 'pin' in row), false, 'employee PII must not be stored in plaintext');
  assert.equal(rawRecords.some(row => 'employeeName' in row || 'employeeNo' in row), false, 'attendance identity details must not be stored in plaintext');

  const backup = await C.backup('respaldo seguro de prueba 2026');
  await C.restoreBackup(JSON.stringify(backup), 'respaldo seguro de prueba 2026', '123456');
  assert.equal((await C.employees()).length, 2, 'employees must remain readable after restore');
  assert.equal((await C.employeeRecords(employee.id)).length, 5, 'attendance must remain readable after restore');
  await assert.rejects(() => C.restoreBackup(JSON.stringify(backup), 'contraseña incorrecta', '123456'), /incorrecta|dañado/i);
});

test('compliance: alternative overnight entries, center-size calendar and retention summary', async () => {
  const employees=[
    {id:'employee-1',employeeNo:'E001',name:'Persona Uno',active:true},
    {id:'employee-2',employeeNo:'E002',name:'Persona Dos',active:false}
  ];
  const coreRecords=[];
  const C={
    employees:async()=>employees,
    allRecords:async()=>coreRecords,
    employeeRecords:async id=>coreRecords.filter(r=>r.employeeId===id),
    getDailyRecords:async(id,day)=>coreRecords.filter(r=>r.employeeId===id&&r.day===day),
    nextActions(records){if(!records.length)return ['entrada'];const last=records.slice().sort((a,b)=>new Date(a.createdAt||a.originalAt)-new Date(b.createdAt||b.originalAt)).at(-1).type;if(last==='salida')return ['entrada'];if(last==='entrada'||last==='fin_comida')return ['inicio_comida','salida'];if(last==='inicio_comida')return ['fin_comida'];return [];},
    clarifications:async()=>[],addClarification:async()=>({}),reviewClarification:async()=>true,
    removeFace:async()=>true,removeOwnFace:async()=>true,setEmployeeActive:async()=>true,
    verifyFace:async()=>employees[0],backup:async()=>({}),registerFace:async()=>true,
    loginAdmin:async()=>true,verifyEmployee:async()=>employees[0],addEmployee:async()=>employees[0],recordAttendance:async()=>({}),audit:async()=>[]
  };
  const window={AsistiaCore:C};
  const context={window,indexedDB,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,Date,Math,Intl,JSON,Object,String,Number,Boolean,Promise,Error,RegExp,Set,Map,Array,console,btoa,atob};
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('app/compliance-core.js','utf8'),context,{filename:'app/compliance-core.js'});
  const L=window.AsistiaCompliance;

  const companyData={
    legalName:'Empresa de prueba',rfc:'AAA010101AAA',workCenter:'Centro Uno',address:'Domicilio de prueba',
    privacyContact:'Responsable de privacidad',privacyEmail:'privacidad@example.com',privacyPhone:'3333333333',
    privacyRetention:'Durante la relación laboral y un año después de su terminación.',
    privacyBiometricRetention:'Hasta revocación o terminación laboral.',
    privacyTransfers:'Sin transferencias adicionales salvo obligación legal.',
    privacyLimits:'Solicitud al contacto de privacidad.',
    privacyChanges:'Se comunicarán por escrito.',
    privacyRevocationProcedure:'Solicitud escrita al contacto de privacidad.'
  };
  await L.saveCompany({...companyData,centerEmployeeCount:10});
  assert.equal((await L.registrationApplicability()).status,'micro');
  await L.saveCompany({...companyData,centerEmployeeCount:50});
  assert.equal((await L.registrationApplicability()).effectiveDate,'2030-01-01');
  await L.saveCompany({...companyData,centerEmployeeCount:250});
  assert.equal((await L.registrationApplicability()).effectiveDate,'2029-01-01');
  await L.saveCompany({...companyData,centerEmployeeCount:251});
  assert.equal((await L.registrationApplicability()).effectiveDate,'2027-05-01');

  await L.saveProfile('employee-1',{position:'Operador',dailyMinutes:480,separationDate:''},employees[0]);
  await L.saveProfile('employee-2',{position:'Administrativo',dailyMinutes:480,separationDate:'2024-01-01'},employees[1]);
  const retention=await L.retentionSummary();
  assert.equal(retention.active,1);
  assert.equal(retention.reviewEligible,1);

  const start=new Date();start.setDate(start.getDate()-1);start.setHours(22,0,0,0);
  const end=new Date(Date.now()-60000);
  await L.addAlternative({type:'entrada',originalAt:start.toISOString(),reason:'Falla técnica documentada en el dispositivo.'},employees[0],'administración');
  await L.addAlternative({type:'salida',originalAt:end.toISOString(),reason:'Falla técnica documentada en el dispositivo.'},employees[0],'administración');
  const hours=await L.hoursSummary([]);
  assert.equal(hours.length,1);
  assert.ok(hours[0].workedMinutes>0);
  assert.equal(hours[0].day,start.getFullYear()+'-'+String(start.getMonth()+1).padStart(2,'0')+'-'+String(start.getDate()).padStart(2,'0'));
  assert.equal(hours[0].endDay,end.getFullYear()+'-'+String(end.getMonth()+1).padStart(2,'0')+'-'+String(end.getDate()).padStart(2,'0'));
});
