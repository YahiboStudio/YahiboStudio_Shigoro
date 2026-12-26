// 新規・開く・保存・自動保存
import { ACT, dialog, errText, toast } from './dom';
import { S, draw, hooks, openSong, snapshot } from './state';
import * as H from './host';
import * as PL from './player';
import { restorePic, setPic } from './pic';
import { newSong, parseSong, writeSong } from '../core/model';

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
export async function save(as = false): Promise<boolean> {
  if (busy) return false; busy = true;
  try {
    let text = snapshot(); const put = () => enc(writeSong(S.song));
    if (ref && !as) await H.writeRef(ref, put());
    else {
      const o = await H.pickOut(H.safeName(S.song.name), 'shigoro'); if (!o) return false;
      // 名前を付けていない曲は、ファイル名を曲名にする
      if (S.song.name === '無題の曲') { S.song.name = o.name; S.rev++; }
      text = snapshot(); await o.write(put()); ref = o.ref;
    }
    // 保存している間に変えた分は、保存していない変更として残す
    S.dirty = snapshot() !== text; await autosave(); draw(); toast('保存しました'); return true;
  } catch (e) { toast('保存できませんでした：' + errText(e), true); return false; } finally { busy = false; }
}
async function load(f: H.In | null): Promise<void> {
  if (!f) return;
  try { const s = parseSong(f.text); PL.reset(); ref = f.ref; setPic(null); openSong(s); } catch (e) { toast(errText(e), true); }
}
export async function openFile(): Promise<void> { if (!(await sure())) return; try { await load(await H.pickOpen()); } catch (e) { toast(errText(e), true); } }
export async function openDrop(f: File): Promise<void> { if (!(await sure())) return; try { await load(await H.readFile(f)); } catch (e) { toast(errText(e), true); } }
/** 受け取った曲（null なら新しい曲）を開く。やめたら false。読めなければ Error */
export async function take(text: string | null): Promise<boolean> {
  const s = text === null ? newSong() : parseSong(text); if (!(await sure())) return false; PL.reset(); ref = null; openSong(s); return true;
}
export async function openPath(p: string): Promise<void> { if (!(await sure())) return; try { await load(await H.readPath(p)); } catch (e) { toast(errText(e), true); } }
Object.assign(ACT, {
  new: async () => { if (await sure()) { PL.reset(); ref = null; setPic(null); openSong(newSong()); } },
  open: openFile, save: () => void save(),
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
