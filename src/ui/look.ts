// テーマ：Matsuko Editor の標準テーマと同じ配色。明るさとアクセントカラーの設定（mtheme・maccent・maccentc）も、同じサイトで開いたときは引き継ぐ
const mq = matchMedia('(prefers-color-scheme: light)');
const get = (k: string, d: string): string => { try { return localStorage.getItem(k) || d; } catch { return d; } };
/** canvas で使う色（styles.css の変数と同じ値） */
export const C = { page: '#121212', bar: '#232323', bg0: '#1a1a1a', bg1: '#2d2d2d', bg2: '#363636', bg3: '#3e3e3e', bg4: '#4c4c4c', ln: '#121212', dv: '#212121', bd: '#646464', tx: '#e8e8e8', tx2: '#cecece', mu: '#b0b0b0', wt: '#ffffff', lane: '#282828', lane2: '#222222', gap: '#191919', strip: '#dddddd', er: '#e2636a', key: '#e8e8e8', keyb: '#2d2d2d' };
/** 動きを減らす設定か */
export const still = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function applyLook(): void {
  const r = document.documentElement, th = get('mtheme', 'system'), ac = get('maccent', ''), c = get('maccentc', '');
  r.dataset.theme = th === 'light' || th === 'dark' ? th : mq.matches ? 'light' : 'dark'; r.dataset.accent = ac;
  if (ac === 'custom' && /^#[0-9a-f]{6}$/i.test(c)) r.style.setProperty('--ac', c); else r.style.removeProperty('--ac');
  const s = getComputedStyle(r); for (const k in C) { const v = s.getPropertyValue('--' + k).trim(); if (v) C[k as keyof typeof C] = v; }
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', C.bar);
}
export function watchLook(f: () => void): void { const g = () => { applyLook(); f(); }; mq.addEventListener('change', g); addEventListener('storage', (e) => { if (!e.key || /^m(theme|accent|accentc)$/.test(e.key)) g(); }); }
