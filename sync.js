// @antigravity-doc:start
// File        : sync.js (Data & Sync)
// Peran       : Sinkronisasi Cloud otomatis HP <-> Laptop menggunakan Supabase REST API (tanpa library berat).
// Fungsi/Class: loadSyncConfig, onSyncStatus, setSyncStatus, getSyncConfig, getSyncStatus, isSyncConfigured
// Mengimpor   : store.js
// Dipakai Oleh: app.js, tests/airdrop.test.js
// @antigravity-doc:end

// Sinkronisasi Cloud otomatis HP <-> Laptop menggunakan Supabase REST API (tanpa library berat).
import { getState, mergeStates, replaceStateFromMerge } from './store.js';

const SYNC_CONFIG_KEY = 'rekap-airdrop:sync-config:v1';

export const SUPABASE_SQL_SETUP = `-- Jalankan 1x saja di Supabase -> SQL Editor -> Run:
create table if not exists public.airdrop_sync (
  sync_key text primary key,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.airdrop_sync enable row level security;

drop policy if exists "Allow airdrop sync" on public.airdrop_sync;
create policy "Allow airdrop sync" on public.airdrop_sync
  for all to anon, authenticated using (true) with check (true);

grant select, insert, update, delete on table public.airdrop_sync to anon, authenticated;`;

const hasBrowserStorage = () => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

