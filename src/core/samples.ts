// サンプラーで使う音の置き場所。曲のデータ（元に戻すの記録）には id だけを入れ、ファイルに保存するときに音も入れる。
// 音は 16 bit。一度入れた音は変えない（id が同じなら同じ音）
export interface Sample { id: string; name: string; sr: number; ch: Float32Array[]; b64?: string; mips?: Float32Array[][] }
export interface SampleData { name: string; sr: number; ch: number; d: string }
const ALL = new Map<string, Sample>();
/** 1 つの音の長さの上限（秒） */
export const MAX_SEC = 60;
export const sampleOf = (id?: string): Sample | null => (id && ALL.get(id)) || null;
export const secOf = (s: Sample): number => s.ch[0].length / s.sr;
/** 音を入れる。左右が同じなら 1 つにまとめ、保存したときと同じ 16 bit にそろえる */
export function putSample(id: string, name: string, sr: number, ch: Float32Array[]): Sample {
  const n = Math.min(ch[0].length, Math.round(MAX_SEC * sr)); let C = ch.slice(0, 2).map((c) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = Math.max(-32767, Math.min(32767, Math.round(c[i] * 32767))) / 32767 + 0; return o; });
  if (C.length > 1 && C[0].every((v, i) => v === C[1][i])) C = [C[0]];
  const s: Sample = { id, name, sr, ch: C }; ALL.set(id, s); return s;
}
export function packSample(s: Sample): SampleData {
  if (!s.b64) {
    const n = s.ch[0].length, k = s.ch.length, u = new Uint8Array(n * k * 2), d = new DataView(u.buffer); for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) d.setInt16((i * k + c) * 2, Math.round(s.ch[c][i] * 32767), true);
    const L: string[] = []; for (let i = 0; i < u.length; i += 0x6000) L.push(btoa(String.fromCharCode(...u.subarray(i, i + 0x6000)))); s.b64 = L.join('');
  }
  return { name: s.name, sr: s.sr, ch: s.ch.length, d: s.b64 };
}
/** ファイルの中の音を読む。壊れていれば何もしない */
export function unpackSample(id: string, o: Record<string, unknown>): void {
  if (ALL.has(id) || typeof o.d !== 'string' || typeof o.sr !== 'number' || !(o.sr >= 3000 && o.sr <= 384000)) return; const k = o.ch === 2 ? 2 : 1;
  try { const b = atob(o.d), n = Math.floor(b.length / 2 / k); if (!n) return; const C = Array.from({ length: k }, () => new Float32Array(n)); for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) { const j = (i * k + c) * 2; C[c][i] = (((b.charCodeAt(j) | (b.charCodeAt(j + 1) << 8)) << 16) >> 16) / 32767; } ALL.set(id, { id, name: typeof o.name === 'string' ? o.name : 'サンプル', sr: o.sr, ch: C, b64: o.d }); } catch { /* 読めない音は、ないものとして扱う */ }
}
/** 高く鳴らすときの折り返し雑音を防ぐ、半分ずつ間引いた音 */
export function mip(s: Sample, k: number): Float32Array[] {
  if (k < 1) return s.ch; const M = (s.mips ||= [s.ch]), T = [0.5, 0.3115, 0, -0.0903, 0, 0.0403, 0, -0.0168, 0, 0.0052];
  while (M.length <= k) M.push(M[M.length - 1].map((x) => { const n = Math.max(1, x.length >> 1), o = new Float32Array(n); for (let i = 0; i < n; i++) { let v = x[i * 2] * T[0]; for (let j = 1; j < 10; j++) if (T[j]) v += T[j] * ((x[i * 2 - j] || 0) + (x[i * 2 + j] || 0)); o[i] = v; } return o; }));
  return M[k];
}
/** 音の高さ（MIDI の番号。小数つき）。はっきりしなければ null */
export function pitchOf(s: Sample): number | null {
  // 大きく鳴っている所の少し後ろを使い、自分とのずれを比べる（YIN）
  const x = s.ch[0], sr = s.sr, W = Math.round(sr * 0.05), hi = Math.floor(sr / 40), lo = Math.max(2, Math.floor(sr / 2000)); if (x.length < W + hi + 2) return null;
  let at = 0, m = 0; const H = Math.round(sr * 0.02); for (let i = 0; i + H < x.length; i += H) { let e = 0; for (let j = 0; j < H; j += 4) e += x[i + j] * x[i + j]; if (e > m) { m = e; at = i; } } if (m < 1e-4) return null;
  const R: number[] = [];
  for (const o of [0.03, 0.08, 0.15]) {
    const a = Math.max(0, Math.min(x.length - W - hi - 1, at + Math.round(o * sr))), D = new Float64Array(hi + 1); let sum = 0, best = -1; D[0] = 1;
    for (let t = 1; t <= hi; t++) { let d = 0; for (let i = 0; i < W; i += 2) { const q = x[a + i] - x[a + i + t]; d += q * q; } sum += d; D[t] = sum ? (d * t) / sum : 1; }
    for (let t = lo; t < hi; t++) if (D[t] < 0.15) { while (t + 1 < hi && D[t + 1] < D[t]) t++; best = t; break; }
    if (best < 1) continue; const u = D[best - 1], v = D[best], w = D[best + 1], q = u + w - 2 * v; R.push(69 + 12 * Math.log2(sr / (best + (q ? (u - w) / (2 * q) : 0)) / 440));
  }
  if (R.length < 2) return null; R.sort((a, b) => a - b); const c = R[R.length >> 1]; return R.filter((r) => Math.abs(r - c) < 0.5).length >= 2 ? c : null;
}
/** 音が始まる位置（0〜1） */
export function onsetOf(s: Sample): number { const x = s.ch[0]; let p = 0; for (let i = 0; i < x.length; i++) p = Math.max(p, Math.abs(x[i])); const th = p * 0.02; let i = 0; while (i < x.length && Math.abs(x[i]) < th) i++; return i >= x.length ? 0 : Math.max(0, i - Math.round(s.sr * 0.001)) / x.length; }
