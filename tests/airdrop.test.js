import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getCycleKey,
  getNextResetInfo,
  getProjectDailyProgress,
  computeStreak,
  evaluateNeedsUpdate,
  buildMonthlyRecap,
} from '../cycle.js';

import { mergeStates, normalizeProject } from '../store.js';
import { encodePairingCode, decodePairingCode } from '../sync.js';

test('Siklus harian 07:00 WIB (00:00 UTC) berpindah tepat jam 07:00 pagi WIB', () => {
  // 2 Des 2026 jam 01:00 WIB -> masih ikut siklus 1 Des!
  const jamSatuPagiWib = Date.parse('2026-12-02T01:00:00+07:00');
  assert.equal(getCycleKey(jamSatuPagiWib, 0), '2026-12-01');

  // 2 Des 2026 jam 06:59:59 WIB -> masih siklus 1 Des
  const sebelumTujuhWib = Date.parse('2026-12-02T06:59:59+07:00');
  assert.equal(getCycleKey(sebelumTujuhWib, 0), '2026-12-01');

  // 2 Des 2026 tepat jam 07:00:00 WIB -> berganti ke siklus 2 Des!
  const tepatTujuhWib = Date.parse('2026-12-02T07:00:00+07:00');
  assert.equal(getCycleKey(tepatTujuhWib, 0), '2026-12-02');

  // Cek hitung mundur pada jam 01:00 WIB -> tersisa tepat 6 jam
  const info = getNextResetInfo(jamSatuPagiWib, 0);
  assert.equal(info.hours, 6);
  assert.equal(info.minutes, 0);
});

test('Progres sub-task harian & streak berurutan dihitung akurat', () => {
  const project = normalizeProject({
    id: 'p1',
    name: 'Monad',
    hasDaily: true,
    dailyTasks: [
      { id: 't1', title: 'Faucet' },
      { id: 't2', title: 'Swap' },
    ],
  });

  // Baru selesai 1 dari 2 sub-task -> belum selesai penuh
  const partial = getProjectDailyProgress(project, { done: false, completedTasks: ['t1'] });
  assert.equal(partial.done, false);
  assert.equal(partial.completed, 1);
  assert.equal(partial.total, 2);

  // Selesai keduanya -> selesai penuh
  const full = getProjectDailyProgress(project, { done: false, completedTasks: ['t1', 't2'] });
  assert.equal(full.done, true);

  // Streak 3 hari berturut-turut (walau hari ini belum dikerjakan, streak kemarin tetap terjaga)
  const logs = {
    '2026-11-29': { done: true, completedTasks: ['t1', 't2'] },
    '2026-11-30': { done: true, completedTasks: ['t1', 't2'] },
    '2026-12-01': { done: true, completedTasks: ['t1', 't2'] },
  };
  assert.equal(computeStreak(project, logs, '2026-12-02'), 3);
});

test('Deteksi otomatis garapan "Perlu Di-update" pada akhir bulan', () => {
  const staleProject = normalizeProject({
    id: 'p2',
    name: 'Grass',
    status: 'live',
    hasDaily: false,
    createdAt: Date.parse('2026-11-01T08:00:00+07:00'),
    lastCheckedKey: '2026-11-20',
  });

  const check = evaluateNeedsUpdate(staleProject, {}, '2026-11-30', 7, 0);
  assert.equal(check.needsUpdate, true);
  assert.equal(check.idleDays, 10);

  // Garapan yang sudah Ended tidak boleh masuk daftar Perlu Update
  const endedProject = { ...staleProject, status: 'ended' };
  const endedCheck = evaluateNeedsUpdate(endedProject, {}, '2026-11-30', 7, 0);
  assert.equal(endedCheck.needsUpdate, false);
});

test('Smart merge dua perangkat (HP & Laptop) tidak saling menimpa perubahan berbeda', () => {
  const laptopState = {
    version: 1,
    projects: [
      normalizeProject({ id: 'p1', name: 'Monad', progressNote: '100 XP', updatedAt: 1000 }),
      normalizeProject({ id: 'p2', name: 'Abstract', progressNote: 'Baru ditambah di Laptop', updatedAt: 3000 }),
    ],
    dailyLogs: {
      p1: { '2026-12-01': { done: false, completedTasks: [], note: '', updatedAt: 1000 } },
    },
    settings: { resetHourUTC: 0, staleDays: 7, theme: 'dark', updatedAt: 1000 },
  };

  const hpState = {
    version: 1,
    projects: [
      normalizeProject({ id: 'p1', name: 'Monad', progressNote: '250 XP (update dari HP)', updatedAt: 2500 }),
    ],
    dailyLogs: {
      p1: { '2026-12-01': { done: true, completedTasks: [], note: 'Done di HP', updatedAt: 2600 } },
    },
    settings: { resetHourUTC: 0, staleDays: 7, theme: 'dark', updatedAt: 1000 },
  };

  const merged = mergeStates(laptopState, hpState);
  assert.equal(merged.projects.length, 2);
  const p1 = merged.projects.find((p) => p.id === 'p1');
  assert.equal(p1.progressNote, '250 XP (update dari HP)');
  assert.equal(merged.dailyLogs.p1['2026-12-01'].done, true);

  // Cek rekap bulanan dari hasil merge
  const recap = buildMonthlyRecap(merged.projects, merged.dailyLogs, '2026-12', '2026-12-01', 7, 0);
  assert.equal(recap.counts.live, 2);
});

test('Encode & decode kode pairing HP bekerja akurat', () => {
  const cfg = {
    supabaseUrl: 'https://contohproject.supabase.co/',
    supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.test',
    syncCode: 'garapan-kita-2026',
  };
  const encoded = encodePairingCode(cfg);
  assert.ok(encoded.startsWith('AIRDROP-SYNC:'));
  const decoded = decodePairingCode(encoded);
  assert.equal(decoded.supabaseUrl, 'https://contohproject.supabase.co');
  assert.equal(decoded.supabaseAnonKey, cfg.supabaseAnonKey);
  assert.equal(decoded.syncCode, 'garapan-kita-2026');
});
