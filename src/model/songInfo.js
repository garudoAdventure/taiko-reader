import { PRIORITIES } from './annotations.js';

// 歌曲的標籤與難易度（存在譜面上，清單的 meta 跟著複製一份）
// tags：字串陣列，使用者自由新增；priority：'low'｜'mid'｜'high'，沒設定＝普
export const TAG_MAX = 20; // 單一標籤字數上限

export function normalizeTags(list) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    if (typeof raw !== 'string') continue;
    const t = raw.trim().replace(/\s+/g, ' ').slice(0, TAG_MAX);
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

// 沒設定（含舊資料、新匯入的歌）一律當「普」
export const songPriority = (s) => (s && PRIORITIES.includes(s.priority) ? s.priority : 'mid');

// 所有歌曲用過的標籤，依字典順序
export function collectTags(songs) {
  const set = new Set();
  for (const s of songs || []) for (const t of normalizeTags(s && s.tags)) set.add(t);
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hant'));
}

// 套到譜面或 meta 上：沒有標籤就刪掉欄位，沒有難易度也刪掉
export function applySongInfo(obj, { tags, priority }) {
  const out = { ...obj };
  const t = normalizeTags(tags);
  if (t.length) out.tags = t; else delete out.tags;
  if (PRIORITIES.includes(priority)) out.priority = priority; else delete out.priority;
  return out;
}
