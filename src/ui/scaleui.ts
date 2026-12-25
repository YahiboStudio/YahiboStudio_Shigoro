// スケールの選択（曲のキー・スロットのメロディーで使う）
import { dialog, esc, toast } from './dom';
import { NOTES } from '../core/time';
import { SCALES, keyIv, type Key } from '../core/scale';

export const scaleOpts = (cur: string, first = ''): string => `${first ? `<option value=""${cur ? '' : ' selected'}>${first}</option>` : ''}${SCALES.map(([g, L]) => `<optgroup label="${g}">${L.map((x) => `<option value="${x.id}"${x.id === cur ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</optgroup>`).join('')}<option value="custom"${cur === 'custom' ? ' selected' : ''}>カスタム</option>`;
/** カスタムの音を選ぶ。やめたら null */
export async function pickNotes(k: Key): Promise<number[] | null> {
  const iv = keyIv(k), r = await dialog('カスタムのスケール', `<div class="nts">${NOTES.map((_, i) => { const n = NOTES[(i + k.root) % 12]; return `<label class="${n.length > 1 ? 'bk' : ''}"><input type="checkbox" name="n" value="${i}"${iv.includes(i) ? ' checked' : ''}${i ? '' : ' disabled'}><span>${n}</span></label>`; }).join('')}</div>`, [['', 'キャンセル'], ['ok', '決定']]);
  if (!r) return null; const L = r.form.getAll('n').map(Number); if (L.length < 2) { toast('3 つ以上の音を選択してください', true); return null; } return [0, ...L];
}
