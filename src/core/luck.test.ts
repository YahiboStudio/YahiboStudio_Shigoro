import { describe, expect, it } from 'vitest';
import { newSong, parseSong, writeSong, type Note } from './model';
import { SCALES, inKey, keyIv, scaleId, stepKey, toKey, withScale } from './scale';
import { chordName, chordOf, readChords, tones, voicing } from './theory';
import { CSTYLE, MOTIFS, STYLES, apply, chordParts, chordSteps, deal, euclid, formOf, gather, hand, newDice, nudge, pokerParts, putSound, resize, roleOf, rollChords, rollPlain, slotHit, slotParts, spinSlot, spinWheel, split, styleRings, wheelParts, yaku, type ChordSet, type Part, type Poker, type Slot, type Wheel } from './luck';
import { chance, lufs } from './loudness';

const C = { root: 0, minor: false }, Am = { root: 9, minor: true };
const cs = (p: Partial<ChordSet> = {}): ChordSet => ({ d: { ...newDice(4), f: [4, 5, 6, 1] }, mood: 0, odd: 0, rich: 0, clen: 1, style: 0, bst: -1, bass: true, up: false, pedal: false, stop: false, stab: false, ...p });
const slot = (p: Partial<Slot> = {}): Slot => ({ r: [0, 1, 0, 9], lock: Array(4).fill(false), fam: -1, dens: 50, reg: 72, rep: 50, swing: 50, bars: 4, end: true, sc: '', notes: [], seed: 1, ...p });
const poker = (p: Partial<Poker> = {}): Poker => ({ c: Array(5).fill({ r: 2, s: 0 }), lock: Array(5).fill(false), form: 0, bars: 28, depth: 70, seed: 0, pure: false, ...p });
const good = (L: Part[]) => { for (const p of L) { expect(p.notes.length, p.role).toBeGreaterThan(0); for (const n of p.notes) { expect(n.t).toBeGreaterThanOrEqual(0); expect(n.d).toBeGreaterThan(0); expect(n.t + n.d, p.role).toBeLessThanOrEqual(p.len + 0.26); expect(n.v).toBeGreaterThan(0); expect(n.v).toBeLessThan(128); expect(Number.isInteger(n.p) && n.p >= 0 && n.p < 128).toBe(true); } } };

