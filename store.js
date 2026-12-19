// @antigravity-doc:start
// File        : store.js (Data & Sync)
// Peran       : Penyimpanan lokal offline-first + smart merge untuk sinkronisasi HP <-> Laptop.
// Fungsi/Class: createDefaultState, normalizeState, normalizeProject, mergeStates, subscribe, persist
// Mengimpor   : cycle.js
// Dipakai Oleh: app.js, sync.js, tests/airdrop.test.js
// @antigravity-doc:end

// Penyimpanan lokal offline-first + smart merge untuk sinkronisasi HP <-> Laptop.
import { getCycleKey, isProjectDoneOnDate } from './cycle.js';

const STORAGE_KEY = 'rekap-airdrop:v1';

export const STATUS_META = {
  live: { label: 'Masih Live', icon: '🟢', badge: 'live' },
  waitlist: { label: 'Waitlist / Early', icon: '⏳', badge: 'waitlist' },
  snapshot: { label: 'Sudah Snapshot', icon: '📸', badge: 'snapshot' },
  claimable: { label: 'Cek / Claimable!', icon: '🎁', badge: 'claimable' },
  landed: { label: 'JP / Landing', icon: '🏆', badge: 'landed' },
  ended: { label: 'Ended / Abu', icon: '💀', badge: 'ended' },
};

export const CATEGORY_META = {
  testnet: { label: 'Testnet', short: 'Testnet' },
  depin: { label: 'DePIN / Extension', short: 'DePIN' },
  retro: { label: 'Retro / Mainnet', short: 'Retro' },
  quest: { label: 'Social / Quest', short: 'Quest' },
  telegram: { label: 'MiniApp / Bot', short: 'MiniApp' },
  waitlist: { label: 'Waitlist / Form', short: 'Waitlist' },
  node: { label: 'Node / Validator', short: 'Node' },
};

export const PRIORITY_META = {
  high: { label: 'Prioritas Tinggi', short: '🔥 Utama', order: 0 },
  medium: { label: 'Prioritas Sedang', short: '⚡ Rutin', order: 1 },
  low: { label: 'Prioritas Santai', short: '🌱 Santai', order: 2 },
};

const memFallback = new Map();
const hasBrowserStorage = () => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

const storage = {
  get(k) {
    try {
      return hasBrowserStorage() ? window.localStorage.getItem(k) : (memFallback.get(k) ?? null);
    } catch {
      return memFallback.get(k) ?? null;
    }
  },
  set(k, v) {
    try {
      if (hasBrowserStorage()) window.localStorage.setItem(k, v);
      else memFallback.set(k, v);
    } catch {
      memFallback.set(k, v);
    }
  },
};

export const uid = () =>
  globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export function createDefaultState() {
  return {
    version: 1,
    projects: [],
    dailyLogs: {},
    settings: {
      resetHourUTC: 0, // 00:00 UTC = 07:00 WIB
      staleDays: 7,
      theme: 'dark',
      updatedAt: 0,
    },
  };
}

export function normalizeState(raw) {
  const base = createDefaultState();
  if (!raw || typeof raw !== 'object') return base;
  return {
    version: 1,
    projects: Array.isArray(raw.projects) ? raw.projects.map(normalizeProject) : [],
    dailyLogs: raw.dailyLogs && typeof raw.dailyLogs === 'object' ? raw.dailyLogs : {},
    settings: {
      ...base.settings,
      ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
    },
  };
}