function loadSyncConfig() {
  try {
    const raw = hasBrowserStorage() ? window.localStorage.getItem(SYNC_CONFIG_KEY) : null;
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {
    supabaseUrl: '',
    supabaseAnonKey: '',
    syncCode: '',
    autoSync: true,
    lastSyncedAt: null,
  };
}

let syncConfig = loadSyncConfig();
let syncStatus = {
  state: isSyncConfigured() ? 'idle' : 'local', // 'local' | 'idle' | 'syncing' | 'ok' | 'error'
  message: isSyncConfigured() ? 'Siap sinkron' : 'Mode Lokal (Perangkat Ini)',
  lastSyncedAt: syncConfig.lastSyncedAt || null,
};

const statusListeners = new Set();
let debounceTimer = null;
let inFlight = false;

export function onSyncStatus(fn) {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}

function setSyncStatus(next) {
  syncStatus = { ...syncStatus, ...next };
  for (const fn of statusListeners) {
    try {
      fn(syncStatus);
    } catch {
      // ignore
    }
  }
}

export function getSyncConfig() {
  return { ...syncConfig };
}

export function getSyncStatus() {
  return { ...syncStatus };
}

export function isSyncConfigured(cfg = syncConfig) {
  return Boolean(
    cfg?.supabaseUrl?.trim() &&
    cfg?.supabaseAnonKey?.trim() &&
    cfg?.syncCode?.trim()
  );
}

export function saveSyncConfig(next) {
  syncConfig = {
    ...syncConfig,
    supabaseUrl: String(next.supabaseUrl || '').trim().replace(/\/+$/, ''),
    supabaseAnonKey: String(next.supabaseAnonKey || '').trim(),
    syncCode: String(next.syncCode || '').trim(),
    autoSync: next.autoSync !== false,
  };
  try {
    globalThis.localStorage?.setItem(SYNC_CONFIG_KEY, JSON.stringify(syncConfig));
  } catch {
    // ignore
  }
  if (!isSyncConfigured()) {
    setSyncStatus({ state: 'local', message: 'Mode Lokal (Perangkat Ini)' });
  } else {
    setSyncStatus({ state: 'idle', message: 'Konfigurasi tersimpan' });
  }
  return getSyncConfig();
}

export function disconnectSync() {
  syncConfig = {
    supabaseUrl: '',
    supabaseAnonKey: '',
    syncCode: '',
    autoSync: true,
    lastSyncedAt: null,
  };
  try {
    globalThis.localStorage?.removeItem(SYNC_CONFIG_KEY);
  } catch {
    // ignore
  }
  setSyncStatus({ state: 'local', message: 'Mode Lokal (Perangkat Ini)', lastSyncedAt: null });
}

/**
 * Membuat kode pairing 1 baris agar di HP tinggal paste tanpa mengetik ulang URL & Anon Key panjang.
 */
export function encodePairingCode(cfg = syncConfig) {
  if (!isSyncConfigured(cfg)) return '';
  const payload = JSON.stringify({
    u: cfg.supabaseUrl.trim().replace(/\/+$/, ''),
    k: cfg.supabaseAnonKey.trim(),
    c: cfg.syncCode.trim(),
  });
  const bytes = new TextEncoder().encode(payload);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return `AIRDROP-SYNC:${btoa(bin)}`;
}

export function decodePairingCode(codeStr) {
  const clean = String(codeStr || '').trim();
  const rawB64 = clean.startsWith('AIRDROP-SYNC:') ? clean.slice('AIRDROP-SYNC:'.length) : clean;
  const bin = atob(rawB64);
  const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  const json = new TextDecoder().decode(bytes);
  const parsed = JSON.parse(json);
  if (!parsed.u || !parsed.k || !parsed.c) {
    throw new Error('Kode pairing tidak valid atau tidak lengkap.');
  }
  return {
    supabaseUrl: String(parsed.u).trim().replace(/\/+$/, ''),
    supabaseAnonKey: String(parsed.k).trim(),
    syncCode: String(parsed.c).trim(),
  };
}

function buildHeaders(cfg) {
  const key = cfg.supabaseAnonKey.trim();
  const headers = {
    apikey: key,
    'Content-Type': 'application/json',
  };
  // Legacy anon JWT ('eyJ...') memakai Authorization Bearer; publishable key ('sb_publishable_...') cukup apikey
  if (key.startsWith('eyJ')) {
    headers.Authorization = `Bearer ${key}`;
  }
  return headers;
}

/**
 * Melakukan sinkronisasi 2 arah (Pull -> Smart Merge -> Push) ke Supabase.
 */
export async function syncNow({ pushChanges = true } = {}) {
  if (!isSyncConfigured()) {
    setSyncStatus({ state: 'local', message: 'Mode Lokal (belum dihubungkan)' });
    return { ok: false, reason: 'not_configured' };
  }
  if (inFlight) return { ok: false, reason: 'busy' };

  inFlight = true;
  setSyncStatus({ state: 'syncing', message: 'Menyinkronkan...' });

  try {
    const baseUrl = syncConfig.supabaseUrl.replace(/\/+$/, '');
    const keyParam = encodeURIComponent(syncConfig.syncCode);
    const getUrl = `${baseUrl}/rest/v1/airdrop_sync?sync_key=eq.${keyParam}&select=payload,updated_at`;

    const getRes = await fetch(getUrl, {
      method: 'GET',
      headers: buildHeaders(syncConfig),
    });

    if (!getRes.ok) {
      const errText = await getRes.text();
      if (getRes.status === 404 || errText.includes('airdrop_sync')) {
        throw new Error('Tabel airdrop_sync belum dibuat. Jalankan SQL Setup di Supabase terlebih dulu.');
      }
      if (getRes.status === 401 || getRes.status === 403) {
        throw new Error('URL atau Anon Key Supabase ditolak (401/403). Periksa kembali key kamu.');
      }
      throw new Error(`Gagal menghubungi Supabase (${getRes.status}).`);
    }

    const rows = await getRes.json();
    const remotePayload = rows?.[0]?.payload || null;
    const localState = getState();

    const merged = remotePayload ? mergeStates(localState, remotePayload) : localState;
    replaceStateFromMerge(merged, false);

    if (pushChanges || !remotePayload) {
      const upsertUrl = `${baseUrl}/rest/v1/airdrop_sync?on_conflict=sync_key`;
      const postRes = await fetch(upsertUrl, {
        method: 'POST',
        headers: {
          ...buildHeaders(syncConfig),
          Prefer: 'resolution=merge-duplicates,return=minimal',
        },
        body: JSON.stringify({
          sync_key: syncConfig.syncCode,
          payload: merged,
          updated_at: new Date().toISOString(),
        }),
      });

      if (!postRes.ok) {
        throw new Error(`Gagal menyimpan ke Cloud (${postRes.status}).`);
      }
    }

    const now = Date.now();
    syncConfig.lastSyncedAt = now;
    try {
      globalThis.localStorage?.setItem(SYNC_CONFIG_KEY, JSON.stringify(syncConfig));
    } catch {
      // ignore
    }

    setSyncStatus({
      state: 'ok',
      message: 'Tersinkron',
      lastSyncedAt: now,
    });
    return { ok: true };
  } catch (err) {
    setSyncStatus({
      state: 'error',
      message: err?.message || 'Gagal sinkronisasi (cek koneksi)',
    });
    return { ok: false, error: err };
  } finally {
    inFlight = false;
  }
}

export function scheduleAutoSync() {
  if (!isSyncConfigured() || !syncConfig.autoSync) return;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    syncNow({ pushChanges: true });
  }, 1200);
}
