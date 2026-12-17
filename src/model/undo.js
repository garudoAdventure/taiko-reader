export function createUndo(limit = 50) {
  let past = [];
  let future = [];
  return {
    push(entry) {
      past.push(entry);
      if (past.length > limit) past.shift();
      future = [];
    },
    async undo() {
      const e = past.pop();
      if (!e) return;
      await e.undo();
      future.push(e);
    },
    async redo() {
      const e = future.pop();
      if (!e) return;
      await e.redo();
      past.push(e);
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
  };
}
