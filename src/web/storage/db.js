// Capa de base de dades (junior).
// Motor: sql.js (WASM) en memoria. Persistencia: IndexedDB (blob SQLite, debounced).
// Replica la semantica del port d'escriptori (DatabaseManager).

import initSqlJs from 'sql.js';
import { idbGet, idbSet, withTimeout } from './idb.js';

const SAVE_DELAY = 500;
// Si IndexedDB no contesta o no deixa escriure, es torna a provar cada vegada més espaiat
const RETRY_DELAY = 5000;
const MAX_RETRY_DELAY = 60000;
const FLUSH_TIMEOUT = 5000;
const STASH_KEY = 'blocsjunior-pendent';
const DB_KEY = 'db';
const META_KEY = 'meta';

let SQL = null;
let db = null;
let ready = false;
let saveTimer = null;
// false mentre no s'ha pogut llegir IndexedDB: l'aplicacio funciona pero no hi escriu, per no
// sobreescriure mai amb una base de dades buida els projectes ja guardats
let persist = true;

// El que encara no consta com a escrit en IndexedDB (vegeu pendingRows)
let savedAt = 0;
let savedShapes = 0;
let savedBkgs = 0;
const dirtyFiles = new Set();
let ownStash = null;

let retryDelay = RETRY_DELAY;
let onState = () => {};
let onRecover = () => {};

function log(msg) {
  if (typeof window !== 'undefined' && window.__juniorLog) window.__juniorLog(msg);
}

function initTables() {
  db.exec('CREATE TABLE IF NOT EXISTS PROJECTS (ID INTEGER PRIMARY KEY AUTOINCREMENT, CTIME DATETIME DEFAULT CURRENT_TIMESTAMP, MTIME DATETIME, ALTMD5 TEXT, POS INTEGER, NAME TEXT, JSON TEXT, THUMBNAIL TEXT, OWNER TEXT, GALLERY TEXT, DELETED TEXT, VERSION TEXT)\n');
  db.exec('CREATE TABLE IF NOT EXISTS USERSHAPES (ID INTEGER PRIMARY KEY AUTOINCREMENT, CTIME DATETIME DEFAULT CURRENT_TIMESTAMP, MD5 TEXT, ALTMD5 TEXT, WIDTH TEXT, HEIGHT TEXT, EXT TEXT, NAME TEXT, OWNER TEXT, SCALE TEXT, VERSION TEXT)\n');
  db.exec('CREATE TABLE IF NOT EXISTS USERBKGS (ID INTEGER PRIMARY KEY AUTOINCREMENT, CTIME DATETIME DEFAULT CURRENT_TIMESTAMP, MD5 TEXT, ALTMD5 TEXT, WIDTH TEXT, HEIGHT TEXT, EXT TEXT, OWNER TEXT, VERSION TEXT)\n');
  db.exec('CREATE TABLE IF NOT EXISTS PROJECTFILES (MD5 TEXT PRIMARY KEY, CONTENTS TEXT)\n');
}

function runMigrations() {
  try {
    db.exec('ALTER TABLE PROJECTS ADD COLUMN ISGIFT INTEGER DEFAULT 0');
  } catch (e) {
    // la columna ja existeix
  }
}

function openDatabase(stored) {
  db = stored ? new SQL.Database(new Uint8Array(stored)) : new SQL.Database();
  initTables();
  runMigrations();
}

const lastId = (table) => rows({ stmt: `select max(ID) as M from ${table}`, values: [] })[0].M || 0;

// needsProject: id del projecte que obri la pagina, si n'hi ha.
// onState('waiting' | 'failing' | 'ok') informa de si es pot guardar;
// onRecover() avisa que ja s'han recuperat els projectes guardats.
export async function initDb(options = {}) {
  if (ready) return;
  onState = options.onState || onState;
  onRecover = options.onRecover || onRecover;
  log('sql.js loading');
  SQL = await initSqlJs({ locateFile: () => 'sql-wasm.wasm' });
  log('sql.js ready, opening IndexedDB');

  const pending = readStash();
  const reading = idbGet(DB_KEY);
  let stored = null;
  try {
    stored = await withTimeout(reading, 'read');
  } catch (e) {
    log('IndexedDB unavailable (' + ((e && e.message) || e) + '), retrying');
    console.warn('Blocs Junior: IndexedDB no respon, es torna a provar', e);
    const inStash = pending && pending.projects.some((row) => String(row.ID) === String(options.needsProject));
    if (options.needsProject && !inStash) {
      // un projecte ja guardat no es pot obrir sense llegir-lo: obrir-lo buit el podria xafar
      onState('waiting');
      stored = await keepReading(reading);
      onState('ok');
    } else {
      persist = false;
    }
  }
  openDatabase(stored);
  if (!persist) {
    // ids propis de la sessio, per a poder-los ajuntar despres amb els guardats
    db.run("insert into sqlite_sequence (name, seq) values ('PROJECTS', ?)", [Math.floor(Date.now() / 1000)]);
  } else {
    markSaved(Date.now());
  }
  if (pending) applyRows(pending);
  ready = true;
  if (!persist) {
    onState('failing');
    keepReading(reading).then(recover);
  } else if (!stored || pending) {
    markDirty();
  }
}

