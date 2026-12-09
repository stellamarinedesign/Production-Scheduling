// stella-folder.js — the Stella Systems folder on this PC.
//
// OneDrive syncs Stella Systems to every PC, under a different Windows
// profile each time, so the app never deals in full paths. The person at the
// PC points the browser at their Stella Systems folder once (Edge or Chrome:
// the File System Access API); the browser remembers it, here in IndexedDB,
// and asks again for permission when it chooses to. Everything a package
// holds is a path below that folder.
//
// A folder or document dragged in from File Explorer is placed by asking the
// browser where it sits relative to Stella Systems, which is what makes
// drag-and-drop work without anybody typing a path.

import { ROOT_NAME, splitPath, joinPath, isArchiveName, docKind } from './packages.js';

const DB = 'stella-board-files';
const STORE = 'handles';
const KEY = 'stellaSystems';

let remembered = null;          // this session's copy, for a browser that cannot store it
let picked = null;              // the folder chosen on this page: the picker gave it permission

// A REQUEST HAS A LIMIT. Every Stella app on this site shares the browser's
// storage, and a request in it can wait behind another page for as long as
// that page takes; unlimited, the package dialog said Searching for good
// (26 Nov 2026). A folder that does not come back promptly is no folder: the
// dialog offers to connect one, and the one connected is kept for the session.
export const STORE_WITHIN = 1500;

/**
 * What a promise gives, or `fallback` once `ms` have passed without an answer.
 * @param {string} [what]  said in the console when the time runs out
 */
export function within(promise, ms, fallback, what) {
  let timer;
  const late = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (what) console.warn(`[package] ${what}: no answer in ${ms / 1000} s`);
      resolve(fallback);
    }, ms);
  });
  return Promise.race([Promise.resolve(promise).finally(() => clearTimeout(timer)), late]);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally { db.close(); }
}

/** For the tests: no folder remembered or chosen on this page. */
export function _forgetRoot() { remembered = null; picked = null; }

/** Edge and Chrome can; Firefox and Safari cannot. */
export const supported = () => typeof window.showDirectoryPicker === 'function';

/** The folder this PC was pointed at, if it was. */
export async function savedRoot() {
  if (remembered) return remembered;
  try {
    remembered = (await within(idb('readonly', (s) => s.get(KEY)), STORE_WITHIN, null, 'the saved Stella Systems folder')) ?? null;
  } catch { remembered = null; }
  return remembered;
}

/**
 * Where this PC stands: no folder yet, a folder the browser wants to ask
 * about again, or a folder ready to read.
 * @returns {Promise<{handle: FileSystemDirectoryHandle|null, state: 'none'|'prompt'|'denied'|'granted'}>}
 */
export async function rootState() {
  const handle = await savedRoot();
  if (!handle) return { handle: null, state: 'none' };
  let state;
  try { state = await within(handle.queryPermission({ mode: 'read' }), STORE_WITHIN, null, 'the folder permission'); }
  catch { return { handle, state: 'prompt' }; }
  if (state !== null) return { handle, state };
  // No answer. The folder chosen on this page is allowed: choosing it gave it
  // permission. One saved before is no folder - asked again, the browser does
  // not answer either - so Connect chooses it afresh, in its place.
  if (handle === picked) return { handle, state: 'granted' };
  remembered = null;
  return { handle: null, state: 'none' };
}

/** Ask again for a folder chosen before. Needs a click to have started it. */
export async function allowRoot(handle) {
  return (await handle.requestPermission({ mode: 'read' })) === 'granted';
}

/**
 * May the board save into Stella Systems? The browser asks the person the
 * first time - the board otherwise only ever reads - and a click has to have
 * started it, before anything else is waited for: the browser lets a page ask
 * only straight after one (the fabrication checklist, fab-checklist.js).
 */
