// 書き出し（WAV）
import { $, ACT, dialog, errText, toast } from './dom';
import { S, marked } from './state';
import { curPic } from './pic';
import * as H from './host';
import { songEnd } from '../core/edit';
import { hasFxTail, linDb, mixdown, mixLen, peakOf } from '../core/mixdown';
import { writeWav, type Bits } from '../core/wav';
import { uid, writeSong, type Song } from '../core/model';
import { toSec } from '../core/time';
import { canSend, placeAt, send } from './link';

const time = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
export async function exportWav(): Promise<void> {
  const l = S.song.loop, end = songEnd(S.song); if (!end) { toast('書き出す音がありません', true); return; }
  const o = (v: string, t: string) => `<option value="${v}">${t}</option>`;
  const ed = await canSend().catch(() => false), had = S.song.link, pa = placeAt(), md = ed && !!(had || pa !== null);
  const wait = dialog('書き出す', `${ed ? `<label class="fl"><span>書き出し先</span><select name="to">${o('file', 'ファイル（WAV）')}<option value="ed"${md ? ' selected' : ''}>Matsuko Editor</option></select></label>${had ? `<label class="fl" data-ed><span>素材</span><select name="up">${o('up', '前に送った素材を更新')}${o('new', '新しい素材として追加')}</select></label>` : ''}` : ''}<label class="fl"><span>範囲</span><select name="r">${o('all', `曲全体（${hasFxTail(S.song) ? '約 ' : ''}${time(mixLen(S.song, 0, end, true))}）`)}${l.on ? o('loop', `ループの範囲（${time(mixLen(S.song, l.a, l.b, false))}）`) : ''}</select></label><label class="fl"><span>形式</span><select name="b">${o('24', 'WAV 24 bit')}${o('16', 'WAV 16 bit')}${o('32', 'WAV 32 bit（浮動小数点）')}</select></label><label class="fl"><span>サンプリング周波数</span><select name="s">${o('48000', '48 kHz')}${o('44100', '44.1 kHz')}${o('96000', '96 kHz')}</select></label><label class="ck"><input type="checkbox" name="n"> 最大音量を −1 dB にそろえる</label>${ed && pa !== null ? '<label class="ck" data-ed data-new><input type="checkbox" name="pl" checked> 映像に合わせてタイムラインに置く</label>' : ''}`, [['', 'キャンセル'], ['ok', '書き出す']]);
  const f = $<HTMLFormElement>('dialog[open] form'), show = () => { const d = new FormData(f), e = d.get('to') === 'ed'; f.querySelectorAll<HTMLElement>('[data-ed]').forEach((x) => { x.hidden = !e || ('new' in x.dataset && d.get('up') === 'up'); }); $('dialog[open] .go').textContent = e ? '送る' : '書き出す'; };
  f.addEventListener('change', show); show(); const r = await wait;
  if (!r) return; const toEd = r.form.get('to') === 'ed', fresh = toEd && (!had || r.form.get('up') !== 'up');
  const loop = r.form.get('r') === 'loop', sr = Number(r.form.get('s')), bits = Number(r.form.get('b')) as Bits, norm = !!r.form.get('n');
  try {
    const out = toEd ? null : await H.pickOut(H.safeName(S.song.name), 'wav'); if (!toEd && !out) return;
    // 書き出している間の編集が混ざらないよう、写しを使う
    const s = JSON.parse(JSON.stringify(S.song)) as Song; let go = true; if (fresh) s.link = uid();
    const d = document.createElement('dialog'); d.innerHTML = '<form method="dialog"><h2>書き出し中…</h2><progress max="1" value="0" aria-label="進み具合"></progress><div class="btns"><button class="bt">キャンセル</button></div></form>';
    document.body.appendChild(d); d.addEventListener('close', () => { go = false; }); d.showModal();
    try {
      // 曲全体は余韻の終わりまで。ループの範囲は、つなげて使えるよう余韻を頭に重ねる
      let x = await mixdown(s, sr, loop ? l.a : 0, loop ? l.b : end, true, async (k) => { ($('dialog progress') as HTMLProgressElement).value = k; await new Promise((ok) => setTimeout(ok)); return go; });
      if (!x || !go) { toast('書き出しをキャンセルしました'); return; }
      if (loop) x = wrap(x, Math.round(mixLen(s, l.a, l.b, false) * sr));
      const pk = peakOf(x); if (!pk) { toast('書き出す音がありません。ミュートと音量を確かめてください', true); return; }
      const g = norm ? Math.pow(10, -1 / 20) / pk : 1, db = linDb(pk * g);
      if (!out) {
        // 曲のデータも入れて渡す。あとで素材から曲を開ける
        const wav = writeWav(x[0], x[1], sr, bits, g, writeSong(s)); d.remove();
        const at = fresh && pa !== null && r.form.get('pl') ? pa + (loop ? toSec(l.a, s.bpm) : 0) : null;
        await send({ type: 'song', id: s.link as string, name: s.name, fresh, at, pj: curPic()?.pj || '' }, wav);
        if (S.song.link !== s.link) { S.song.link = s.link; marked(); } if (db > 0.001 && bits !== 32) toast('0 dB を超えた部分が音割れしています', true); return;
      }
      await out.write(writeWav(x[0], x[1], sr, bits, g));
      const info = `${time(x[0].length / sr)}・最大 ${db.toFixed(1).replace('-', '−')} dB`;
      if (db > 0.001 && bits !== 32) toast(`書き出しました（${info}）。0 dB を超えた部分が音割れしています`, true); else toast(`書き出しました（${info}）`);
    } finally { d.remove(); }
  } catch (e) { toast((toEd ? '送れませんでした：' : '書き出せませんでした：') + errText(e), true); }
}
/** n サンプルより後ろの余韻を、頭に重ねる */
export function wrap(x: [Float32Array, Float32Array], n: number): [Float32Array, Float32Array] {
  return x.map((c) => { const o = c.slice(0, n); for (let i = n; i < c.length; i++) o[i % n] += c[i]; return o; }) as [Float32Array, Float32Array];
}
ACT.export = () => void exportWav();
