// ファイルの読み書き。デスクトップ版は Rust（src-tauri）、ブラウザ版は File System Access API か、ダウンロードを使う
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { songInWav } from '../core/wav';

export const DESK = '__TAURI_INTERNALS__' in window;
/** 開いているファイル。path はデスクトップ版の場所、handle はブラウザで選んだファイル、id はこのブラウザの中の曲 */
export type Ref = { path: string } | { handle: FileSystemFileHandle } | { id: string } | null;
type Pick = { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>; showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> };
const W = window as unknown as Pick;
const TYPES: Record<string, object> = {
  shigoro: { description: 'Shigoro の曲', accept: { 'application/x-shigoro': ['.shigoro'] } },
  wav: { description: 'WAV', accept: { 'audio/wav': ['.wav'] } },
};
const OPEN = { description: 'Shigoro の曲', accept: { 'application/x-shigoro': ['.shigoro'], 'audio/wav': ['.wav'] } };
const aborted = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';
export const baseName = (p: string): string => (p.split(/[\\/]/).pop() || p).replace(/\.(shigoro|wav)$/i, '');
/** ファイル名に使えない文字を直す */
export const safeName = (s: string): string => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 100) || '無題の曲';

export interface Out { ref: Ref; name: string; write: (d: Uint8Array) => Promise<void> }
async function writeHandle(h: FileSystemFileHandle, d: Uint8Array): Promise<void> { const w = await h.createWritable(); try { await w.write(d as Uint8Array<ArrayBuffer>); await w.close(); } catch (e) { await w.abort().catch(() => {}); throw e; } }
const writePath = (path: string, d: Uint8Array): Promise<void> => invoke('write_file', d, { headers: { 'x-path': encodeURIComponent(path) } });
/** 保存先を選ぶ。やめたら null */
export async function pickOut(name: string, ext: 'shigoro' | 'wav'): Promise<Out | null> {
  if (DESK) { const path = await invoke<string | null>('pick_save', { name: name + '.' + ext, ext }); return path ? { ref: { path }, name: baseName(path), write: (d) => writePath(path, d) } : null; }
  if (W.showSaveFilePicker) {
    try { const handle = await W.showSaveFilePicker({ suggestedName: name + '.' + ext, types: [TYPES[ext]] }); return { ref: { handle }, name: baseName(handle.name), write: (d) => writeHandle(handle, d) }; } catch (e) { if (aborted(e)) return null; throw e; }
  }
  return { ref: null, name, async write(d) { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([d as Uint8Array<ArrayBuffer>])); a.href = u; a.download = name + '.' + ext; a.click(); setTimeout(() => URL.revokeObjectURL(u), 60000); } };
}
/** 今のファイルに上書きする */
export const writeRef = (r: NonNullable<Ref>, d: Uint8Array): Promise<void> => ('path' in r ? writePath(r.path, d) : 'id' in r ? libPut(r.id, null, d) : writeHandle(r.handle, d));
export interface In { ref: Ref; name: string; text: string }
/** 選んだファイルから曲を読む。Shigoro で送った WAV なら、中の曲を新しい曲として開く */
export async function readFile(f: File, handle?: FileSystemFileHandle): Promise<In> {
  const wav = /\.wav$/i.test(f.name); if (!wav) return { ref: handle ? { handle } : null, name: baseName(f.name), text: await f.text() };
  const text = await songInWav(f); if (!text) throw new Error('この WAV には、Shigoro の曲のデータがありません'); return { ref: null, name: baseName(f.name), text };
}
export async function pickOpen(): Promise<In | null> {
  if (DESK) { const path = await invoke<string | null>('pick_open'); return path ? readPath(path) : null; }
  if (W.showOpenFilePicker) {
    try { const [handle] = await W.showOpenFilePicker({ types: [OPEN] }); return await readFile(await handle.getFile(), handle); } catch (e) { if (aborted(e)) return null; throw e; }
  }
  const f = await input('.shigoro,.wav'); return f ? readFile(f) : null;
}
const input = (accept: string): Promise<File | null> => new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.onchange = () => ok(i.files?.[0] || null); i.addEventListener('cancel', () => ok(null)); i.click(); });
export async function readPath(path: string): Promise<In> { return { ref: /\.wav$/i.test(path) ? null : { path }, name: baseName(path), text: await invoke<string>('read_song', { path }) }; }

