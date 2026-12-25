// Matsuko Editor との受け渡し。
// - 送る：曲のデータを入れた WAV を渡す（Matsuko Editor は、同じ印の素材があれば入れ替える）
// - 受け取る：WAV に入っている曲・MIDI から作った曲・映像（カットとマーカー）
// ブラウザ版は、同じサイトのデータベース yahibo-link に置いて BroadcastChannel で知らせる。
// デスクトップ版は、ホームの .yahibo-studio/link に置いて相手を起動する（src-tauri/src/link.rs）。
// 相手側は YahiboStudioApp の apps/editor/src/ui/shigoroLink.ts。形を変えるときは両方をそろえる
import { dialog, errText, esc, toast } from './dom';
import { S } from './state';
import * as H from './host';
import { take } from './files';
import { curPic, editorFile, setPic } from './pic';
import { songInWav } from '../core/wav';
import { parseSong } from '../core/model';
import { songEnd } from '../core/edit';
import { parsePic, type Pic } from '../core/pic';

export interface Song2Editor { type: 'song'; id: string; name: string; fresh: boolean; at: number | null; pj: string }
interface FromEditor { type: 'edit' | 'pic' | 'song'; pj: string; m?: string; path?: string; text?: string; pic?: unknown }
interface Tab { tab: string; pj: string; name: string; at: number }
const ME = 'shigoro', TAB = Math.random().toString(36).slice(2), DAY = 864e5;

/* ---------- ブラウザ版の置き場所 ---------- */
let db: Promise<IDBDatabase> | null = null, bc: BroadcastChannel | null = null;
const open = (): Promise<IDBDatabase> => (db ||= new Promise((ok, ng) => { const r = indexedDB.open('yahibo-link', 1); r.onupgradeneeded = () => r.result.createObjectStore('q', { autoIncrement: true }); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); }));
type Row = { to: string; tab: string; at: number; body: unknown };
async function tx<T>(f: (s: IDBObjectStore, ok: (v: T) => void) => void, fin?: () => T): Promise<T> {
  const d = await open(); return new Promise((ok, ng) => { const t = d.transaction('q', 'readwrite'); let v: T | undefined; f(t.objectStore('q'), (x) => { v = x; }); t.oncomplete = () => ok(fin ? fin() : (v as T)); t.onerror = t.onabort = () => ng(t.error || new Error('このブラウザに保存できません')); });
}
/** 自分あてのものを取り出す。n があればそれだけ、なければ宛先のタブが決まっていないもの全部 */
function takeRows(n?: number): Promise<unknown[]> {
  const L: unknown[] = [];
  return tx<unknown[]>((s) => { const r = s.openCursor(); r.onsuccess = () => { const c = r.result; if (!c) return; const x = c.value as Row; if (Date.now() - x.at > 7 * DAY) c.delete(); else if (x.to === ME && (n != null ? c.key === n : !x.tab && Date.now() - x.at < DAY)) { L.push(x.body); c.delete(); } c.continue(); }; }, () => L);
}
/** 開いているタブを探す。今の映像と同じプロジェクト、次に、最後に見ていたものを選ぶ */
async function findTab(pj: string): Promise<Tab | null> {
  if (!bc) return null; const b = bc, id = TAB + Date.now(), L: Tab[] = [], h = (e: MessageEvent) => { if (e.data?.k === 'me' && e.data.id === id) L.push(e.data as Tab); };
  b.addEventListener('message', h); b.postMessage({ k: 'who', to: 'editor', id }); await new Promise((ok) => setTimeout(ok, 350)); b.removeEventListener('message', h);
  return L.sort((x, y) => +(y.pj === pj && !!pj) - +(x.pj === pj && !!pj) || y.at - x.at)[0] || null;
}
/** タブに渡す。受け取ったら true */
function hand(n: number, tab: string): Promise<boolean> {
  return new Promise((ok) => { const b = bc as BroadcastChannel, end = (v: boolean) => { clearTimeout(t); b.removeEventListener('message', h); ok(v); }, h = (e: MessageEvent) => { if (e.data?.k === 'got' && e.data.n === n) end(true); }, t = setTimeout(() => end(false), 4000); b.addEventListener('message', h); b.postMessage({ k: 'go', to: 'editor', tab, n }); });
}