// Espera la lectura que ja estava en marxa i en va provant de noves: la primera que conteste val.
function keepReading(first) {
  return new Promise((resolve) => {
    let delay = RETRY_DELAY;
    let timer = null;
    const attempt = (reading) => reading.then((value) => {
      clearTimeout(timer);
      resolve(value);
    }, () => {});
    const again = () => {
      timer = setTimeout(again, delay);
      delay = Math.min(delay * 2, MAX_RETRY_DELAY);
      attempt(idbGet(DB_KEY, true));
    };
    attempt(first);
    timer = setTimeout(again, delay);
  });
}

// IndexedDB ha contestat tard: ajunta el treball de la sessio amb els projectes guardats.
function recover(stored) {
  if (persist) return;
  log('IndexedDB answered late, merging');
  if (stored) {
    const pending = pendingRows();
    const session = db;
    openDatabase(stored);
    session.close();
    markSaved(Date.now());
    applyRows(pending);
  }
  persist = true;
  saveNow();
  onRecover();
}

function markSaved(time) {
  savedAt = time;
  savedShapes = lastId('USERSHAPES');
  savedBkgs = lastId('USERBKGS');
}

function pendingRows() {
  return {
    projects: rows({ stmt: 'select * from PROJECTS where MTIME >= ?', values: [savedAt] }),
    shapes: rows({ stmt: 'select * from USERSHAPES where ID > ?', values: [savedShapes] }),
    bkgs: rows({ stmt: 'select * from USERBKGS where ID > ?', values: [savedBkgs] }),
    files: [...dirtyFiles].map((name) => ({ MD5: name, CONTENTS: readProjectFile(name) }))
  };
}

function insertRow(table, row) {
  const cols = Object.keys(row);
  db.run(`insert or replace into ${table} (${cols.join()}) values (${cols.map(() => '?').join()})`,
    cols.map((c) => row[c]));
}

function applyRows(pending) {
  const touched = Date.now();
  pending.projects.forEach((row) => {
    const [old] = rows({ stmt: 'select MTIME from PROJECTS where ID = ?', values: [row.ID] });
    // conserva sempre la versio mes nova; la data nova la manté com a pendent
    if (!old || Number(row.MTIME) > Number(old.MTIME)) insertRow('PROJECTS', { ...row, MTIME: touched });
  });
  [['USERSHAPES', pending.shapes], ['USERBKGS', pending.bkgs]].forEach(([table, list]) => {
    list.forEach(({ ID, ...row }) => {
      if (rows({ stmt: `select ID from ${table} where MD5 = ?`, values: [row.MD5] }).length === 0) insertRow(table, row);
    });
  });
  pending.files.forEach((row) => {
    if (readProjectFile(row.MD5) === null) writeProjectFile(row.MD5, row.CONTENTS);
  });
}

// Copia sincrona del que encara no esta escrit en IndexedDB. Aguanta una recarrega, un canvi de
// pagina i que es tanque la pestanya (WebKit no acaba l'escriptura en IndexedDB si es tanca de
// colp); s'esborra quan IndexedDB confirma l'escriptura.
function stashPending() {
  if (!ready) return false;
  const pending = pendingRows();
  if (Object.values(pending).every((list) => list.length === 0)) return false;
  try {
    ownStash = JSON.stringify(pending);
    localStorage.setItem(STASH_KEY, ownStash);
  } catch (e) {
    console.warn('Blocs Junior: no cap la copia de la sessio', e);
  }
  return true;
}

// Quan la pagina s'amaga o es tanca no es pot esperar cap promesa: primer la copia sincrona.
export function saveBeforeLeaving() {
  if (stashPending()) saveNow();
}

function readStash() {
  try {
    ownStash = localStorage.getItem(STASH_KEY);
    return JSON.parse(ownStash);
  } catch (e) {
    return null;
  }
}

function clearStash() {
  try {
    // si no es la nostra, es d'una altra pestanya: l'ajuntara qui la llija
    if (localStorage.getItem(STASH_KEY) === ownStash) localStorage.removeItem(STASH_KEY);
  } catch (e) { /* sense emmagatzematge */ }
}

export function isReady() {
  return ready;
}

