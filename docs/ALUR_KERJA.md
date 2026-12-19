# 🧭 Panduan Alur Kerja & Arsitektur Kode — Rekap Airdrop

> Dokumen ini disusun otomatis oleh **Antigravity GitHub Sync** agar ketika project dibuka kembali di masa mendatang, Anda langsung memahami urutan alur kerja, peran setiap file, serta hubungan antar-modul.

[⬅️ Kembali ke README Utama](../README.md)

---

## 1. 🔄 Diagram Alur Kerja Aplikasi (End-to-End Workflow)

```mermaid
flowchart TD
  User["👤 Pengguna / Browser / Perangkat"]
  Entry["🚀 Entry Point & Server: server.js"]
  User -->|"Menjalankan / Request"| Entry
  UI["🎨 Antarmuka UI: index.html, style.css"]
  User <-->|"Interaksi Visual"| UI
  UI <-->|"HTTP / Event / API"| Entry
  Core["🧠 Modul Logika Inti: app.js, cycle.js"]
  Entry -->|"Memanggil Modul"| Core
  Data["🗄️ Penyimpanan & Sync: store.js, sync.js"]
  Core <-->|"Baca & Simpan State"| Data
  Ext["🌐 Layanan Eksternal: Supabase Cloud, PWA Offline Cache, Browser LocalStorage"]
  Data <-->|"Sinkronisasi / API"| Ext
```

### Penjelasan Tahapan Alur Kerja:

- **1. Tahap Inisialisasi & Titik Masuk (Startup):** Aplikasi dijalankan melalui `server.js` yang bertugas menyiapkan konfigurasi awal, server/proses utama, serta memuat modul-modul yang dibutuhkan.
- **2. Tahap Antarmuka & Input Pengguna (UI Layer):** File `index.html`, `style.css` merender tampilan visual, menangkap aksi/input pengguna, dan memperbarui elemen layar secara reaktif.
- **3. Tahap Pemrosesan Logika Inti (Core Logic):** Permintaan atau aksi dari pengguna diproses oleh modul `app.js`, `cycle.js` yang menjalankan aturan bisnis utama aplikasi.
- **4. Tahap Penyimpanan & Sinkronisasi Data:** State dan data aplikasi dikelola serta disimpan melalui modul data (`store.js`, `sync.js`) dan integrasi layanan (Supabase Cloud, PWA Offline Cache, Browser LocalStorage) agar data tetap aman dan persisten.

---

## 2. 📖 Mulai Baca Kode dari Mana? (Urutan Baca yang Disarankan)

Jika Anda baru membuka kembali repository ini, ikuti urutan pembacaan file berikut agar cepat memahami cara kerja aplikasi dari hulu ke hilir:

1. **[server.js](../server.js)** — Server statis ringan tanpa dependensi: node server.js [port]
2. **[app.js](../app.js)** — Aplikasi Utama HunterDrop — Rekap Garapan Airdrop Harian & Bulanan — _Fungsi utama: `isRunningStandalone`, `updateInstallBar`, `triggerInstallApp`, `esc`_
3. **[store.js](../store.js)** — Penyimpanan lokal offline-first + smart merge untuk sinkronisasi HP <-> Laptop. — _Fungsi utama: `createDefaultState`, `normalizeState`, `normalizeProject`, `mergeStates`_
4. **[cycle.js](../cycle.js)** — Logika siklus harian 07:00 WIB (00:00 UTC), deteksi "Perlu Update", streak, & rekap bulanan. — _Fungsi utama: `getCycleKey`, `isValidDateKey`, `parseDateKeyUTC`, `addDaysKey`_
5. **[sync.js](../sync.js)** — Sinkronisasi Cloud otomatis HP <-> Laptop menggunakan Supabase REST API (tanpa library berat). — _Fungsi utama: `loadSyncConfig`, `onSyncStatus`, `setSyncStatus`, `getSyncConfig`_
6. **[index.html](../index.html)** — Kerangka halaman utama antarmuka web (HunterDrop — Rekap Garapan Airdrop)

---

## 3. 🔗 Grafik Hubungan & Pemanggilan Antar-File (Dependency Graph)

Diagram berikut memperlihatkan file mana yang mengimpor atau memanggil modul lainnya:

```mermaid
flowchart LR
  F1["app.js"] --> F2["cycle.js"]
  F1["app.js"] --> F3["store.js"]
  F1["app.js"] --> F4["sync.js"]
  F5["index.html"] --> F6["style.css"]
  F5["index.html"] --> F1["app.js"]
  F3["store.js"] --> F2["cycle.js"]
  F4["sync.js"] --> F3["store.js"]
  F7["tests/airdrop.test.js"] --> F2["cycle.js"]
  F7["tests/airdrop.test.js"] --> F3["store.js"]
  F7["tests/airdrop.test.js"] --> F4["sync.js"]
```

---

