// 起動と、画面全体の組み立て
import './styles.css';
import { $, ACT, bar, dialog, errText, esc, escDrag, ib, initBars, put, setBars, syncBar, toast, type Bar } from './dom';
import { S, canRedo, canUndo, commit, draw, edit, paint, redo, selClips, setDraw, snapshot, track, undo } from './state';
import { ic } from './icons';
import { GROUPS, instIcon, instName, kindName, makeInst } from './insts';
import { drawInst, initInst, insBar, isAudio, loadSample, paintInst, testKey } from './instui';
import { songInWav } from '../core/wav';
import { clipOps, drawTimeline, follow, initTimeline, movePlayhead, paintTimeline, setOnView, wheel } from './timeline';
import { drawRoll, followRoll, initRoll, moveRollHead, noteOps, paintRoll } from './roll';
import { animated, delPoint, drawFx, fxBar, fxList, initFx, moveFx, newIds, paintFx } from './fxui';
import { drawLuck, initLuck, isLuck, luckBar, moveLuck, paintLuck, quiet, rollNow, sizeLuck } from './luckui';
import { applyLook, watchLook } from './look';
import { drawMixer, meter, moveMeters } from './mixer';
import { flush, openDrop, openPath, restore, save } from './files';
import './exporter';
import { curPic, drawPic, initPic, isVideo, movePic, openVideo, paintCuts, picBar } from './pic';
import { initLink } from './link';
import * as PL from './player';
import { DESK } from './host';
import { scaleId, scaleName, withScale } from '../core/scale';
import { pickNotes, scaleOpts } from './scaleui';
import { initMidi, midiButton, recButton, recStop, midiReady } from './midi';
import { nudgeBar } from './nudge';
import { COLORS, MAX_DB, MIN_DB, SIGS, clamp, uid } from '../core/model';
import { NOTES, beatIn, posText } from '../core/time';
import { INSTS, instOf } from '../core/synth';
import { isDrum, isNew, type Inst } from '../core/inst';

/* ---------- バーの値 ---------- */
const vPos = (db: number): number => Math.pow((db - MIN_DB) / (MAX_DB - MIN_DB), 1.8), vDb = (p: number): number => (p <= 0 ? MIN_DB : Math.round((MIN_DB + (MAX_DB - MIN_DB) * Math.pow(p, 1 / 1.8)) * 10) / 10);
const dbText = (d: number): string => (d <= MIN_DB ? '−∞ dB' : `${d > 0 ? '+' : d < 0 ? '−' : ''}${Math.abs(d).toFixed(1)} dB`);
const sec = (s: number): string => (s < 1 ? Math.round(s * 1000) + ' ms' : s.toFixed(2) + ' 秒');
const lp = (x: number, a: number, b: number): number => Math.log(clamp(x, a, b) / a) / Math.log(b / a), lv = (p: number, a: number, b: number): number => +(a * Math.pow(b / a, p)).toPrecision(3);
setBars((id): Bar | null => {
  const [k, i, q] = id.split(':'); if (k === 'fx') return fxBar(i, q); if (k === 'ins') return insBar(i, q); if (k === 'lk') return luckBar(i); if (k === 'nu') return nudgeBar(); if (k === 'pic') return picBar(i);
  if (id === 'vol:master') { return { name: '全体の音量', pos: () => vPos(S.song.master.vol), set: (p) => { S.song.master.vol = vDb(p); }, def: vPos(0), step: 0.012, text: () => dbText(S.song.master.vol) }; }
  const t = track(i); if (!t) return null; const T = () => track(i) || t;
  const I = instOf(t.inst), at = I.a || 0.002, rl = I.r || 0.1;
  const setI = (q: 'oct' | 'a' | 'r', v: number, def: number) => { const n: Inst = { ...T().inst }; if (Math.abs(v - def) < def * 0.01 + 1e-9) delete n[q]; else n[q] = v; T().inst = n; };
  switch (k) {
    case 'vol': return { name: '音量', pos: () => vPos(T().vol), set: (p) => { T().vol = vDb(p); }, def: vPos(0), step: 0.012, text: () => dbText(T().vol) };
    case 'pan': return { name: '左右', pos: () => (T().pan + 1) / 2, set: (p) => { const v = Math.round((p * 2 - 1) * 100) / 100; T().pan = Math.abs(v) < 0.03 ? 0 : v; }, def: 0.5, step: 0.05, text: () => { const v = Math.round(T().pan * 100); return v ? (v < 0 ? '左 ' : '右 ') + Math.abs(v) : '中央'; } };
    case 'oct': return { name: 'オクターブ', pos: () => ((T().inst.oct || 0) + 3) / 6, set: (p) => setI('oct', Math.round(p * 6) - 3, 0), def: 0.5, step: 1 / 6, text: () => { const v = T().inst.oct || 0; return v > 0 ? '+' + v : v < 0 ? '−' + -v : '0'; } };
    case 'atk': return { name: '立ち上がり', pos: () => lp(T().inst.a ?? at, 0.001, 2), set: (p) => setI('a', lv(p, 0.001, 2), at), def: lp(at, 0.001, 2), step: 0.03, text: () => sec(T().inst.a ?? at) };
    case 'rel': return { name: '余韻', pos: () => lp(T().inst.r ?? rl, 0.01, 5), set: (p) => setI('r', lv(p, 0.01, 5), rl), def: lp(rl, 0.01, 5), step: 0.03, text: () => sec(T().inst.r ?? rl) };
  }
  return null;
});

