# TaniAI — Asisten Petani Indonesia 🌿

Aplikasi web PWA asisten/penyuluh pertanian berbasis AI (Gemini) — **100% gratis** (zero-cost), ringan, mobile-first, dan bisa dipasang ke layar utama HP (Add to Home Screen).

**Cara kerja singkat:**

```
┌─────────────────────────┐        ┌──────────────────────────┐       ┌──────────────────┐
│  HP Petani              │        │  Google Apps Script      │       │  Google Gemini   │
│  GitHub Pages (statis)  │ POST → │  (Web App, jadi backend) │  →    │  gemini-2.5-flash│
│  HTML + Tailwind + JS   │        │  - validasi id_token     │       │  (free tier)     │
│  Riwayat chat di HP     │        │  - catat pengguna ke     │       └──────────────────┘
│  (localStorage)         │        │    Sheets tab "Users"    │
└─────────────────────────┘        │  - proxy API key aman    │
        │  Login Google (GIS)      └──────────────────────────┘
        └──────────────── Google ────────────────┘
```

- **API key Gemini tidak pernah terekspos ke browser** — semua request AI melewati Apps Script.
- **Foto daun & riwayat chat TIDAK disimpan di server.** Google Sheets hanya mencatat pendaftaran pengguna (ID_Google, Email, Nama, Foto, Waktu_Daftar).
- Riwayat obrolan + konteks tanaman tersimpan di **localStorage HP pengguna**.

---

## File yang perlu di-upload

| File | Fungsi | Ditaruh di |
|---|---|---|
| `index.html` | Halaman utama (login + chat) | GitHub Pages |
| `app.js` | Logika aplikasi | GitHub Pages |
| `manifest.json` | Konfigurasi PWA | GitHub Pages |
| `sw.js` | Service Worker (offline) | GitHub Pages |
| `icons/` | Ikon aplikasi (dari logo, emblem saja tanpa teks) | GitHub Pages |
| `Code.gs` | Backend Apps Script | Google Apps Script |

> `README.md` ini tidak wajib di-upload, tapi berguna kalau ikut di-commit.

---

## LANGKAH A — Google Sheets sebagai database pengguna

