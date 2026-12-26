// MIDI キーボードの設定（この端末に保存する）
export interface Cfg { on: boolean; dev: string; count: number }
const KEY = 'shigoro-midi';
export function loadCfg(): Cfg { let o: Partial<Cfg> = {}; try { o = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* 初めの値を使う */ } return { on: o.on === true, dev: typeof o.dev === 'string' ? o.dev : '', count: o.count === 0 || o.count === 2 ? o.count : 1 }; }
export function saveCfg(c: Cfg): void { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* 保存できないときは、閉じるまで使う */ } }
