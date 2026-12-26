import { describe, expect, it } from 'vitest';
import { newSong, parseSong, uid, writeSong, type Song } from './model';
import { PADK, cleanInst, isDrum, noteTail, renderNote, type Inst } from './inst';
import { DSMP, DSYN, SMP, SYN } from './instdefs2';
import { KITS, SYNS, kitInst, synInst } from './presets';
import { onsetOf, packSample, pitchOf, putSample, sampleOf, unpackSample } from './samples';
import { events, mixdown, NoteCache } from './mixdown';
import { INSTS } from './synth';

const SR = 48000, pk = (x: Float32Array): number => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), tone = (hz: number, sec: number, sr = SR, pre = 0): Float32Array => Float32Array.from({ length: Math.round((sec + pre) * sr) }, (_, i) => (i < pre * sr ? 0 : 0.5 * Math.sin((2 * Math.PI * hz * (i - pre * sr)) / sr)));
const pitch = (x: Float32Array): number | null => pitchOf({ id: '', name: '', sr: SR, ch: [x] });
const sane = (o: Float32Array[], n: string): void => { for (const c of o) { let bad = 0; for (const v of c) if (!Number.isFinite(v)) bad++; expect(bad, n).toBe(0); expect(pk(c), n).toBeLessThan(8); expect(Math.abs(c[c.length - 1]), n).toBeLessThan(0.02); } };
const smp = (id: string, p: Record<string, number> = {}): Inst => ({ k: 'sampler', smp: id, p });
const song = (inst: Inst, notes: [number, number, number][]): Song => { const s = newSong(); s.tracks[0].inst = inst; s.tracks[0].clips = [{ id: 'c', at: 0, len: 16, off: 0, notes: notes.map(([p, t, d]) => ({ p, t, d, v: 100 })) }]; return s; };

