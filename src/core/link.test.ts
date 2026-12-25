import { describe, expect, it } from 'vitest';
import { songInWav, writeWav } from './wav';
import { newSong, parseSong, writeSong } from './model';
import { edges, fitTempo, parsePic, seenAt, srcAt, type Cut } from './pic';

const blob = (u: Uint8Array): Blob => new Blob([u as Uint8Array<ArrayBuffer>]);
describe('WAV に入れた曲', () => {
  it('そのまま取り出せる。音の部分は変わらない', async () => {
    const s = { ...newSong(), name: '夜の街🎲', link: 'abc' }, x = Float32Array.from([0, 0.5, -0.5]);
    for (const bits of [16, 24, 32] as const) for (const t of [writeSong(s), writeSong(s) + ' ']) {
      const a = writeWav(x, x, 48000, bits), b = writeWav(x, x, 48000, bits, 1, t);
      expect(b.length % 2).toBe(0); expect(new DataView(b.buffer).getUint32(4, true)).toBe(b.length - 8);
      expect([...b.slice(8, a.length)]).toEqual([...a.slice(8)]);
      expect(parseSong((await songInWav(blob(b))) as string)).toEqual(s);
      expect(await songInWav(blob(a))).toBeNull();
    }
  });
  it('WAV でないもの・途中で切れたものは null', async () => {
    const x = new Float32Array(4), b = writeWav(x, x, 48000, 16, 1, writeSong(newSong()));
    expect(await songInWav(blob(new Uint8Array(5)))).toBeNull(); expect(await songInWav(blob(new Uint8Array(500)))).toBeNull(); expect(await songInWav(blob(b.slice(0, 200)))).toBeNull();
  });
  it('印がおかしければ消す', () => { expect('link' in parseSong(JSON.stringify({ ...newSong(), link: 3 }))).toBe(false); });
});
const L: Cut[] = [
  { m: 'b', k: 'i', s: 4, e: 6, t: [[4, 0]], g: 0 },
  { m: 'a', k: 'v', s: 0, e: 5, t: [[0, 10], [5, 20]], g: 0 },
  { m: 'c', k: 'v', s: 8, e: 9, t: [[8, 0]], g: 0 }, { m: 'a', k: 'a', s: 1, e: 3, t: [[1, 0]], g: 1 },
];
describe('映像', () => {
  it('手前のカットが見え、速さに合わせて素材の秒が進む', () => {
    expect(seenAt(L, 3)?.m).toBe('a'); expect(seenAt(L, 4.5)?.m).toBe('b'); expect(seenAt(L, 7)).toBeNull();
    expect(srcAt(L[1], 2)).toBe(14); expect(srcAt(L[2], 8.5)).toBe(0.5); expect(edges(L)).toEqual([0, 4, 6, 8, 9]);
  });
  it('壊れたデータを受け取らない', () => {
    expect(parsePic(null)).toBeNull(); expect(parsePic({ cuts: [] })).toBeNull(); expect(parsePic({ cuts: [{ m: 1 }], d: 0 })).toBeNull();
    const p = parsePic({ cuts: L, marks: [{ t: 5, name: 'b' }, { t: 1 }, null] }); expect(p?.d).toBe(9); expect(p?.marks.map((m) => m.t)).toEqual([1, 5]);
  });
  it('長さにちょうど合うテンポ', () => {
    const r = fitTempo(30, 120, 4); expect(r[0]).toEqual({ bars: 15, bpm: 120 }); for (const x of r) expect(Math.abs((x.bars * 4 * 60) / x.bpm - 30)).toBeLessThan(0.01);
    expect(fitTempo(0, 120, 4)).toEqual([]);
  });
});