describe('コード', () => {
  it('目がキーのコードになる', () => {
    expect([4, 5, 6, 1].map((f) => chordName(chordOf(f, C)))).toEqual(['F', 'G', 'Am', 'C']); expect([1, 2, 6, 5].map((f) => chordName(chordOf(f, Am)))).toEqual(['Am', 'G', 'F', 'Em']);
    expect([1, 2, 5].map((f) => chordName(chordOf(f, C, 1)))).toEqual(['CM7', 'Dm7', 'G7']); expect([1, 2, 3].map((f) => chordName(chordOf(f, C, 2)))).toEqual(['CM9', 'Dm9', 'Em7']);
    for (const k of [C, Am]) for (let f = 1; f < 7; f++) for (const r of [0, 1, 2]) { for (const i of chordOf(f, k, r).iv) expect(inKey(chordOf(f, k, r).root + i, k)).toBe(true); expect(chordName(chordOf(f, k, r, true))).toMatch(/^[A-G]#?/); }
  });
  it('並びは、前のコードから大きく動かない', () => { let p = voicing(chordOf(1, C), null); for (const f of [4, 5, 6, 2, 3, 1]) { const q = voicing(chordOf(f, C), p); expect(Math.abs(q[0] - p[0]), String(f)).toBeLessThanOrEqual(5); p = q; } });
  it('曲に入れたコードを、読み取って元に戻せる', () => {
    for (const style of [0, 1, 2, 3]) for (const f of [[4, 5, 6, 1], [1, 6, 2, 5], [3, 6, 4, 5]]) { const s = newSong(), c = cs({ style, d: { ...newDice(4), f } }); apply(s, 8, chordParts(c, C, 4)); expect(readChords(s, 8, 16, 4).map((x) => chordName({ ...x.c, iv: x.c.iv.slice(0, 3) })), style + ':' + f).toEqual(f.map((x) => chordName(chordOf(x, C)))); }
    expect(readChords(newSong(), 0, 16, 4)).toEqual([]);
  });
});

describe('さいころ', () => {
  it('同じ番号なら同じ目。固定した目は変わらない', () => {
    const a = rollChords(newDice(4), 123, 0, 30); expect(rollChords(newDice(4), 123, 0, 30)).toEqual(a); const b = { ...a, lock: [true, false, true, false] };
    let moved = 0; for (let i = 0; i < 30; i++) { const c = rollChords(b, i, 0, 30); expect([c.f[0], c.f[2]]).toEqual([a.f[0], a.f[2]]); expect(c.pure).toBe(false); if (c.f[1] !== a.f[1]) moved++; } expect(moved).toBeGreaterThan(10);
    const n = [0, 0, 0, 0, 0, 0]; for (let i = 0; i < 1500; i++) rollPlain(newDice(4), i).f.forEach((f) => n[f - 1]++); n.forEach((x) => { expect(x).toBeGreaterThan(880); expect(x).toBeLessThan(1120); });
  });
  it('役', () => { expect(yaku([4, 5, 6, 1])).toBe('シゴロ'); expect(yaku([2, 2, 5, 2])).toBe('ゾロ目'); expect(yaku([3, 1, 2, 6])).toBe('ヒフミ'); expect(yaku([1, 1, 5, 6])).toBe(''); });
  it('コード：長さ・転調・ブレイク・拍子', () => {
    for (const bar of [4, 3, 3.5]) for (const style of [0, 1, 2, 3]) for (const clen of [0, 1, 2]) good(chordParts(cs({ style, clen, rich: 2 }), C, bar));
    const u = chordParts(cs({ up: true }), C, 4)[1]; expect(u.len).toBe(32); expect(u.notes.find((n) => n.t > 15.9)!.p).toBe(u.notes[0].p + 2);
    for (const p of chordParts(cs({ stop: true }), C, 4)) for (const n of p.notes) expect(n.t + n.d).toBeLessThanOrEqual(15.05);
    expect(new Set(chordParts(cs({ pedal: true }), C, 4)[1].notes.map((n) => n.p % 12))).toEqual(new Set([0]));
  });
  it('弾き方：全部の型がどの拍子でも使える。ベースだけ別の型にもできる。決めは最後の 2 拍で止まる', () => {
    CSTYLE.forEach((_, i) => { for (const bar of [4, 3, 3.5, 6]) good(chordParts(cs({ style: i, bst: (i + 5) % CSTYLE.length, stab: true }), C, bar)); });
    const a = chordParts(cs({ style: 0 }), C, 4), b = chordParts(cs({ style: 0, bst: 6 }), C, 4); expect(b[0]).toEqual(a[0]); expect(b[1].notes.length).toBeGreaterThan(a[1].notes.length); for (const p of chordParts(cs({ stab: true, style: 1 }), C, 4)) expect(Math.max(...p.notes.map((x) => x.t))).toBeLessThan(14.1);
  });
  it('少し変える', () => {
    const c = { id: 'c', at: 0, len: 4, off: 0, notes: [60, 62, 64, 65, 67, 69, 71, 72].map((p, i) => ({ p, t: i / 2, d: 0.5, v: 90 })) as Note[] };
    expect(nudge(c, newDice(4, 1), 100, C, false)).toEqual(c.notes); const d = { ...newDice(4, 6), seed: 5 }, L = nudge(c, d, 60, C, false); expect(L).not.toEqual(c.notes); expect(L).toEqual(nudge(c, d, 60, C, false)); L.forEach((n) => { expect(inKey(n.p, C)).toBe(true); expect(n.t).toBeLessThan(4); });
  });
  it('音色：自分で足したエフェクトは残り、さいころの分だけ入れ替わる。保存しても残る', () => {
    const s = newSong(), t = s.tracks[2]; putSound(t, [1, 1, 3, 2]); const mine = { ...t.fx[0], id: 'mine' }; delete mine.by; t.fx.unshift(mine); putSound(t, [2, 5, 1, 4]); expect(t.fx.map((x) => x.k)).toEqual(['cho', 'sat']); expect(t.inst).toEqual({ k: 'epiano', a: 0.02, r: 1.4 }); expect(parseSong(writeSong(s))).toEqual(s);
  });
});

describe('ルーレット', () => {
  const w = (p: Partial<Wheel> = {}): Wheel => ({ rings: [{ p: 36, n: 16, hits: euclid(4, 16), rot: 0, lock: false }, { p: 42, n: 7, hits: euclid(3, 7), rot: 0, lock: true }], par: false, grid: 0.25, bars: 7, swing: 50, hum: 0, acc: 0, seed: 1, ...p });
  it('印を均等に置く', () => { expect(euclid(4, 16).map((x, i) => (x ? i : -1)).filter((x) => x >= 0)).toEqual([0, 4, 8, 12]); expect(euclid(3, 8).filter(Boolean).length).toBe(3); expect(euclid(0, 5).some(Boolean)).toBe(false); expect(euclid(5, 5).every(Boolean)).toBe(true); });
  it('ポケットの数が違う輪はずれていく。1 周をそろえることもできる', () => {
    const t = (x: Wheel, p: number) => wheelParts(x, 4)[0].notes.filter((n) => n.p === p).map((n) => n.t); expect(t(w(), 42).length).toBe(48); expect(t(w(), 42)[3]).toBe(1.75); expect(t(w(), 36).length).toBe(28);
    expect(t(w({ par: true }), 42).length).toBe(21); expect(t(w({ par: true, bars: 1 }), 42)[1]).toBeCloseTo((3 * 4) / 7, 4);
  });
  it('回しても固定した輪は変わらず、同じ番号なら同じ', () => { const a = spinWheel(w(), 9); expect(a.rings[1]).toEqual(w().rings[1]); expect(spinWheel(w(), 9)).toEqual(a); good(wheelParts(a, 4)); const r = { ...w().rings[0] }; resize(r, 12); expect(r.hits.filter(Boolean).length).toBe(3); });
  it('型から輪を作る。どの拍子でも 1 周が 1 小節', () => { STYLES.forEach((s, i) => { for (const x of [...Object.values(s.d), s.b, s.c]) expect(x.length, s.n).toBe(16); for (const bar of [4, 3, 3.5, 6]) { const R = styleRings(i, bar); expect(R.length).toBeLessThanOrEqual(6); const q = w({ rings: R, bars: 2, fill: true, stab: bar === 4 }); good(wheelParts(q, bar)); expect(R.every((r) => r.n === bar * 4)).toBe(true); } }); const a = spinWheel(w({ rings: styleRings(6, 4) }), 2); expect(a.rings.some((r) => r.v)).toBe(false); });
});

describe('スロット', () => {
  const steps = (i: number, k = C, odd = 100) => chordSteps(cs({ odd, d: rollChords(newDice(4), i, i % 4, odd) }), k, 4);
  it('絵柄の書き方', () => { for (const m of MOTIFS) { expect(m.r.length, m.n).toBe(16); expect([...m.r].filter((c) => c === 'x').length, m.n).toBe(m.d.length); } });
  it('どのスケールでも、スケールの音だけを使う', () => {
    let i = 0; const ids = [...SCALES.flatMap(([, L]) => L.map((x) => x.id)), 'custom'];
    for (const id of ids) for (const bar of [4, 3, 3.5, 6]) for (const dens of [0, 50, 100]) { const k = withScale({ root: i % 12, minor: false }, id, [1, 6, 8]), s = spinSlot(slot({ dens, bars: 8, reg: 55 + (i % 34) }), i++), L = slotParts(s, chordSteps(cs({ odd: 100, d: rollChords(newDice(4), i, i % 4, 100) }), k, bar), k, bar); good(L); for (const n of L[0].notes) expect(inKey(n.p, k), id).toBe(true); }
  });
  it('メロディーだけ別のスケールにできる', () => { const N = slotParts(slot({ sc: 'miyako', bars: 8 }), steps(3), C, 4)[0].notes; for (const n of N) expect(inKey(n.p, withScale(C, 'miyako'))).toBe(true); expect(N.some((n) => !inKey(n.p, C))).toBe(true); });
  it('強い拍はコードの音。同じ絵柄は同じ動きになり、最後は根音で終わる', () => {
    for (let i = 0; i < 30; i++) { const P = steps(i, C, 0), N = slotParts(spinSlot(slot({ swing: 50 }), i), P, C, 4)[0].notes; for (const n of N) { const t = Math.round(n.t * 4) / 4; if (t % 1 === 0) { const s = P.find((x) => t >= x.at && t < x.at + x.len)!; expect(tones(s.c, C).strong).toContain(n.p % 12); } } expect(N[N.length - 1].p % 12).toBe(P[3].c.root); }
    const one = chordSteps(cs({ d: { ...newDice(4), f: [1, 1, 1, 1] } }), C, 4), N = slotParts(slot({ r: [2, 2, 2, 2], end: false }), one, C, 4)[0].notes, bar = (b: number) => N.filter((n) => Math.floor(n.t + 0.05) >= b * 4 && n.t + 0.05 < b * 4 + 4).map((n) => n.p); expect(bar(1)).toEqual(bar(0)); expect(new Set(bar(0)).size).toBeGreaterThan(2);
  });
  it('固定・系統・繰り返し・細かさ', () => {
    const a = spinSlot(slot({ lock: [true, false, false, false], fam: 2 }), 4); expect(a.r[0]).toBe(0); expect(a.r.slice(1).every((x) => MOTIFS[x].g === 2)).toBe(true); expect(spinSlot(slot(), 9)).toEqual(spinSlot(slot(), 9)); expect(new Set(spinSlot(slot({ rep: 100 }), 5).r).size).toBe(1);
    const n = (dens: number) => slotParts(slot({ dens }), steps(1), C, 4)[0].notes.length; expect(n(100)).toBeGreaterThan(n(50)); expect(n(50)).toBeGreaterThan(n(0)); expect(formOf([3, 3, 1, 3])).toEqual([0, 0, 1, 0]); expect(slotHit(slot({ r: [3, 3, 1, 3] }))).toEqual({ n: 'AABA', t: '同じ動きが 3 回' }); expect(slotHit(slot({ r: [1, 2, 3, 4] }))).toBe(null);
  });
});

describe('ポーカー', () => {
  const H = (s: string) => hand(s.split(' ').map((x) => ({ r: '23456789TJQKA'.indexOf(x[0]) + 2, s: 'SHDC'.indexOf(x[1]) }))).n;
  it('役', () => { expect(['TS JS QS KS AS', '5H 6H 7H 8H 9H', '9S 9H 9D 9C 2S', '9S 9H 9D 2C 2S', '2S 9S 4S KS JS', '5C 6D 7D 8S 9H', 'AS 2D 3H 4C 5S', '9S 9H 9D 2C 3S', '9S 9H 4D 4C 3S', '9S 9H 4D 5C 3S', '2S 9H 4D KC 3S'].map(H)).toEqual(['ロイヤルフラッシュ', 'ストレートフラッシュ', 'フォーカード', 'フルハウス', 'フラッシュ', 'ストレート', 'ストレート', 'スリーカード', 'ツーペア', 'ワンペア', '']); });
  it('配る・交換する：同じ札は 2 枚出ない', () => { for (let i = 0; i < 200; i++) { let p = deal(poker(), i); p = deal({ ...p, lock: [true, false, true, false, false] }, i + 1); expect(new Set(p.c.map((c) => c.r * 4 + c.s)).size).toBe(5); } });
  it('小節の分け方は、指定した全体に合う', () => { for (const f of [0, 1, 2]) for (let b = 5; b <= 64; b++) { const x = split(f, b), s = x.reduce((a, c) => a + c, 0); expect(x.every((v) => v > 0)).toBe(true); expect(Math.abs(s - b), f + ':' + b).toBeLessThanOrEqual(b < 10 ? 0 : 2); } expect(split(0, 28)).toEqual([4, 8, 4, 8, 4]); });
  it('今あるクリップを並べる。新しい音は作らず、ない役割を知らせる', () => {
    const s = newSong(); expect(gather(s)).toEqual([]); apply(s, 0, chordParts(cs(), C, 4)); apply(s, 0, wheelParts({ rings: styleRings(5, 4), par: false, grid: 0.25, bars: 2, swing: 50, hum: 0, acc: 0, seed: 1 }, 4)); apply(s, 8, wheelParts({ rings: styleRings(0, 4), par: false, grid: 0.25, bars: 2, swing: 50, hum: 0, acc: 0, seed: 1 }, 4));
    const p = poker({ c: [{ r: 9, s: 0 }, { r: 4, s: 1 }, { r: 9, s: 0 }, { r: 4, s: 2 }, { r: 9, s: 0 }], seed: 3 }), A = gather(s), r = pokerParts(p, A, 4); good(r.parts); expect(r.miss).toEqual([[], ['mel'], [], ['mel'], []]);
    const d = r.parts.filter((x) => x.role === 'drums'); expect(d[0].notes).toEqual(d[2].notes); expect(d[1].notes.map((n) => n.p)).not.toEqual(d[0].notes.map((n) => n.p));
    for (const x of r.parts) { const P = new Set(A.find((a) => a.tr === x.tr)!.clips.flatMap((c) => c.notes.map((n) => n.p))); for (const n of x.notes) expect(P.has(n.p)).toBe(true); }
    s.sections = [{ id: 'x', name: '前', at: 0, len: 200 }]; apply(s, 16, r.parts, {}, r.secs); expect(s.sections.map((x) => [x.name, x.at, x.len])).toEqual([['前', 0, 16], ['イントロ', 16, 16], ['A メロ', 32, 32], ['B メロ', 64, 16], ['サビ', 80, 32], ['アウトロ', 112, 16], ['前', 128, 72]]);
    expect(s.tracks.map((t) => t.clips.length)).toEqual([6, 5, 3, 0]); expect(new Set(s.sections.map((x) => x.id)).size).toBe(7); expect(parseSong(writeSong(s))).toEqual(s);
  });
});

describe('曲に入れる', () => {
  it('トラックの役割と、足りないトラックの追加', () => { const s = newSong(); expect(s.tracks.map(roleOf)).toEqual(['drums', 'bass', 'chord', 'mel']); s.tracks = []; const r = apply(s, 4, [...chordParts(cs(), C, 4), ...slotParts(slot(), chordSteps(cs(), C, 4), C, 4)]); expect(s.tracks.map((t) => t.name)).toEqual(['コード', 'ベース', 'メロディー']); expect(r.clips.length).toBe(3); expect(s.tracks[0].clips[0].at).toBe(4); });
});

describe('聞き比べ', () => {
  it('1 kHz・0 dBFS の正弦波（左だけ）は −3.01 LUFS', () => { for (const sr of [44100, 48000]) { const x = Float32Array.from({ length: sr * 3 }, (_, i) => Math.sin((2 * Math.PI * 997 * i) / sr)); expect(lufs([x, new Float32Array(sr * 3)], sr)).toBeCloseTo(-3.01, 1); expect(lufs([x.map((v) => v / 10), new Float32Array(sr * 3)], sr)).toBeCloseTo(-23.01, 1); } expect(lufs([new Float32Array(48000)], 48000)).toBe(-Infinity); });
  it('かたよりの確率', () => { expect(chance(5, 5)).toBeCloseTo(0.0625, 5); expect(chance(5, 3)).toBeCloseTo(1, 5); expect(chance(9, 1)).toBeCloseTo(0.0390625, 5); });
});

describe('スケール', () => {
  it('前の曲は、メジャー・マイナーのまま。知らないスケールは残して、近いほうで表示する', () => {
    const s = newSong(); expect(JSON.stringify(s.key)).toBe('{"root":0,"minor":false}'); const p = (key: unknown) => parseSong(JSON.stringify({ ...s, key })).key;
    expect(p({ root: 9, minor: true })).toEqual({ root: 9, minor: true }); expect(p({ root: 1, minor: true, scale: 'future', x: 1 })).toEqual({ root: 1, minor: true, scale: 'future', x: 1 }); expect(scaleId(p({ root: 1, minor: true, scale: 'future' }))).toBe('min');
    expect(p({ root: 0, minor: false, scale: 'custom', notes: [7, 3, 'a', 99, 3] })).toEqual({ root: 0, minor: false, scale: 'custom', notes: [0, 3, 7] }); expect(p({ root: 0, minor: false, scale: 5, notes: 2 })).toEqual({ root: 0, minor: false });
  });
  it('選び直し・近い音・段', () => {
    const d = withScale(C, 'dor'); expect(d).toEqual({ root: 0, minor: true, scale: 'dor' }); expect(withScale(d, 'maj')).toEqual(C); expect(scaleId(withScale(C, 'custom', [4, 7]))).toBe('custom'); expect(keyIv(withScale(C, 'custom', [7, 4]))).toEqual([0, 4, 7]);
    for (const [, L] of SCALES) for (const x of L) expect(x.iv, x.n).toEqual([...new Set(x.iv)].sort((a, b) => a - b)); expect([61, 63, 66].map((p) => toKey(p, C))).toEqual([60, 62, 65]); expect(toKey(1, withScale(C, 'pmaj'))).toBe(0); expect(stepKey(60, 2, C)).toBe(64); expect(stepKey(60, -1, C)).toBe(59); expect(stepKey(61, 1, C)).toBe(62);
  });
  it('コードは 7 音のスケールの音で作り、それ以外は近いメジャー・マイナーで作る', () => {
    const n = (id: string, f: number[]) => f.map((x) => chordName(chordOf(x, withScale(C, id)))); expect(n('mix', [1, 3, 4, 5])).toEqual(['C', 'A#', 'F', 'Gm']); expect(n('hmin', [1, 4, 5])).toEqual(['Cm', 'Fm', 'G']); expect(n('lyd', [1, 2, 4])).toEqual(['C', 'D', 'Bm']); expect(n('pmin', [1, 2, 5])).toEqual(['Cm', 'A#', 'Gm']); expect(n('miyako', [1, 6])).toEqual(['Cm', 'G#']);
    for (const [, L] of SCALES) for (const x of L) for (let f = 1; f < 7; f++) for (const r of [0, 1, 2]) { const k = withScale(C, x.id), c = chordOf(f, k, r); expect(chordName(c).length > 2 || !['', '#'].includes(chordName(c).slice(1)) || c.iv.join() === '0,4,7', x.n + f + r + c.iv).toBe(true); if (x.iv.length === 7) for (const i of c.iv) expect(inKey(c.root + i, k)).toBe(true); }
  });
});

describe('構成を並べ直す', () => {
  it('鳴らさない区間に、並べる前のクリップが残らない', () => {
    const s = newSong(); s.tracks.forEach((t) => { t.clips = [{ id: 'x' + t.id, at: 0, len: 16, off: 0, notes: [{ p: 60, t: 0, d: 1, v: 90 }] }, { id: 'y' + t.id, at: 400, len: 4, off: 0, notes: [{ p: 60, t: 0, d: 1, v: 90 }] }]; });
    const [a, b] = s.tracks, secs = [{ name: 'イントロ', at: 0, len: 8 }];
    apply(s, 0, [{ role: 'drums', tr: a.id, at: 0, len: 8, notes: [{ p: 36, t: 0, d: 1, v: 90 }] }], {}, secs, [a.id, b.id]);
    expect(b.clips.every((c) => c.at >= 8)).toBe(true); expect(b.clips.some((c) => c.at === 400)).toBe(true);
    expect(a.clips.filter((c) => c.at < 8)).toHaveLength(1); expect(s.tracks[2].clips).toHaveLength(2);
  });
});