## 4. 🗂️ Bedah Detail Source Code (Dikelompokkan per Layer Arsitektur)

### 🚀 Entry Point & Launcher (Titik Masuk Aplikasi)

| File | Peran & Tanggung Jawab | Fungsi / Class Utama | Relasi Modul |
| :--- | :--- | :--- | :--- |
| **[server.js](../server.js)**<br>_(58 baris)_ | Server statis ringan tanpa dependensi: node server.js [port] | — | Mandiri / Entry |

### 🎨 Antarmuka Pengguna (Frontend / UI & Tampilan)

| File | Peran & Tanggung Jawab | Fungsi / Class Utama | Relasi Modul |
| :--- | :--- | :--- | :--- |
| **[index.html](../index.html)**<br>_(224 baris)_ | Kerangka halaman utama antarmuka web (HunterDrop — Rekap Garapan Airdrop) | — | Import: `style.css`, `app.js` |
| **[style.css](../style.css)**<br>_(1152 baris)_ | Aturan tata letak (layout), tema warna, komponen UI, dan desain responsif | — | Dipakai: `index.html` |

### 🧠 Logika Inti & Modul Fitur (Core Application Logic)

| File | Peran & Tanggung Jawab | Fungsi / Class Utama | Relasi Modul |
| :--- | :--- | :--- | :--- |
| **[app.js](../app.js)**<br>_(1676 baris)_ | Aplikasi Utama HunterDrop — Rekap Garapan Airdrop Harian & Bulanan | `isRunningStandalone`, `updateInstallBar`, `triggerInstallApp`, `esc`, `formatDateIndo` | Import: `cycle.js`, `store.js`, `sync.js`<br>Dipakai: `index.html` |
| **[cycle.js](../cycle.js)**<br>_(296 baris)_ | Logika siklus harian 07:00 WIB (00:00 UTC), deteksi "Perlu Update", streak, & rekap bulanan. | `getCycleKey`, `isValidDateKey`, `parseDateKeyUTC`, `addDaysKey`, `diffDaysKey` | Dipakai: `app.js`, `store.js`, `tests/airdrop.test.js` |

### 🗄️ Penyimpanan Data, State & Sinkronisasi Cloud

| File | Peran & Tanggung Jawab | Fungsi / Class Utama | Relasi Modul |
| :--- | :--- | :--- | :--- |
| **[store.js](../store.js)**<br>_(486 baris)_ | Penyimpanan lokal offline-first + smart merge untuk sinkronisasi HP <-> Laptop. | `createDefaultState`, `normalizeState`, `normalizeProject`, `mergeStates`, `subscribe` | Import: `cycle.js`<br>Dipakai: `app.js`, `sync.js`, `tests/airdrop.test.js` |
| **[sync.js](../sync.js)**<br>_(266 baris)_ | Sinkronisasi Cloud otomatis HP <-> Laptop menggunakan Supabase REST API (tanpa library berat). | `loadSyncConfig`, `onSyncStatus`, `setSyncStatus`, `getSyncConfig`, `getSyncStatus` | Import: `store.js`<br>Dipakai: `app.js`, `tests/airdrop.test.js` |

### ⚡ Konfigurasi Platform, PWA & Deployment

| File | Peran & Tanggung Jawab | Fungsi / Class Utama | Relasi Modul |
| :--- | :--- | :--- | :--- |
| **[manifest.webmanifest](../manifest.webmanifest)**<br>_(32 baris)_ | Konfigurasi Progressive Web App (PWA) agar aplikasi bisa diinstal di perangkat | — | Mandiri / Entry |
| **[package.json](../package.json)**<br>_(13 baris)_ | Manifest project Node.js, daftar dependensi, dan skrip perintah (npm scripts) | — | Mandiri / Entry |
| **[sw.js](../sw.js)**<br>_(53 baris)_ | Service Worker PWA untuk caching aset & dukungan mode offline | — | Mandiri / Entry |

### 🧪 Pengujian & Skrip Utilitas (Tests & Tools)

| File | Peran & Tanggung Jawab | Fungsi / Class Utama | Relasi Modul |
| :--- | :--- | :--- | :--- |
| **[tests/airdrop.test.js](../tests/airdrop.test.js)**<br>_(133 baris)_ | Modul Integrasi database & autentikasi cloud Supabase | — | Import: `cycle.js`, `store.js`, `sync.js` |
| **[tools/gen-icons.js](../tools/gen-icons.js)**<br>_(118 baris)_ | Pembuat ikon PNG aplikasi PWA tanpa dependensi eksternal: node tools/gen-icons.js | `crc32`, `pngChunk`, `inRoundedRect`, `distToSeg`, `makeIcon` | Mandiri / Entry |

---

## 6. ⚙️ Variabel Konfigurasi Environment (`.env`)

Kode aplikasi mendeteksi penggunaan variabel environment berikut (template tersedia di `.env.example` tanpa nilai rahasia):

- `PORT`
