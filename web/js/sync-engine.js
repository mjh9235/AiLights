/**
 * 통합 실시간 동기화 엔진 (Firebase Realtime Database REST+SSE & 로컬 데모 모드)
 * -----------------------------------------------------------------------------
 * 1) Firebase URL이 설정되어 있으면 Firebase Realtime Database와 밀리초 단위 실시간 연동
 * 2) 설정되어 있지 않으면 로컬 데모 모드(localStorage + BroadcastChannel)로 즉시 실시간 연동
 */
window.SyncEngine = (() => {
  const LOCAL_DB_KEY = 'ai_traffic_local_db_v1';
  const FB_URL_STORAGE_KEY = 'ai_traffic_firebase_url_v1';
  const CHANNEL_NAME = 'ai-traffic-light-realtime-v1';

  let broadcastChannel = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
    }
  } catch (_) {}

  const localSubscribers = new Map(); // path -> Set<callback>
  const activeStreams = new Map();    // subId -> abortController / cleanup

  function normalizeFirebaseUrl(raw) {
    if (!raw) return '';
    return raw.trim().replace(/\/+$/, '');
  }

  function getFirebaseUrl() {
    const saved = localStorage.getItem(FB_URL_STORAGE_KEY);
    if (saved !== null) return normalizeFirebaseUrl(saved);
    return normalizeFirebaseUrl(window.AI_TRAFFIC_CONFIG?.firebaseDatabaseURL || '');
  }

  function setFirebaseUrl(url) {
    const clean = normalizeFirebaseUrl(url);
    localStorage.setItem(FB_URL_STORAGE_KEY, clean);
    return clean;
  }

  function isFirebaseMode() {
    const url = getFirebaseUrl();
    return Boolean(url && (url.startsWith('https://') || url.startsWith('http://')));
  }

  function encodeKey(str) {
    return btoa(unescape(encodeURIComponent(String(str).trim())))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  }

  function normalizeClassCode(code) {
    return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  }

  // ---------- 로컬 데모 모드 DB 헬퍼 ----------
  function readLocalDb() {
    try {
      const raw = localStorage.getItem(LOCAL_DB_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { teachers: {}, classes: {} };
  }

  function writeLocalDb(db) {
    localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db));
    if (broadcastChannel) {
      broadcastChannel.postMessage({ type: 'DB_UPDATE', ts: Date.now() });
    }
    notifyAllLocalSubscribers();
  }

  function getByPath(obj, path) {
    const parts = path.split('/').filter(Boolean);
    let curr = obj;
    for (const part of parts) {
      if (curr == null || typeof curr !== 'object') return null;
      curr = curr[part];
    }
    return curr === undefined ? null : curr;
  }

  function setByPath(obj, path, value, merge = false) {
    const parts = path.split('/').filter(Boolean);
    if (parts.length === 0) return value;
    let curr = obj;
    for (let i = 0; i < parts.length - 1; i++) {
      const p = parts[i];
      if (!curr[p] || typeof curr[p] !== 'object') curr[p] = {};
      curr = curr[p];
    }
    const last = parts[parts.length - 1];
    if (value === null) {
      delete curr[last];
    } else if (merge && curr[last] && typeof curr[last] === 'object' && typeof value === 'object') {
      curr[last] = { ...curr[last], ...value };
    } else {
      curr[last] = value;
    }
    return obj;
  }

  function notifyAllLocalSubscribers() {
    const db = readLocalDb();
    localSubscribers.forEach((callbacks, path) => {
      const val = getByPath(db, path);
      callbacks.forEach((cb) => {
        try { cb(val); } catch (_) {}
      });
    });
  }

  window.addEventListener('storage', (e) => {
    if (e.key === LOCAL_DB_KEY) notifyAllLocalSubscribers();
  });

  if (broadcastChannel) {
    broadcastChannel.onmessage = () => notifyAllLocalSubscribers();
  }

  // ---------- 통합 CRUD API ----------
  async function get(path) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    if (!isFirebaseMode()) {
      return getByPath(readLocalDb(), cleanPath);
    }
    const res = await fetch(`${getFirebaseUrl()}/${cleanPath}.json`);
    if (!res.ok) throw new Error(`Firebase GET failed: ${res.status}`);
    return res.json();
  }

  async function set(path, data) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    if (!isFirebaseMode()) {
      const db = readLocalDb();
      setByPath(db, cleanPath, data, false);
      writeLocalDb(db);
      return data;
    }
    const res = await fetch(`${getFirebaseUrl()}/${cleanPath}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(`Firebase PUT failed: ${res.status}`);
    return res.json();
  }

  async function patch(path, data) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    if (!isFirebaseMode()) {
      const db = readLocalDb();
      setByPath(db, cleanPath, data, true);
      writeLocalDb(db);
      return data;
    }
    const res = await fetch(`${getFirebaseUrl()}/${cleanPath}.json`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    if (!res.ok) throw new Error(`Firebase PATCH failed: ${res.status}`);
    return res.json();
  }

  async function remove(path) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    if (!isFirebaseMode()) {
      const db = readLocalDb();
      setByPath(db, cleanPath, null, false);
      writeLocalDb(db);
      return;
    }
    const res = await fetch(`${getFirebaseUrl()}/${cleanPath}.json`, {
      method: 'DELETE'
    });
    if (!res.ok) throw new Error(`Firebase DELETE failed: ${res.status}`);
  }

  /**
   * 실시간 구독 (Firebase REST SSE EventSource + 자동 재연결 / 로컬 즉시 구독)
   * @returns {Function} unsubscribe
   */
  function subscribe(path, callback) {
    const cleanPath = path.replace(/^\/+|\/+$/g, '');
    const subId = `${cleanPath}_${Math.random().toString(36).slice(2)}`;

    if (!isFirebaseMode()) {
      if (!localSubscribers.has(cleanPath)) {
        localSubscribers.set(cleanPath, new Set());
      }
      localSubscribers.get(cleanPath).add(callback);
      callback(getByPath(readLocalDb(), cleanPath));

      const unsub = () => {
        const setRef = localSubscribers.get(cleanPath);
        if (setRef) {
          setRef.delete(callback);
          if (setRef.size === 0) localSubscribers.delete(cleanPath);
        }
      };
      activeStreams.set(subId, unsub);
      return unsub;
    }

    // Firebase Realtime Database SSE
    let closed = false;
    let currentState = null;
    let es = null;
    let pollFallback = null;

    const applyPatchAtSubPath = (subPath, data, isPatch) => {
      const rel = (subPath || '/').replace(/^\/+|\/+$/g, '');
      if (!rel) {
        if (isPatch && currentState && typeof currentState === 'object' && data && typeof data === 'object') {
          currentState = { ...currentState, ...data };
        } else {
          currentState = data;
        }
      } else {
        if (!currentState || typeof currentState !== 'object') currentState = {};
        const clone = JSON.parse(JSON.stringify(currentState));
        setByPath(clone, rel, data, isPatch);
        currentState = clone;
      }
      callback(currentState);
    };

    const connect = () => {
      if (closed) return;
      try {
        es = new EventSource(`${getFirebaseUrl()}/${cleanPath}.json`);
        es.addEventListener('put', (e) => {
          try {
            const payload = JSON.parse(e.data);
            applyPatchAtSubPath(payload.path, payload.data, false);
          } catch (_) {}
        });
        es.addEventListener('patch', (e) => {
          try {
            const payload = JSON.parse(e.data);
            applyPatchAtSubPath(payload.path, payload.data, true);
          } catch (_) {}
        });
        es.onerror = () => {
          if (es) es.close();
          if (!closed && !pollFallback) {
            // SSE가 일시적으로 끊겨도 폴링 폴백 및 재연결 수행
            pollFallback = setInterval(async () => {
              if (closed) return;
              try {
                currentState = await get(cleanPath);
                callback(currentState);
              } catch (_) {}
            }, 2500);
            setTimeout(() => {
              if (pollFallback) {
                clearInterval(pollFallback);
                pollFallback = null;
              }
              connect();
            }, 6000);
          }
        };
      } catch (_) {
        pollFallback = setInterval(async () => {
          if (closed) return;
          try {
            currentState = await get(cleanPath);
            callback(currentState);
          } catch (_) {}
        }, 2000);
      }
    };

    connect();

    const unsub = () => {
      closed = true;
      if (es) es.close();
      if (pollFallback) clearInterval(pollFallback);
      activeStreams.delete(subId);
    };
    activeStreams.set(subId, unsub);
    return unsub;
  }

  async function testFirebaseConnection(url) {
    const clean = normalizeFirebaseUrl(url);
    if (!clean) return { ok: true, mode: 'local' };
    try {
      const res = await fetch(`${clean}/.json?shallow=true`);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status} (데이터베이스 규칙을 확인해주세요)` };
      return { ok: true, mode: 'firebase' };
    } catch (err) {
      return { ok: false, error: err.message || '연결에 실패했습니다.' };
    }
  }

  return {
    getFirebaseUrl,
    setFirebaseUrl,
    isFirebaseMode,
    encodeKey,
    normalizeClassCode,
    get,
    set,
    patch,
    remove,
    subscribe,
    testFirebaseConnection
  };
})();
