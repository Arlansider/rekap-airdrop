// @antigravity-doc:start
// File        : app.js (Core Logic)
// Peran       : Aplikasi Utama HunterDrop — Rekap Garapan Airdrop Harian & Bulanan
// Fungsi/Class: isRunningStandalone, updateInstallBar, triggerInstallApp, esc, formatDateIndo, formatMonthIndo
// Mengimpor   : cycle.js, store.js, sync.js
// Dipakai Oleh: index.html
// @antigravity-doc:end

// Aplikasi Utama HunterDrop — Rekap Garapan Airdrop Harian & Bulanan
import {
  getCycleKey,
  addDaysKey,
  diffDaysKey,
  getNextResetInfo,
  getProjectDailyProgress,
  computeStreak,
  evaluateNeedsUpdate,
  buildMonthlyRecap,
} from './cycle.js';

import {
  STATUS_META,
  CATEGORY_META,
  PRIORITY_META,
  uid,
  getState,
  getActiveProjects,
  subscribe,
  addProject,
  updateProject,
  markProjectCheckedToday,
  deleteProject,
  getLogEntry,
  toggleProjectDailyDone,
  toggleSubtaskDone,
  setDailyNote,
  updateSettings,
  importStateJson,
  loadSampleProjects,
} from './store.js';

import {
  SUPABASE_SQL_SETUP,
  getSyncConfig,
  getSyncStatus,
  isSyncConfigured,
  saveSyncConfig,
  disconnectSync,
  encodePairingCode,
  decodePairingCode,
  onSyncStatus,
  syncNow,
  scheduleAutoSync,
} from './sync.js';

// State Tampilan (UI)
const ui = {
  tab: 'today', // 'today' | 'projects' | 'recap' | 'sync'
  selectedDateKey: getCycleKey(Date.now(), getState().settings.resetHourUTC),
  todayFilter: 'pending', // 'pending' | 'all' | 'done'
  projectStatusFilter: 'active', // 'active' | 'live' | 'needs_update' | 'waiting' | 'landed' | 'ended' | 'all'
  projectCategoryFilter: 'all',
  projectWalletFilter: 'all',
  searchQuery: '',
  recapMonth: getCycleKey(Date.now(), getState().settings.resetHourUTC).slice(0, 7),
  editingSubtasks: [],
};

let lastKnownTodayKey = getCycleKey(Date.now(), getState().settings.resetHourUTC);
let deferredInstallPrompt = null;
let installBannerDismissed = false;

function isRunningStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function updateInstallBar() {
  const bar = document.getElementById('install-bar');
  if (!bar) return;
  bar.hidden = !deferredInstallPrompt || installBannerDismissed || isRunningStandalone();
}

async function triggerInstallApp() {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const { outcome } = await deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('🎉 HunterDrop sedang dipasang ke layar utama HP!');
      deferredInstallPrompt = null;
    }
    updateInstallBar();
    if (ui.tab === 'sync') renderMain();
    return;
  }
  if (isRunningStandalone()) {
    showToast('✅ Aplikasi sudah terpasang di layar utama!');
    return;
  }
  alert(
    'Cara pasang di layar utama HP:\n\n' +
    '• Android (Chrome): Ketuk ikon titik tiga (⋮) di pojok kanan atas browser → pilih "Tambahkan ke layar utama" atau "Instal aplikasi".\n' +
    '• iPhone (Safari): Ketuk ikon Bagikan (⬆️) di bawah → pilih "Tambahkan ke Layar Utama".'
  );
}

// Helper keamanan HTML
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const MONTHS_ID = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const DAYS_SHORT_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

function formatDateIndo(dateKey) {
  if (!dateKey) return '-';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayName = DAYS_SHORT_ID[dt.getUTCDay()];
  return `${dayName}, ${d} ${MONTHS_ID[m - 1].slice(0, 3)} ${y}`;
}

function formatMonthIndo(monthPrefix) {
  const [y, m] = monthPrefix.split('-').map(Number);
  return `${MONTHS_ID[m - 1]} ${y}`;
}

function shiftMonth(monthPrefix, delta) {
  const [y, m] = monthPrefix.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatIdleLabel(idleDays, lastActiveKey) {
  if (!lastActiveKey) return 'Belum ada aktivitas';
  if (idleDays <= 0) return 'Di-update hari ini';
  if (idleDays === 1) return 'Kemarin';
  return `${idleDays} hari lalu`;
}

let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 2600);
}

// Terapkan tema
function applyTheme() {
  const theme = getState().settings.theme || 'dark';
  document.documentElement.setAttribute('data-theme', theme);
  const btn = document.getElementById('btn-theme-toggle');
  if (btn) btn.textContent = theme === 'dark' ? '🌙' : '☀️';
  const meta = document.getElementById('meta-theme-color');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0b1120' : '#ffffff');
}

// Update header jam reset & indikator sinkronisasi
function updateHeaderBar() {
  const { settings, dailyLogs } = getState();
  const projects = getActiveProjects();
  const resetInfo = getNextResetInfo(Date.now(), settings.resetHourUTC);
  const todayKey = resetInfo.cycleKey;

  // Jika siklus berganti otomatis (lewat jam 07:00 WIB), geser tanggal aktif ke hari baru
  if (todayKey !== lastKnownTodayKey) {
    if (ui.selectedDateKey === lastKnownTodayKey) {
      ui.selectedDateKey = todayKey;
    }
    lastKnownTodayKey = todayKey;
  }

  const wibHour = (settings.resetHourUTC + 7) % 24;
  const wibLabel = `${String(wibHour).padStart(2, '0')}:00 WIB`;
  const headerSub = document.getElementById('reset-header-info');
  if (headerSub) {
    headerSub.textContent = `Reset ${wibLabel} · ${resetInfo.label} lagi`;
  }

  // Hitung badge sisa daily hari ini
  const dailyProjects = projects.filter((p) => p.hasDaily && p.status === 'live');
  const remainingToday = dailyProjects.filter(
    (p) => !getProjectDailyProgress(p, dailyLogs[p.id]?.[todayKey]).done
  ).length;

  // Hitung badge garapan perlu update
  const needsUpdateCount = projects.filter(
    (p) => evaluateNeedsUpdate(p, dailyLogs[p.id] || {}, todayKey, settings.staleDays, settings.resetHourUTC).needsUpdate
  ).length;

  for (const id of ['badge-today-desktop', 'badge-today-mobile']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(remainingToday);
      el.hidden = remainingToday === 0;
    }
  }
  for (const id of ['badge-projects-desktop', 'badge-projects-mobile']) {
    const el = document.getElementById(id);
    if (el) {
      el.textContent = String(needsUpdateCount);
      el.hidden = needsUpdateCount === 0;
    }
  }

  // Update status sinkronisasi (ringkas agar rapi di layar HP)
  const syncSt = getSyncStatus();
  const dot = document.getElementById('header-sync-dot');
  const txt = document.getElementById('header-sync-text');
  if (dot && txt) {
    dot.className = 'sync-dot';
    if (syncSt.state === 'ok') {
      dot.classList.add('ok');
      txt.textContent = 'Cloud';
    } else if (syncSt.state === 'syncing') {
      dot.classList.add('syncing');
      txt.textContent = 'Sinkron...';
    } else if (syncSt.state === 'error') {
      dot.classList.add('error');
      txt.textContent = 'Gagal';
    } else if (syncSt.state === 'idle') {
      txt.textContent = 'Siap';
    } else {
      txt.textContent = 'Lokal';
    }
  }
}

function setActiveTab(tabName) {
  ui.tab = tabName;
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  renderMain();
}

