# 🪂 HunterDrop — Aplikasi Rekap Garapan Airdrop (HP & Laptop)

Aplikasi **PWA (Progressive Web App)** super ringan (~0 MB, tanpa dependensi berat) untuk menggantikan catatan manual harian di Notepad saat menggarap airdrop crypto.

## ✨ Fitur Utama
1. **⚡ Checklist Daily Task Otomatis Reset `07:00 WIB` (`00:00 UTC`)**
   - Tidak perlu ketik ulang daftar garapan tiap hari di Notepad.
   - Dilengkapi hitung mundur jam reset `07:00 WIB`, rincian sub-task (Faucet, Swap, Check-in), tombol langsung buka link garapan, dan penghitung *streak* harian.
2. **📋 Master Garapan & Filter Pintar Akhir Bulan**
   - Filter jelas antara **🟢 Masih Live**, **⚠️ Perlu Di-update**, **⏳ Waitlist / Snapshot / Claimable**, **🏆 JP / Landing**, dan **💀 Ended / Abu**.
   - Otomatis mendeteksi garapan yang sudah **≥ 7 hari belum disentuh**, deadline mepet, atau ditandai punya pengumuman baru.
3. **📊 Rekap Bulanan & Audit Cepat**
   - Kalender *heatmap* ketekunan harian selama sebulan penuh.
   - Tabel audit akhir bulan untuk mengubah status garapan dengan cepat + rekap **Modal Gas vs Hasil JP ($ USD)**.
   - Ekspor **Salin Teks Rapi** (siap paste ke Telegram/Notes) & **Unduh CSV (Excel)**.
4. **☁️ Sinkronisasi Otomatis HP ↔ Laptop (Supabase Gratis)**
   - Offline-first (tetap instan walau sinyal lambat) + *Smart Merge* dua arah ke Supabase.
   - Dilengkapi **Kode Pairing 1x Paste** agar tidak perlu mengetik ulang URL & Anon Key panjang di HP.

---

## 🚀 Cara Menjalankan di Laptop (Lokal)
```bash
node server.js 8090
```
Lalu buka `http://localhost:8090` di browser Laptop (atau buka alamat IP Wi-Fi yang muncul di terminal lewat browser HP).

## 🌐 Cara Online-kan Gratis Agar Bisa Diakses dari HP di Mana Saja (Tanpa Laptop Nyala)
Unggah isi folder `rekap-airdrop` ini ke salah satu layanan *static hosting* gratis berikut:
- **Cloudflare Pages** / **Netlify Drop** (`app.netlify.com/drop` — tinggal *drag & drop* folder `rekap-airdrop`!) / **Vercel** / **GitHub Pages**.
- Setelah dapat link `https://...`, buka di Chrome/Safari HP → klik menu **⋮** → **Tambahkan ke Layar Utama / Install Aplikasi**.

