import { describe, expect, it } from 'vitest';
import { newSong, type Clip, type Track } from './model';
import { addPlayed, readMidi } from './record';
import { renderNote, type Inst } from './inst';
import { kitInst, synInst } from './presets';
import { putSample } from './samples';
const tr = (...C: [string, number, number][]): Track => { const t = newSong().tracks[0]; t.clips = C.map(([id, at, len]) => ({ id, at, len, off: 0, notes: [] })) as Clip[]; return t; };
const q = (t: number, d = 0.5) => ({ p: 60, v: 90, t, d });
describe('録音', () => {
  it('空のトラックには、小節にそろえたクリップを作り、弾いた分だけ伸ばす', () => { const t = tr(), m = new Set<string>(); addPlayed(t, q(5.3), 4, m); addPlayed(t, q(13), 4, m); expect(t.clips.length).toBe(1); expect(t.clips[0]).toMatchObject({ at: 4, len: 12 }); expect(t.clips[0].notes.map((n) => n.t)).toEqual([1.3, 9]); });
  it('今あるクリップには重ねる', () => { const t = tr(['a', 4, 4]); t.clips[0].off = 2; addPlayed(t, q(5), 4, new Set()); expect(t.clips.length).toBe(1); expect(t.clips[0].notes[0].t).toBe(3); });
  it('ほかのクリップに重ならない', () => { const t = tr(['a', 0, 6], ['b', 8, 4]), m = new Set<string>(); addPlayed(t, q(7, 5), 4, m); expect(t.clips.map((c) => [c.at, c.len])).toEqual([[0, 6], [6, 2], [8, 4]]); });
  it('クリップの終わりを越えて伸ばした音は、空いている所まで伸ばす', () => { const t = tr(['a', 0, 4]); addPlayed(t, q(3, 3), 4, new Set()); expect(t.clips[0].len).toBe(8); });
  it('小節の線ちょうどの音は、その小節に入る', () => { const t = tr(); addPlayed(t, q(8, 0.01), 4, new Set()); expect(t.clips[0]).toMatchObject({ at: 8, len: 4 }); });
  it('MIDI の信号を読む', () => { expect(readMidi([0x93, 60, 100])).toEqual({ k: 'on', p: 60, v: 100 }); expect(readMidi([0x90, 60, 0])).toMatchObject({ k: 'off', p: 60 }); expect(readMidi([0x85, 60, 9])).toMatchObject({ k: 'off' }); expect(readMidi([0xb0, 64, 127])).toEqual({ k: 'pedal', on: true }); expect(readMidi([0xb0, 123, 0])).toEqual({ k: 'quiet' }); for (const x of [[0xf8], [0xfe], [0xe0, 0, 64], [0xb0, 1, 9]]) expect(readMidi(x)).toBeNull(); });
  it('頭だけ作った音は、長く作った音の頭と同じ', () => { putSample('rec', 'x', 48000, [Float32Array.from({ length: 48000 }, (_, i) => Math.sin(i / 15) * 0.5)]); for (const i of [{ k: 'piano' }, { k: 'strings' }, synInst('air'), synInst('acid'), { k: 'sampler', smp: 'rec', p: { lm: 1, s: 100 } }, kitInst()] as Inst[]) { const e = { p: 48, v: 90, d: 20 }, a = renderNote(i, { ...e, lim: 0.2 }, 48000), b = renderNote(i, { ...e, lim: 1 }, 48000); if (i.k !== 'kit') expect(a[0].length).toBeLessThanOrEqual(9600); let d = 0; for (let k = 0; k < a[0].length; k++) d = Math.max(d, Math.abs(a[0][k] - b[0][k]), Math.abs(a[1][k] - b[1][k])); expect(d, i.k).toBe(0); } });
});