describe('シンセ', () => {
  it('どのプリセットも、どの高さでも壊れず、鳴り終わる', () => { for (const [id] of SYNS) for (const p of [28, 60, 96]) sane(renderNote(synInst(id) as Inst, { p, v: 110, d: 0.4 }, SR), id + p); });
  it('項目を端の値にしても壊れない', () => { for (const [q, d] of Object.entries(DSYN)) for (const v of [d.a, d.b]) sane(renderNote({ k: 'synth', p: { fc: 900, fe: 2, l2: 50, sb: 40, nl: 20, [q]: v } }, { p: 57, v: 100, d: 0.15 }, SR), q + v); });
  it('高さが合っている', () => { for (const w1 of [0, 1, 2, 3]) for (const p of [45, 69]) { const x = pitch(renderNote({ k: 'synth', p: { w1, a: 1, s: 100 } }, { p, v: 100, d: 0.6 }, SR)[0]); expect(Math.abs((x as number) - p), `${w1} ${p}`).toBeLessThan(0.05); } });
  it('高い音でも折り返しの雑音が小さい', () => {
    const [x] = renderNote({ k: 'synth', p: { w1: 2, a: 1, s: 100, r: 5 } }, { p: 96, v: 100, d: 0.5 }, SR), f = 440 * 2 ** (27 / 12), at = (hz: number): number => { let a = 0, b = 0; const n = 16384; for (let i = 0; i < n; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n), q = (2 * Math.PI * hz * i) / SR; a += x[2000 + i] * w * Math.cos(q); b += x[2000 + i] * w * Math.sin(q); } return Math.hypot(a, b); };
    for (const hz of [f * 0.5, f * 1.5, f * 2.37, f * 3.6]) expect(20 * Math.log10(at(hz) / at(f))).toBeLessThan(-55);
  });
  it('1 音だけ鳴る設定では、次の音で前の音が止まり、高さがなめらかに移る', () => {
    const s = song({ k: 'synth', p: { mo: 1, gl: 100, r: 2000 } }, [[48, 0, 1], [60, 1, 1], [64, 1, 1]]), E = events(s); expect(E.length).toBe(2); expect(E[0].cut).toBeCloseTo(0.5); expect(E[1]).toMatchObject({ p: 64, from: 48 });
    expect(E[0].end).toBeLessThan(0.51); expect(renderNote(E[0].inst, E[0], SR)[0].length / SR).toBeLessThan(0.51);
  });
  it('離れた音には、なめらかに移らない', () => { expect(events(song({ k: 'synth', p: { mo: 1, gl: 100 } }, [[48, 0, 1], [60, 3, 1]]))[1].from).toBeUndefined(); });
  it('テンポに合わせた揺れは、テンポで速さが変わる', () => { const s = song({ k: 'synth', p: { sy: 4, lf: 2, fc: 800 } }, [[60, 0, 1]]); expect(events(s)[0].inst.p?.hz).toBe(2); s.bpm = 90; expect(events(s)[0].inst.p?.hz).toBe(1.5); });
});
describe('ドラムマシン', () => {
  it('どのキットにも、すべての行の音がある', () => { for (const [id, , P] of KITS) for (const p of PADK) { expect(P[p], id + p).toBeTruthy(); const o = renderNote({ k: 'kit', pads: P }, { p, v: 110, d: 0.1 }, SR); sane(o, id + p); expect(pk(o[0]), id + p).toBeGreaterThan(0.03); } });
  it('閉じたハイハットで、開いたハイハットが止まる', () => { const E = events(song(kitInst(), [[46, 0, 0.25], [36, 0.25, 0.25], [42, 0.5, 0.25]])), o = E.find((e) => e.p === 46); expect(o?.cut).toBeCloseTo(0.25); expect(E.find((e) => e.p === 36)?.cut).toBeUndefined(); });
  it('1 つの音を変えても、ほかの音は作り直さない', () => { const s = song(kitInst(), [[36, 0, 0.25], [38, 1, 0.25]]), a = events(s); (s.tracks[0].inst.pads as NonNullable<Inst['pads']>)['38'].p.vo = -3; const b = events(s); expect(b[0].key).toBe(a[0].key); expect(b[1].key).not.toBe(a[1].key); });
});
describe('サンプラー', () => {
  putSample('a', 'ラ', SR, [tone(440, 1)]);
  it('音の高さと始まりを調べられる', () => { for (const hz of [55, 220, 440, 1000]) expect(Math.abs((pitch(tone(hz, 0.6)) as number) - (69 + 12 * Math.log2(hz / 440)))).toBeLessThan(0.05); expect(pitch(Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i * i * 12.9898) * 0.5))).toBeNull(); const q = putSample('pre', 'x', SR, [tone(300, 0.5, SR, 0.5)]); expect(onsetOf(q)).toBeCloseTo(0.5, 2); });
  it('鍵盤の高さで鳴る', () => { for (const p of [57, 69, 76, 93]) expect(Math.abs((pitch(renderNote(smp('a', { rt: 69, s: 100 }), { p, v: 100, d: 0.2 }, SR)[0]) as number) - p), String(p)).toBeLessThan(0.05); });
  it('サンプリング周波数が違っても、同じ高さになる', () => { putSample('b', 'x', 22050, [tone(440, 1, 22050)]); expect(Math.abs((pitch(renderNote(smp('b', { rt: 69, s: 100 }), { p: 69, v: 100, d: 0.4 }, SR)[0]) as number) - 69)).toBeLessThan(0.05); });
  it('ループなしは音の終わりで止まり、ループありは押している間鳴る', () => {
    expect(noteTail(smp('a', { rt: 69 }), 69, 5)).toBeCloseTo(1.005); expect(noteTail(smp('a', { rt: 69, hd: 1 }), 69, 0.1)).toBeGreaterThan(1);
    const i = smp('a', { rt: 69, lm: 1, ls: 20, xf: 20, s: 100, r: 50 }), [x] = renderNote(i, { p: 69, v: 100, d: 3 }, SR); expect(x.length / SR).toBeCloseTo(3.05); let d = 0; for (let k = 1; k < x.length; k++) d = Math.max(d, Math.abs(x[k] - x[k - 1])); expect(d).toBeLessThan(0.08); expect(pk(x.subarray(2.5 * SR, 2.9 * SR))).toBeGreaterThan(0.1);
  });
  it('項目を端の値にしても壊れない', () => { for (const [q, d] of Object.entries(DSMP)) for (const v of [d.a, d.b]) for (const lm of [0, 1]) sane(renderNote(smp('a', { rt: 69, lm, ls: 30, [q]: v }), { p: 70, v: 100, d: 0.2 }, SR), q + v); });
  it('ドラムの 1 つにサンプルを使える', () => { const i = kitInst() as Inst; (i.pads as NonNullable<Inst['pads']>)['36'] = { smp: 'a', p: { tn: 12, dc: 300 } }; const [x] = renderNote(i, { p: 36, v: 127, d: 0.1 }, SR); expect(x.length / SR).toBeCloseTo(0.305, 2); sane([x], 'pad'); });
  it('音がないときは鳴らさない', () => { expect(pk(renderNote(smp('ない'), { p: 60, v: 100, d: 1 }, SR)[0])).toBe(0); expect(events(song(smp('ない'), [[60, 0, 1]]))[0].end).toBe(0); });
});
describe('保存', () => {
  it('使っているサンプルだけを入れ、読むと同じ音になる', () => {
    const id = uid(); putSample(id, '声', 44100, [tone(200, 0.1), tone(300, 0.1)]); putSample('unused', 'x', SR, [tone(200, 0.1)]); const s = song(smp(id, { rt: 55 }), [[60, 0, 1]]), t = writeSong(s), o = JSON.parse(t); expect(Object.keys(o.samples)).toEqual([id]); expect(o.v).toBe(2);
    const p = packSample(sampleOf(id)!); unpackSample('copy', { ...p }); expect(sampleOf('copy')?.ch).toEqual(sampleOf(id)?.ch); expect(sampleOf('copy')?.sr).toBe(44100);
    const q = parseSong(t); expect(q.tracks[0].inst).toEqual(s.tracks[0].inst); expect('samples' in q).toBe(false); expect(writeSong(q)).toBe(t);
  });
  it('内蔵音源だけの曲は、前のバージョンと同じ形で書く', () => { const o = JSON.parse(writeSong(newSong())); expect(o.v).toBe(1); expect('samples' in o).toBe(false); });
  it('壊れた音源のデータを直す', () => {
    expect(cleanInst({ k: 'synth', p: { fc: 1e9, w1: 'x', z: 5 } })).toEqual({ k: 'synth', p: { fc: 20000, z: 5 } }); expect(Object.keys(cleanInst({ k: 'kit' }).pads || {}).length).toBe(PADK.length); expect(isDrum({ k: 'kit' })).toBe(true); expect(cleanInst({ k: '?' }).k).toBe('piano');
    const s = newSong() as Song & { samples?: unknown }; s.samples = { bad: { d: '%%%', sr: 48000 }, n: 3 }; expect(() => parseSong(JSON.stringify(s))).not.toThrow(); expect(sampleOf('bad')).toBeNull();
  });
  it('項目の名前が重ならない', () => { for (const G of [SYN, SMP]) { const k = G.flatMap((g) => Object.keys(g[1])); expect(new Set(k).size).toBe(k.length); } });
  it('書き出しと再生で同じ音を使う', async () => { const s = song(synInst('sub') as Inst, [[36, 0, 1], [40, 1, 1]]); s.tracks[0].vol = 0; s.tracks.splice(1); const x = await mixdown(s, SR, 0, 4), C = new NoteCache(SR), E = events(s), a = C.get(E[0])[0]; let d = 0; for (let i = 0; i < 20000; i++) d = Math.max(d, Math.abs(a[i] - (x as Float32Array[])[0][i])); expect(d).toBeLessThan(1e-6); });
  it('内蔵音源は今までと同じ', () => { expect(Object.keys(INSTS)).toHaveLength(14); });
});