export function normalizeProject(p) {
  const now = Date.now();
  return {
    id: p.id || uid(),
    name: String(p.name || 'Garapan Tanpa Nama').trim(),
    category: CATEGORY_META[p.category] ? p.category : 'testnet',
    chain: String(p.chain || '').trim(),
    wallet: String(p.wallet || '').trim(),
    status: STATUS_META[p.status] ? p.status : 'live',
    priority: PRIORITY_META[p.priority] ? p.priority : 'medium',
    url: String(p.url || '').trim(),
    faucetUrl: String(p.faucetUrl || '').trim(),
    hasDaily: Boolean(p.hasDaily),
    dailyTasks: Array.isArray(p.dailyTasks)
      ? p.dailyTasks
          .map((t) => ({ id: t.id || uid(), title: String(t.title || '').trim() }))
          .filter((t) => t.title.length > 0)
      : [],
    needsUpdate: Boolean(p.needsUpdate),
    updateReason: String(p.updateReason || '').trim(),
    deadline: String(p.deadline || '').trim(),
    progressNote: String(p.progressNote || '').trim(),
    notes: String(p.notes || '').trim(),
    costUsd: Number(p.costUsd) || 0,
    rewardUsd: Number(p.rewardUsd) || 0,
    createdAt: Number(p.createdAt) || now,
    lastCheckedAt: Number(p.lastCheckedAt) || Number(p.createdAt) || now,
    lastCheckedKey: p.lastCheckedKey || '',
    updatedAt: Number(p.updatedAt) || now,
    deletedAt: p.deletedAt ? Number(p.deletedAt) : null,
  };
}

/**
 * Menggabungkan dua state (lokal & cloud) per item berdasarkan `updatedAt` terbaru.
 * Aman bila HP & Laptop sama-sama melakukan perubahan sebelum sempat sinkron.
 */
export function mergeStates(localRaw, remoteRaw) {
  const local = normalizeState(localRaw);
  const remote = normalizeState(remoteRaw);

  // 1. Merge projects berdasarkan id & updatedAt
  const projectMap = new Map();
  for (const p of local.projects) projectMap.set(p.id, p);
  for (const rp of remote.projects) {
    const lp = projectMap.get(rp.id);
    if (!lp || (rp.updatedAt || 0) > (lp.updatedAt || 0)) {
      projectMap.set(rp.id, rp);
    }
  }

  // 2. Merge dailyLogs per projectId -> per dateKey berdasarkan updatedAt
  const mergedLogs = {};
  const allProjectIds = new Set([
    ...Object.keys(local.dailyLogs || {}),
    ...Object.keys(remote.dailyLogs || {}),
  ]);
  for (const pid of allProjectIds) {
    const lDates = local.dailyLogs?.[pid] || {};
    const rDates = remote.dailyLogs?.[pid] || {};
    const allDates = new Set([...Object.keys(lDates), ...Object.keys(rDates)]);
    const dateObj = {};
    for (const dk of allDates) {
      const le = lDates[dk];
      const re = rDates[dk];
      if (le && !re) dateObj[dk] = le;
      else if (!le && re) dateObj[dk] = re;
      else if ((re.updatedAt || 0) > (le.updatedAt || 0)) dateObj[dk] = re;
      else dateObj[dk] = le;
    }
    if (Object.keys(dateObj).length > 0) {
      mergedLogs[pid] = dateObj;
    }
  }

  // 3. Merge settings berdasarkan updatedAt (kecuali theme lokal jika belum pernah diset)
  const settings =
    (remote.settings.updatedAt || 0) > (local.settings.updatedAt || 0)
      ? { ...local.settings, ...remote.settings }
      : { ...remote.settings, ...local.settings };

  return {
    version: 1,
    projects: Array.from(projectMap.values()),
    dailyLogs: mergedLogs,
    settings,
  };
}

let state = (() => {
  try {
    const raw = storage.get(STORAGE_KEY);
    return raw ? normalizeState(JSON.parse(raw)) : createDefaultState();
  } catch {
    return createDefaultState();
  }
})();

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function persist(triggerSync = true) {
  storage.set(STORAGE_KEY, JSON.stringify(state));
  for (const fn of listeners) {
    try {
      fn(state, { triggerSync });
    } catch {
      // ignore listener errors
    }
  }
}

export const getState = () => state;

export function getActiveProjects() {
  return state.projects
    .filter((p) => !p.deletedAt)
    .sort((a, b) => {
      const pa = PRIORITY_META[a.priority]?.order ?? 1;
      const pb = PRIORITY_META[b.priority]?.order ?? 1;
      if (pa !== pb) return pa - pb;
      return a.name.localeCompare(b.name, 'id');
    });
}

export function replaceStateFromMerge(mergedState, triggerSync = false) {
  state = normalizeState(mergedState);
  persist(triggerSync);
}

