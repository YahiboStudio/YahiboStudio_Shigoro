// 音源の一覧（左のパネル）
import { INSTS } from '../core/synth';

export const GROUPS: [string, [string, string][]][] = [
  ['ドラム', [['drums', 'drum']]],
  ['鍵盤', [['piano', 'key'], ['epiano', 'key'], ['organ', 'key'], ['bell', 'note'], ['mallet', 'note']]],
  ['シンセ', [['lead', 'syn'], ['pad', 'syn'], ['sbass', 'syn']]],
  ['弦・管', [['guitar', 'str'], ['bass', 'str'], ['strings', 'str'], ['brass', 'wind'], ['flute', 'wind']]],
];
const SHORT: Record<string, string> = { epiano: 'エレピ', lead: 'リード', pad: 'パッド' };
export const instName = (k: string): string => SHORT[k] || (INSTS[k] || INSTS.piano).n;
export const instIcon = (k: string): string => GROUPS.flatMap((g) => g[1]).find((x) => x[0] === k)?.[1] || 'key';
