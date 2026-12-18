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