/* ---------- 組み立て ---------- */
setDraw(() => {
  const s = S.song, t = track();
  put($('#tools'), `${ib('file', '新規', 'new')}${ib('folder', '開く', 'open')}${ib('save', '保存', 'save')}${ib('undo', '元に戻す', 'undo', '', { off: !canUndo() })}${ib('undo', 'やり直す', 'redo', '', { off: !canRedo(), cls: 'fx' })}${curPic() ? '' : ib('film', '映像を開く', 'picOpen')}${midiButton()}<button class="nm" data-a="rename" data-k="rename" title="曲名を変更">${esc(s.name)}</button><span class="dy" title="${S.dirty ? '保存していない変更があります' : ''}">${S.dirty ? '変更あり' : ''}</span>`);
  document.title = `${S.dirty ? '● ' : ''}${s.name} - Shigoro`;
  put($('#left'), GROUPS.map(([n, L]) => `<div class="ph"><span>${n}</span></div><div class="bd"><div class="tiles">${L.map(([k, i]) => `<button class="tile ${t && t.inst.k === k ? 'on' : ''}" aria-pressed="${!!t && t.inst.k === k}" data-a="inst" data-v="${k}" data-k="inst:${k}">${ic(i, 17)}<span>${kindName(k)}</span></button>`).join('')}</div></div>`).join(''));
  const i = t ? s.tracks.indexOf(t) : -1, n = selClips().length;
  const clip = `<div class="ph"><span>クリップ</span>${n > 1 ? `<span class="n">${n}</span>` : ''}</div><div class="bd"><div class="rowb">${ib('split', '再生位置で分割', 'clSplit')}${ib('dup', 'クリップを複製', 'clDup', '', { off: !n })}${ib('trash', 'クリップを削除', 'clDel', '', { off: !n })}</div></div>`;
  put($('#right'), S.tr === '@' ? `<div class="rh" style="--c:var(--tx)">${ic('mix', 17)}<b>全体</b></div><div class="bd">${bar('vol:master')}</div>${fxList()}` : !t ? '' : `<div class="rh" style="--c:${COLORS[t.color]}">${ic(instIcon(t.inst.k), 17)}<input id="trname" value="${esc(t.name)}" maxlength="40" aria-label="トラックの名前" title="トラックの名前">${ib('mute', 'ミュート', 'mute', t.id, { on: t.mute, s: 16 })}${ib('solo', 'ソロ', 'solo', t.id, { on: t.solo, s: 16 })}</div><div class="bd">${bar('vol:' + t.id)}${bar('pan:' + t.id)}</div>
    <div class="ph"><span>音源</span></div><div class="bd"><div class="src">${ic(instIcon(t.inst.k), 16)}<span>${esc(instName(t.inst))}</span></div>${isNew(t.inst) ? '<div class="rowb"><button class="b" data-a="insOpen" data-k="insOpen">音源を編集</button></div>' : isDrum(t.inst) ? '' : bar('oct:' + t.id) + bar('atk:' + t.id) + bar('rel:' + t.id)}</div>${fxList()}
    <div class="ph"><span>トラック</span></div><div class="bd"><div class="cols">${COLORS.map((c, k) => `<button style="background:${c}" class="${k === t.color ? 'on' : ''}" data-a="color" data-v="${k}" data-k="color:${k}" aria-label="色 ${k + 1}" title="色 ${k + 1}" aria-pressed="${k === t.color}"></button>`).join('')}</div><div class="rowb" style="margin-top:8px">${ib('up', '上へ', 'trUp', '', { off: i < 1 })}${ib('down', '下へ', 'trDown', '', { off: i > s.tracks.length - 2 })}${ib('dup', 'トラックを複製', 'trDup')}${ib('trash', 'トラックを削除', 'trDel')}</div></div>${clip}`);
  const sg = s.sig.join('/'), sigs = SIGS.map((x) => x.join('/')); if (!sigs.includes(sg)) sigs.push(sg);
  put($('#meta'), `<label class="cell"><small>テンポ</small><input id="bpm" class="big" type="number" min="20" max="400" step="0.01" value="${s.bpm}"></label><label class="cell"><small>拍子</small><select id="sig" class="big">${sigs.map((x) => `<option${x === sg ? ' selected' : ''}>${x}</option>`).join('')}</select></label><label class="cell"><small>キー</small><select id="key" class="big">${NOTES.map((x, r) => `<option value="${r}"${r === s.key.root ? ' selected' : ''}>${x}</option>`).join('')}</select></label><div class="cell sc"><small>スケール</small><span><select id="scale" class="big" aria-label="スケール" title="${esc(scaleName(s.key))}">${scaleOpts(scaleId(s.key))}</select>${scaleId(s.key) === 'custom' ? ib('pen', 'スケールの音を選択', 'scNotes', '', { s: 14, cls: 's' }) : ''}</span></div>`);
  put($('#trans'), `${ib('start', '先頭へ', 'start', '', { s: 20 })}<button class="play" data-a="play" data-k="play" title="${PL.playing() ? '停止' : '再生'}" aria-label="${PL.playing() ? '停止' : '再生'}">${ic(PL.playing() ? 'stop' : 'play', 26)}</button>${recButton()}${ib('loop', 'ループ', 'loop', '', { on: s.loop.on, s: 20 })}${ib('met', 'メトロノーム', 'metro', '', { on: S.metro, s: 20 })}`);
  document.body.dataset.side = S.side; $('#low').style.height = S.lowH + 'px';
  drawPic(); drawTimeline(); drawRoll(); drawInst(); drawFx(); drawMixer(); drawLuck(); PL.syncGains(); footer();
}, () => { paintTimeline(); movePic(); paintRoll(); paintInst(); paintFx(); paintLuck(); PL.syncGains(); });

