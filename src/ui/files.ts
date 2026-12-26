// 新規・開く・保存・自動保存
import { ACT, dialog, errText, toast } from './dom';
import { S, draw, hooks, openSong, snapshot } from './state';
import * as H from './host';
import * as PL from './player';
import { restorePic, setPic } from './pic';
import { newSong, parseSong, uid, writeSong, type Song } from '../core/model';
import { IC, fileDialog, joinPath, type FileItem, type Place } from '../shell/shell';

let ref: H.Ref = null, own = false, timer = 0, busy = false;
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

async function autosave(): Promise<void> {
  clearTimeout(timer); timer = 0; if (!own) return;
  try { await H.kvSet('auto', { text: writeSong(S.song), dirty: S.dirty, ref, at: Date.now() } satisfies H.Auto); } catch (e) { toast('自動保存できませんでした：' + errText(e), true); }
}
export const flush = async (): Promise<void> => { if (timer) await autosave(); };
hooks.change.push(() => { clearTimeout(timer); timer = window.setTimeout(autosave, 500); });

/** 保存していない変更があれば確かめる。続けてよければ true */
async function sure(): Promise<boolean> {
  if (!S.dirty) return true;
  const r = await dialog('変更を保存しますか？', `<p>「${S.song.name.replace(/[&<]/g, '')}」に、保存していない変更があります。</p>`, [['', 'キャンセル'], ['no', '保存しない'], ['ok', '保存']]);
  if (!r) return false; return r.v === 'no' || save();
}
/* ---------- 保存・開くの画面（YahiboStudio のアプリで共通の部品。src/shell/） ---------- */
const DOC = './icon.svg', DIR = 'shigoro.dir', RECENT = 'shigoro.recent';
const get = (k: string): string => { try { return localStorage.getItem(k) || ''; } catch { return ''; } }, set = (k: string, v: string): void => { try { localStorage.setItem(k, v); } catch { /* 次に開いたときに使えないだけ */ } };
/** 最近の曲（デスクトップ版）。ファイルの場所だけを覚える */
export interface Recent { path: string; name: string; at: number }
export const recents = (): Recent[] => { try { const L = JSON.parse(get(RECENT) || '[]') as Recent[]; return Array.isArray(L) ? L.filter((x) => x && typeof x.path === 'string') : []; } catch { return []; } };
function used(): void { if (ref && 'path' in ref) { const path = ref.path; set(RECENT, JSON.stringify([{ path, name: H.baseName(path), at: Date.now() }, ...recents().filter((x) => x.path !== path)].slice(0, 20))); } }
export const isOpen = (x: { id?: string; path?: string }): boolean => !!ref && (('id' in ref && ref.id === x.id) || ('path' in ref && ref.path === x.path));
async function places(wav: boolean): Promise<Place[]> {
  if (!H.DESK) return [{ id: 'web', name: 'このブラウザ', g: '場所', icon: IC.web, plain: true, list: async () => ({ items: (await H.libList()).map((x) => ({ id: x.id, name: x.name, mt: x.at, size: x.size, open: isOpen(x), del: !isOpen(x) })) }), del: (x) => H.libDel(x.id) }];
  const icon: Record<string, string> = { home: IC.pc };
  return (await H.dirPlaces()).map((p) => ({ id: p.id, name: p.name, g: 'この PC', icon: icon[p.id] || IC.dir, path: p.path, mkdir: H.dirMake,
    list: async (d) => { const r = await H.dirList(d || p.path, wav); return { ...r, items: r.items.map((x) => ({ id: x.path, name: x.name, dir: x.dir, size: x.size, mt: x.mt || 0, open: isOpen(x) })) }; } }));
}
/** 開いたときの場所：前に使ったフォルダー */
const at = (L: Place[]): { id: string; dir?: string } => { const d = get(DIR), p = L.filter((x) => x.path && d.startsWith(x.path)).sort((a, b) => (b.path as string).length - (a.path as string).length)[0]; return p ? { id: p.id, dir: d } : { id: L.find((x) => x.id === 'documents')?.id || L[0].id }; };
/** 保存先を選ぶ。やめたら null */
async function whereSave(): Promise<H.Out | null> {
  const L = await places(false), name = H.safeName(S.song.name);
  return new Promise((ok, ng) => fileDialog({
    mode: 'save', ext: '.shigoro', name, doc: DOC, places: () => L, at: at(L), toast, onCancel: () => ok(null),
    extra: () => ({ label: H.DESK ? 'ほかの場所…' : 'ファイルに保存…', run: (n) => { H.pickOut(n || name, 'shigoro').then(ok, ng); } }),
    onSave: (n, _p, dir, hit) => {
      if (!H.DESK) { const id = hit ? hit.id : uid(); ok({ ref: { id }, name: n, write: (d) => H.libPut(id, n, d) }); return; }
      const path = hit ? hit.id : joinPath(dir || '', n + '.shigoro'); set(DIR, dir || ''); ok({ ref: { path }, name: n, write: (d) => H.writeRef({ path }, d) });
    },
  }));
}
/** 開く曲を選ぶ。やめたら null */
async function whereOpen(): Promise<H.In | null> {
  const L = await places(true);
  return new Promise((ok, ng) => fileDialog({
    mode: 'open', ext: '.shigoro', exts: ['.shigoro', '.wav'], doc: DOC, places: () => L, at: at(L), toast, onCancel: () => ok(null),
    extra: () => ({ label: H.DESK ? 'ほかの場所…' : 'ファイルから開く…', run: () => { H.pickOpen().then(ok, ng); } }),
    onOpen: (x: FileItem) => { if (H.DESK) { set(DIR, x.id.replace(/[\\/][^\\/]*$/, '')); H.readPath(x.id).then(ok, ng); } else readLib(x.id).then(ok, ng); },
  }));
}
async function readLib(id: string): Promise<H.In> { const x = await H.libGet(id); if (!x) throw new Error('曲が見つかりません'); return { ref: { id }, name: x.name, text: x.text }; }

