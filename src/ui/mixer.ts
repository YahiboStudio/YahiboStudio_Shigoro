// ミキサー：トラックごとの縦のフェーダーとメーター
import { $, bar, esc, ib, put } from './dom';
import { S } from './state';
import { ic } from './icons';
import { instIcon } from './insts';
import { level } from './player';
import { COLORS } from '../core/model';
import { linDb } from '../core/mixdown';

export function drawMixer(): void {
  if (S.low !== 'mix') return;
  const strip = (id: string, name: string, icon: string, c: string, on: boolean, b: string) => `<div class="st ${on ? 'on' : ''}" style="--c:${c}"><button class="sn" data-a="${id ? 'selTr' : ''}" data-v="${id}" data-k="mx:${id}" title="${esc(name)}"${id ? '' : ' disabled'}><i>${icon}</i><span>${esc(name)}</span></button>${id ? bar('pan:' + id, 'mini c', false) : '<div class="nopan"></div>'}<div class="fd">${bar('vol:' + (id || 'master'), 'v', true)}<div class="mt" data-mt="${id}"><i></i></div></div><div class="ms">${b}</div></div>`;
  put($('#mixer'), S.song.tracks.map((t) => strip(t.id, t.name, ic(instIcon(t.inst.k), 15), COLORS[t.color], t.id === S.tr, ib('mute', 'ミュート', 'mute', t.id, { on: t.mute, s: 15, cls: 's' }) + ib('solo', 'ソロ', 'solo', t.id, { on: t.solo, s: 15, cls: 's' }))).join('') + '<div class="mxs"></div>' + strip('', '全体', ic('mix', 15), '#f2f2f0', false, ''));
}
const held = new Map<string, number>();
/** 上がるときはすぐ、下がるときはゆっくり。-60〜0 dB を 0〜1 にする */
export function meter(id: string): { k: number; db: number } { const x = Math.max(level(id || undefined), (held.get(id) || 0) * 0.92); held.set(id, x < 1e-5 ? 0 : x); const db = linDb(x); return { k: Math.max(0, Math.min(1, (db + 60) / 60)), db }; }
export function moveMeters(): void {
  if (S.low !== 'mix') return;
  document.querySelectorAll<HTMLElement>('[data-mt]').forEach((e) => { const m = meter(e.dataset.mt as string); (e.firstChild as HTMLElement).style.transform = `scaleY(${m.k})`; e.classList.toggle('over', m.db > 0); });
}
