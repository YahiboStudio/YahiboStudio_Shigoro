import { describe, expect, it } from 'vitest';
import { TPLS, fromTpl } from './templates';
import { newSong, newTrack, parseSong, writeSong, type Clip, type Song } from './model';
import { carve, quantize, roomAt, songEnd, splitClip, trimLeft } from './edit';
import { events, mixdown, mixLen, NoteCache, peakOf, trackGain } from './mixdown';
import { barLen, beatIn, posText } from './time';
import { inKey } from './scale';
import { writeWav } from './wav';

const clip = (id: string, at: number, len: number, notes: Clip['notes'] = []): Clip => ({ id, at, len, off: 0, notes });
const song = (clips: Clip[], k = 'organ'): Song => { const s = newSong(); s.tracks = [{ ...newTrack(k, 'a', 0), clips }]; return s; };
/** クリップの中身を、曲の拍で見たもの（聞こえる範囲だけ） */
const heard = (s: Song) => events(s).map((e) => [e.p, +(e.t * s.bpm / 60).toFixed(3), +(e.d * s.bpm / 60).toFixed(3)]);

describe('曲のデータ', () => {
  it('書いて読むと同じ', () => { const s = newSong(); s.tracks[0].clips.push(clip('c', 4, 4, [{ p: 36, t: 0, d: 1, v: 100 }])); expect(parseSong(writeSong(s))).toEqual(s); });
  it('足りない項目に初期値を入れ、知らない項目を残す', () => {
    const s = parseSong('{"app":"shigoro","tracks":[{"zz":1,"inst":{"k":"なし"},"clips":[{"at":2,"notes":[{"p":60,"t":0,"q":5},{"x":1}]}]}],"yy":{"a":1}}');
    expect(s).toMatchObject({ bpm: 120, sig: [4, 4], yy: { a: 1 }, tracks: [{ zz: 1, inst: { k: 'piano' }, vol: 0, clips: [{ at: 2, len: 4, off: 0, notes: [{ p: 60, t: 0, d: 0.25, v: 100, q: 5 }] }] }] });
  });
  it('id の重なりを直す', () => { const s = parseSong('{"app":"shigoro","tracks":[{"id":"a"},{"id":"a"}]}'); expect(s.tracks[0].id).not.toBe(s.tracks[1].id); });
  it('読めないものは断る', () => {
    expect(() => parseSong('{')).toThrow('読み込めません'); expect(() => parseSong('null')).toThrow('Shigoro の曲ではありません');
    expect(() => parseSong('{"app":"shigoro","v":99,"tracks":[]}')).toThrow('新しいバージョン');
  });
});

describe('クリップの編集', () => {
  const N = [0, 1, 2, 3].map((t) => ({ p: 60 + t, t, d: 1, v: 100 }));
  it('分けても聞こえる音は同じ', () => {
    const s = song([clip('a', 4, 4, N)]), h = heard(s); splitClip(s.tracks[0], s.tracks[0].clips[0], 6);
    expect(s.tracks[0].clips.length).toBe(2); expect(heard(s)).toEqual(h); expect(splitClip(s.tracks[0], s.tracks[0].clips[0], 4)).toBe(null);
  });
  it('左の端を縮める・前に伸ばす', () => {
    const c = clip('a', 4, 4, N.map((n) => ({ ...n }))), s = song([c]);
    trimLeft(c, 6); expect(heard(s)).toEqual([[62, 6, 1], [63, 7, 1]]);
    trimLeft(c, 2); expect(c).toMatchObject({ at: 2, len: 6, off: 0 }); expect(heard(s).map((x) => x[1])).toEqual([4, 5, 6, 7]);
  });
  it('重なったところは、置いたものを優先', () => {
    const k = clip('k', 2, 2), s = song([clip('a', 0, 8, [0, 1, 2, 3, 4, 5, 6, 7].map((t) => ({ p: 60, t, d: 1, v: 100 }))), k, clip('b', 2.5, 1)]);
    carve(s.tracks[0], [k]); expect(s.tracks[0].clips.map((c) => [c.at, c.len, c.off])).toEqual([[0, 2, 0], [2, 2, 0], [4, 4, 4]]);
    expect(heard(s).map((x) => x[1])).toEqual([0, 1, 4, 5, 6, 7]); expect(songEnd(s)).toBe(8);
  });
  it('新しいクリップは次のクリップまで', () => { const s = song([clip('a', 8, 4)]); expect(roomAt(s.tracks[0], 4, 16)).toBe(4); expect(roomAt(s.tracks[0], 12, 16)).toBe(16); });
  it('クオンタイズ', () => { const L = [{ p: 60, t: 0.27, d: 1, v: 1 }]; quantize(L, 0.25); expect(L[0].t).toBe(0.25); });
});

