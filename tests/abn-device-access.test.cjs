const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../abnreport.html'), 'utf8');
const storageCode = html.slice(html.indexOf("const DEVICE_ID_KEY ="), html.indexOf('async function logAudit'));

function loadDevice({stored, cookie = '', denied = false, cookiesDenied = false} = {}) {
  const values = new Map(stored ? [['abn_device_id_v17_1', stored]] : []);
  const window = {};
  Object.defineProperty(window, 'localStorage', {get() {
    if (denied) throw Error('SecurityError');
    return {getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)};
  }});
  const document = {};
  Object.defineProperty(document, 'cookie', {
    get: () => cookie,
    set: value => { if (!cookiesDenied) cookie = value.split(';')[0]; }
  });
  const context = vm.createContext({window, document, location: {protocol: 'https:'}, crypto: {randomUUID: () => 'generated-device-id'}});
  vm.runInContext(storageCode, context);
  return {id: vm.runInContext('DEVICE_ID', context), status: vm.runInContext('DEVICE_ID_STATUS', context), values};
}

test('existing ID is preserved; cookie recovers missing localStorage', () => {
  assert.equal(loadDevice({stored: 'existing-device-id'}).id, 'existing-device-id');
  const recovered = loadDevice({cookie: 'abn_device_id_v17_1=cookie-device-id'});
  assert.equal(recovered.id, 'cookie-device-id');
  assert.equal(recovered.values.get('abn_device_id_v17_1'), 'cookie-device-id');
});
test('blocked storage getter does not prevent cookie fallback or diagnostics', () => {
  assert.equal(loadDevice({denied: true, cookie: 'abn_device_id_v17_1=cookie-device-id'}).id, 'cookie-device-id');
  const result = loadDevice({denied: true, cookiesDenied: true});
  assert.equal(result.status.savedToLocalStorage, false);
  assert.equal(result.status.savedToCookie, false);
});
test('device lookup distinguishes missing, revoked, approved, and failed reads', async () => {
  const code = html.slice(html.indexOf('async function isDeviceAllowed()'), html.indexOf('async function registerThisDevice()'));
  for (const [exists, allowed, expected] of [[false, false, false], [true, false, false], [true, true, true]]) {
    const context = vm.createContext({db: {}, DEVICE_ID: 'test-device', doc: () => ({}), getDoc: async () => ({exists: () => exists, data: () => ({allowed})})});
    vm.runInContext(code, context);
    assert.equal(await context.isDeviceAllowed(), expected);
  }
  const context = vm.createContext({db: {}, DEVICE_ID: 'test-device', doc: () => ({}), console: {warn() {}}, getDoc: async () => {throw Error('offline');}});
  vm.runInContext(code, context);
  await assert.rejects(context.isDeviceAllowed(), /再申請せず/);
});
test('instructions distinguish first use from reapplication and allow closing the page', () => {
  assert.match(html, /ワークフロー承認済みで、以前利用していた方/);
  assert.match(html, /この画面は閉じて構いません/);
  assert.match(html, /以前のメールアドレス・パスワード/);
  assert.match(html, /const allowed = await isDeviceAllowed\(\)/);
});
