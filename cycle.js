// @antigravity-doc:start
// File        : cycle.js (Core Logic)
// Peran       : Logika siklus harian 07:00 WIB (00:00 UTC), deteksi "Perlu Update", streak, & rekap bulanan.
// Fungsi/Class: getCycleKey, isValidDateKey, parseDateKeyUTC, addDaysKey, diffDaysKey, getNextResetInfo
// Mengimpor   : -
// Dipakai Oleh: app.js, store.js, tests/airdrop.test.js
// @antigravity-doc:end

// Logika siklus harian 07:00 WIB (00:00 UTC), deteksi "Perlu Update", streak, & rekap bulanan.

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * Menghasilkan kunci tanggal siklus 'YYYY-MM-DD' berdasarkan jam reset UTC.
 * Default resetHourUTC = 0 -> tepat 00:00 UTC = 07:00 WIB.
 * Contoh: 2 Des jam 01:00 WIB (1 Des 18:00 UTC) -> masih siklus '2026-12-01'.
 *         2 Des jam 07:00 WIB (2 Des 00:00 UTC) -> masuk siklus '2026-12-02'.
 */
export function getCycleKey(nowMs = Date.now(), resetHourUTC = 0) {
  const shifted = new Date(nowMs - resetHourUTC * HOUR_MS);
  return shifted.toISOString().slice(0, 10);
}

export function isValidDateKey(key) {
  return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key);
}