export function importStateJson(rawObj, mode = 'merge') {
  const incoming = normalizeState(rawObj);
  state = mode === 'replace' ? incoming : mergeStates(state, incoming);
  persist(true);
  return state;
}

export function addProject(data) {
  const now = Date.now();
  const todayKey = getCycleKey(now, state.settings.resetHourUTC);
  const project = normalizeProject({
    ...data,
    id: uid(),
    createdAt: now,
    lastCheckedAt: now,
    lastCheckedKey: todayKey,
    updatedAt: now,
    deletedAt: null,
  });
  state.projects.push(project);
  persist(true);
  return project;
}

export function updateProject(id, patch) {
  const idx = state.projects.findIndex((p) => p.id === id);
  if (idx < 0) return null;
  const now = Date.now();
  const todayKey = getCycleKey(now, state.settings.resetHourUTC);
  const current = state.projects[idx];
  const updated = normalizeProject({
    ...current,
    ...patch,
    id: current.id,
    createdAt: current.createdAt,
    lastCheckedAt: patch.touchActivity === false ? current.lastCheckedAt : now,
    lastCheckedKey: patch.touchActivity === false ? current.lastCheckedKey : todayKey,
    updatedAt: now,
  });
  state.projects[idx] = updated;
  persist(true);
  return updated;
}

export function markProjectCheckedToday(id, clearNeedsUpdate = true) {
  const p = state.projects.find((x) => x.id === id);
  if (!p) return null;
  const patch = {
    lastCheckedAt: Date.now(),
    lastCheckedKey: getCycleKey(Date.now(), state.settings.resetHourUTC),
  };
  if (clearNeedsUpdate) {
    patch.needsUpdate = false;
    patch.updateReason = '';
  }
  return updateProject(id, patch);
}

export function deleteProject(id) {
  const idx = state.projects.findIndex((p) => p.id === id);
  if (idx < 0) return;
  const now = Date.now();
  state.projects[idx] = {
    ...state.projects[idx],
    deletedAt: now,
    updatedAt: now,
  };
  persist(true);
}

export function getLogEntry(projectId, dateKey) {
  return state.dailyLogs?.[projectId]?.[dateKey] || null;
}

export function toggleProjectDailyDone(projectId, dateKey) {
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) return;
  const now = Date.now();
  if (!state.dailyLogs[projectId]) state.dailyLogs[projectId] = {};
  const existing = state.dailyLogs[projectId][dateKey] || {
    done: false,
    completedTasks: [],
    note: '',
  };
  const currentlyDone = isProjectDoneOnDate(project, existing);
  const nextDone = !currentlyDone;
  const allTaskIds = (project.dailyTasks || []).map((t) => t.id);

  state.dailyLogs[projectId][dateKey] = {
    ...existing,
    done: nextDone,
    completedTasks: nextDone ? allTaskIds : [],
    updatedAt: now,
  };

  if (nextDone) {
    project.lastCheckedAt = now;
    project.lastCheckedKey = dateKey;
    project.updatedAt = now;
  }
  persist(true);
}

export function toggleSubtaskDone(projectId, dateKey, taskId) {
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) return;
  const now = Date.now();
  if (!state.dailyLogs[projectId]) state.dailyLogs[projectId] = {};
  const existing = state.dailyLogs[projectId][dateKey] || {
    done: false,
    completedTasks: [],
    note: '',
  };

  const tasks = project.dailyTasks || [];
  let set = new Set(existing.completedTasks || []);
  if (existing.done && set.size === 0) {
    // Jika sebelumnya ditandai selesai penuh, isi semua lalu lepas task yang diklik
    tasks.forEach((t) => set.add(t.id));
  }
  if (set.has(taskId)) set.delete(taskId);
  else set.add(taskId);

  const completedTasks = Array.from(set);
  const allDone = tasks.length > 0 && tasks.every((t) => set.has(t.id));

  state.dailyLogs[projectId][dateKey] = {
    ...existing,
    done: allDone,
    completedTasks,
    updatedAt: now,
  };

  project.lastCheckedAt = now;
  project.lastCheckedKey = dateKey;
  project.updatedAt = now;
  persist(true);
}