// =========================================================
// RENDER TAB 1: HARI INI (DAILY TASKS)
// =========================================================
function renderTodayView(container) {
  const { settings, dailyLogs } = getState();
  const resetInfo = getNextResetInfo(Date.now(), settings.resetHourUTC);
  const todayKey = resetInfo.cycleKey;
  const dateKey = ui.selectedDateKey;
  const isToday = dateKey === todayKey;

  const allProjects = getActiveProjects();
  const dailyProjects = allProjects.filter((p) => p.hasDaily && p.status === 'live');
  const needsUpdateList = allProjects.filter(
    (p) => evaluateNeedsUpdate(p, dailyLogs[p.id] || {}, todayKey, settings.staleDays, settings.resetHourUTC).needsUpdate
  );

  let doneCount = 0;
  const enriched = dailyProjects.map((p) => {
    const entry = getLogEntry(p.id, dateKey);
    const prog = getProjectDailyProgress(p, entry);
    if (prog.done) doneCount++;
    const streak = computeStreak(p, dailyLogs[p.id] || {}, todayKey);
    return { project: p, entry, prog, streak };
  });

  const totalCount = dailyProjects.length;
  const pendingCount = totalCount - doneCount;
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;

  const filtered = enriched.filter((item) => {
    if (ui.todayFilter === 'pending') return !item.prog.done;
    if (ui.todayFilter === 'done') return item.prog.done;
    return true;
  });

  const wibHour = (settings.resetHourUTC + 7) % 24;
  const wibStr = `${String(wibHour).padStart(2, '0')}:00 WIB`;

  let html = `
    <section class="cycle-banner">
      <div class="cycle-top">
        <div class="date-nav">
          <button type="button" data-action="prev-day" title="Hari Sebelumnya">◀</button>
          <span class="date-current">
            ${isToday ? '⚡ Siklus Hari Ini · ' : ''}${esc(formatDateIndo(dateKey))}
          </span>
          <button type="button" data-action="next-day" ${dateKey >= todayKey ? 'disabled style="opacity:.35"' : ''} title="Hari Berikutnya">▶</button>
          ${!isToday ? `<button type="button" data-action="go-today" style="color:var(--primary)">Hari Ini</button>` : ''}
        </div>
        <div class="countdown-chip">
          ⏱️ Reset ${esc(wibStr)} dlm <strong>${esc(resetInfo.label)}</strong>
        </div>
      </div>

      <div class="progress-wrap">
        <div class="progress-labels">
          <span>
            <strong>${doneCount} / ${totalCount}</strong> garapan selesai
            ${totalCount > 0 ? (pendingCount === 0 ? ' · 🎉 Beres semua!' : ` · <strong>${pendingCount}</strong> belum digarap`) : ''}
          </span>
          <strong>${pct}%</strong>
        </div>
        <div class="progress-bar">
          <div class="progress-fill" style="width:${pct}%"></div>
        </div>
      </div>
    </section>
  `;

  if (needsUpdateList.length > 0) {
    html += `
      <div class="alert-banner" data-action="jump-needs-update" role="button" tabindex="0">
        <div>
          <strong>⚠️ ${needsUpdateList.length} Garapan Perlu Dicek / Di-update!</strong>
          <div style="font-size:0.8rem;color:var(--text-muted)">
            Ada garapan yang lama belum disentuh, claimable, atau punya pengumuman/deadline.
          </div>
        </div>
        <span class="btn btn-warn btn-sm">Cek Sekarang →</span>
      </div>
    `;
  }

  if (allProjects.length === 0) {
    html += `
      <div class="empty-state">
        <div class="empty-icon">🪂</div>
        <h3>Belum Ada Garapan Airdrop</h3>
        <p>Gantikan catatan Notepad harianmu! Tambahkan project airdrop pertamamu atau muat contoh garapan untuk melihat cara kerjanya.</p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary" data-action="open-add">＋ Tambah Garapan Pertama</button>
          <button type="button" class="btn btn-secondary" data-action="load-samples">🧪 Muat Contoh Garapan</button>
        </div>
      </div>
    `;
    container.innerHTML = html;
    return;
  }

  html += `
    <div class="toolbar">
      <div class="pill-group">
        <button type="button" class="pill ${ui.todayFilter === 'pending' ? 'active' : ''}" data-today-filter="pending">
          Belum Dikerjakan (${pendingCount})
        </button>
        <button type="button" class="pill ${ui.todayFilter === 'all' ? 'active' : ''}" data-today-filter="all">
          Semua Daily (${totalCount})
        </button>
        <button type="button" class="pill ${ui.todayFilter === 'done' ? 'active' : ''}" data-today-filter="done">
          Sudah Selesai (${doneCount})
        </button>
      </div>
    </div>
  `;

  if (dailyProjects.length === 0) {
    html += `
      <div class="empty-state">
        <div class="empty-icon">📋</div>
        <h3>Tidak Ada Garapan berstatus Live dengan Checklist Harian</h3>
        <p>Aktifkan opsi "Masukkan ke Checklist Harian" saat menambah/mengedit garapan yang masih Live.</p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary" data-action="open-add">＋ Tambah Garapan Daily</button>
        </div>
      </div>
    `;
    container.innerHTML = html;
    return;
  }

  if (filtered.length === 0) {
    html += `
      <div class="empty-state">
        <div class="empty-icon">${ui.todayFilter === 'pending' ? '🎉' : '✨'}</div>
        <h3>${ui.todayFilter === 'pending' ? 'Mantap! Semua Daily Task Hari Ini Sudah Beres!' : 'Belum ada garapan di filter ini'}</h3>
        <p>${ui.todayFilter === 'pending' ? `Checklist akan otomatis ter-reset kembali pada jam ${wibStr}.` : 'Klik tab "Semua Daily" untuk melihat seluruh daftar.'}</p>
        ${ui.todayFilter === 'pending' ? `<button type="button" class="btn btn-secondary btn-sm" data-today-filter="all">Lihat Semua yang Selesai</button>` : ''}
      </div>
    `;
    container.innerHTML = html;
    return;
  }

  html += `<div class="cards-grid two-col-desktop">`;
  for (const { project: p, entry, prog, streak } of filtered) {
    const catLabel = CATEGORY_META[p.category]?.short || p.category;
    const prioLabel = PRIORITY_META[p.priority]?.short || '';
    const doneIds = new Set(
      prog.done ? (p.dailyTasks || []).map((t) => t.id) : (entry?.completedTasks || [])
    );

    html += `
      <article class="task-card ${prog.done ? 'done' : ''}">
        <div class="card-top">
          <div class="check-main">
            <button
              type="button"
              class="big-check ${prog.done ? 'checked' : ''}"
              data-action="toggle-daily"
              data-id="${esc(p.id)}"
              aria-label="Tandai selesai ${esc(p.name)}"
            >✓</button>
            <div class="card-title-wrap">
              <h3 class="card-title">
                <span class="card-title-text">${esc(p.name)}</span>
              </h3>
              <div class="badges-row">
                <span class="badge">${esc(prioLabel)}</span>
                <span class="badge">${esc(catLabel)}</span>
                ${p.chain ? `<span class="badge">⛓️ ${esc(p.chain)}</span>` : ''}
                ${p.wallet ? `<span class="badge">👛 ${esc(p.wallet)}</span>` : ''}
                ${streak > 0 ? `<span class="badge streak">🔥 ${streak} hr</span>` : ''}
                ${prog.hasSubtasks ? `<span class="badge">${prog.completed}/${prog.total} task</span>` : ''}
              </div>
            </div>
          </div>

          <div class="card-links">
            ${p.url ? `<a class="link-btn" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Garap ↗</a>` : ''}
            ${p.faucetUrl ? `<a class="link-btn secondary" href="${esc(p.faucetUrl)}" target="_blank" rel="noopener noreferrer">Link 2 ↗</a>` : ''}
            <button type="button" class="btn-icon" style="width:32px;height:32px" data-action="edit-project" data-id="${esc(p.id)}" title="Edit Garapan">✎</button>
          </div>
        </div>

        ${
          prog.hasSubtasks
            ? `<div class="subtasks-check-list">
                ${p.dailyTasks
                  .map(
                    (t) => `
                  <button
                    type="button"
                    class="subtask-chip ${doneIds.has(t.id) ? 'done' : ''}"
                    data-action="toggle-subtask"
                    data-id="${esc(p.id)}"
                    data-task-id="${esc(t.id)}"
                  >
                    <span>${doneIds.has(t.id) ? '☑' : '☐'}</span>
                    <span>${esc(t.title)}</span>
                  </button>`
                  )
                  .join('')}
              </div>`
            : ''
        }

        <div class="daily-note-row">
          <input
            type="text"
            class="daily-note-input"
            data-daily-note="${esc(p.id)}"
            value="${esc(entry?.note || '')}"
            placeholder="Catatan progres hari ini (opsional, misal: +250 pts / tx sukses)..."
          />
        </div>
      </article>
    `;
  }
  html += `</div>`;
  container.innerHTML = html;
}