export async function allowWriting(root) {
  let state = null;
  try { state = await within(root.queryPermission({ mode: 'readwrite' }), STORE_WITHIN, null, 'the save permission'); }
  catch { state = null; }
  if (state === 'granted') return true;
  return (await root.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** The folder at a path below Stella Systems; its last folder made when `create` and it is not there. */
export async function folderAt(root, path, { create = false } = {}) {
  const parts = splitPath(path);
  let dir = root;
  for (const [i, name] of parts.entries()) dir = await dir.getDirectoryHandle(name, { create: create && i === parts.length - 1 });
  return dir;
}

/**
 * Files written into a folder, one after another, each replacing any of its
 * name. The browser writes a file aside and puts it in place on close, so one
 * that fails - open in Word, say - is left as it was.
 * @param {Array<{name: string, bytes: Uint8Array}>} files
 */
export async function writeFiles(dir, files) {
  for (const { name, bytes } of files) {
    let w = null;
    try {
      const h = await dir.getFileHandle(name, { create: true });
      w = await h.createWritable();
      await w.write(bytes);
      await w.close();
    } catch (e) {
      await w?.abort?.().catch(() => {});
      throw Object.assign(e, { file: name });
    }
  }
}

/** Point this PC at its Stella Systems folder. Needs a click to have started it. */
export async function chooseRoot() {
  const handle = await window.showDirectoryPicker({ id: 'stella-systems', mode: 'read' });
  if (handle.name.toLowerCase() !== ROOT_NAME.toLowerCase()) {
    const words = `That is "${handle.name}". Choose the ${ROOT_NAME} folder itself.`;
    throw Object.assign(new Error(words), { words });
  }
  remembered = handle;
  picked = handle;
  try {
    await within(idb('readwrite', (s) => s.put(handle, KEY)), STORE_WITHIN, null, 'saving the Stella Systems folder');
  } catch { /* kept for this session only */ }
  return handle;
}

/** A folder or file's path below Stella Systems, or null when it is not inside it. */
export async function pathWithin(root, handle) {
  if (await root.isSameEntry(handle)) return '';
  const parts = await root.resolve(handle);
  return parts ? joinPath(parts) : null;
}

/** The handle at a path below Stella Systems. Throws NotFoundError when it has gone. */
export async function handleAt(root, path, kind) {
  const parts = splitPath(path);
  let dir = root;
  for (let i = 0; i < parts.length; i++) {
    if (i === parts.length - 1 && kind === 'file') return dir.getFileHandle(parts[i]);
    dir = await dir.getDirectoryHandle(parts[i]);
  }
  return dir;
}

/**
 * The Word documents and PDFs under a folder, with their dates. Archive
 * folders are not entered. Reading a date does not download an online-only
 * file; reading its contents does, later, when a checklist is looked at for
 * its box or the document is printed. A file whose date cannot be read is
 * listed without one: printing it says what is wrong with it, and the rest of
 * the folder is still there.
 * @returns {Promise<Array<{dirs: string[], name: string, lastModified: number, handle}>>}
 */
export async function listFiles(dir, { maxDepth = 6, limit = 4000 } = {}) {
  const out = [];
  async function walk(d, dirs, depth) {
    for await (const [name, h] of d.entries()) {
      if (out.length >= limit) return;
      if (h.kind === 'directory') {
        if (depth < maxDepth && !isArchiveName(name) && !name.startsWith('.')) await walk(h, [...dirs, name], depth + 1);
      } else if (docKind(name)) {
        const f = await h.getFile().catch((e) => { if (e?.name === 'NotAllowedError') throw e; return null; });
        out.push({ dirs, name, lastModified: f?.lastModified ?? 0, handle: h });
      }
    }
  }
  await walk(dir, [], 0);
  return out;
}

/** The folders directly inside one, archives left out. */
export async function listFolders(dir) {
  const out = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'directory' && !isArchiveName(name) && !name.startsWith('.')) out.push(name);
  }
  return out.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * What was dropped, as handles. Has to be called inside the drop event itself,
 * before anything is awaited: the browser forgets the items once it returns.
 * @returns {Promise<Array<FileSystemHandle|null>>}
 */
export function droppedHandles(event) {
  const items = [...(event.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file');
  return Promise.all(items.map((i) => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : null)));
}