export function setDailyNote(projectId, dateKey, noteText) {
  const now = Date.now();
  if (!state.dailyLogs[projectId]) state.dailyLogs[projectId] = {};
  const existing = state.dailyLogs[projectId][dateKey] || {
    done: false,
    completedTasks: [],
    note: '',
  };
  state.dailyLogs[projectId][dateKey] = {
    ...existing,
    note: String(noteText || '').trim(),
    updatedAt: now,
  };
  persist(true);
}

export function updateSettings(patch) {
  state.settings = {
    ...state.settings,
    ...patch,
    updatedAt: Date.now(),
  };
  persist(true);
}

export function loadSampleProjects() {
  const now = Date.now();
  const todayKey = getCycleKey(now, state.settings.resetHourUTC);
  const samples = [
    {
      name: 'Monad Testnet',
      category: 'testnet',
      chain: 'Monad',
      wallet: 'EVM Utama #1',
      status: 'live',
      priority: 'high',
      url: 'https://testnet.monad.xyz',
      faucetUrl: '',
      hasDaily: true,
      dailyTasks: [
        { id: uid(), title: 'Klaim Faucet MON' },
        { id: uid(), title: 'Swap & Supply di DEX' },
      ],
      needsUpdate: false,
      progressNote: 'Rutin interaksi dApps ekosistem',
      notes: 'Utamakan transaksi organik di 4-5 protokol berbeda tiap minggu.',
      costUsd: 0,
      rewardUsd: 0,
      createdAt: now - 12 * 86_400_000,
      lastCheckedAt: now,
      lastCheckedKey: todayKey,
    },
    {
      name: 'Grass Stage 2',
      category: 'depin',
      chain: 'Solana',
      wallet: 'Phantom Utama',
      status: 'live',
      priority: 'medium',
      url: 'https://app.getgrass.io',
      hasDaily: true,
      dailyTasks: [{ id: uid(), title: 'Cek node / extension tersambung' }],
      needsUpdate: true,
      updateReason: 'Pastikan wallet Solana sudah terverifikasi di dashboard',
      progressNote: 'Epoch berjalan · Tier Gold',
      notes: 'Jalan otomatis saat laptop nyala.',
      costUsd: 0,
      rewardUsd: 0,
      createdAt: now - 25 * 86_400_000,
      lastCheckedAt: now - 9 * 86_400_000,
      lastCheckedKey: getCycleKey(now - 9 * 86_400_000, 0),
    },
    {
      name: 'Abstract Chain XP',
      category: 'retro',
      chain: 'Abstract',
      wallet: 'Abstract Global Wallet',
      status: 'live',
      priority: 'high',
      url: 'https://abs.xyz',
      hasDaily: true,
      dailyTasks: [
        { id: uid(), title: 'Check-in aplikasi ekosistem' },
        { id: uid(), title: 'Klaim Badge mingguan' },
      ],
      needsUpdate: false,
      progressNote: '18,400 XP · 9 Badges',
      notes: 'Cek update XP setiap hari Selasa/Rabu.',
      costUsd: 12,
      rewardUsd: 0,
      createdAt: now - 18 * 86_400_000,
      lastCheckedAt: now,
      lastCheckedKey: todayKey,
    },
    {
      name: 'Berachain Boyco / Airdrop',
      category: 'testnet',
      chain: 'Berachain',
      wallet: 'EVM Utama #1',
      status: 'landed',
      priority: 'low',
      url: '',
      hasDaily: false,
      dailyTasks: [],
      needsUpdate: false,
      progressNote: 'Sudah klaim alokasi TGE',
      notes: 'Rekap JP beres.',
      costUsd: 5,
      rewardUsd: 240,
      createdAt: now - 40 * 86_400_000,
      lastCheckedAt: now - 5 * 86_400_000,
      lastCheckedKey: getCycleKey(now - 5 * 86_400_000, 0),
    },
  ];

  for (const item of samples) {
    state.projects.push(normalizeProject({ ...item, id: uid(), updatedAt: now }));
  }
  persist(true);
}
