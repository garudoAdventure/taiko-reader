// 雲端同步（獨立 App 用）：Firebase 登入＋Firestore。Firestore 開啟本機快取，離線也能讀寫，連線後自動同步。
// 原圖不上傳，仍存在各自裝置（local.js）。
const V = '10.12.2';
const BASE = `https://www.gstatic.com/firebasejs/${V}/`;
export const SYNC_COLLS = ['songs', 'charts', 'marks', 'logs', 'prefs'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 寫入：本機快取立即生效；離線時伺服器確認可能要等很久，所以最多等 1 秒就當作完成（被拒絕的話 1 秒內會丟錯）
function settleWrite(p) {
  p.catch((e) => console.warn('同步寫入失敗', e));
  return Promise.race([p, sleep(1000)]);
}

// Firestore 不收「陣列裡的陣列」與 undefined：存之前把內層陣列包成 { __a: [...] }、略過 undefined，讀出時還原
export function toFirestore(v) {
  if (Array.isArray(v)) return v.map((x) => (Array.isArray(x) ? { __a: toFirestore(x) } : toFirestore(x)));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = toFirestore(x);
    return o;
  }
  return v;
}
export function fromFirestore(v) {
  if (Array.isArray(v)) return v.map(fromFirestore);
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    if (keys.length === 1 && keys[0] === '__a' && Array.isArray(v.__a)) return fromFirestore(v.__a);
    const o = {};
    for (const [k, x] of Object.entries(v)) o[k] = fromFirestore(x);
    return o;
  }
  return v;
}

export function firestoreBackend(fs, db, uid) {
  const col = (c) => fs.collection(db, 'users', uid, c);
  const dataOf = (snap) => fromFirestore(snap.data());
  return {
    async get(c, id) {
      const snap = await fs.getDoc(fs.doc(col(c), id));
      return snap.exists() ? dataOf(snap) : null;
    },
    put(c, id, obj) {
      try { return settleWrite(fs.setDoc(fs.doc(col(c), id), toFirestore(obj))); } catch (e) { return Promise.reject(e); }
    },
    del(c, id) { return settleWrite(fs.deleteDoc(fs.doc(col(c), id))); },
    async where(c, field, value) {
      const snap = await fs.getDocs(fs.query(col(c), fs.where(field, '==', value)));
      return snap.docs.map(dataOf);
    },
    async all(c) { return (await fs.getDocs(col(c))).docs.map(dataOf); },
    watch(c, field, value, cb, onError) {
      const q = field === undefined ? col(c) : fs.query(col(c), fs.where(field, '==', value));
      return fs.onSnapshot(q, (snap) => {
        if (snap.metadata.fromCache && snap.empty) return;
        cb(snap.docs.map(dataOf));
      }, onError);
    },
  };
}

// 第一次在這台裝置登入時，把本機已有的資料併到雲端：雲端沒有的補上；歌曲／譜面以較新的 updatedAt 為準
export async function mergeInto(from, to) {
  let n = 0;
  for (const c of SYNC_COLLS) {
    const [mine, theirs] = await Promise.all([from.all(c), to.all(c)]);
    const have = new Map(theirs.map((o) => [o.id, o]));
    for (const o of mine) {
      if (!o || typeof o.id !== 'string') continue;
      const t = have.get(o.id);
      const newer = t && (c === 'songs' || c === 'charts') && (o.updatedAt || '') > (t.updatedAt || '');
      if (!t || newer) { await to.put(c, o.id, o); n++; }
    }
  }
  return n;
}

export async function createCloud(config) {
  const [appMod, auth, fs] = await Promise.all([
    import(`${BASE}firebase-app.js`), import(`${BASE}firebase-auth.js`), import(`${BASE}firebase-firestore.js`),
  ]);
  const app = appMod.initializeApp(config);
  const db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  const a = auth.getAuth(app);
  return {
    get user() { return a.currentUser; },
    onUser(cb) { return auth.onAuthStateChanged(a, cb); },
    // 第一次回報登入狀態（離線時從本機讀出上次的登入）
    ready() { return new Promise((resolve) => { const off = auth.onAuthStateChanged(a, (u) => { off(); resolve(u); }); }); },
    signInGoogle() { return auth.signInWithPopup(a, new auth.GoogleAuthProvider()); },
    signInEmail(email, pw) { return auth.signInWithEmailAndPassword(a, email, pw); },
    signUpEmail(email, pw) { return auth.createUserWithEmailAndPassword(a, email, pw); },
    resetPassword(email) { return auth.sendPasswordResetEmail(a, email); },
    signOut() { return auth.signOut(a); },
    backend(uid) { return firestoreBackend(fs, db, uid); },
  };
}

// Firebase 錯誤碼 → 給人看的字
export function authErrorMessage(e) {
  const code = (e && e.code) || '';
  const map = {
    'auth/invalid-email': 'Email 格式不對',
    'auth/missing-password': '請輸入密碼',
    'auth/weak-password': '密碼至少要 6 個字元',
    'auth/email-already-in-use': '這個 Email 已經註冊過，請直接登入',
    'auth/invalid-credential': 'Email 或密碼不對',
    'auth/wrong-password': 'Email 或密碼不對',
    'auth/user-not-found': '找不到這個帳號，請先註冊',
    'auth/too-many-requests': '嘗試太多次，請稍後再試',
    'auth/network-request-failed': '連不上網路，請連線後再試',
    'auth/popup-blocked': '登入視窗被擋住了，請改用 Email 登入',
    'auth/popup-closed-by-user': null,
    'auth/cancelled-popup-request': null,
    'auth/unauthorized-domain': '這個網址還沒加入 Firebase 的授權網域',
    'auth/operation-not-allowed': 'Firebase 還沒開啟這種登入方式（Authentication → 登入方式）',
    'auth/configuration-not-found': 'Firebase 還沒開啟 Authentication',
    'auth/api-key-not-valid.-please-pass-a-valid-api-key.': '同步設定有誤（API 金鑰不對），請檢查 firebase-config.js',
  };
  if (code in map) return map[code];
  return `登入失敗：${(e && e.message) || e}`;
}