describe('時間', () => {
  it('小節・拍', () => {
    expect(barLen([6, 8])).toBe(3); expect(posText(0, [4, 4])).toBe('1.1.1'); expect(posText(33.75, [4, 4])).toBe('9.2.4'); expect(posText(3.5, [6, 8])).toBe('2.2.1');
    expect(beatIn(5, [4, 4])).toBe(1); expect(inKey(61, { root: 0, minor: false })).toBe(false); expect(inKey(63, { root: 0, minor: true })).toBe(true);
  });
});

describe('音', () => {
  it('範囲の外を切り、途中から続く音も鳴らす。打楽器は途中から鳴らさない', () => {
    const s = song([clip('a', 0, 8, [{ p: 60, t: 0, d: 8, v: 100 }])]); expect(events(s, 2, 4)[0]).toMatchObject({ t: 1, d: 1 });
    s.tracks[0].inst = { k: 'drums' }; expect(events(s, 2, 4)).toEqual([]);
  });
  it('同じ音が重なっても、印は別', () => { const n = { p: 60, t: 0, d: 1, v: 90 }, e = events(song([clip('a', 0, 4, [n, { ...n }])])); expect(new Set(e.map((x) => x.key)).size).toBe(2); });
  it('ミュート・ソロ・左右', () => {
    const s = newSong(); s.tracks[1].solo = true; expect(trackGain(s, s.tracks[0])).toEqual([0, 0]); s.tracks[1].vol = 0; expect(trackGain(s, s.tracks[1])).toEqual([1, 1]);
    s.tracks[1].pan = 1; expect(trackGain(s, s.tracks[1])).toEqual([0, 1]); s.tracks[1].mute = true; expect(trackGain(s, s.tracks[1])).toEqual([0, 0]);
  });
  it('書き出しの長さと位置', async () => {
    const s = song([clip('a', 4, 4, [{ p: 60, t: 0, d: 1, v: 100 }])]), x = await mixdown(s, 48000, 0, 8, false) as Float32Array[];
    expect(x[0].length).toBe(4 * 48000); expect(peakOf([x[0].subarray(0, 96000)])).toBe(0); expect(peakOf([x[0].subarray(96000, 100000)])).toBeGreaterThan(0.05);
    expect(mixLen(s, 0, 5, true)).toBeCloseTo(2.56, 3); s.tracks[0].mute = true; expect(mixLen(s, 0, 5, true)).toBe(2.5);
    expect(await mixdown(song([clip('a', 0, 400, Array.from({ length: 400 }, (_, t) => ({ p: 20 + (t % 90), t, d: 8, v: 100 })))]), 48000, 0, 400, true, async () => false)).toBe(null);
  });
  it('音の使い回しは同じ波形', () => { const c = new NoteCache(48000), e = { inst: { k: 'piano' }, p: 60, v: 100, d: 0.5 }; expect(c.get(e)).toBe(c.get({ ...e })); });
  it('WAV の頭と値', () => {
    const L = new Float32Array([0, 1, -1, 2]), w = writeWav(L, L, 44100, 24), d = new DataView(w.buffer);
    expect(w.length).toBe(44 + 24); expect([d.getUint16(20, true), d.getUint16(22, true), d.getUint32(24, true), d.getUint32(28, true), d.getUint16(34, true), d.getUint32(40, true)]).toEqual([1, 2, 44100, 264600, 24, 24]);
    const at = (i: number) => (w[44 + i * 6] | (w[45 + i * 6] << 8) | (w[46 + i * 6] << 24 >> 8));
    expect([at(0), at(1), at(2), at(3)]).toEqual([0, 8388607, -8388607, 8388607]);
    expect(new DataView(writeWav(L, L, 48000, 32).buffer).getFloat32(44 + 24, true)).toBe(2); expect(new DataView(writeWav(L, L, 48000, 16).buffer).getInt16(44, true)).toBe(0);
  });
});

describe('新しい曲のテンプレート', () => {
  it('どのテンプレートも、保存して読み直せる', () => {
    for (const t of TPLS) {
      const s = fromTpl(t.id, { name: '試し', bpm: 90, sig: [3, 4], root: 2, scale: 'min' }, (k) => ({ k }));
      const r = parseSong(writeSong(s));
      expect([r.name, r.bpm, r.sig, r.key.root, r.key.minor, r.tracks.length]).toEqual(['試し', 90, [3, 4], 2, true, t.tr.length]);
    }
  });
});
