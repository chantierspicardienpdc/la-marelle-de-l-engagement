// Imitation minimale des services Google utilisés par Code.gs, pour tester hors de Google.
const crypto = require('crypto'), fs = require('fs'), path = require('path'), vm = require('vm');

function creer() {
  const sheets = {}, ordre = [];
  const coerce = v => {
    if (typeof v === 'string' && v[0] === "'") return v.slice(1);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d); }
    return v;
  };
  function Sheet(name) {
    const data = []; let hidden = false;
    const ens = (r, c) => { while (data.length < r) data.push([]); const w = Math.max(c, ...data.map(x => x.length)); data.forEach(x => { while (x.length < w) x.push(''); }); };
    const range = (r, c, nr = 1, nc = 1) => ({
      getValues() { ens(r + nr - 1, c + nc - 1); return data.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); },
      getValue() { return this.getValues()[0][0]; },
      setValues(v) { ens(r + nr - 1, c + nc - 1); v.forEach((row, i) => row.forEach((x, j) => { data[r - 1 + i][c - 1 + j] = coerce(x); })); return this; },
      setValue(v) { ens(r, c); data[r - 1][c - 1] = coerce(v); return this; },
      setFontWeight() { return this; }, setDataValidation() { return this; }
    });
    const lastRow = () => { let n = data.length; while (n > 0 && data[n - 1].every(x => x === '')) n--; return n; };
    return {
      getName: () => name, _data: data, isHidden: () => hidden,
      getLastRow: lastRow, getLastColumn: () => Math.max(0, ...data.map(x => x.length)),
      getDataRange() { const n = Math.max(1, lastRow()); return range(1, 1, n, Math.max(1, this.getLastColumn())); },
      getRange: range,
      appendRow(row) { const n = lastRow(); ens(n + 1, row.length); row.forEach((x, j) => { data[n][j] = coerce(x); }); },
      deleteRow(n) { data.splice(n - 1, 1); }, setFrozenRows() {}, hideSheet() { hidden = true; }
    };
  }
  const ss = {
    getId: () => 'SHEET_ID_0000000000000000000000000', getSheetByName: n => sheets[n] || null,
    insertSheet(n) { sheets[n] = Sheet(n); ordre.push(n); return sheets[n]; },
    setSpreadsheetTimeZone() {}, getSpreadsheetTimeZone: () => 'Europe/Paris'
  };
  const files = {}; let nid = 0;
  const mkId = () => 'F' + String(++nid).padStart(4, '0') + 'x'.repeat(26);
  function Folder(name, parent) {
    const id = mkId(); const f = { id, name, parent, kind: 'folder',
      getId: () => id, createFolder: n => Folder(n, f), getName: () => name,
      createFile(blob) { const fid = mkId(); const file = { id: fid, name: blob.name, bytes: blob.bytes.length, folder: f, trashed: false, kind: 'file',
        getSize: () => file.bytes, getBlob: () => { if (file.trashed) throw new Error('Fichier à la corbeille'); return { getBytes: () => blob.bytes.map(x => x > 127 ? x - 256 : x) }; },
        getId: () => fid, getUrl: () => `https://drive.google.com/file/d/${fid}/view?usp=drivesdk`,
        moveTo(dst) { file.folder = dst; return file; }, setTrashed(t) { file.trashed = t; return file; } };
        files[fid] = file; return file; } };
    files[id] = f; return f;
  }
  const partage = Folder('Drive partagé Concordia', null);
  const cache = new Map(), props = {}, mails = [], reglages = { cacheConfig: false };
  const env = {
    console, JSON, Math, Date, Object, Array, String, Number, parseInt, Error, RegExp,
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, getUi: () => ({}),
      newDataValidation: () => { const b = { requireValueInList: () => b, setAllowInvalid: () => b, build: () => ({}) }; return b; } },
    DriveApp: { getFileById(id) { if (id === ss.getId()) return { getParents: () => { let d = false; return { hasNext: () => !d, next: () => { d = true; return partage; } }; } };
        if (!files[id]) throw new Error('Fichier introuvable'); return files[id]; },
      getFolderById(id) { if (!files[id]) throw new Error('Dossier introuvable'); return files[id]; }, getRootFolder: () => partage },
    Utilities: { getUuid: () => crypto.randomUUID(),
      computeDigest: (_a, t) => Array.from(crypto.createHash('sha256').update(t, 'utf8').digest()).map(b => b > 127 ? b - 256 : b),
      DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      base64Decode: s => Array.from(Buffer.from(s, 'base64')),
      base64Encode: a => Buffer.from(a.map(x => (x + 256) % 256)).toString('base64'),
      newBlob: (bytes, type, name) => ({ bytes, type, name, getBytes: () => Array.from(Buffer.from(bytes, 'utf8')).map(b => b > 127 ? b - 256 : b) }),
      computeHmacSha256Signature: (v, k) => { if (!Array.isArray(v) || !Array.isArray(k)) throw new Error('octets attendus');
        return Array.from(crypto.createHmac('sha256', Buffer.from(k.map(b => (b + 256) % 256))).update(Buffer.from(v.map(b => (b + 256) % 256))).digest()).map(b => b > 127 ? b - 256 : b); },
      formatDate: (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` },
    CacheService: { getScriptCache: () => ({ getAll: ks => { const o = {}; ks.forEach(k => { if (cache.has(k)) o[k] = cache.get(k); }); return o; }, get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => { if (/^(cfg|tab|coll):/.test(k) && !reglages.cacheConfig) return; cache.set(k, v); }, remove: k => { cache.delete(k); } }) },   // le catalogue n'est gardé en mémoire que si le test le demande
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    MailApp: { sendEmail: m => { mails.push(m); }, getRemainingDailyQuota: () => 1500 },
    Session: { getEffectiveUser: () => ({ getEmail: () => 'equipe@example.org' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ setMimeType() { return this; }, getContent: () => s }) }
  };
  vm.createContext(env);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8') + '\nthis.__api={doPost,doGet,installer,envoyerRappels};', env);
  const appel = (fn, data = {}) => JSON.parse(env.__api.doPost({ postData: { contents: JSON.stringify({ fn, ...data }) } }).getContent());
  return { appel, installer: env.__api.installer, envoyerRappels: env.__api.envoyerRappels, sheets, files, mails, cache, props, env, partage, reglages };
}
module.exports = { creer };
