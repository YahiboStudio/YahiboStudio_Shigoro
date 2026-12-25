// ミキサー：トラックごとの縦のフェーダーとメーター
import { $, bar, esc, put } from './dom';
import { S } from './state';
import { C } from './look';
import { known } from '../core/fx';
import { level } from './player';
import { COLORS, type Fx } from '../core/model';
import { linDb } from '../core/mixdown';

export function drawMixer(): void {
  if (S.low !== 'mix') return;
  const ms = (t: string, name: string, act: string, id: string, on: boolean, cls = '') => `<button class="mb ${cls} ${on ? 'on' : ''}" data-a="${act}" data-v="${id}" data-k="mx${act}:${id}" title="${name}" aria-label="${name}" aria-pressed="${on}">${t}</button>`;
  const strip = (id: string, name: string, c: string, fx: Fx[], b: string) => { const v = id || '@', n = known(fx).length; return `<div class="st ${S.tr === v ? 'on' : ''}" style="--c:${c}"><button class="sn" data-a="selTr" data-v="${v}" data-k="mx:${v}" title="${esc(name)}">${esc(name)}</button><button class="mfx" data-a="fxOpen" data-v="${v}" data-k="mfx:${v}" title="エフェクト" aria-label="エフェクト ${n}">FX${n ? ' ' + n : ''}</button>${id ? bar('pan:' + id, 'mini c', false) : '<div class="nopan"></div>'}<div class="fd">${bar('vol:' + (id || 'master'), 'v', true)}<div class="mt" data-mt="${id}"><i></i></div></div><div class="ms">${b}</div></div>`; };
  put($('#mixer'), S.song.tracks.map((t) => strip(t.id, t.name, COLORS[t.color], t.fx, ms('M', 'ミュート', 'mute', t.id, t.mute) + ms('S', 'ソロ', 'solo', t.id, t.solo, 'so'))).join('') + '<div class="mxs"></div>' + strip('', '全体', C.tx, S.song.master.fx, ''));
}
const held = new Map<string, number>();
/** 上がるときはすぐ、下がるときはゆっくり。-60〜0 dB を 0〜1 にする */
export function meter(id: string): { k: number; db: number } { const x = Math.max(level(id || undefined), (held.get(id) || 0) * 0.92); held.set(id, x < 1e-5 ? 0 : x); const db = linDb(x); return { k: Math.max(0, Math.min(1, (db + 60) / 60)), db }; }
export function moveMeters(): void {
  if (S.low !== 'mix') return;
  document.querySelectorAll<HTMLElement>('[data-mt]').forEach((e) => { const m = meter(e.dataset.mt as string); (e.firstChild as HTMLElement).style.setProperty('--k', m.k * 100 + '%'); e.classList.toggle('over', m.db > 0); });
}