/* ---------- 位置・メーター ---------- */
let dieKey = '';
function footer(): void {
  const b = PL.position(), g = S.song.sig, n = g[0], i = PL.playing() ? beatIn(b, g) : -1, k = n + '|' + i;
  $('#pos').textContent = posText(b, g);
  if (k !== dieKey) {
    dieKey = k;
    // 拍を、さいころの目で示す（7 拍以上は並べる）
    const P: Record<number, number[][]> = { 1: [[2, 2]], 2: [[1, 1], [3, 3]], 3: [[1, 1], [2, 2], [3, 3]], 4: [[1, 1], [3, 1], [1, 3], [3, 3]], 5: [[1, 1], [3, 1], [2, 2], [1, 3], [3, 3]], 6: [[1, 1], [1, 2], [1, 3], [3, 1], [3, 2], [3, 3]] };
    const c = Math.ceil(Math.sqrt(n)), D = P[n] ? P[n].map(([x, y]) => [x / 4, y / 4]) : Array.from({ length: n }, (_, q) => [((q % c) + 1) / (c + 1), (Math.floor(q / c) + 1) / (Math.ceil(n / c) + 1)]);
    $('#die').innerHTML = `<svg width="28" height="28" viewBox="0 0 1 1" aria-hidden="true"><path d="M0 0H1V1H0z" fill="var(--bg4)"/>${D.map(([x, y], q) => `<circle cx="${x}" cy="${y}" r="${n > 6 ? 0.08 : 0.115}" fill="${q === i ? 'var(--wt)' : 'var(--mu)'}"/>`).join('')}</svg>`;
  }
}
let peakDb = -Infinity, peakT = 0, heard = 0, posL = -1;
function frame(ts: number): void {
  requestAnimationFrame(frame);
  if (PL.playing()) { follow(); followRoll(); movePlayhead(); moveRollHead(); footer(); }
  movePic(); const m = meter(''); if (m.db > peakDb || ts - peakT > 1500) { peakDb = m.db; peakT = ts; }
  $('#mtr').style.setProperty('--k', m.k * 100 + '%');
  if (PL.playing() || m.k > 0) heard = ts; if (ts - heard < 1200) moveFx(); moveLuck();
  const b = PL.position(); if (b !== posL) { posL = b; animated().forEach(syncBar); if (!PL.playing()) { moveFx(true); if (S.fxv === 'knob') paintFx(); if (isLuck()) drawLuck(); } }
  $('#mdb').textContent = peakDb > -60 ? dbText(Math.round(peakDb * 10) / 10) : '−∞ dB'; $('#mdb').classList.toggle('over', peakDb > 0); moveMeters();
}

