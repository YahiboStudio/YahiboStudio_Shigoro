// ピアノロールの「少し変える」：さいころ 4 つの目が、高さ・リズム・強さ・数の変える量になる。
// 続けて振ると、変える前のノートからやり直す（元に戻すは 1 回ずつ）
import { $, ACT, bar, ib, put, toast, type Bar } from './dom';
import { S, draw, edit, findClip } from './state';
import { die } from './luckui';
import { clamp, type Clip, type Note } from '../core/model';
import { sortNotes } from '../core/edit';
import { isDrum } from '../core/synth';
import * as K from '../core/luck';

let on = false, d: K.Dice = { ...K.newDice(4), f: [3, 2, 4, 2] }, amt = 50;
let base: { id: string; rest: Note[]; notes: Note[]; out: string } | null = null;
export const nudgeOn = (): boolean => on;
export const nudgeBar = (): Bar => ({ name: '変える量', pos: () => (amt - 5) / 95, set: (p) => { amt = clamp(Math.round((5 + p * 95) / 5) * 5, 5, 100); }, def: 45 / 95, step: 5 / 95, text: () => amt + ' %' });
export function drawNudge(): void {
  const el = $('#nud'); el.hidden = S.low !== 'roll' || !on || !findClip(S.open); if (el.hidden) return;
  put(el, `<button class="go" data-a="nuRoll" data-k="nuRoll">振る</button>${d.f.map((f, i) => `<span class="nd ${d.lock[i] ? 'on' : ''}"><button data-a="nuFace" data-v="${i}" data-k="nuFace:${i}" title="次の目にする" aria-label="${K.NUDGE[i]}の目：${f}。次の目にする">${die(f, 22)}</button><b>${K.NUDGE[i]}</b><small>${f === 1 ? '変えない' : Math.round(((f - 1) / 5) * amt) + ' %'}</small>${ib(d.lock[i] ? 'lock' : 'open', d.lock[i] ? '固定を解除' : '固定', 'nuLock', String(i), { on: d.lock[i], s: 14, cls: 's lkb' })}</span>`).join('')}${bar('nu:amt')}<span class="n">${S.notes.size ? `選択中の ${S.notes.size} 個` : 'クリップ全体'}</span><div class="g"></div>${ib('x', '閉じる', 'nudge')}`);
}
function go(): void {
  const o = findClip(S.open); if (!o || !o.c.notes.length) { toast('クリップにノートがありません', true); return; } const c = o.c, now = JSON.stringify(c.notes);
  if (!base || base.id !== c.id || base.out !== now) { const pick = S.notes.size ? c.notes.filter((n) => S.notes.has(n)) : c.notes; base = { id: c.id, notes: pick.map((n) => ({ ...n })), rest: c.notes.filter((n) => !pick.includes(n)).map((n) => ({ ...n })), out: '' }; }
  const b = base; edit(() => { const N = K.nudge({ ...c, notes: b.notes } as Clip, d, amt, S.song.key, isDrum(o.tr.inst)); c.notes = [...b.rest.map((n) => ({ ...n })), ...N]; sortNotes(c.notes); S.notes = b.rest.length ? new Set(N) : new Set(); }); b.out = JSON.stringify(c.notes); draw();
}
Object.assign(ACT, {
  nudge: () => { on = !on; base = null; draw(); },
  nuRoll: () => { if (d.lock.every(Boolean)) { toast('すべて固定されています'); return; } d = K.rollPlain(d, Math.floor(Math.random() * K.SEEDS)); go(); },
  nuFace: (v: string) => { d.f = d.f.map((x, i) => (i === +v ? (x % 6) + 1 : x)); go(); },
  nuLock: (v: string) => { d.lock = d.lock.map((x, i) => (i === +v ? !x : x)); draw(); },
});