export function parseDateKeyUTC(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDaysKey(key, deltaDays) {
  const ms = parseDateKeyUTC(key) + deltaDays * DAY_MS;
  return new Date(ms).toISOString().slice(0, 10);
}

export function diffDaysKey(fromKey, toKey) {
  if (!isValidDateKey(fromKey) || !isValidDateKey(toKey)) return null;
  return Math.round((parseDateKeyUTC(toKey) - parseDateKeyUTC(fromKey)) / DAY_MS);
}

/**
 * Sisa waktu menuju jam reset berikutnya (default 00:00 UTC / 07:00 WIB).
 */
export function getNextResetInfo(nowMs = Date.now(), resetHourUTC = 0) {
  const shiftedMs = nowMs - resetHourUTC * HOUR_MS;
  const shiftedDate = new Date(shiftedMs);
  const nextUtcMidnightShifted = Date.UTC(
    shiftedDate.getUTCFullYear(),
    shiftedDate.getUTCMonth(),
    shiftedDate.getUTCDate() + 1,
    0, 0, 0, 0
  );
  const nextResetMs = nextUtcMidnightShifted + resetHourUTC * HOUR_MS;
  const remainingMs = Math.max(0, nextResetMs - nowMs);
  const hours = Math.floor(remainingMs / HOUR_MS);
  const minutes = Math.floor((remainingMs % HOUR_MS) / 60_000);
  const seconds = Math.floor((remainingMs % 60_000) / 1000);
  return {
    cycleKey: getCycleKey(nowMs, resetHourUTC),
    nextResetMs,
    remainingMs,
    hours,
    minutes,
    seconds,
    label: `${hours}j ${String(minutes).padStart(2, '0')}m`,
  };
}

/**
 * Mengecek apakah sebuah garapan selesai pada tanggal siklus tertentu.
 */
export function isProjectDoneOnDate(project, logEntry) {
  if (!logEntry) return false;
  const tasks = Array.isArray(project.dailyTasks) && project.dailyTasks.length > 0
    ? project.dailyTasks
    : null;
  if (!tasks) {
    return Boolean(logEntry.done);
  }
  if (logEntry.done) return true;
  const doneIds = Array.isArray(logEntry.completedTasks) ? logEntry.completedTasks : [];
  return tasks.every((t) => doneIds.includes(t.id));
}

/**
 * Menghitung progres sub-task harian untuk sebuah garapan pada tanggal tertentu.
 */
export function getProjectDailyProgress(project, logEntry) {
  const tasks = Array.isArray(project.dailyTasks) && project.dailyTasks.length > 0
    ? project.dailyTasks
    : [];
  if (tasks.length === 0) {
    const done = Boolean(logEntry?.done);
    return { done, completed: done ? 1 : 0, total: 1, hasSubtasks: false };
  }
  const doneIds = new Set(logEntry?.completedTasks || []);
  const completed = logEntry?.done
    ? tasks.length
    : tasks.filter((t) => doneIds.has(t.id)).length;
  return {
    done: completed >= tasks.length,
    completed,
    total: tasks.length,
    hasSubtasks: true,
  };
}

/**
 * Menghitung streak berturut-turut sampai hari ini (atau kemarin jika hari ini belum dikerjakan).
 */
export function computeStreak(project, logsByProject = {}, todayKey) {
  let streak = 0;
  let cursor = todayKey;
  if (!isProjectDoneOnDate(project, logsByProject[cursor])) {
    cursor = addDaysKey(todayKey, -1);
  }
  while (streak < 3650) {
    const entry = logsByProject[cursor];
    if (isProjectDoneOnDate(project, entry)) {
      streak++;
      cursor = addDaysKey(cursor, -1);
    } else {
      break;
    }
  }
  return streak;
}

/**
 * Mencari tanggal aktivitas terakhir sebuah garapan (dari daily log atau tanggal update manual).
 */
export function getLastActivityKey(project, logsByProject = {}, resetHourUTC = 0) {
  let latestLogKey = null;
  for (const [dateKey, entry] of Object.entries(logsByProject)) {
    if (!isValidDateKey(dateKey)) continue;
    const hasActivity = Boolean(
      entry?.done ||
      (Array.isArray(entry?.completedTasks) && entry.completedTasks.length > 0) ||
      (entry?.note && entry.note.trim().length > 0)
    );
    if (hasActivity && (!latestLogKey || dateKey > latestLogKey)) {
      latestLogKey = dateKey;
    }
  }
  const touchKey = project.lastCheckedKey || (project.lastCheckedAt ? getCycleKey(project.lastCheckedAt, resetHourUTC) : null);
  const createdKey = project.createdAt ? getCycleKey(project.createdAt, resetHourUTC) : null;

  const candidates = [latestLogKey, touchKey, createdKey].filter(isValidDateKey);
  if (candidates.length === 0) return null;
  return candidates.sort().at(-1);
}

/**
 * Menentukan apakah garapan "Perlu Di-update / Dicek":
 * 1. Ditandai manual `needsUpdate: true` (misal ada task baru / pengumuman bind wallet)
 * 2. Status masih aktif ('live', 'waitlist', 'snapshot', 'claimable') tapi sudah >= staleDays hari tidak disentuh
 * 3. Punya deadline <= 5 hari lagi (atau sudah lewat tapi status belum diubah)
 */
export function evaluateNeedsUpdate(project, logsByProject = {}, todayKey, staleDays = 7, resetHourUTC = 0) {
  if (project.deletedAt) {
    return { needsUpdate: false, reasons: [], idleDays: 0, lastActiveKey: null };
  }
  const activeStatuses = new Set(['live', 'waitlist', 'snapshot', 'claimable']);
  const lastActiveKey = getLastActivityKey(project, logsByProject, resetHourUTC);
  const idleDays = lastActiveKey ? Math.max(0, diffDaysKey(lastActiveKey, todayKey)) : 0;

  if (!activeStatuses.has(project.status)) {
    return { needsUpdate: false, reasons: [], idleDays, lastActiveKey };
  }

  const reasons = [];
  if (project.needsUpdate) {
    reasons.push(project.updateReason?.trim() || 'Ditandai perlu update');
  }
  if (project.status === 'claimable') {
    reasons.push('Siap klaim / cek alokasi!');
  }
  if (isValidDateKey(project.deadline)) {
    const daysLeft = diffDaysKey(todayKey, project.deadline);
    if (daysLeft < 0) {
      reasons.push(`Deadline lewat ${Math.abs(daysLeft)} hari lalu (${project.deadline})`);
    } else if (daysLeft <= 5) {
      reasons.push(daysLeft === 0 ? 'Deadline HARI INI!' : `Deadline ${daysLeft} hari lagi`);
    }
  }
  const threshold = project.hasDaily ? Math.min(staleDays, 3) : staleDays;
  if (idleDays >= threshold) {
    reasons.push(`${idleDays} hari belum di-update`);
  }

  return {
    needsUpdate: reasons.length > 0,
    reasons,
    idleDays,
    lastActiveKey,
  };
}

/**
 * Menghasilkan daftar tanggal 'YYYY-MM-DD' dalam satu bulan ('YYYY-MM').
 */
export function getMonthDateKeys(monthPrefix) {
  const [y, m] = monthPrefix.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const keys = [];
  for (let d = 1; d <= daysInMonth; d++) {
    keys.push(`${monthPrefix}-${String(d).padStart(2, '0')}`);
  }
  return keys;
}

/**
 * Menyusun ringkasan rekap bulanan (untuk akhir bulan: mana yang masih live, perlu update, konsistensi harian, modal vs cuan).
 */
export function buildMonthlyRecap(projects, dailyLogs, monthPrefix, todayKey, staleDays = 7, resetHourUTC = 0) {
  const activeProjects = projects.filter((p) => !p.deletedAt);
  const dateKeys = getMonthDateKeys(monthPrefix);
  const validKeysUpToToday = dateKeys.filter((k) => k <= todayKey);

  const dailyProjects = activeProjects.filter((p) => p.hasDaily && p.status === 'live');

  const heatmap = dateKeys.map((dateKey) => {
    let doneCount = 0;
    const totalCount = dailyProjects.length;
    for (const p of dailyProjects) {
      const entry = dailyLogs[p.id]?.[dateKey];
      if (isProjectDoneOnDate(p, entry)) doneCount++;
    }
    const isFuture = dateKey > todayKey;
    const ratio = !isFuture && totalCount > 0 ? doneCount / totalCount : 0;
    return { dateKey, day: Number(dateKey.slice(8, 10)), doneCount, totalCount, ratio, isFuture };
  });

  let totalPossibleChecks = 0;
  let totalDoneChecks = 0;
  for (const cell of heatmap) {
    if (!cell.isFuture) {
      totalPossibleChecks += cell.totalCount;
      totalDoneChecks += cell.doneCount;
    }
  }
  const consistencyPct = totalPossibleChecks > 0
    ? Math.round((totalDoneChecks / totalPossibleChecks) * 100)
    : 0;

  const projectRows = activeProjects.map((p) => {
    const pLogs = dailyLogs[p.id] || {};
    let daysDoneInMonth = 0;
    for (const k of dateKeys) {
      if (isProjectDoneOnDate(p, pLogs[k])) daysDoneInMonth++;
    }
    const check = evaluateNeedsUpdate(p, pLogs, todayKey, staleDays, resetHourUTC);
    return {
      project: p,
      daysDoneInMonth,
      eligibleDays: validKeysUpToToday.length,
      ...check,
    };
  });

  const counts = {
    live: activeProjects.filter((p) => p.status === 'live').length,
    waitlist: activeProjects.filter((p) => p.status === 'waitlist').length,
    snapshot: activeProjects.filter((p) => p.status === 'snapshot').length,
    claimable: activeProjects.filter((p) => p.status === 'claimable').length,
    landed: activeProjects.filter((p) => p.status === 'landed').length,
    ended: activeProjects.filter((p) => p.status === 'ended').length,
    needsUpdate: projectRows.filter((r) => r.needsUpdate).length,
  };

  let totalCostUsd = 0;
  let totalRewardUsd = 0;
  for (const p of activeProjects) {
    totalCostUsd += Number(p.costUsd || 0);
    if (p.status === 'landed' || Number(p.rewardUsd) > 0) {
      totalRewardUsd += Number(p.rewardUsd || 0);
    }
  }

  return {
    monthPrefix,
    counts,
    consistencyPct,
    totalDoneChecks,
    totalPossibleChecks,
    totalCostUsd: Math.round(totalCostUsd * 100) / 100,
    totalRewardUsd: Math.round(totalRewardUsd * 100) / 100,
    netUsd: Math.round((totalRewardUsd - totalCostUsd) * 100) / 100,
    heatmap,
    projectRows,
  };
}