// =========================================================
// RENDER TAB 2: SEMUA GARAPAN (MASTER LIST & FILTER AKHIR BULAN)
// =========================================================
function renderProjectsView(container) {
  const { settings, dailyLogs } = getState();
  const todayKey = getCycleKey(Date.now(), settings.resetHourUTC);
  const allProjects = getActiveProjects();

  const enriched = allProjects.map((p) => {
    const check = evaluateNeedsUpdate(
      p,
      dailyLogs[p.id] || {},
      todayKey,
      settings.staleDays,
      settings.resetHourUTC
    );
    return { project: p, ...check };
  });

  const counts = {
    active: enriched.filter((x) => !['ended', 'landed'].includes(x.project.status)).length,
    live: enriched.filter((x) => x.project.status === 'live').length,
    needs_update: enriched.filter((x) => x.needsUpdate).length,
    waiting: enriched.filter((x) => ['waitlist', 'snapshot', 'claimable'].includes(x.project.status)).length,
    landed: enriched.filter((x) => x.project.status === 'landed').length,
    ended: enriched.filter((x) => x.project.status === 'ended').length,
    all: enriched.length,
  };

  const uniqueWallets = Array.from(
    new Set(allProjects.map((p) => p.wallet).filter(Boolean))
  ).sort((a, b) => a.localeCompare(b, 'id'));

  const q = ui.searchQuery.trim().toLowerCase();
  const filtered = enriched.filter(({ project: p, needsUpdate }) => {
    if (ui.projectStatusFilter === 'active' && ['ended', 'landed'].includes(p.status)) return false;
    if (ui.projectStatusFilter === 'live' && p.status !== 'live') return false;
    if (ui.projectStatusFilter === 'needs_update' && !needsUpdate) return false;
    if (ui.projectStatusFilter === 'waiting' && !['waitlist', 'snapshot', 'claimable'].includes(p.status)) return false;
    if (ui.projectStatusFilter === 'landed' && p.status !== 'landed') return false;
    if (ui.projectStatusFilter === 'ended' && p.status !== 'ended') return false;

    if (ui.projectCategoryFilter !== 'all' && p.category !== ui.projectCategoryFilter) return false;
    if (ui.projectWalletFilter !== 'all' && p.wallet !== ui.projectWalletFilter) return false;

    if (q) {
      const hay = `${p.name} ${p.chain} ${p.wallet} ${p.progressNote} ${p.notes} ${p.updateReason}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  let html = `
    <div class="toolbar">
      <div class="pill-group">
        <button type="button" class="pill ${ui.projectStatusFilter === 'active' ? 'active' : ''}" data-pstatus="active">
          Semua Berjalan (${counts.active})
        </button>
        <button type="button" class="pill ${ui.projectStatusFilter === 'live' ? 'active' : ''}" data-pstatus="live">
          🟢 Masih Live (${counts.live})
        </button>
        <button type="button" class="pill warn-pill ${ui.projectStatusFilter === 'needs_update' ? 'active' : ''}" data-pstatus="needs_update">
          ⚠️ Perlu Update (${counts.needs_update})
        </button>
        <button type="button" class="pill ${ui.projectStatusFilter === 'waiting' ? 'active' : ''}" data-pstatus="waiting">
          ⏳ Waitlist / Snapshot (${counts.waiting})
        </button>
        <button type="button" class="pill ${ui.projectStatusFilter === 'landed' ? 'active' : ''}" data-pstatus="landed">
          🏆 JP / Landing (${counts.landed})
        </button>
        <button type="button" class="pill ${ui.projectStatusFilter === 'ended' ? 'active' : ''}" data-pstatus="ended">
          💀 Ended / Abu (${counts.ended})
        </button>
      </div>
    </div>

    <div class="search-filter-row">
      <input
        type="search"
        id="project-search-input"
        class="input-search"
        placeholder="🔍 Cari nama project, chain, wallet, atau isi catatan..."
        value="${esc(ui.searchQuery)}"
      />
      <select id="project-cat-select" class="filter-select">
        <option value="all">Semua Kategori</option>
        ${Object.entries(CATEGORY_META)
          .map(
            ([k, v]) =>
              `<option value="${k}" ${ui.projectCategoryFilter === k ? 'selected' : ''}>${esc(v.label)}</option>`
          )
          .join('')}
      </select>
      <select id="project-wallet-select" class="filter-select">
        <option value="all">Semua Wallet / Akun</option>
        ${uniqueWallets
          .map(
            (w) =>
              `<option value="${esc(w)}" ${ui.projectWalletFilter === w ? 'selected' : ''}>👛 ${esc(w)}</option>`
          )
          .join('')}
      </select>
    </div>
  `;

  if (filtered.length === 0) {
    html += `
      <div class="empty-state">
        <div class="empty-icon">🗂️</div>
        <h3>Tidak ada garapan yang cocok dengan filter ini</h3>
        <p>Coba ubah filter status di atas atau tambahkan garapan baru.</p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary" data-action="open-add">＋ Tambah Garapan</button>
          ${ui.projectStatusFilter !== 'all' ? `<button type="button" class="btn btn-secondary" data-pstatus="all">Tampilkan Semua (${counts.all})</button>` : ''}
        </div>
      </div>
    `;
    container.innerHTML = html;
    bindSearchInputs();
    return;
  }

  html += `<div class="cards-grid two-col-desktop" id="projects-cards-container">`;
  html += renderProjectCardsMarkup(filtered);
  html += `</div>`;
  container.innerHTML = html;
  bindSearchInputs();
}

function renderProjectCardsMarkup(list) {
  return list
    .map(({ project: p, needsUpdate, reasons, idleDays, lastActiveKey }) => {
      const st = STATUS_META[p.status] || STATUS_META.live;
      const cat = CATEGORY_META[p.category]?.short || p.category;
      const prio = PRIORITY_META[p.priority]?.short || '';
      const idleText = formatIdleLabel(idleDays, lastActiveKey);

      return `
        <article class="project-card ${needsUpdate ? 'needs-update' : ''}">
          <div class="card-top">
            <div class="card-title-wrap">
              <h3 class="card-title">
                <span>${esc(p.name)}</span>
                <span class="badge status-${esc(p.status)}">${st.icon} ${esc(st.label)}</span>
              </h3>
              <div class="badges-row">
                <span class="badge">${esc(prio)}</span>
                <span class="badge">${esc(cat)}</span>
                ${p.chain ? `<span class="badge">⛓️ ${esc(p.chain)}</span>` : ''}
                ${p.wallet ? `<span class="badge">👛 ${esc(p.wallet)}</span>` : ''}
                ${p.hasDaily ? `<span class="badge">⚡ Daily</span>` : ''}
                <span class="badge ${idleDays >= 7 ? 'warn' : idleDays <= 1 ? 'fresh' : ''}">
                  🕒 ${esc(idleText)}
                </span>
              </div>
            </div>

            <div class="card-links">
              ${p.url ? `<a class="link-btn" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">Buka ↗</a>` : ''}
              ${p.faucetUrl ? `<a class="link-btn secondary" href="${esc(p.faucetUrl)}" target="_blank" rel="noopener noreferrer">Link 2 ↗</a>` : ''}
            </div>
          </div>

          ${
            p.progressNote
              ? `<div style="margin-top:9px;font-size:0.84rem;font-weight:600;color:var(--info)">📈 Progres: ${esc(p.progressNote)}</div>`
              : ''
          }

          ${
            p.deadline
              ? `<div style="margin-top:5px;font-size:0.8rem;color:var(--text-muted)">📅 Target / Deadline: <strong>${esc(formatDateIndo(p.deadline))}</strong></div>`
              : ''
          }

          ${
            p.costUsd > 0 || p.rewardUsd > 0
              ? `<div class="badges-row" style="margin-top:8px">
                  ${p.costUsd > 0 ? `<span class="badge">💸 Modal: $${p.costUsd}</span>` : ''}
                  ${p.rewardUsd > 0 ? `<span class="badge status-landed">🏆 Hasil JP: $${p.rewardUsd}</span>` : ''}
                </div>`
              : ''
          }

          ${
            needsUpdate && reasons.length > 0
              ? `<div class="update-reason-box">⚠️ <strong>Perlu perhatian:</strong> ${esc(reasons.join(' · '))}</div>`
              : ''
          }

          ${p.notes ? `<div class="card-notes">${esc(p.notes)}</div>` : ''}

          <div class="card-footer-actions">
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <select class="quick-status-select" data-quick-status="${esc(p.id)}" aria-label="Ubah status cepat">
                ${Object.entries(STATUS_META)
                  .map(
                    ([k, v]) =>
                      `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v.icon} ${esc(v.label)}</option>`
                  )
                  .join('')}
              </select>
              ${
                needsUpdate || idleDays > 0
                  ? `<button type="button" class="btn btn-secondary btn-sm" data-action="mark-checked" data-id="${esc(p.id)}" title="Tandai sudah dicek/di-update hari ini">✓ Sudah Cek</button>`
                  : ''
              }
            </div>

            <div style="display:flex;gap:6px">
              <button type="button" class="btn btn-secondary btn-sm" data-action="edit-project" data-id="${esc(p.id)}">✎ Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-action="delete-project" data-id="${esc(p.id)}">Hapus</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');
}

function bindSearchInputs() {
  const searchEl = document.getElementById('project-search-input');
  if (searchEl) {
    searchEl.addEventListener('input', (e) => {
      ui.searchQuery = e.target.value;
      // Render ulang kartu saja agar kursor ketikan tidak lepas
      const { settings, dailyLogs } = getState();
      const todayKey = getCycleKey(Date.now(), settings.resetHourUTC);
      const q = ui.searchQuery.trim().toLowerCase();
      const filtered = getActiveProjects()
        .map((p) => ({
          project: p,
          ...evaluateNeedsUpdate(p, dailyLogs[p.id] || {}, todayKey, settings.staleDays, settings.resetHourUTC),
        }))
        .filter(({ project: p, needsUpdate }) => {
          if (ui.projectStatusFilter === 'active' && ['ended', 'landed'].includes(p.status)) return false;
          if (ui.projectStatusFilter === 'live' && p.status !== 'live') return false;
          if (ui.projectStatusFilter === 'needs_update' && !needsUpdate) return false;
          if (ui.projectStatusFilter === 'waiting' && !['waitlist', 'snapshot', 'claimable'].includes(p.status)) return false;
          if (ui.projectStatusFilter === 'landed' && p.status !== 'landed') return false;
          if (ui.projectStatusFilter === 'ended' && p.status !== 'ended') return false;
          if (ui.projectCategoryFilter !== 'all' && p.category !== ui.projectCategoryFilter) return false;
          if (ui.projectWalletFilter !== 'all' && p.wallet !== ui.projectWalletFilter) return false;
          if (q) {
            const hay = `${p.name} ${p.chain} ${p.wallet} ${p.progressNote} ${p.notes} ${p.updateReason}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        });
      const cardsBox = document.getElementById('projects-cards-container');
      if (cardsBox) {
        cardsBox.innerHTML =
          filtered.length > 0
            ? renderProjectCardsMarkup(filtered)
            : `<div class="empty-state" style="grid-column:1/-1"><p>Tidak ada hasil untuk "${esc(ui.searchQuery)}"</p></div>`;
      }
    });
  }

  const catEl = document.getElementById('project-cat-select');
  if (catEl) {
    catEl.addEventListener('change', (e) => {
      ui.projectCategoryFilter = e.target.value;
      renderMain();
    });
  }

  const walEl = document.getElementById('project-wallet-select');
  if (walEl) {
    walEl.addEventListener('change', (e) => {
      ui.projectWalletFilter = e.target.value;
      renderMain();
    });
  }
}

// =========================================================
// RENDER TAB 3: REKAP BULANAN & AUDIT AKHIR BULAN
// =========================================================
function renderRecapView(container) {
  const { settings, dailyLogs } = getState();
  const todayKey = getCycleKey(Date.now(), settings.resetHourUTC);
  const projects = getActiveProjects();
  const recap = buildMonthlyRecap(
    projects,
    dailyLogs,
    ui.recapMonth,
    todayKey,
    settings.staleDays,
    settings.resetHourUTC
  );

  const netSign = recap.netUsd >= 0 ? '+' : '-';
  const netAbs = Math.abs(recap.netUsd);

  let html = `
    <div class="toolbar">
      <div class="date-nav">
        <button type="button" data-action="prev-month">◀</button>
        <span class="date-current">📊 Rekap ${esc(formatMonthIndo(ui.recapMonth))}</span>
        <button type="button" data-action="next-month">▶</button>
      </div>

      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="btn btn-secondary btn-sm" data-action="copy-text-recap">
          📋 Salin Teks Rekapan
        </button>
        <button type="button" class="btn btn-secondary btn-sm" data-action="export-csv">
          📥 Unduh CSV (Excel)
        </button>
      </div>
    </div>

    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-label">🟢 Garapan Masih Live</div>
        <div class="stat-value" style="color:var(--primary)">${recap.counts.live}</div>
        <div class="stat-sub">+ ${recap.counts.waitlist + recap.counts.snapshot + recap.counts.claimable} Waitlist/Snapshot</div>
      </div>

      <div class="stat-card" style="cursor:pointer" data-action="jump-needs-update">
        <div class="stat-label">⚠️ Perlu Di-update</div>
        <div class="stat-value" style="color:${recap.counts.needsUpdate > 0 ? 'var(--warn)' : 'var(--text)'}">
          ${recap.counts.needsUpdate}
        </div>
        <div class="stat-sub">${recap.counts.needsUpdate > 0 ? 'Klik untuk langsung cek →' : 'Semua garapan terpantau aman'}</div>
      </div>

      <div class="stat-card">
        <div class="stat-label">🔥 Konsistensi Daily</div>
        <div class="stat-value">${recap.consistencyPct}%</div>
        <div class="stat-sub">${recap.totalDoneChecks} centang selesai bulan ini</div>
      </div>

      <div class="stat-card">
        <div class="stat-label">🏆 Rekap JP vs Modal</div>
        <div class="stat-value" style="color:${recap.netUsd >= 0 ? 'var(--gold)' : 'var(--danger)'}">
          ${netSign}$${netAbs}
        </div>
        <div class="stat-sub">JP $${recap.totalRewardUsd} · Modal $${recap.totalCostUsd}</div>
      </div>
    </div>

    <!-- Kalender Heatmap Harian -->
    <section class="section-card">
      <div class="section-header">
        <div>
          <h3 class="section-title">Kalender Ketekunan Harian (${esc(formatMonthIndo(ui.recapMonth))})</h3>
          <div style="font-size:0.78rem;color:var(--text-muted)">Klik kotak tanggal untuk melihat/mengedit checklist hari tersebut.</div>
        </div>
      </div>
      <div class="heatmap-grid">
        ${recap.heatmap
          .map((cell) => {
            let lvl = '';
            if (!cell.isFuture && cell.totalCount > 0) {
              if (cell.ratio >= 1) lvl = 'lvl-3';
              else if (cell.ratio >= 0.5) lvl = 'lvl-2';
              else if (cell.ratio > 0) lvl = 'lvl-1';
            }
            const isToday = cell.dateKey === todayKey;
            return `
              <div
                class="heat-cell ${lvl} ${cell.isFuture ? 'future' : ''} ${isToday ? 'today-ring' : ''}"
                ${!cell.isFuture ? `data-jump-date="${cell.dateKey}"` : ''}
                title="${formatDateIndo(cell.dateKey)}: ${cell.doneCount}/${cell.totalCount} selesai"
              >
                <span>${cell.day}</span>
                <small>${cell.isFuture ? '-' : `${cell.doneCount}/${cell.totalCount}`}</small>
              </div>
            `;
          })
          .join('')}
      </div>
    </section>

    <!-- Tabel Audit Akhir Bulan -->
    <section class="section-card">
      <div class="section-header">
        <div>
          <h3 class="section-title">Audit Status Garapan Akhir Bulan</h3>
          <div style="font-size:0.78rem;color:var(--text-muted)">
            Cek mana yang masih live, mana yang harus di-update, dan langsung ubah status jika sudah Snapshot / JP / Ended.
          </div>
        </div>
      </div>

      ${
        recap.projectRows.length === 0
          ? `<p style="color:var(--text-muted);font-size:0.88rem">Belum ada data garapan.</p>`
          : `<div class="audit-table-wrap">
              <table class="audit-table">
                <thead>
                  <tr>
                    <th>Garapan & Wallet</th>
                    <th>Hari Aktif</th>
                    <th>Terakhir Disentuh</th>
                    <th>Catatan / Peringatan</th>
                    <th>Status (Ubah Cepat)</th>
                  </tr>
                </thead>
                <tbody>
                  ${recap.projectRows
                    .map(({ project: p, daysDoneInMonth, needsUpdate, reasons, idleDays, lastActiveKey }) => `
                      <tr>
                        <td>
                          <strong>${esc(p.name)}</strong>
                          ${p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noopener" style="margin-left:4px;font-size:0.76rem">↗</a>` : ''}
                          <div style="font-size:0.75rem;color:var(--text-muted)">
                            ${esc(CATEGORY_META[p.category]?.short || '')}
                            ${p.chain ? ` · ${esc(p.chain)}` : ''}
                            ${p.wallet ? ` · 👛 ${esc(p.wallet)}` : ''}
                          </div>
                        </td>
                        <td>
                          ${p.hasDaily ? `<strong>${daysDoneInMonth}</strong> hari` : '<span style="color:var(--text-soft)">Non-daily</span>'}
                        </td>
                        <td>
                          <span class="badge ${idleDays >= settings.staleDays ? 'warn' : idleDays <= 1 ? 'fresh' : ''}">
                            ${esc(formatIdleLabel(idleDays, lastActiveKey))}
                          </span>
                        </td>
                        <td>
                          ${
                            needsUpdate
                              ? `<span style="color:var(--warn);font-weight:600">⚠️ ${esc(reasons.join(', '))}</span>`
                              : `<span style="color:var(--text-muted)">${esc(p.progressNote || 'Aman')}</span>`
                          }
                        </td>
                        <td>
                          <div style="display:flex;gap:6px;align-items:center">
                            <select class="quick-status-select" data-quick-status="${esc(p.id)}">
                              ${Object.entries(STATUS_META)
                                .map(
                                  ([k, v]) =>
                                    `<option value="${k}" ${p.status === k ? 'selected' : ''}>${v.icon} ${esc(v.label)}</option>`
                                )
                                .join('')}
                            </select>
                            ${
                              needsUpdate
                                ? `<button type="button" class="btn btn-secondary btn-sm" data-action="mark-checked" data-id="${esc(p.id)}">✓</button>`
                                : ''
                            }
                          </div>
                        </td>
                      </tr>
                    `)
                    .join('')}
                </tbody>
              </table>
            </div>`
      }
    </section>
  `;

  container.innerHTML = html;
}

// =========================================================
// RENDER TAB 4: SINKRONISASI CLOUD (HP <-> LAPTOP) & PENGATURAN
// =========================================================
function renderSyncView(container) {
  const cfg = getSyncConfig();
  const st = getSyncStatus();
  const configured = isSyncConfigured(cfg);
  const { settings } = getState();

  const lastSyncStr = st.lastSyncedAt
    ? new Date(st.lastSyncedAt).toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Belum pernah';

  container.innerHTML = `
    <!-- Status Sinkronisasi -->
    <section class="section-card">
      <div class="section-header">
        <div>
          <h3 class="section-title">☁️ Sinkronisasi Otomatis HP & Laptop (Supabase Gratis)</h3>
          <div style="font-size:0.82rem;color:var(--text-muted)">
            Status: <strong>${esc(st.message)}</strong> · Sinkron terakhir: <strong>${esc(lastSyncStr)}</strong>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          ${
            configured
              ? `<button type="button" class="btn btn-primary btn-sm" id="btn-sync-now">🔄 Sinkronkan Sekarang</button>
                 <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-pairing">📲 Salin Kode Pairing HP</button>
                 <button type="button" class="btn btn-danger btn-sm" id="btn-disconnect-sync">Putuskan</button>`
              : ''
          }
        </div>
      </div>

      <!-- Cara Cepat Pairing dari Perangkat ke-2 -->
      <div class="form-box" style="margin-bottom:14px">
        <strong style="font-size:0.88rem">⚡ Sudah setting di Laptop? Sambungkan HP dalam 1 detik:</strong>
        <p class="hint-text">Klik "Salin Kode Pairing HP" di Laptop, kirim ke HP kamu, lalu tempel di bawah ini:</p>
        <div class="subtask-add-row">
          <input type="text" id="input-pairing-code" placeholder="Tempel kode AIRDROP-SYNC:... di sini" autocomplete="off" />
          <button type="button" class="btn btn-primary btn-sm" id="btn-apply-pairing">Hubungkan</button>
        </div>
      </div>

      <!-- Form Konfigurasi Supabase -->
      <details ${!configured ? 'open' : ''}>
        <summary style="cursor:pointer;font-weight:700;font-size:0.9rem;margin-bottom:10px">
          🛠️ Pengaturan Database Supabase (Setup Awal 2 Menit — Gratis Selamanya)
        </summary>

        <ol class="steps-guide">
          <li>Buat akun & project gratis di <a href="https://supabase.com" target="_blank" rel="noopener">supabase.com</a>.</li>
          <li>Buka menu <strong>SQL Editor</strong> di Supabase, klik tombol <strong>Salin SQL Setup</strong> di bawah, tempel, lalu klik <strong>Run</strong> (cukup 1x saja).</li>
          <li>Buka <strong>Project Settings → Data API / API Keys</strong>, lalu salin <strong>Project URL</strong> dan <strong>anon public key</strong> ke form di bawah.</li>
        </ol>

        <div class="code-block">${esc(SUPABASE_SQL_SETUP)}</div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-copy-sql" style="margin-bottom:14px">
          📋 Salin SQL Setup Supabase
        </button>

        <form id="sync-config-form" style="display:flex;flex-direction:column;gap:10px">
          <div class="form-row two-col">
            <div class="form-group">
              <label for="sync-url">Supabase Project URL</label>
              <input type="url" id="sync-url" required placeholder="https://xxxx.supabase.co" value="${esc(cfg.supabaseUrl)}" />
            </div>
            <div class="form-group">
              <label for="sync-code">Kode Rahasia Sinkronisasi (Bebas & Unik)</label>
              <div style="display:flex;gap:6px">
                <input type="text" id="sync-code" required placeholder="Contoh: garapan-budi-8829" value="${esc(cfg.syncCode)}" style="flex:1" />
                <button type="button" class="btn btn-secondary btn-sm" id="btn-gen-code">Acak</button>
              </div>
            </div>
          </div>

          <div class="form-group">
            <label for="sync-key">Supabase Anon Public Key</label>
            <input type="password" id="sync-key" required placeholder="eyJhbGciOiJIUzI1NiIsInR5..." value="${esc(cfg.supabaseAnonKey)}" />
          </div>

          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px">
            <button type="submit" class="btn btn-primary">Simpan & Sinkronkan Sekarang</button>
          </div>
        </form>
      </details>
    </section>

    <!-- Pasang Aplikasi ke Layar Utama HP -->
    <section class="section-card">
      <div class="section-header" style="margin-bottom:6px">
        <div>
          <h3 class="section-title">📲 Pasang di Layar Utama HP (PWA)</h3>
          <div style="font-size:0.82rem;color:var(--text-muted)">
            ${
              isRunningStandalone()
                ? '✅ HunterDrop sudah berjalan sebagai aplikasi terpasang!'
                : 'Pasang ikon HunterDrop di layar utama HP supaya bisa dibuka sekali sentuh seperti aplikasi biasa.'
            }
          </div>
        </div>
        ${
          !isRunningStandalone()
            ? `<button type="button" class="btn btn-primary btn-sm" id="btn-install-in-tab">
                ${deferredInstallPrompt ? '📲 Instal Sekarang' : '📲 Cara Pasang / Instal'}
              </button>`
            : ''
        }
      </div>
    </section>

    <!-- Pengaturan Siklus & Peringatan -->
    <section class="section-card">
      <h3 class="section-title" style="margin-bottom:12px">⚙️ Pengaturan Siklus Harian & Peringatan Update</h3>
      <div class="form-row two-col">
        <div class="form-group">
          <label for="setting-reset-hour">Waktu Reset Task Harian</label>
          <select id="setting-reset-hour">
            <option value="0" ${settings.resetHourUTC === 0 ? 'selected' : ''}>07:00 WIB (00:00 UTC — Standar Project Crypto)</option>
            <option value="17" ${settings.resetHourUTC === 17 ? 'selected' : ''}>00:00 WIB (Tengah Malam Lokal)</option>
            <option value="1" ${settings.resetHourUTC === 1 ? 'selected' : ''}>08:00 WIB (01:00 UTC)</option>
          </select>
        </div>

        <div class="form-group">
          <label for="setting-stale-days">Tandai "⚠️ Perlu Update" Jika Garapan Tidak Disentuh Selama</label>
          <select id="setting-stale-days">
            <option value="3" ${settings.staleDays === 3 ? 'selected' : ''}>3 Hari</option>
            <option value="5" ${settings.staleDays === 5 ? 'selected' : ''}>5 Hari</option>
            <option value="7" ${settings.staleDays === 7 ? 'selected' : ''}>7 Hari (Rekomendasi)</option>
            <option value="14" ${settings.staleDays === 14 ? 'selected' : ''}>14 Hari</option>
          </select>
        </div>
      </div>
    </section>

    <!-- Cadangan Manual File JSON -->
    <section class="section-card">
      <h3 class="section-title" style="margin-bottom:6px">💾 Cadangan File Manual (Backup & Restore)</h3>
      <p style="font-size:0.83rem;color:var(--text-muted);margin:0 0 12px">
        Simpan cadangan seluruh rekap garapan ke file <code>.json</code> kapan saja, atau gabungkan data dari perangkat lain.
      </p>
      <div style="display:flex;flex-wrap:wrap;gap:8px">
        <button type="button" class="btn btn-secondary btn-sm" id="btn-export-json">⬇️ Download Backup (.json)</button>
        <label class="btn btn-secondary btn-sm" style="cursor:pointer">
          📂 Impor / Gabung File (.json)
          <input type="file" id="input-import-json" accept="application/json,.json" hidden />
        </label>
        <button type="button" class="btn btn-ghost btn-sm" data-action="load-samples">🧪 Tambah Contoh Garapan</button>
      </div>
    </section>
  `;

  bindSyncEvents();
}

function bindSyncEvents() {
  document.getElementById('btn-install-in-tab')?.addEventListener('click', triggerInstallApp);

  document.getElementById('btn-copy-sql')?.addEventListener('click', async () => {
    await navigator.clipboard.writeText(SUPABASE_SQL_SETUP);
    showToast('✅ SQL Setup disalin! Tempel & Run di Supabase SQL Editor.');
  });

  document.getElementById('btn-gen-code')?.addEventListener('click', () => {
    const rand = Math.random().toString(36).slice(2, 8);
    const input = document.getElementById('sync-code');
    if (input) input.value = `garapan-${rand}`;
  });

  document.getElementById('sync-config-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    saveSyncConfig({
      supabaseUrl: document.getElementById('sync-url').value,
      supabaseAnonKey: document.getElementById('sync-key').value,
      syncCode: document.getElementById('sync-code').value,
      autoSync: true,
    });
    const res = await syncNow({ pushChanges: true });
    if (res.ok) showToast('☁️ Berhasil terhubung & tersinkron dengan Supabase!');
    else showToast(`⚠️ ${getSyncStatus().message}`);
    renderMain();
  });

  document.getElementById('btn-sync-now')?.addEventListener('click', async () => {
    const res = await syncNow({ pushChanges: true });
    showToast(res.ok ? '☁️ Data HP & Laptop berhasil disinkronkan!' : `⚠️ ${getSyncStatus().message}`);
    renderMain();
  });

  document.getElementById('btn-copy-pairing')?.addEventListener('click', async () => {
    const code = encodePairingCode();
    if (!code) return;
    await navigator.clipboard.writeText(code);
    showToast('📲 Kode Pairing disalin! Tempel di HP kamu.');
  });

  document.getElementById('btn-apply-pairing')?.addEventListener('click', async () => {
    const val = document.getElementById('input-pairing-code')?.value || '';
    try {
      const parsed = decodePairingCode(val);
      saveSyncConfig({ ...parsed, autoSync: true });
      const res = await syncNow({ pushChanges: true });
      showToast(res.ok ? '🎉 Perangkat berhasil dihubungkan & disinkronkan!' : `⚠️ ${getSyncStatus().message}`);
      renderMain();
    } catch (err) {
      showToast(`❌ ${err.message}`);
    }
  });

  document.getElementById('btn-disconnect-sync')?.addEventListener('click', () => {
    if (confirm('Putuskan koneksi Cloud di perangkat ini? Data lokal tetap aman tersimpan di browser.')) {
      disconnectSync();
      showToast('Koneksi Cloud diputuskan (kembali ke Mode Lokal).');
      renderMain();
    }
  });

  document.getElementById('setting-reset-hour')?.addEventListener('change', (e) => {
    const nextHour = Number(e.target.value);
    updateSettings({ resetHourUTC: nextHour });
    ui.selectedDateKey = getCycleKey(Date.now(), nextHour);
    showToast('⚙️ Waktu reset harian diperbarui.');
    renderMain();
  });

  document.getElementById('setting-stale-days')?.addEventListener('change', (e) => {
    updateSettings({ staleDays: Number(e.target.value) });
    showToast('⚙️ Batas hari pengingat update diperbarui.');
    renderMain();
  });

  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    const dataStr = JSON.stringify(getState(), null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `rekap-airdrop-backup-${getCycleKey()}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    showToast('💾 File backup .json berhasil diunduh.');
  });

  document.getElementById('input-import-json')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      importStateJson(json, 'merge');
      showToast('✅ Data berhasil digabungkan!');
      renderMain();
    } catch {
      showToast('❌ File JSON tidak valid.');
    }
  });
}

// =========================================================
// MODAL TAMBAH / EDIT GARAPAN
// =========================================================
function renderSubtasksEditor() {
  const listEl = document.getElementById('subtasks-list');
  const sectionEl = document.getElementById('subtasks-section');
  const hasDaily = document.getElementById('field-has-daily').checked;
  sectionEl.style.display = hasDaily ? 'block' : 'none';

  listEl.innerHTML = ui.editingSubtasks
    .map(
      (t, idx) => `
      <div class="subtask-edit-item">
        <span>• ${esc(t.title)}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-remove-subtask="${idx}" style="padding:2px 8px;color:var(--danger)">✕</button>
      </div>
    `
    )
    .join('');
}

function openProjectModal(projectId = null) {
  const modal = document.getElementById('project-modal');
  const titleEl = document.getElementById('modal-title');
  const form = document.getElementById('project-form');
  form.reset();

  if (projectId) {
    const p = getActiveProjects().find((x) => x.id === projectId);
    if (!p) return;
    titleEl.textContent = `Edit Garapan: ${p.name}`;
    document.getElementById('field-id').value = p.id;
    document.getElementById('field-name').value = p.name;
    document.getElementById('field-status').value = p.status;
    document.getElementById('field-category').value = p.category;
    document.getElementById('field-priority').value = p.priority;
    document.getElementById('field-chain').value = p.chain;
    document.getElementById('field-wallet').value = p.wallet;
    document.getElementById('field-progress').value = p.progressNote;
    document.getElementById('field-url').value = p.url;
    document.getElementById('field-faucet').value = p.faucetUrl;
    document.getElementById('field-has-daily').checked = p.hasDaily;
    document.getElementById('field-needs-update').checked = p.needsUpdate;
    document.getElementById('field-update-reason').value = p.updateReason;
    document.getElementById('field-deadline').value = p.deadline;
    document.getElementById('field-cost').value = p.costUsd || '';
    document.getElementById('field-reward').value = p.rewardUsd || '';
    document.getElementById('field-notes').value = p.notes;
    ui.editingSubtasks = (p.dailyTasks || []).map((t) => ({ ...t }));
  } else {
    titleEl.textContent = 'Tambah Garapan Baru';
    document.getElementById('field-id').value = '';
    document.getElementById('field-has-daily').checked = true;
    document.getElementById('field-priority').value = 'medium';
    ui.editingSubtasks = [];
  }

  renderSubtasksEditor();
  modal.hidden = false;
  setTimeout(() => document.getElementById('field-name')?.focus(), 50);
}

function closeProjectModal() {
  document.getElementById('project-modal').hidden = true;
}

// =========================================================
// EKSPOR REKAP TEKS (ALA NOTEPAD/TELEGRAM) & CSV EXCEL
// =========================================================
async function copyMonthlyTextRecap() {
  const { settings, dailyLogs } = getState();
  const todayKey = getCycleKey(Date.now(), settings.resetHourUTC);
  const recap = buildMonthlyRecap(
    getActiveProjects(),
    dailyLogs,
    ui.recapMonth,
    todayKey,
    settings.staleDays,
    settings.resetHourUTC
  );

  const liveList = recap.projectRows.filter((r) => r.project.status === 'live');
  const updateList = recap.projectRows.filter((r) => r.needsUpdate);
  const waitList = recap.projectRows.filter((r) =>
    ['waitlist', 'snapshot', 'claimable'].includes(r.project.status)
  );
  const jpList = recap.projectRows.filter((r) => r.project.status === 'landed');

  const lines = [
    `🪂 REKAP GARAPAN AIRDROP — ${formatMonthIndo(ui.recapMonth).toUpperCase()}`,
    `Tanggal Cetak: ${formatDateIndo(todayKey)}`,
    `Konsistensi Daily: ${recap.consistencyPct}% (${recap.totalDoneChecks} task selesai)`,
    `Total JP: $${recap.totalRewardUsd} | Modal: $${recap.totalCostUsd} | Bersih: $${recap.netUsd}`,
    '',
    `🟢 MASIH LIVE (${liveList.length}):`,
    ...(liveList.length
      ? liveList.map(
          (r, i) =>
            `${i + 1}. ${r.project.name}${r.project.wallet ? ` [${r.project.wallet}]` : ''} — ${
              r.project.hasDaily ? `${r.daysDoneInMonth} hr bln ini` : 'Non-daily'
            }${r.project.progressNote ? ` (${r.project.progressNote})` : ''}`
        )
      : ['- Belum ada']),
    '',
    `⚠️ PERLU DI-UPDATE / DICEK (${updateList.length}):`,
    ...(updateList.length
      ? updateList.map(
          (r, i) => `${i + 1}. ${r.project.name} — ${r.reasons.join(', ')}`
        )
      : ['- Semua aman terkendali']),
    '',
    `⏳ WAITLIST / SNAPSHOT / CLAIMABLE (${waitList.length}):`,
    ...(waitList.length
      ? waitList.map(
          (r, i) =>
            `${i + 1}. ${r.project.name} (${STATUS_META[r.project.status]?.label || r.project.status})`
        )
      : ['- Kosong']),
    '',
    `🏆 SUDAH JP / LANDING (${jpList.length}):`,
    ...(jpList.length
      ? jpList.map((r, i) => `${i + 1}. ${r.project.name} — +$${r.project.rewardUsd || 0}`)
      : ['- Belum ada']),
  ];

  await navigator.clipboard.writeText(lines.join('\n'));
  showToast('📋 Rekapan teks rapi berhasil disalin! Siap paste ke Notes/Telegram.');
}

function downloadMonthlyCsv() {
  const { settings, dailyLogs } = getState();
  const todayKey = getCycleKey(Date.now(), settings.resetHourUTC);
  const recap = buildMonthlyRecap(
    getActiveProjects(),
    dailyLogs,
    ui.recapMonth,
    todayKey,
    settings.staleDays,
    settings.resetHourUTC
  );

  const qCsv = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = [
    'Nama Garapan',
    'Status',
    'Kategori',
    'Chain',
    'Wallet/Akun',
    'Hari Dikerjakan Bulan Ini',
    'Terakhir Disentuh',
    'Perlu Update',
    'Alasan Update',
    'Progres/Poin',
    'Modal (USD)',
    'Hasil JP (USD)',
    'Link Utama',
  ];

  const rows = recap.projectRows.map((r) => [
    r.project.name,
    STATUS_META[r.project.status]?.label || r.project.status,
    CATEGORY_META[r.project.category]?.label || r.project.category,
    r.project.chain,
    r.project.wallet,
    r.daysDoneInMonth,
    r.lastActiveKey || '-',
    r.needsUpdate ? 'YA' : 'TIDAK',
    r.reasons.join('; '),
    r.project.progressNote,
    r.project.costUsd || 0,
    r.project.rewardUsd || 0,
    r.project.url,
  ]);

  const csv = '\uFEFF' + [header, ...rows].map((row) => row.map(qCsv).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rekap-garapan-${ui.recapMonth}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  showToast('📥 File CSV berhasil diunduh (bisa dibuka di Excel / Sheets).');
}

// =========================================================
// RENDER UTAMA & EVENT DELEGATION
// =========================================================
function renderMain() {
  applyTheme();
  updateHeaderBar();
  const mainEl = document.getElementById('main-view');
  if (!mainEl) return;

  if (ui.tab === 'today') renderTodayView(mainEl);
  else if (ui.tab === 'projects') renderProjectsView(mainEl);
  else if (ui.tab === 'recap') renderRecapView(mainEl);
  else if (ui.tab === 'sync') renderSyncView(mainEl);
}

function initEvents() {
  // Navigasi Tab (Desktop & HP)
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.dataset.tab));
  });

  // Klik status sinkronisasi di header -> buka tab Sinkron
  document.getElementById('btn-header-sync')?.addEventListener('click', () => setActiveTab('sync'));

  // Toggle tema
  document.getElementById('btn-theme-toggle')?.addEventListener('click', () => {
    const next = getState().settings.theme === 'dark' ? 'light' : 'dark';
    updateSettings({ theme: next });
    applyTheme();
  });

  // Tombol install banner
  document.getElementById('btn-install-banner')?.addEventListener('click', triggerInstallApp);
  document.getElementById('btn-dismiss-install')?.addEventListener('click', () => {
    installBannerDismissed = true;
    updateInstallBar();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateInstallBar();
    if (ui.tab === 'sync') renderMain();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updateInstallBar();
    showToast('🎉 HunterDrop berhasil dipasang di layar utama!');
    if (ui.tab === 'sync') renderMain();
  });

  // Buka modal tambah
  document.getElementById('btn-add-top')?.addEventListener('click', () => openProjectModal(null));
  document.getElementById('btn-close-modal')?.addEventListener('click', closeProjectModal);
  document.getElementById('btn-cancel-modal')?.addEventListener('click', closeProjectModal);

  document.getElementById('project-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'project-modal') closeProjectModal();
  });

  // Toggle subtasks visibility di modal
  document.getElementById('field-has-daily')?.addEventListener('change', renderSubtasksEditor);

  const addSubtaskFromInput = () => {
    const inp = document.getElementById('new-subtask-input');
    const title = inp.value.trim();
    if (!title) return;
    ui.editingSubtasks.push({ id: uid(), title });
    inp.value = '';
    renderSubtasksEditor();
    inp.focus();
  };

  document.getElementById('btn-add-subtask')?.addEventListener('click', addSubtaskFromInput);
  document.getElementById('new-subtask-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSubtaskFromInput();
    }
  });

  document.getElementById('subtasks-list')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-subtask]');
    if (!btn) return;
    const idx = Number(btn.dataset.removeSubtask);
    ui.editingSubtasks.splice(idx, 1);
    renderSubtasksEditor();
  });

  // Submit form Tambah/Edit Garapan
  document.getElementById('project-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    // Jika ada teks sub-task yang belum sempat diklik "+ Tambah", ikut masukkan otomatis
    const pendingSub = document.getElementById('new-subtask-input')?.value.trim();
    if (pendingSub) {
      ui.editingSubtasks.push({ id: uid(), title: pendingSub });
      document.getElementById('new-subtask-input').value = '';
    }

    const id = document.getElementById('field-id').value;
    const payload = {
      name: document.getElementById('field-name').value,
      status: document.getElementById('field-status').value,
      category: document.getElementById('field-category').value,
      priority: document.getElementById('field-priority').value,
      chain: document.getElementById('field-chain').value,
      wallet: document.getElementById('field-wallet').value,
      progressNote: document.getElementById('field-progress').value,
      url: document.getElementById('field-url').value,
      faucetUrl: document.getElementById('field-faucet').value,
      hasDaily: document.getElementById('field-has-daily').checked,
      dailyTasks: ui.editingSubtasks,
      needsUpdate: document.getElementById('field-needs-update').checked,
      updateReason: document.getElementById('field-update-reason').value,
      deadline: document.getElementById('field-deadline').value,
      costUsd: Number(document.getElementById('field-cost').value) || 0,
      rewardUsd: Number(document.getElementById('field-reward').value) || 0,
      notes: document.getElementById('field-notes').value,
    };

    if (id) {
      updateProject(id, payload);
      showToast('✅ Garapan diperbarui!');
    } else {
      addProject(payload);
      showToast('🪂 Garapan baru ditambahkan!');
    }
    closeProjectModal();
    renderMain();
  });

  // Delegasi klik di area utama
  const mainEl = document.getElementById('main-view');
  mainEl.addEventListener('click', (e) => {
    const todayFilterBtn = e.target.closest('[data-today-filter]');
    if (todayFilterBtn) {
      ui.todayFilter = todayFilterBtn.dataset.todayFilter;
      renderMain();
      return;
    }

    const pstatusBtn = e.target.closest('[data-pstatus]');
    if (pstatusBtn) {
      ui.projectStatusFilter = pstatusBtn.dataset.pstatus;
      renderMain();
      return;
    }

    const jumpDateEl = e.target.closest('[data-jump-date]');
    if (jumpDateEl) {
      ui.selectedDateKey = jumpDateEl.dataset.jumpDate;
      ui.todayFilter = 'all';
      setActiveTab('today');
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    if (!actionEl) return;
    const action = actionEl.dataset.action;
    const id = actionEl.dataset.id;

    if (action === 'open-add') {
      openProjectModal(null);
    } else if (action === 'load-samples') {
      loadSampleProjects();
      showToast('🧪 Contoh garapan berhasil dimuat!');
      renderMain();
    } else if (action === 'prev-day') {
      ui.selectedDateKey = addDaysKey(ui.selectedDateKey, -1);
      renderMain();
    } else if (action === 'next-day') {
      const todayKey = getCycleKey(Date.now(), getState().settings.resetHourUTC);
      if (ui.selectedDateKey < todayKey) {
        ui.selectedDateKey = addDaysKey(ui.selectedDateKey, 1);
        renderMain();
      }
    } else if (action === 'go-today') {
      ui.selectedDateKey = getCycleKey(Date.now(), getState().settings.resetHourUTC);
      renderMain();
    } else if (action === 'toggle-daily') {
      toggleProjectDailyDone(id, ui.selectedDateKey);
      renderMain();
    } else if (action === 'toggle-subtask') {
      toggleSubtaskDone(id, ui.selectedDateKey, actionEl.dataset.taskId);
      renderMain();
    } else if (action === 'edit-project') {
      openProjectModal(id);
    } else if (action === 'delete-project') {
      const p = getActiveProjects().find((x) => x.id === id);
      if (p && confirm(`Hapus garapan "${p.name}"?`)) {
        deleteProject(id);
        showToast('🗑️ Garapan dihapus.');
        renderMain();
      }
    } else if (action === 'mark-checked') {
      markProjectCheckedToday(id, true);
      showToast('✓ Ditandai sudah dicek & ter-update hari ini!');
      renderMain();
    } else if (action === 'jump-needs-update') {
      ui.projectStatusFilter = 'needs_update';
      setActiveTab('projects');
    } else if (action === 'prev-month') {
      ui.recapMonth = shiftMonth(ui.recapMonth, -1);
      renderMain();
    } else if (action === 'next-month') {
      ui.recapMonth = shiftMonth(ui.recapMonth, 1);
      renderMain();
    } else if (action === 'copy-text-recap') {
      copyMonthlyTextRecap();
    } else if (action === 'export-csv') {
      downloadMonthlyCsv();
    }
  });

  // Simpan catatan harian & perubahan status cepat
  mainEl.addEventListener('change', (e) => {
    if (e.target.matches('[data-daily-note]')) {
      const pid = e.target.dataset.dailyNote;
      setDailyNote(pid, ui.selectedDateKey, e.target.value);
      showToast('📝 Catatan harian tersimpan.');
      return;
    }
    if (e.target.matches('[data-quick-status]')) {
      const pid = e.target.dataset.quickStatus;
      const nextStatus = e.target.value;
      const patch = { status: nextStatus };
      if (nextStatus === 'ended' || nextStatus === 'landed') {
        patch.needsUpdate = false;
        patch.updateReason = '';
      }
      if (nextStatus === 'landed') {
        const cur = getActiveProjects().find((x) => x.id === pid);
        if (cur && !cur.rewardUsd) {
          const val = prompt(`Selamat JP di ${cur.name}! Masukkan nominal hasil ($ USD, opsional):`, '0');
          if (val !== null && !Number.isNaN(Number(val))) {
            patch.rewardUsd = Number(val);
          }
        }
      }
      updateProject(pid, patch);
      showToast(`Status diubah ke ${STATUS_META[nextStatus]?.label || nextStatus}`);
      renderMain();
    }
  });
}

// Sinkronisasi otomatis ketika data berubah atau kembali membuka aplikasi di HP/Laptop
subscribe((_state, meta) => {
  if (meta?.triggerSync) {
    scheduleAutoSync();
  } else {
    renderMain();
  }
});

onSyncStatus(() => {
  updateHeaderBar();
});

window.addEventListener('focus', () => {
  updateHeaderBar();
  if (isSyncConfigured()) syncNow({ pushChanges: false });
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    updateHeaderBar();
    if (isSyncConfigured()) syncNow({ pushChanges: false });
  }
});

window.addEventListener('online', () => {
  if (isSyncConfigured()) syncNow({ pushChanges: true });
});

// Perbarui countdown jam reset tiap 30 detik
setInterval(() => {
  const prevKey = lastKnownTodayKey;
  updateHeaderBar();
  if (lastKnownTodayKey !== prevKey) renderMain();
}, 30_000);

// Registrasi Service Worker PWA
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Jalankan aplikasi
initEvents();
renderMain();
if (isSyncConfigured()) {
  syncNow({ pushChanges: false });
}
