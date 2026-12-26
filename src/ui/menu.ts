// 上のメニューバー（YahiboStudio のアプリで共通の部品。src/shell/）。中身は Shigoro に合わせる
import { $, ACT, dialog } from './dom';
import { S, canRedo, canUndo, selClips, track } from './state';
import { clipOps } from './timeline';
import { noteOps } from './roll';
import { TOOLS } from './luckui';
import { curPic } from './pic';
import * as PL from './player';
import { midiReady } from './midi';
import { version as VER } from '../../package.json';
import { menuBar, type Item, type Menu } from '../shell/shell';

const mac = /Mac|iP(hone|ad)/.test(navigator.platform), C = mac ? '⌘' : 'Ctrl+', CS = mac ? '⇧⌘' : 'Ctrl+Shift+';
const onNotes = (): boolean => S.area === 'roll' && S.low === 'roll', ops = () => (onNotes() ? noteOps : clipOps);
const RUN: Record<string, () => void> = {
  copy: () => ops().copy(), cut: () => { const o = ops(); o.copy(); o.del(); }, paste: () => ops().paste(), dup: () => ops().dup(), del: () => ops().del(), all: () => ops().all(), split: () => clipOps.split(),
  keys: () => void keys(), about: () => void dialog('Shigoro', `<p>BGM・ジングル・効果音を作る、音楽制作アプリです。</p><p class="mu">バージョン ${VER}</p>`, [['ok', '閉じる']]),
};
const low = ([v, n]: [string, string]): Item => [n, 'low:' + v, '', S.low === v];
export const MENUS: Menu[] = [
  { n: 'ファイル', items: () => [['新しい曲…', 'new'], ['開く…', 'open', C + 'O'], ['保存', 'save', C + 'S'], ['名前を付けて保存…', 'saveAs', CS + 'S'], '-', [curPic() ? '映像を閉じる' : '映像を開く…', curPic() ? 'picX' : 'picOpen'], '-', ['書き出す…', 'export', CS + 'E']] },
  { n: '編集', items: () => { const sel = onNotes() ? S.notes.size > 0 : selClips().length > 0; return [['元に戻す', 'undo', C + 'Z', false, !canUndo()], ['やり直す', 'redo', C + 'Y', false, !canRedo()], '-', { h: onNotes() ? 'ノート' : 'クリップ' }, ['切り取り', '!cut', C + 'X', false, !sel], ['コピー', '!copy', C + 'C', false, !sel], ['貼り付け', '!paste', C + 'V'], ['複製', '!dup', C + 'D', false, !sel], ['削除', '!del', 'Delete', false, !sel], ['すべて選択', '!all', C + 'A'], '-', ['再生位置で分割', '!split', C + 'E']]; } },
  { n: 'トラック', items: () => { const t = track(), i = t ? S.song.tracks.indexOf(t) : -1, no = !t; return [['トラックを追加', 'addTr'], ['トラックを複製', 'trDup', '', false, no], ['トラックを削除', 'trDel', '', false, no], '-', ['上へ移動', 'trUp', '', false, i < 1], ['下へ移動', 'trDown', '', false, no || i === S.song.tracks.length - 1], '-', ['ミュート', 'mute:' + (t?.id || ''), '', !!t?.mute, no], ['ソロ', 'solo:' + (t?.id || ''), '', !!t?.solo, no], '-', ['エフェクトを追加…', 'fxAdd', '', false, no && S.tr !== '@']]; } },
  { n: '曲', items: () => [[PL.playing() ? '停止' : '再生', 'play', 'Space'], ['先頭へ', 'start', 'Home'], ['録音', 'rec', 'R', false, !midiReady()], '-', ['ループ', 'loop', 'L', S.song.loop.on], ['メトロノーム', 'metro', 'M', S.metro], '-', ['曲名を変更…', 'rename'], ['区間を追加…', 'addSec'], '-', ['MIDI キーボード…', 'midi']] },
  { n: 'さいころ', items: () => TOOLS.map(([v, n, , job]): Item => [`${n}（${job}）`, 'low:' + v, '', S.low === v]) },
  { n: '表示', items: () => [...([['roll', 'ピアノロール'], ['inst', '音源'], ['fx', 'エフェクト'], ['mix', 'ミキサー']] as [string, string][]).map(low), '-', ['グリッドに吸着', 'snap', '', S.snap], ['ペンで書き込む', 'tool:' + (S.tool === 'pen' ? 'sel' : 'pen'), 'B', S.tool === 'pen'], '-', ['拡大', 'tzin'], ['縮小', 'tzout'], ['曲全体を表示', 'tfit']] },
  { n: 'ヘルプ', items: () => [['ショートカットキー', '!keys'], ['バージョン情報', '!about']] },
];
/** 一覧は、メニューに出しているキーから作る */
async function keys(): Promise<void> {
  const L = MENUS.map((m) => [m.n, m.items().filter((x): x is Exclude<Item, '-' | { h: string }> => Array.isArray(x) && !!x[2])] as const).filter((x) => x[1].length);
  await dialog('ショートカットキー', L.map(([n, X]) => `<h3>${n}</h3><dl class="keys">${X.map((x) => `<div><dt>${x[0].replace('…', '')}</dt><dd>${x[2]}</dd></div>`).join('')}</dl>`).join(''), [['ok', '閉じる']], 'wd');
}
export function initMenu(): void {
  const el = $('#mb');
  menuBar(el, MENUS, (a) => { if (a[0] === '!') { RUN[a.slice(1)](); return; } const i = a.indexOf(':'), v = i < 0 ? '' : a.slice(i + 1); ACT[i < 0 ? a : a.slice(0, i)]?.(v, el); });
}