/* ---------- 送る ---------- */
/** 送り先があるか（デスクトップ版は、Matsuko Editor を一度起動してあるか） */
export const canSend = async (): Promise<boolean> => (H.DESK ? H.linkHas() : 'BroadcastChannel' in window);
export async function send(o: Song2Editor, wav: Uint8Array): Promise<void> {
  if (H.DESK) {
    const path = await H.writeMusic(H.safeName(o.name), wav); await H.linkSend({ ...o, path });
    try { await H.linkOpen(); toast('Matsuko Editor に送りました'); } catch { toast('送りました。Matsuko Editor を開くと取り込まれます'); }
    return;
  }
  const file = new File([wav as Uint8Array<ArrayBuffer>], H.safeName(o.name) + '.wav', { type: 'audio/wav' }), t = await findTab(o.pj);
  const row: Row = { to: 'editor', tab: t ? t.tab : '', at: Date.now(), body: { ...o, file } }, n = await tx<number>((s, ok) => { const r = s.add(row); r.onsuccess = () => ok(r.result as number); });
  if (t) { if (await hand(n, t.tab)) { toast(`Matsuko Editor の「${t.name || '無題のプロジェクト'}」に送りました`); return; } await tx<void>((s, ok) => { const r = s.get(n); r.onsuccess = () => { if (r.result) s.put({ ...row, tab: '' }, n); ok(); }; }); }
  const r = await dialog('Matsuko Editor に送りました', '<p>Matsuko Editor を開くと、曲が素材に取り込まれます。</p>', [['', '閉じる'], ['ok', 'Matsuko Editor を開く']]);
  if (r) window.open(new URL('../editor/', location.href).href, '_blank');
}

/* ---------- 受け取る ---------- */
async function got(raw: unknown): Promise<void> {
  const o = raw as FromEditor; if (!o || typeof o !== 'object') return; const p = parsePic(o.pic); if (p) p.pj = String(o.pj || '');
  const put = async (): Promise<void> => { if (!p) return; if (p.files) await H.allowMedia(Object.values(p.files)); setPic(p); };
  try {
    if (o.type === 'pic') {
      if (!p) return; const same = curPic()?.pj === p.pj && !!p.pj;
      if (!same && songEnd(S.song)) {
        const r = await dialog('映像を受け取りました', `<p>「${esc(p.name)}」に合わせる曲を選んでください。</p>`, [['', 'キャンセル'], ['new', '新しい曲'], ['now', `今の曲（${esc(S.song.name)}）`]]); if (!r) return;
        if (r.v === 'new' && !(await take(null))) return;
      }
      await put(); toast(same ? '映像を新しくしました' : '映像を開きました'); return;
    }
    let text = o.text || null;
    if (o.type === 'edit') { if (o.path) text = await H.readPath(o.path).then((x) => x.text); else { const f = await editorFile(o.pj, o.m || ''); if (!f) throw new Error('曲のファイルが見つかりません'); text = await songInWav(f); } }
    if (!text) throw new Error('この素材には、Shigoro の曲のデータがありません');
    // もう開いている曲なら、編集中の内容を残して映像だけを合わせる
    const id = parseSong(text).link; if (id && id === S.song.link) { await put(); toast('この曲は開いています'); return; }
    if (await take(text)) { if (p) await put(); else setPic(null); }
  } catch (e) { toast('Matsuko Editor から受け取れませんでした：' + errText(e), true); }
}
let line = Promise.resolve();
const all = (L: unknown[]): void => { for (const x of L) line = line.then(() => got(x)); };
export async function initLink(own: boolean): Promise<void> {
  if (H.DESK) {
    let busy = false; const poll = async () => { if (busy) return; busy = true; try { all(await H.linkTake()); } catch { /* 次に調べる */ } finally { busy = false; } };
    addEventListener('focus', () => void poll()); setInterval(() => void poll(), 2500); await poll(); return;
  }
  if (!('BroadcastChannel' in window)) return; const b = (bc = new BroadcastChannel('yahibo-link')); let seen = Date.now(); addEventListener('focus', () => { seen = Date.now(); });
  b.addEventListener('message', async (e) => {
    const d = e.data; if (!d || d.to !== ME) return;
    if (d.k === 'who') b.postMessage({ k: 'me', id: d.id, tab: TAB, pj: curPic()?.pj || '', name: S.song.name, at: seen + (own ? DAY : 0) });
    else if (d.k === 'go' && d.tab === TAB) { const L = await takeRows(d.n).catch(() => []); if (L.length) { b.postMessage({ k: 'got', n: d.n }); all(L); } }
  });
  all(await takeRows().catch(() => []));
}
/** 送るときの、映像に合わせた位置（曲の頭の秒）。Matsuko Editor の映像でなければ null */
export const placeAt = (p: Pic | null = curPic()): number | null => (p && p.pj ? p.at : null);
