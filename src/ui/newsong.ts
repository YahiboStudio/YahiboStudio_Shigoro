// 新しい曲の画面（YahiboStudio のアプリで共通の部品。src/shell/）
import { ACT } from './dom';
import { makeInst } from './insts';
import { isOpen, openRecent, recents, startSong } from './files';
import * as H from './host';
import { PIC, newDialog, when, type NewDialog } from '../shell/shell';
import { TPLS, fromTpl } from '../core/templates';
import { SIGS, clamp } from '../core/model';
import { SCALES } from '../core/scale';
import { NOTES } from '../core/time';

const ICON: Record<string, string> = {
  std: '<path d="M6 12h36M6 24h36M6 36h36"/><path d="M10 9v6M20 21v6M30 33v6M34 9v6" stroke-width="4"/>',
  one: '<rect x="7" y="11" width="34" height="26" rx="2"/><path d="M18 24v13M30 24v13M15 11v13h6V11M27 11v13h6V11"/>',
  calm: '<path d="M33 30A15 15 0 0 1 18 9a16 16 0 1 0 21 20 14 14 0 0 1-6 1z"/>',
  pop: '<circle cx="24" cy="24" r="8"/><path d="M24 6v5M24 37v5M6 24h5M37 24h5M11 11l4 4M33 33l4 4M37 11l-4 4M15 33l-4 4"/>',
  edm: '<path d="M27 5L11 27h12l-3 16 17-23H25z"/>',
  orch: '<path d="M6 40c8-2 12-8 12-16S26 8 42 8M6 24h12M42 24H26M42 40c-8-1-13-4-16-10"/>',
  jingle: '<path d="M12 34c3-3 3-7 3-12a9 9 0 0 1 18 0c0 5 0 9 3 12zM20 38a4 4 0 0 0 8 0M24 8v5"/>',
};
const sig = (v: string): [number, number] => v.split('/').map(Number) as [number, number];
function open(cat = 'tpl'): void {
  let k = 'std', L: { id: string; name: string; at: number; open: boolean }[] | null = H.DESK ? recents().map((x) => ({ id: x.path, name: x.name, at: x.at, open: isOpen(x) })) : null;
  const opts = SCALES.flatMap(([, X]) => X).map((x) => [x.id, x.n] as [string, string]);
  const D: NewDialog = newDialog({
    title: '新しい曲', cats: [['tpl', 'テンプレート'], ['recent', '最近の曲']], cat,
    cards: (c) => (c === 'tpl'
      ? TPLS.map((t) => ({ key: t.id, pic: PIC.of(ICON[t.id]), title: t.n, sub: `${t.bpm} BPM`, lines: [t.note], on: t.id === k, run: (v) => { k = t.id; v.bpm = String(t.bpm); v.scale = t.minor ? 'min' : 'maj'; return false; } }))
      : [{ key: 'open', pic: PIC.folder, title: '開く…', lines: ['保存先やファイルから選択'], run: () => { setTimeout(() => ACT.open('', document.body)); } },
        ...(L || []).slice(0, 24).map((x) => ({ key: x.id, pic: '<img src="./icon.svg" width="44" height="44" alt="">', title: x.name, lines: [x.open ? '開いている' : when(x.at)], run: () => { if (!x.open) void openRecent(x.id); } }))]),
    wait: (c) => (c !== 'recent' ? '' : L === null ? '読み込み中…' : L.length ? '' : '最近の曲はありません'),
    fields: () => [
      { id: 'name', label: '曲名', value: '無題の曲' },
      { id: 'bpm', label: 'テンポ（BPM）', type: 'number', value: '120', min: 20, max: 400, step: 1 },
      { id: 'sig', label: '拍子', type: 'select', value: '4/4', opts: SIGS.map((x) => [x.join('/'), x.join('/')]) },
      { id: 'root', label: 'キー', type: 'select', value: '0', opts: NOTES.map((n, i) => [String(i), n]) },
      { id: 'scale', label: 'スケール', type: 'select', value: 'maj', opts },
    ],
    onCreate: async (v) => {
      const bpm = parseFloat(v.bpm); if (!isFinite(bpm)) throw new Error('テンポを数字で入力してください');
      // やめたときは、この画面に戻る
      if (!(await startSong(fromTpl(k, { name: v.name.trim() || '無題の曲', bpm: clamp(bpm, 20, 400), sig: sig(v.sig), root: +v.root, scale: v.scale }, makeInst)))) throw new Error('');
    },
  });
  if (!H.DESK) H.libList().then((X) => { L = X.map((x) => ({ id: x.id, name: x.name, at: x.at, open: isOpen(x) })); D.draw(); }, () => { L = []; D.draw(); });
}
ACT.new = () => { if (!document.querySelector('dialog[open]')) open(); };