1. Buka [sheets.new](https://sheets.new) (pastikan memakai akun Google yang akan jadi "pemilik" aplikasi).
2. Beri nama file, misal **TaniAI Users**.
3. **Tidak perlu buat kolom manual** — tab `Users` dan header kolom (`ID_Google, Email, Nama, Foto, Waktu_Daftar`) dibuat otomatis oleh `Code.gs` saat pengguna pertama mendaftar. Kalau mau manual: buat tab bernama persis `Users` dengan 5 kolom itu di baris 1.
4. Menu **Extensions → Apps Script**. Akan terbuka editor Apps Script yang terikat (bound) dengan spreadsheet ini.
5. Hapus isi editor, tempel seluruh isi file **`Code.gs`**, lalu simpan (ikon disket / `Ctrl+S`).

## LANGKAH B — API Key Gemini (Google AI Studio)

1. Buka [aistudio.google.com](https://aistudio.google.com) → login dengan akun Google.
2. Klik **Get API key** (atau *Create API key*) → **Create API key in new project**.
3. Salin key (formatnya `AIza...`).
4. Kembali ke editor Apps Script (Langkah A) → klik ikon **⚙ Project Settings** di panel kiri → scroll ke **Script Properties** → **Add script property**:
   - Property: `GEMINI_API_KEY`
   - Value: tempel key tadi → **Save**.
5. Masih di `Code.gs`, ganti baris konfigurasi:
   ```js
   const OAUTH_CLIENT_ID = 'PASTE_CLIENT_ID_ANDA_DISINI.apps.googleusercontent.com';
   ```
   isi dengan Client ID yang dibuat di Langkah C (langkah ini bisa ditunda sampai C selesai, lalu simpan ulang).

## LANGKAH C — OAuth Client ID (Google Cloud Console)

1. Buka [console.cloud.google.com](https://console.cloud.google.com) → pilih/buat project (boleh pakai project yang sama dengan API key).
2. **OAuth consent screen** (di UI baru: menu *Google Auth Platform → Branding / Audiences*):
   - User type: **External** → Create.
   - Isi **App name** = `TaniAI`, **User support email** = email kamu, **Developer contact email** = email kamu. Sisanya boleh dilewati → Save.
   - Scopes tidak perlu ditambah manual (GIS memakai scope default `openid email profile`).
   - **Penting:** di tab *Audience*, ubah **Publishing status** dari *Testing* ke **In production** (klik *Publish app* → confirm). Kalau dibiarkan *Testing*, hanya "test users" yang bisa login.
3. Menu **Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**.
   - Name: `TaniAI Web`.
   - **Authorized JavaScript origins** (klik *Add URI*):
     ```
     https://USERNAME.github.io
     http://localhost:8000
     ```
     Ganti `USERNAME` dengan username GitHub kamu. Baris `localhost` hanya untuk uji coba di komputer — boleh dihapus nanti.
   - **Authorized redirect URIs tidak perlu diisi** (tombol GIS tidak memakai redirect).
4. Salin **Client ID** yang muncul (format `1234567890-xxxx.apps.googleusercontent.com`).

> Catatan: origin `https://USERNAME.github.io` otomatis mencakup semua halaman di bawahnya, termasuk `https://USERNAME.github.io/taniai/`. Jadi satu origin cukup walau repo bukan `username.github.io`.

## LANGKAH D — Isi konfigurasi di kedua file

1. **`app.js`** (baris paling atas) — ganti dua nilai ini:
   ```js
   const CONFIG = {
     GAS_URL: 'PASTE_URL_WEB_APP_GOOGLE_APPS_SCRIPT_DISINI',   // diisi setelah Langkah E (deploy GAS)
     GOOGLE_CLIENT_ID: 'PASTE_CLIENT_ID_GOOGLE_DISINI.apps.googleusercontent.com' // Client ID dari Langkah C
   };
   ```
2. **`Code.gs`** — pastikan `OAUTH_CLIENT_ID` sudah diisi Client ID yang sama, lalu simpan.

## LANGKAH E — Deploy backend (Google Apps Script Web App)

1. Di editor Apps Script (file `Code.gs`), klik **Deploy → New deployment**.
2. Ikon roda gigi di kiri atas → pilih **Web app**.
3. Isi:
   - Description: `TaniAI backend v1`
   - Execute as: **Me** (kamu)
   - Who has access: **Anyone**  ← wajib, kalau tidak frontend tidak bisa memanggil.
4. Klik **Deploy** → izinkan akses (Authorize) → pilih akun kamu → *Advanced → Go to ... (unsafe)* itu peringatan normal karena script buatan sendiri → **Allow**.
5. Salin **Web app URL** (format `https://script.google.com/macros/s/AKfycb.../exec`).
6. Isi URL itu ke `CONFIG.GAS_URL` di `app.js` (Langkah D).
7. **Cek cepat:** buka URL Web App di browser → kalau muncul `{"ok":true,"app":"TaniAI Backend",...}` berarti backend hidup.

> Setiap kali mengubah `Code.gs` di masa depan: **Deploy → Manage deployments → ikon pensil → Version: New version → Deploy**, agar perubahan berlaku. URL tetap sama.

## LANGKAH F — Deploy frontend ke GitHub Pages

1. Login GitHub → buat repository baru, misal `taniai` (Public).
2. Upload semua file frontend (`index.html`, `app.js`, `manifest.json`, `sw.js`, folder `icons/`). Lewat web: **Add file → Upload files** (drag semuanya sekaligus, ikon ikut). Lewat git:
   ```bash
   git clone https://github.com/USERNAME/taniai.git
   cp -r taniai/* .   # index.html, app.js, manifest.json, sw.js, icons/
   git add . && git commit -m "TaniAI v1" && git push
   ```
3. **Settings → Pages** → Source: *Deploy from a branch* → Branch: `main`, folder `/ (root)` → Save.
4. Tunggu 1–3 menit. Alamat situs: `https://USERNAME.github.io/taniai/` (atau `https://USERNAME.github.io/` kalau repo-nya `username.github.io`).
5. Buka di HP → login dengan Google → coba tanya "cara ngatasi daun cabai keriting" → coba kirim foto daun.

### Pasang di HP (Add to Home Screen)

- **Android (Chrome):** buka situs → menu ⋮ → **Add to Home screen / Install app** → ikon TaniAI muncul seperti app biasa, layar penuh tanpa address bar.
- **iPhone (Safari):** tombol **Share** (kotak dengan panah) → **Add to Home Screen**.

---

## Uji coba cepat (checklist)

- [ ] Tombol **Masuk dengan Google** muncul & login sukses → muncul sapaan "Selamat datang".
- [ ] Baris baru muncul di tab `Users` berisi ID_Google, Email, Nama, Foto, Waktu_Daftar.
- [ ] Chat teks dijawab dengan gaya Pak Tani (tanpa basa-basi robot).
- [ ] Foto daun bisa dikirim (kamera & galeri) dan ada pratinjau + tombol batalkan.
- [ ] Tombol mic: bicara "daun padi menguning" muncul sebagai teks (Chrome/Android).
- [ ] **Bersihkan Riwayat** menghapus semua bubble chat; riwayat kembali setelah chat lagi? (tidak — sudah dihapus, itu memang perilakunya).
- [ ] Mode pesawat → aplikasi tetap terbuka (dari cache), chat bilang sinyal putus dengan sopan.
- [ ] Foto daun/chat TIDAK muncul di Google Sheets (hanya di HP).

## Troubleshooting

| Gejala | Penyebab & solusi |
|---|---|
| Tombol Google tidak muncul | `GOOGLE_CLIENT_ID` belum diisi / origin `https://USERNAME.github.io` belum didaftar di Langkah C.3. Cek juga popup-blocker. |
| `Token bukan untuk aplikasi ini (aud mismatch)` | Client ID di `app.js` ≠ `OAUTH_CLIENT_ID` di `Code.gs`. Samakan keduanya. |
| `Server menolak permintaan` saat chat | URL Web App salah (harus berakhiran `/exec`) atau *Who has access* belum `Anyone`. Deploy ulang. |
| Error saat pertama deploy GAS "unsafe" | Normal — itu peringatan karena mengizinkan script milikmu sendiri. Pilih Advanced → Go to → Allow. |
| `Kuota gratis AI sedang penuh` | Free tier Gemini ±15 request/menit. Tunggu 1–2 menit, kirim ulang. |
| Perubahan `Code.gs` tidak berpengaruh | Harus buat **New version** di Manage deployments (Langkah E catatan). |
| Foto dikirim tapi jawaban minta potret ulang | Foto memang buram/gelap — itu perilaku pengaman AI, bukan bug. |
| Tombol mic tidak ada | Browser tidak mendukung Web Speech API (mis. Firefox/iOS non-Safari). Pakai Chrome. |
| PWA tidak menawarkan install | Pastikan buka via `https://` (bukan `file://`), manifest & sw.js ter-upload, lalu buka 2× (visit pertama mengaktifkan service worker). |

## Catatan privasi & biaya

- **Biaya:** semuanya free tier — GitHub Pages, Apps Script, Gemini free tier, Google Identity. Tidak ada server sewaan.
- **Privasi:** Google Sheets hanya menyimpan 5 kolom pendaftaran. Riwayat chat, konteks tanaman, dan foto daun hanya ada di `localStorage` HP pengguna dan bisa dihapus kapan saja lewat tombol **Bersihkan Riwayat**.
- **Batasan wajar:** satu Web App GAS bisa dipakai banyak pengguna; kalau pemakaian sangat ramai, kuota GAS (UrlFetch ±20.000/hari) dan kuota Gemini free tier jadi batas alami.
