// WAV（ステレオ）。16・24 bit は整数（16 bit はディザーつき）、32 bit は浮動小数点
export type Bits = 16 | 24 | 32;
export function wavSize(n: number, bits: Bits): number { return 44 + n * 2 * (bits / 8); }

export function writeWav(L: Float32Array, R: Float32Array, sr: number, bits: Bits, gain = 1): Uint8Array {
  const n = L.length, by = bits / 8, size = n * 2 * by, u = new Uint8Array(44 + size), d = new DataView(u.buffer);
  if (size + 36 > 0xffffffff) throw new Error('WAV は 4 GB までです');
  const tag = (o: number, s: string) => { for (let i = 0; i < 4; i++) u[o + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); d.setUint32(4, 36 + size, true); tag(8, 'WAVE'); tag(12, 'fmt '); d.setUint32(16, 16, true);
  d.setUint16(20, bits === 32 ? 3 : 1, true); d.setUint16(22, 2, true); d.setUint32(24, sr, true); d.setUint32(28, sr * 2 * by, true); d.setUint16(32, 2 * by, true); d.setUint16(34, bits, true);
  tag(36, 'data'); d.setUint32(40, size, true);
  let o = 44, seed = 22222;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return (seed >>> 0) / 4294967296; };
  for (let i = 0; i < n; i++) for (const c of [L, R]) {
    const x = c[i] * gain;
    if (bits === 32) d.setFloat32(o, x, true);
    // 無音はそのまま 0 にする（ディザーの雑音を足さない）
    else if (bits === 16) d.setInt16(o, x === 0 ? 0 : Math.max(-32768, Math.min(32767, Math.round(x * 32767 + rnd() - rnd()))), true);
    else { const v = Math.max(-8388608, Math.min(8388607, Math.round(x * 8388607))); u[o] = v & 255; u[o + 1] = (v >> 8) & 255; u[o + 2] = (v >> 16) & 255; }
    o += by;
  }
  return u;
}