export async function save(as = false): Promise<boolean> {
  if (busy) return false; busy = true;
  try {
    let text = snapshot(); const put = () => enc(writeSong(S.song));
    if (ref && !as) await H.writeRef(ref, put());
    else {
      const o = await whereSave(); if (!o) return false;
      // 名前を付けていない曲は、保存した名前を曲名にする。このブラウザの中の曲は、いつも同じ名前にそろえる
      if (S.song.name === '無題の曲' || (o.ref && 'id' in o.ref)) { S.song.name = o.name; S.rev++; }
      text = snapshot(); await o.write(put()); ref = o.ref;
    }
    // 保存している間に変えた分は、保存していない変更として残す
    S.dirty = snapshot() !== text; used(); await autosave(); draw(); toast('保存しました'); return true;
  } catch (e) { toast('保存できませんでした：' + errText(e), true); return false; } finally { busy = false; }
}
async function load(f: H.In | null): Promise<void> {
  if (!f) return;
  try { const s = parseSong(f.text); PL.reset(); ref = f.ref; setPic(null); openSong(s); used(); } catch (e) { toast(errText(e), true); }
}
export async function openFile(): Promise<void> { if (document.querySelector('dialog[open]') || !(await sure())) return; try { await load(await whereOpen()); } catch (e) { toast(errText(e), true); } }
export async function openDrop(f: File): Promise<void> { if (!(await sure())) return; try { await load(await H.readFile(f)); } catch (e) { toast(errText(e), true); } }
/** 受け取った曲（null なら新しい曲）を開く。やめたら false。読めなければ Error */
export async function take(text: string | null): Promise<boolean> {
  const s = text === null ? newSong() : parseSong(text); if (!(await sure())) return false; PL.reset(); ref = null; openSong(s); return true;
}
export async function openPath(p: string): Promise<void> { if (!(await sure())) return; try { await load(await H.readPath(p)); } catch (e) { toast(errText(e), true); } }
/** 新しい曲に入れ替える。やめたら false */
export async function startSong(s: Song): Promise<boolean> { if (!(await sure())) return false; PL.reset(); ref = null; setPic(null); openSong(s); return true; }
/** 一覧の曲（このブラウザの中の曲の id か、ファイルの場所）を開く */
export async function openRecent(id: string): Promise<void> { if (!(await sure())) return; try { await load(await (H.DESK ? H.readPath(id) : readLib(id))); } catch (e) { toast(errText(e), true); } }
Object.assign(ACT, {
  home: () => void flush().then(H.openHome).catch((e) => toast(errText(e), true)),
  open: openFile, save: () => void save(), saveAs: () => void save(true),
});
/** 前回の曲を開く。読めなければ、消さずに別の名前で残す */
export async function restore(): Promise<boolean> {
  own = await H.ownAuto();
  try {
    const a = await H.kvGet<H.Auto>('auto');
    if (!own) { toast('別のタブで開いているため、このタブでは自動保存されません', true); return false; }
    await restorePic(); if (!a) return true;
    try { const s = parseSong(a.text); ref = a.ref; openSong(s, a.dirty); } catch (e) { await H.kvSet('broken-' + a.at, a); toast('前回の曲を開けませんでした：' + errText(e), true); }
  } catch (e) { own = false; toast('自動保存を使えません：' + errText(e), true); }
  return own;
}