/* ---------- 操作 ---------- */
const toggle = (): void => { if (PL.listening() >= 0) { quiet(); draw(); return; } if (PL.playing()) PL.stop(); else PL.play().then(draw, (e) => toast('再生できませんでした：' + errText(e), true)); };
const scNotes = async (): Promise<void> => { const n = await pickNotes(S.song.key); if (n) edit(() => { S.song.key = withScale(S.song.key, 'custom', n); }); draw(); const el = $<HTMLSelectElement>('#scale'); el.value = scaleId(S.song.key); };
const side = (k: 'left' | 'right') => () => { S.side = S.side === k ? '' : k; draw(); };
Object.assign(ACT, {
  undo, redo, play: toggle, scNotes: () => void scNotes(), sideL: side('left'), sideR: side('right'), sideX: () => { S.side = ''; draw(); },
  start: () => { PL.seek(0); S.view.x = 0; paint(); footer(); },
  loop: () => edit(() => { S.song.loop = { ...S.song.loop, on: !S.song.loop.on }; }),
  metro: () => { S.metro = !S.metro; draw(); },
  rename: async () => { const r = await dialog('曲名を変更', `<label class="fl"><span>曲名</span><input name="n" required maxlength="100" value="${esc(S.song.name)}"></label>`, [['', 'キャンセル'], ['ok', '変更']]); if (r) edit(() => { S.song.name = String(r.form.get('n')).trim() || S.song.name; }); },
  inst: (k: string) => {
    const b = snapshot(); let t = track();
    if (!t) { ACT.addTr('', document.body); t = track(); } if (!t) return;
    // 音源の名前のままのトラックは、名前も変える
    if (t.inst.k !== k) { if (t.name === kindName(t.inst.k) || t.name === t.inst.n || t.name === INSTS[t.inst.k]?.n) t.name = kindName(k); t.inst = makeInst(k); if (isNew(t.inst)) { S.low = 'inst'; if (S.side) S.side = ''; } }
    commit(b); if (!PL.playing() && (k !== 'sampler' || t.inst.smp)) PL.preview(t.id, testKey(t), 100, 0.5);
  },
  color: (k: string) => edit(() => { const t = track(); if (t) t.color = +k; }),
  trUp: () => shift(-1), trDown: () => shift(1),
  trDup: () => edit(() => { const t = track(); if (!t) return; const n = JSON.parse(JSON.stringify(t)) as typeof t; n.id = uid(); n.clips.forEach((c) => { c.id = uid(); }); newIds(n.fx); S.song.tracks.splice(S.song.tracks.indexOf(t) + 1, 0, n); S.tr = n.id; S.clips.clear(); }),
  trDel: () => edit(() => { const t = track(), L = S.song.tracks; if (!t) return; const i = L.indexOf(t); L.splice(i, 1); if (t.clips.some((c) => c.id === S.open)) { S.open = ''; S.notes.clear(); } S.tr = (L[i] || L[i - 1])?.id || ''; S.clips.clear(); }),
});
const shift = (d: number): void => edit(() => { const t = track(), L = S.song.tracks; if (!t) return; const i = L.indexOf(t), j = i + d; if (j < 0 || j >= L.length) return; L.splice(i, 1); L.splice(j, 0, t); });

