// 筆記操作用的純邏輯（不碰 DOM）：範圍選取狀態機、復原序列化、marks 增量修補

// 手機：長按起始小節 → 等待「結束小節」→ 下一次點到小節就完成
export function createRangeSelect() {
  let start = null;
  return {
    begin(m) { start = m; },
    cancel() { start = null; },
    isActive: () => start != null,
    // 點擊：回傳 {m0,m1}（完成）、或 null（還在等／沒點到小節）
    tap(hit) {
      if (start == null || !hit || typeof hit.m !== 'number') return null;
      const a = start;
      start = null;
      return { m0: Math.min(a, hit.m), m1: Math.max(a, hit.m) };
    },
  };
}

// 復原／重做一次只跑一個；進行中的按鍵被忽略；失敗時回報錯誤（不丟出）
export function createSerialUndo(undo, { onError = () => {}, onSettle = () => {} } = {}) {
  let busy = false;
  const run = (name) => async () => {
    if (busy) return false;
    busy = true;
    try { await undo[name](); return true; } catch (e) { onError(e); return false; } finally { busy = false; onSettle(); }
  };
  return {
    undo: run('undo'), redo: run('redo'),
    isBusy: () => busy,
    canUndo: () => undo.canUndo(), canRedo: () => undo.canRedo(),
  };
}

// 以 id 比對：沒變的項目沿用原物件，只替換變動／新增的、移除不見的
export function patchMarks(current, incoming) {
  const old = new Map(current.map((k) => [k.id, k]));
  let changed = incoming.length !== current.length;
  const next = incoming.map((k) => {
    const o = old.get(k.id);
    if (o && JSON.stringify(o) === JSON.stringify(k)) return o;
    changed = true;
    return k;
  });
  return changed ? next : current;
}

// 單一項目寫入：先改本地、再寫 db；失敗就還原本地並把錯誤丟出
export function createMarkWriter({ repo, getMarks, setMarks, onLocalChange = () => {} }) {
  const find = (id) => getMarks().find((k) => k.id === id) || null;
  function setLocal(id, doc) {
    const rest = getMarks().filter((k) => k.id !== id);
    setMarks(doc ? [...rest, doc] : rest);
    onLocalChange();
  }
  async function write(id, doc) {
    const prev = find(id);
    setLocal(id, doc);
    try {
      if (doc) await repo.putMark(doc); else await repo.delMark(id);
    } catch (e) {
      setLocal(id, prev);
      throw e;
    }
  }
  return { find, write };
}
