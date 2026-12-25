// 音の大きさ（LUFS。ITU-R BS.1770-4）。聞き比べの音量をそろえるのに使う
type A = Float32Array;
/** K 特性のフィルター 2 段（サンプリング周波数に合わせて計算） */
function kw(sr: number): number[][] {
  const f = (f0: number, Q: number, db: number | null): number[] => {
    const K = Math.tan((Math.PI * f0) / sr), n = 1 + K / Q + K * K;
    if (db == null) return [1, -2, 1, (2 * (K * K - 1)) / n, (1 - K / Q + K * K) / n];
    const h = Math.pow(10, db / 20), b = Math.pow(h, 0.4996667741545416); return [(h + (b * K) / Q + K * K) / n, (2 * (K * K - h)) / n, (h - (b * K) / Q + K * K) / n, (2 * (K * K - 1)) / n, (1 - K / Q + K * K) / n];
  };
  return [f(1681.974450955533, 0.7071752369554196, 3.999843853973347), f(38.13547087602444, 0.5003270373238773, null)];
}
/** 全体の大きさ（LUFS）。音がなければ -Infinity */
export function lufs(ch: A[], sr: number): number {
  const F = kw(sr), H = Math.round(sr * 0.1), n = ch[0].length, S = new Float64Array(Math.max(1, Math.ceil(n / H)));
  for (const x of ch) { const z = [0, 0, 0, 0]; for (let i = 0; i < n; i++) { let v = x[i]; for (let k = 0; k < 2; k++) { const c = F[k], y = c[0] * v + z[k * 2]; z[k * 2] = c[1] * v - c[3] * y + z[k * 2 + 1]; z[k * 2 + 1] = c[2] * v - c[4] * y; v = y; } S[Math.floor(i / H)] += v * v; } }
  const B: number[] = []; for (let i = 0; i + 4 <= Math.max(4, S.length); i++) B.push(((S[i] || 0) + (S[i + 1] || 0) + (S[i + 2] || 0) + (S[i + 3] || 0)) / Math.min(4 * H, n));
  const L = (p: number): number => -0.691 + 10 * Math.log10(p + 1e-30), avg = (x: number[]): number => x.reduce((a, b) => a + b, 0) / x.length, a = B.filter((p) => L(p) > -70); if (!a.length) return -Infinity;
  const g = L(avg(a)) - 10, b = a.filter((p) => L(p) > g); return L(avg(b));
}
/** a 回中 k 回以上（多い方）がかたよる確率。小さいほど、偶然ではない */
export function chance(n: number, k: number): number { const m = Math.max(k, n - k); let s = 0, c = 1; for (let i = 0; i <= n; i++) { if (i >= m) s += c; c = (c * (n - i)) / (i + 1); } return Math.min(1, (2 * s) / 2 ** n); }