document.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-a]'); if (b && b.dataset.a && !b.disabled) ACT[b.dataset.a]?.(b.dataset.v || '', b); });
document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement, v = el.value;
  if (el.id === 'trname') edit(() => { const t = track(); if (t) t.name = v.trim() || t.name; });
  else if (el.id === 'bpm') { const n = parseFloat(v); edit(() => { if (isFinite(n)) S.song.bpm = clamp(Math.round(n * 100) / 100, 20, 400); }); el.value = String(S.song.bpm); }
  else if (el.id === 'sig') edit(() => { S.song.sig = v.split('/').map(Number) as [number, number]; });
  else if (el.id === 'key') edit(() => { S.song.key = { ...S.song.key, root: +v }; });
  else if (el.id === 'scale') { if (v === 'custom') void scNotes(); else edit(() => { S.song.key = withScale(S.song.key, v); }); }
  else if (el.id === 'grid') { S.grid = v; draw(); }
  if (el.tagName === 'SELECT' && !el.closest('dialog')) el.blur();
});
document.addEventListener('keydown', (e) => {
  if (e.isComposing || document.querySelector('dialog[open]')) return;
  const el = e.target as HTMLElement, typing = el.tagName === 'INPUT' || el.tagName === 'SELECT', mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (typing) { if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') { const i = el as HTMLInputElement; i.value = i.defaultValue || i.value; } el.blur(); } if (!(mod && (k === 's' || k === 'o'))) return; }
  const op = S.area === 'roll' && S.low === 'roll' ? noteOps : clipOps, onFx = S.area === 'fx' && S.low === 'fx'; let hit = true;
  if (mod && k === 'z') { if (e.shiftKey) redo(); else undo(); } else if (mod && k === 'y') redo();
  else if (mod && k === 's') void save(e.shiftKey); else if (mod && k === 'o') ACT.open('', el); else if (mod && k === 'e') { if (e.shiftKey) ACT.export('', el); else clipOps.split(); }
  else if (onFx && (/^arrow/.test(k) || /^(delete|backspace)$/.test(k) || (mod && /^[cxvda]$/.test(k)))) { if (/^(delete|backspace)$/.test(k)) delPoint(); }
  else if (mod && k === 'c') op.copy(); else if (mod && k === 'x') { op.copy(); op.del(); } else if (mod && k === 'v') op.paste(); else if (mod && k === 'd') op.dup(); else if (mod && k === 'a') op.all();
  else if (mod || e.altKey) hit = false;
  else if (e.key === ' ') { if (!e.repeat) toggle(); }
  else if (e.key === 'Home') ACT.start('', el); else if (e.key === 'Escape') { if (!escDrag()) { if (S.side) S.side = ''; S.clips.clear(); S.notes.clear(); draw(); } }
  else if (e.key === 'Delete' || e.key === 'Backspace') op.del();
  else if (k === 'l') ACT.loop('', el); else if (k === 'm') ACT.metro('', el); else if (k === 'r' && isLuck()) { if (!e.repeat) rollNow(); } else if (k === 'r' && midiReady()) { if (!e.repeat) ACT.rec('', el); } else if (k === 'b') { S.tool = S.tool === 'pen' ? 'sel' : 'pen'; draw(); }
  else if (/^arrow/.test(k)) { const dx = k === 'arrowright' ? 1 : k === 'arrowleft' ? -1 : 0, dy = k === 'arrowup' ? 1 : k === 'arrowdown' ? -1 : 0; if (op === noteOps) noteOps.move(dx, dy * (e.shiftKey ? 12 : 1)); else if (dx) clipOps.move(dx); else hit = false; }
  else hit = false;
  if (hit) e.preventDefault();
});
// Space を離したときに、選んでいるボタンが押されないようにする
document.addEventListener('keyup', (e) => { if (e.key === ' ' && (e.target as HTMLElement).tagName === 'BUTTON' && !document.querySelector('dialog[open]')) e.preventDefault(); });

/* 下のパネルの高さ */
$('#split').addEventListener('pointerdown', (e) => {
  const y = e.clientY, h = S.lowH, el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
  const mv = (v: PointerEvent) => { S.lowH = clamp(h + y - v.clientY, 150, Math.max(150, innerHeight - 260)); $('#low').style.height = S.lowH + 'px'; paint(); };
  el.addEventListener('pointermove', mv); const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
});
/* ファイルを置いて開く */
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', async (e) => { e.preventDefault(); const f = e.dataTransfer?.files[0]; if (f) await (isVideo(f) ? openVideo(f) : isAudio(f) && !(await songInWav(f)) ? loadSample(f, S.low === 'inst' ? undefined : '') : openDrop(f)); });

applyLook(); watchLook(draw); PL.setOnStop(() => { recStop(); draw(); }); PL.setOnFail((e) => toast('エフェクトを使えません：' + errText(e), true)); initBars(); initTimeline(); initRoll(); initInst(); initFx(); initLuck(); initPic(); initMidi(() => paintRoll());
setOnView(() => { paintCuts(); if (S.fxv === 'auto') paintFx(); }); $('#fxcv').addEventListener('wheel', (e) => { if (S.fxv === 'auto') wheel(e); }, { passive: false });
new ResizeObserver(() => paint()).observe($('#lanebox')); new ResizeObserver(() => paintRoll()).observe($('#roll')); new ResizeObserver(() => paintFx()).observe($('#fxg')); new ResizeObserver(sizeLuck).observe($('#lkm'));
S.lowH = Math.min(S.lowH, Math.round(innerHeight * 0.42)); S.tr = S.song.tracks[0].id;
document.addEventListener('visibilitychange', () => { if (document.hidden) void flush(); }); addEventListener('pagehide', () => void flush());
if (matchMedia('(pointer: coarse)').matches) S.roll.rh = 20;
draw(); requestAnimationFrame(frame);
void restore().then(async (own) => {
  if (!DESK) { await initLink(own); return; }
  const [{ listen }, { invoke }, { getCurrentWindow }] = await Promise.all([import('@tauri-apps/api/event'), import('@tauri-apps/api/core'), import('@tauri-apps/api/window')]);
  const w = getCurrentWindow(); await w.onCloseRequested(async () => { await flush(); });
  await listen<string>('open-file', (e) => void openPath(e.payload));
  const p = await invoke<string | null>('opened_file'); if (p) await openPath(p); await initLink(own);
});
// 自動テストから使う（画面の操作には使わない）
(window as unknown as { __S: unknown }).__S = S;