## 🔄 Cara Menghubungkan Sinkronisasi HP & Laptop
1. Buka tab **☁️ Sinkron & Atur** di aplikasi.
2. Buat project gratis di [supabase.com](https://supabase.com), buka **SQL Editor**, klik **Salin SQL Setup** dari aplikasi, tempel, lalu klik **Run**.
3. Masukkan `Project URL`, `anon public key`, dan buat `Kode Rahasia Sinkronisasi` di Laptop → klik **Simpan & Sinkronkan**.
4. Klik tombol **📲 Salin Kode Pairing HP**, kirim ke HP kamu, lalu tempel di kotak pairing pada HP. Selesai!

---

<!-- ANTIGRAVITY-AUTO-DOC:START -->
## 📊 Ringkasan & Dokumentasi Otomatis Project

| Informasi | Detail |
| :--- | :--- |
| **Nama Project** | `rekap-airdrop` |
| **Tech Stack** | `Node.js` • `PWA` • `JavaScript` • `HTML5` • `CSS3` |
| **Penyimpanan & Layanan** | `Supabase Cloud` • `PWA Offline Cache` • `Browser LocalStorage` |
| **Komposisi File** | JavaScript (8 file), HTML5 (1 file), JSON (1 file), Markdown (1 file), CSS3 (1 file) |
| **Statistik Source Code** | 18 file • ~4.462 baris kode • 170.6 KB |
| **Mode & Visibilitas** | Standalone Repository (`main`) • 🔒 Private |
| **Panduan Bedah Kode** | [📘 Buka Panduan Alur Kerja & Peta Source Code Lengkap (`docs/ALUR_KERJA.md`)](./docs/ALUR_KERJA.md) |

### 🔄 Diagram Alur Kerja Aplikasi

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

### 📖 Cara Kerja Aplikasi (Alur Eksekusi)

- **1. Tahap Inisialisasi & Titik Masuk (Startup):** Aplikasi dijalankan melalui `server.js` yang bertugas menyiapkan konfigurasi awal, server/proses utama, serta memuat modul-modul yang dibutuhkan.
- **2. Tahap Antarmuka & Input Pengguna (UI Layer):** File `index.html`, `style.css` merender tampilan visual, menangkap aksi/input pengguna, dan memperbarui elemen layar secara reaktif.
- **3. Tahap Pemrosesan Logika Inti (Core Logic):** Permintaan atau aksi dari pengguna diproses oleh modul `app.js`, `cycle.js` yang menjalankan aturan bisnis utama aplikasi.
- **4. Tahap Penyimpanan & Sinkronisasi Data:** State dan data aplikasi dikelola serta disimpan melalui modul data (`store.js`, `sync.js`) dan integrasi layanan (Supabase Cloud, PWA Offline Cache, Browser LocalStorage) agar data tetap aman dan persisten.

### 🚀 Cara Menjalankan (Quick Start)

```bash
npm install
npm start
```

### 🗺️ Peta Arsitektur Source Code

> Source code dikelompokkan berdasarkan perannya agar mudah ditelusuri. Detail lengkap setiap fungsi dan grafik pemanggilan antar-file tersedia di [`docs/ALUR_KERJA.md`](./docs/ALUR_KERJA.md).

<details open>
<summary><strong>🚀 Entry Point & Launcher (Titik Masuk Aplikasi)</strong> (1 file)</summary>

| File | Fungsi & Peran dalam Aplikasi |
| :--- | :--- |
| [`server.js`](./server.js) | Server statis ringan tanpa dependensi: node server.js [port] |

</details>

<details open>
<summary><strong>🎨 Antarmuka Pengguna (Frontend / UI & Tampilan)</strong> (2 file)</summary>

| File | Fungsi & Peran dalam Aplikasi |
| :--- | :--- |
| [`index.html`](./index.html) | Kerangka halaman utama antarmuka web (HunterDrop — Rekap Garapan Airdrop) |
| [`style.css`](./style.css) | Aturan tata letak (layout), tema warna, komponen UI, dan desain responsif |

</details>

<details open>
<summary><strong>🧠 Logika Inti & Modul Fitur (Core Application Logic)</strong> (2 file)</summary>

| File | Fungsi & Peran dalam Aplikasi |
| :--- | :--- |
| [`app.js`](./app.js) | Aplikasi Utama HunterDrop — Rekap Garapan Airdrop Harian & Bulanan |
| [`cycle.js`](./cycle.js) | Logika siklus harian 07:00 WIB (00:00 UTC), deteksi "Perlu Update", streak, & rekap bulanan. |

</details>

<details open>
<summary><strong>🗄️ Penyimpanan Data, State & Sinkronisasi Cloud</strong> (2 file)</summary>

| File | Fungsi & Peran dalam Aplikasi |
| :--- | :--- |
| [`store.js`](./store.js) | Penyimpanan lokal offline-first + smart merge untuk sinkronisasi HP <-> Laptop. |
| [`sync.js`](./sync.js) | Sinkronisasi Cloud otomatis HP <-> Laptop menggunakan Supabase REST API (tanpa library berat). |

</details>

<details open>
<summary><strong>⚡ Konfigurasi Platform, PWA & Deployment</strong> (3 file)</summary>

| File | Fungsi & Peran dalam Aplikasi |
| :--- | :--- |
| [`manifest.webmanifest`](./manifest.webmanifest) | Konfigurasi Progressive Web App (PWA) agar aplikasi bisa diinstal di perangkat |
| [`package.json`](./package.json) | Manifest project Node.js, daftar dependensi, dan skrip perintah (npm scripts) |
| [`sw.js`](./sw.js) | Service Worker PWA untuk caching aset & dukungan mode offline |

</details>

<details open>
<summary><strong>🧪 Pengujian & Skrip Utilitas (Tests & Tools)</strong> (2 file)</summary>

| File | Fungsi & Peran dalam Aplikasi |
| :--- | :--- |
| [`tests/airdrop.test.js`](./tests/airdrop.test.js) | Modul Integrasi database & autentikasi cloud Supabase |
| [`tools/gen-icons.js`](./tools/gen-icons.js) | Pembuat ikon PNG aplikasi PWA tanpa dependensi eksternal: node tools/gen-icons.js |

</details>

### 📁 Struktur Direktori

```text
rekap-airdrop/
├── icons/
│   ├── icon-192.png
│   ├── icon-512.png
│   └── icon-maskable-512.png
├── tests/
│   └── airdrop.test.js
├── tools/
│   └── gen-icons.js
├── .env.example
├── .gitignore
├── app.js
├── cycle.js
├── index.html
├── manifest.webmanifest
├── package.json
├── README.md
├── server.js
├── store.js
├── style.css
├── sw.js
└── sync.js
```

### 📝 Riwayat Perubahan Terakhir (Auto-Changelog)

- **19/12/26, 08.31** — .gitignore, README.md, app.js +12 lainnya (+15 baru)

> _Dokumentasi dan pemetaan kode ini disusun otomatis oleh **Antigravity GitHub Sync** agar project selalu rapi dan mudah dipahami kembali kapan pun dibuka._
<!-- ANTIGRAVITY-AUTO-DOC:END -->
