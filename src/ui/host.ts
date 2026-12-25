// ファイルの読み書き。デスクトップ版は Rust（src-tauri）、ブラウザ版は File System Access API か、ダウンロードを使う
import { invoke } from '@tauri-apps/api/core';

export const DESK = '__TAURI_INTERNALS__' in window;
/** 開いているファイル。desk は場所、web はハンドル */
export type Ref = { path: string } | { handle: FileSystemFileHandle } | null;
type Pick = { showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>; showOpenFilePicker?: (o: object) => Promise<FileSystemFileHandle[]> };
const W = window as unknown as Pick;
const TYPES: Record<string, object> = {
  shigoro: { description: 'Shigoro の曲', accept: { 'application/x-shigoro': ['.shigoro'] } },
  wav: { description: 'WAV', accept: { 'audio/wav': ['.wav'] } },
};
const aborted = (e: unknown): boolean => e instanceof DOMException && e.name === 'AbortError';
export const baseName = (p: string): string => (p.split(/[\\/]/).pop() || p).replace(/\.shigoro$/i, '');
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
export const writeRef = (r: NonNullable<Ref>, d: Uint8Array): Promise<void> => ('path' in r ? writePath(r.path, d) : writeHandle(r.handle, d));
export interface In { ref: Ref; name: string; text: string }
export async function pickOpen(): Promise<In | null> {
  if (DESK) { const path = await invoke<string | null>('pick_open'); return path ? readPath(path) : null; }
  if (W.showOpenFilePicker) {
    try { const [handle] = await W.showOpenFilePicker({ types: [TYPES.shigoro] }); return { ref: { handle }, name: baseName(handle.name), text: await (await handle.getFile()).text() }; } catch (e) { if (aborted(e)) return null; throw e; }
  }
  return new Promise((ok) => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.shigoro'; i.onchange = async () => { const f = i.files?.[0]; ok(f ? { ref: null, name: baseName(f.name), text: await f.text() } : null); }; i.addEventListener('cancel', () => ok(null)); i.click(); });
}
export async function readPath(path: string): Promise<In> { return { ref: { path }, name: baseName(path), text: await invoke<string>('read_song', { path }) }; }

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