/* ---------- このブラウザの中の曲（ブラウザ版の保存先） ---------- */
export interface LibSong { id: string; name: string; at: number; size: number; text: string }
let lib: Promise<IDBDatabase> | null = null;
function libTx<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  lib ||= new Promise((ok, ng) => { const r = indexedDB.open('shigoro-songs', 1); r.onupgradeneeded = () => r.result.createObjectStore('s', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => { lib = null; ng(r.error); }; });
  return lib.then((d) => new Promise((ok, ng) => { const t = d.transaction('s', mode), q = f(t.objectStore('s')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => ng(t.error || new Error('このブラウザに保存できません')); }));
}
export const libList = async (): Promise<LibSong[]> => (await libTx<LibSong[]>('readonly', (s) => s.getAll())).sort((a, b) => b.at - a.at);
export const libGet = (id: string): Promise<LibSong | undefined> => libTx('readonly', (s) => s.get(id));
export const libDel = async (id: string): Promise<void> => { await libTx('readwrite', (s) => s.delete(id)); };
/** 保存する。name が null なら、今の名前のまま */
export async function libPut(id: string, name: string | null, d: Uint8Array): Promise<void> {
  const old = name === null ? await libGet(id) : null, text = new TextDecoder().decode(d);
  await libTx('readwrite', (s) => s.put({ id, name: name ?? old?.name ?? '無題の曲', at: Date.now(), size: d.length, text } satisfies LibSong));
}

/* ---------- パソコンのフォルダー（デスクトップ版。src-tauri/src/browse.rs） ---------- */
export interface DirItem { name: string; path: string; dir: boolean; size: number; mt: number | null }
export interface DirList { dir: string; parent: string | null; exists: boolean; items: DirItem[] }
export const dirList = (dir: string, wav: boolean): Promise<DirList> => invoke('dir_list', { dir, wav });
export const dirPlaces = (): Promise<{ id: string; name: string; path: string }[]> => invoke('dir_places');
export const dirMake = (dir: string, name: string): Promise<string> => invoke('dir_make', { dir, name });

/* ---------- 映像・Matsuko Editor（link.ts・pic.ts から） ---------- */
export const pickVideo = (): Promise<File | string | null> => (DESK ? invoke<string | null>('pick_video') : input('video/*'));
/** デスクトップ版で、映像のファイルを読めるようにする */
export const allowMedia = (paths: string[]): Promise<void> => (DESK ? invoke('allow_media', { paths }) : Promise.resolve());
/** 映像を再生する URL。WebKitGTK（Linux）は asset: の映像を再生できないので、読み込んで渡す */
export async function mediaUrl(path: string): Promise<string> {
  await allowMedia([path]); if (!/Linux/.test(navigator.userAgent)) return convertFileSrc(path);
  return URL.createObjectURL(new Blob([await invoke<ArrayBuffer>('read_media', { path })], { type: /webm$/i.test(path) ? 'video/webm' : 'video/mp4' }));
}
/** 「ミュージック/Shigoro」に、新しい名前で書く。場所を返す */
export const writeMusic = (name: string, d: Uint8Array): Promise<string> => invoke('write_music', d, { headers: { 'x-name': encodeURIComponent(name) } });
export const linkHas = (): Promise<boolean> => invoke('link_has');
export const linkSend = (item: object): Promise<void> => invoke('link_send', { item });
export const linkOpen = (): Promise<void> => invoke('link_open');
/** YahiboStudio のホームを開く。デスクトップ版は YahiboStudio App（入っていなければ、ブラウザでサイト） */
export async function openHome(): Promise<void> {
  if (DESK) return invoke('link_home');
  location.href = /(^|\.)yahibostudio\.(com|pages\.dev)$/.test(location.hostname) ? '/app/' : 'https://yahibostudio.com/app/';
}
export const linkTake = (): Promise<unknown[]> => invoke('link_take');

/* ---------- 自動保存（IndexedDB） ---------- */
export interface Auto { text: string; dirty: boolean; ref: Ref; at: number }
let db: Promise<IDBDatabase> | null = null;
const open = (): Promise<IDBDatabase> => (db ||= new Promise((ok, ng) => { const r = indexedDB.open('shigoro', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); }));
export async function kvGet<T>(k: string): Promise<T | undefined> { const d = await open(); return new Promise((ok, ng) => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result as T); r.onerror = () => ng(r.error); }); }
export async function kvSet(k: string, v: unknown): Promise<void> { const d = await open(); return new Promise((ok, ng) => { const t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => ok(); t.onerror = t.onabort = () => ng(t.error); }); }
/** 自動保存を使うのは 1 つのタブだけにする（ほかのタブの曲を上書きしないように） */
export function ownAuto(): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve(true);
  return new Promise((ok) => { navigator.locks.request('shigoro-auto', { ifAvailable: true }, (l) => { ok(!!l); return l ? new Promise(() => {}) : undefined; }).catch(() => ok(true)); });
}
