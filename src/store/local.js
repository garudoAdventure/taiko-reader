// 本機能力：資料與原圖存在這台裝置的 IndexedDB
const DB_NAME = 'taiko-reader';
const STORES = ['songs', 'charts', 'marks', 'prefs', 'assets'];
const clone = (x) => structuredClone(x);

function openDb(idb = globalThis.indexedDB) {
  return new Promise((resolve, reject) => {
    const req = idb.open(DB_NAME, 3); // v2：加 prefs；v3：移除練習紀錄 logs
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
      if (db.objectStoreNames.contains('logs')) db.deleteObjectStore('logs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('資料庫被其他分頁占用，請關掉其他分頁後重新整理'));
  });
}

const done = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('寫入中止'));
  });
}

// 與 memoryBackend 相同介面；watch 在本分頁與其他分頁（BroadcastChannel）寫入後觸發
export async function idbBackend(idb) {
  const db = await openDb(idb);
  const listeners = [];
  const chan = typeof BroadcastChannel === 'function' ? new BroadcastChannel(DB_NAME) : null;
  const store = (c, mode) => db.transaction(c, mode).objectStore(c);
  const rows = async (c, field, value) => {
    const all = await done(store(c, 'readonly').getAll());
    return all.filter((o) => field === undefined || o[field] === value);
  };
  const fire = (c) => { for (const l of listeners) if (l.coll === c) l.fire(); };
  if (chan) chan.onmessage = (e) => fire(e.data);
  const write = async (c, fn) => {
    const tx = db.transaction(c, 'readwrite');
    fn(tx.objectStore(c));
    await txDone(tx);
    fire(c);
    if (chan) chan.postMessage(c);
  };
  return {
    async get(c, id) { const o = await done(store(c, 'readonly').get(id)); return o === undefined ? null : o; },
    put(c, id, obj) { return write(c, (s) => s.put(clone(obj), id)); },
    del(c, id) { return write(c, (s) => s.delete(id)); },
    where: rows,
    all: (c) => rows(c),
    watch(c, field, value, cb, onError) {
      const l = { coll: c, fire: () => rows(c, field, value).then(cb, onError || (() => {})) };
      listeners.push(l);
      return () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1); };
    },
    // 原圖：存 Blob，回傳 id；resolve 時給一個 blob: 網址
    async putAsset(blob) {
      const id = `local-${crypto.randomUUID()}`;
      const tx = db.transaction('assets', 'readwrite');
      tx.objectStore('assets').put(blob, id);
      await txDone(tx);
      return id;
    },
    async getAsset(id) { const b = await done(store('assets', 'readonly').get(id)); return b || null; },
  };
}

export function localAssets(backend) {
  return {
    async upload(file) { return { id: await backend.putAsset(file) }; },
    // 原圖網址（找不到就回 null）
    async resolve(source) {
      const id = source && source.assetId;
      if (typeof id !== 'string' || !id.startsWith('local-')) return null;
      const blob = await backend.getAsset(id);
      return blob ? URL.createObjectURL(blob) : null;
    },
  };
}

// 匯出：手機上能分享檔案就用分享（可存到檔案／雲端硬碟），否則直接下載
export function localDownloads() {
  return {
    async save({ filename, data }) {
      const type = 'application/json';
      if (typeof File === 'function' && navigator.canShare && matchMedia('(pointer: coarse)').matches) {
        const file = new File([data], filename, { type });
        if (navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file] }); return; } catch (e) {
            if (e && e.name === 'AbortError') throw Object.assign(new Error('已取消'), { code: 'declined' });
            // 分享失敗就改用下載
          }
        }
      }
      const url = URL.createObjectURL(new Blob([data], { type }));
      const a = document.createElement('a');
      a.href = url; a.download = filename;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    },
  };
}