function rows(jsonStrOrObj) {
  const json = typeof jsonStrOrObj === 'string' ? JSON.parse(jsonStrOrObj) : (jsonStrOrObj || {});
  const statement = db.prepare(json.stmt, json.values);
  const out = [];
  try {
    while (statement.step()) {
      out.push(statement.getAsObject());
    }
  } finally {
    statement.free();
  }
  return out;
}

export function query(jsonStrOrObj) {
  try {
    return JSON.stringify(rows(jsonStrOrObj));
  } catch (e) {
    return '[]';
  }
}

export function stmt(jsonStrOrObj) {
  try {
    const json = typeof jsonStrOrObj === 'string' ? JSON.parse(jsonStrOrObj) : (jsonStrOrObj || {});
    const statement = db.prepare(json.stmt, json.values);
    try {
      while (statement.step()) statement.get();
    } finally {
      statement.free();
    }
    const result = db.exec('select last_insert_rowid();');
    markDirty();
    return result[0].values[0][0];
  } catch (e) {
    return -1;
  }
}

export function readProjectFile(md5name) {
  const out = rows({ stmt: 'select CONTENTS from PROJECTFILES where MD5 = ?', values: [md5name] });
  const contents = out.length > 0 ? out[0].CONTENTS : null;
  // les primeres versions guardaven la veu amb la capçalera "data:...;base64,"
  return /^data:/.test(contents) ? contents.slice(contents.indexOf(',') + 1) : contents;
}

export function writeProjectFile(name, contents) {
  try {
    const statement = db.prepare('insert or replace into PROJECTFILES (MD5, CONTENTS) values (?, ?)');
    statement.run([name, contents]);
    statement.free();
    dirtyFiles.add(name);
    markDirty();
    return name;
  } catch (e) {
    return -1;
  }
}

export function removeProjectFile(name) {
  try {
    const statement = db.prepare('delete from PROJECTFILES where MD5 = ?');
    statement.run([name]);
    statement.free();
    dirtyFiles.delete(name);
    markDirty();
  } catch (e) {
    // ignora
  }
}

export function cleanProjectFiles(fileType) {
  // les gravacions fetes ací són .webm; les importades de l'app original, .wav
  const exts = fileType === 'wav' ? ['webm', 'wav'] : [fileType];
  const candidates = exts.flatMap((ext) =>
    rows({ stmt: 'select MD5 from PROJECTFILES where MD5 LIKE ?', values: [`%.${ext}`] }));
  let removed = false;
  candidates.forEach((row) => {
    const name = row.MD5;
    if (!name) return;
    // un projecte esborrat ja no conserva la seua veu
    const inProjects = rows({
      stmt: "select ID from PROJECTS where json like ? and (deleted is null or deleted != 'YES')",
      values: [`%${name}%`]
    });
    if (inProjects.length > 0) return;
    const inShapes = rows({ stmt: 'select MD5 from USERSHAPES where MD5 = ?', values: [name] });
    if (inShapes.length > 0) return;
    const inBkgs = rows({ stmt: 'select MD5 from USERBKGS where MD5 = ?', values: [name] });
    if (inBkgs.length > 0) return;
    removeProjectFile(name);
    removed = true;
  });
  // SQLite deixa els bytes esborrats dins del fitxer fins que es compacta
  if (removed) db.exec('VACUUM');
}

export function exportDatabase() {
  return db.export();
}

export async function saveNow() {
  if (!ready) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!persist) {
    stashPending();
    return;
  }
  const time = Date.now();
  const shapes = lastId('USERSHAPES');
  const bkgs = lastId('USERBKGS');
  const files = [...dirtyFiles];
  // si tarda, avisa; l'escriptura continua i encara pot acabar be
  const slow = setTimeout(() => onState('failing'), FLUSH_TIMEOUT);
  try {
    await idbSet(DB_KEY, db.export());
    savedAt = Math.max(savedAt, time);
    savedShapes = Math.max(savedShapes, shapes);
    savedBkgs = Math.max(savedBkgs, bkgs);
    files.forEach((name) => dirtyFiles.delete(name));
    retryDelay = RETRY_DELAY;
    onState('ok');
    // el que s'haja canviat mentre s'escrivia te el seu propi guardat pendent
    if (!saveTimer) clearStash();
    await idbSet(META_KEY, { schema: 1, appVersion: '0.1.0', updatedAt: time });
  } catch (e) {
    console.warn('Blocs Junior: no s\'ha pogut guardar, es torna a provar', e);
    onState('failing');
    stashPending();
    if (!saveTimer) {
      saveTimer = setTimeout(saveNow, retryDelay);
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_DELAY);
    }
  } finally {
    clearTimeout(slow);
  }
}

// Abans de canviar de pagina: espera l'escriptura, pero no per sempre.
export async function flush() {
  stashPending();
  await withTimeout(saveNow(), 'flush').catch(() => {});
}

export function markDirty() {
  if (!ready) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, SAVE_DELAY);
}
