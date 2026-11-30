# LamanKeuangan Web

Versi web dari ERP keuangan proyek **PT. Diande Putra Mandiri** — layar dan
fitur yang sama dengan aplikasi desktop, dibuka lewat peramban sehingga bisa
dipakai bersama dari beberapa komputer.

## Menjalankan

```bash
git clone https://github.com/ridwanlinus/LamanKeuangan-DPM.git
cd LamanKeuangan-DPM
node server.mjs
```

Buka <http://localhost:8090> (harus dengan `http://` dan portnya). Server juga
membuka peramban sendiri bila dijalankan dari sesi desktop.

- Butuh Node 18+ (disarankan 20+). Tidak ada `npm install`, tidak ada dependensi.
- Port diubah lewat `PORT` (mis. `PORT=9000 node server.mjs`). Tanpa `PORT`,
  bila 8090 sibuk server memakai port berikutnya dan menuliskan alamatnya.
- Jangan tutup terminal tempat server berjalan — proses ikut berhenti.
- Server mendengarkan `0.0.0.0`, jadi komputer lain di jaringan kantor bisa
  membuka `http://<ip-komputer>:8090`. Di Ubuntu, izinkan port bila firewall
  aktif: `sudo ufw allow 8090/tcp`.

### Bila localhost tidak bisa dibuka

1. Pastikan terminal masih menjalankan server dan menampilkan
   `LamanKeuangan Web berjalan di http://localhost:<port>`.
2. Periksa dari terminal lain:

   ```bash
   curl http://localhost:8090/api/health
   ```

   Jawaban `{"ok":true,...}` berarti server hidup; masalahnya di alamat yang
   dibuka di peramban (pakai `http`, bukan `https`, dan sertakan port).
3. Bila terminal menampilkan `Port 8090 sudah dipakai`, jalankan
   `PORT=8091 node server.mjs` lalu buka `http://localhost:8091`.
4. Bila muncul pesan Node.js tidak ditemukan, pasang Node.js 18+ lebih dahulu.
5. Alamat `http://0.0.0.0:8090` tidak bisa dibuka; itu hanya alamat dengaran.
   Gunakan `localhost`.

## Akun, login, dan batas proyek

Versi web berjalan sebagai layanan berlangganan: setiap pengguna masuk dengan
username dan password, dan hanya melihat proyek serta cashflow miliknya sendiri.

- Halaman masuk: `/login`. Halaman lain dialihkan ke sana selama belum masuk,
  dan semua endpoint API (kecuali `/api/login`, `/api/logout`, `/api/health`)
  menolak permintaan tanpa sesi.
- Akun bawaan dibuat otomatis saat penyimpanan belum punya pengguna:

  | Username | Password | Peran | Batas proyek |
  | --- | --- | --- | --- |
  | `Ridwan` | `Muhammadd1` | pemilik | tanpa batas |
  | `DPM` | `Password123` | pengguna | 5 |

- Proyek dan cashflow yang sudah ada menjadi milik akun `DPM`, sehingga
  pekerjaan DPM tetap utuh saat login diaktifkan.
- Setelah masuk, aplikasi langsung membuka **Cashflow Perusahaan**; menu itu
  juga berada paling atas, di atas modul proyek.
- Menu **Pengguna** terbuka untuk semua akun dan menampilkan detail perusahaan
  akun tersebut: nama usaha, username, peran, jumlah/batas proyek, dan tanggal
  akun dibuat. Bagi pemilik, halaman yang sama memuat daftar akun beserta
  tombol membuat akun, mengganti password, dan mengatur maksimal proyek
  (0 = tanpa batas). Akun pemilik selalu tanpa batas.
- **Pendaftaran mandiri**: pengunjung membuka `/register` lalu mengisi username,
  nama perusahaan, dan password. Akun tersimpan berstatus *Menunggu* dan belum
  bisa dipakai — login dijawab `403` sampai pemilik menekan **Setujui** di
  halaman Pengguna. Tombol **Tolak** menghapus pendaftaran itu. Ridwan berperan
  sebagai pembuat sekaligus penyetuju akun; akun yang ia buat sendiri langsung
  aktif.
- **Daftar dengan Google**: di halaman **Daftar**, isi nama perusahaan lebih
  dulu lalu tekan *Daftar dengan Google*. Satu akun Google menjadi **satu akun
  LamanKeuangan** yang langsung aktif memakai nama perusahaan itu (email Google
  sudah terverifikasi, jadi tidak perlu persetujuan). Akun tersebut muncul di
  halaman Pengguna dengan tanda `Google` dan emailnya, lalu batas
  proyek/password/hapusnya diatur pemilik seperti akun lain. Bila akun Google
  itu sudah pernah mendaftar, alur ini hanya memasukkan ke akun yang sama —
  bukan membuat akun kedua.
- **Masuk dengan Google**: tombol di halaman **Masuk** hanya untuk akun Google
  yang sudah terdaftar lewat halaman Daftar. Akun Google yang belum terdaftar
  dijawab dengan pesan *Akun Google ini belum terdaftar* dan tidak membuat akun
  baru. Rincian penyiapan ada di bagian
  [Daftar dan masuk dengan Google](#daftar-dan-masuk-dengan-google).
- **Foto profil**: setiap pengguna bisa mengganti fotonya lewat tombol *Ubah
  foto* di halaman Pengguna (gambar diperkecil ke 256 × 256 JPEG di peramban).
  Akun `DPM` memakai logo DPM (`/assets/logo-dpm.png`) sebagai foto awal.
  Akun Google memakai foto profil Google-nya bila tersedia.
- **Aset perusahaan**: menu *Aset Perusahaan* mencatat aset tetap milik akun
  (kode, nama, kategori, lokasi, tanggal dan nilai perolehan, umur ekonomis
  dalam bulan, status, keterangan). Penyusutan dan nilai buku dihitung dengan
  metode garis lurus — nilai perolehan ÷ umur ekonomis — dan isi umur 0 bulan
  untuk aset yang tidak disusutkan seperti tanah. Aset terpisah dari kas proyek
  dan hanya terlihat oleh akun pemiliknya.
- Logo aplikasi memakai logo **LamanDigital** (`/assets/logo-lamandigital.png`);
  logo DPM lama disimpan sebagai `logo-dpm.png` untuk foto profil DPM.
- Batas proyek diperiksa saat membuat proyek baru; proyek yang sudah ada tidak
  terhapus dan data tidak berubah saat batas diturunkan.
- Password disimpan sebagai hash scrypt, sesi berupa cookie `HttpOnly` bertanda
  tangan HMAC (7 hari), jadi tidak perlu penyimpanan sesi di server.
- Kategori biaya masih berupa master bersama untuk semua akun.
- Aplikasi desktop tidak memakai login dan tetap menyimpan data di SQLite.

## Daftar dan masuk dengan Google

Fitur ini memakai OAuth 2.0 Authorization Code tanpa dependensi: server
menukar `code` menjadi token, memverifikasi tanda tangan ID token dengan kunci
publik Google, lalu membuat akun baru (alur **daftar**) atau sesi (alur
**masuk**) seperti login biasa. Client secret hanya ada di server. Saat daftar,
nama perusahaan dari formulir ikut disimpan di cookie state OAuth sehingga
akun Google tetap punya detail perusahaan.

1. Buka [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   → **Create credentials** → **OAuth client ID** → jenis **Web application**.
2. Tambahkan **Authorized redirect URIs**:

   ```
   https://lamkeudpm.vercel.app/api/auth/google/callback
   http://localhost:8090/api/auth/google/callback
   ```

   Untuk domain lain (atau port lain saat mencoba di lokal), tambahkan alamat
   itu dengan akhiran `/api/auth/google/callback`.
3. Pasang dua variabel lingkungan pada project Vercel (Settings → Environment
   Variables) atau terminal lokal:

   ```
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   ```

   `LK_BASE_URL` opsional, dipakai bila alamat publik aplikasi berbeda dari
   `Host` permintaan (mis. di belakang reverse proxy):
   `LK_BASE_URL=https://lamkeudpm.vercel.app`.
4. Deploy/redeploy, lalu tekan **Daftar dengan Google** di `/register` untuk
   membuat akun baru, atau **Masuk dengan Google** di `/login` untuk akun yang
   sudah terdaftar.

Tanpa kedua variabel itu tombol tetap tampil, tetapi kembali ke halaman masuk
 dengan pesan bahwa Google belum aktif; login username/password tidak terganggu.

## Deploy ke Vercel

Vercel menjalankan aplikasi sebagai serverless function: folder aplikasi
read-only dan memori tidak bertahan antar-instans. Karena itu server menyimpan
data sebagai satu objek JSON di **Supabase Storage** bila variabel lingkungan
dari integrasi Supabase tersedia:

```
SUPABASE_URL=https://<project>.supabase.co
SUPABASE_SECRET_KEY=...        # atau SUPABASE_SERVICE_ROLE_KEY (kunci lama)
GOOGLE_CLIENT_ID=...           # opsional: daftar/masuk dengan Google
GOOGLE_CLIENT_SECRET=...
```

Project `lamkeu.dpm` (`https://lamkeudpm.vercel.app`) **tidak** terhubung ke
GitHub, jadi `git push` tidak memicu deploy. Deploy dari folder `web/`:

```bash
cd ~/Desktop/DPM/LamanKeuangan/web
vercel link --project lamkeu.dpm     # sekali saja, membuat .vercel/ (diabaikan Git)
vercel deploy --prod
```

Langkah penyiapan penyimpanan:

1. Pasang integrasi **Supabase** pada project Vercel (Marketplace → Supabase),
   lalu hubungkan ke project ini. Vercel menyetel variabel di atas otomatis.
2. **Redeploy** project agar variabel terbaca.
3. Buka `https://<domain>/api/health`; jawaban `"storage":"supabase"` berarti
data tersimpan permanen.

Bucket privat `lamankeungan` beserta objek `lamankeungan.json` dibuat sendiri
oleh server pada penyimpanan pertama — tidak ada tabel atau SQL yang perlu
dijalankan. Nama bucket dan objek bisa diganti lewat `LK_SUPABASE_BUCKET` dan
`LK_SUPABASE_OBJECT`.

Tanpa Supabase, halaman tetap terbuka tetapi tambah/ubah/hapus ditolak dengan
pesan "Server ini tidak bisa menulis berkas data (folder read-only)…" karena
filesystem Vercel tidak bisa ditulisi. Di mesin/VPS biasa (atau Render,
Railway) penyimpanan berkas tetap dipakai, dan `LK_DATA_DIR` bisa diarahkan ke
folder data permanen.

## Data

- Berkas data: `data/lamankeungan.json`, dibuat otomatis saat pertama
  dijalankan. Repositori ini sengaja **tidak** memuat data keuangan: aplikasi
  mulai dengan kategori bawaan dan daftar proyek kosong.
- Untuk mulai dari data yang sudah ada, letakkan `seed.json` di `data/` sebelum
  server pertama kali dijalankan; isinya dipakai sebagai data awal lalu
  disimpan sebagai `lamankeungan.json`. Berkas seed dari aplikasi desktop
  berisi 2 proyek, 14 kategori, dan transaksi yang tercatat.
- Berkas data diabaikan Git (lihat `.gitignore`), jadi aman menjalankan server
  langsung di folder hasil clone tanpa ikut ter-commit.
- Transaksi proyek dan transaksi cashflow perusahaan disimpan di berkas yang
  sama tetapi di koleksi berbeda (`transactions` dan `cashflow`), sehingga
  laporan proyek tidak pernah bercampur dengan kas perusahaan. Berkas data lama
  otomatis mendapat koleksi `cashflow` kosong.
- Arahkan penyimpanan ke folder lain (mis. untuk cadangan di luar folder
  aplikasi) dengan `LK_DATA_DIR`:

  ```bash
  LK_DATA_DIR=/srv/lamankeuangan node server.mjs
  ```

- Cadangkan cukup dengan menyalin `lamankeungan.json`. Untuk mengulang dari
  data awal, hentikan server lalu hapus berkas itu.

## Fitur

Navigasi dibagi menjadi dua modul: **Proyek** (semua layar proyek) dan
**Perusahaan** (arus kas internal dan aset tetap PT DPM, terpisah dari kas
proyek).

| Layar | Isi |
| --- | --- |
| **Semua Proyek** | KPI proyek/anggaran/realisasi/saldo, peringkat realisasi per proyek, komposisi kategori, tabel kinerja proyek, transaksi terbaru, filter periode, ekspor |
| **Dashboard Proyek** | Pilih proyek, identitas & status, anggaran vs realisasi, arus kas bulanan, komposisi biaya, rincian per kategori, kelompok arus kas, transaksi proyek |
| **Buku Kas Proyek** | Buku kas gabungan atau khusus satu proyek, filter proyek/kategori/jenis/periode/pencarian, tambah/ubah/hapus transaksi |
| **Master Proyek** | CRUD proyek: kode, nama, klien, lokasi, anggaran, periode, status, catatan |
| **Kategori** | CRUD kategori dengan kelompok arus kas, jenis, warna, pemakaian, dan total |
| **Cashflow Perusahaan** | Modul terpisah untuk cash in & cash out internal PT DPM: KPI saldo kas perusahaan, arus kas bulanan, komposisi cash out per kategori, filter jenis/periode/pencarian, CRUD, ekspor |
| **Aset Perusahaan** | Daftar aset tetap dengan nilai perolehan, umur ekonomis, penyusutan garis lurus per bulan, akumulasi penyusutan, dan nilai buku; filter kategori/status/pencarian, CRUD |

**Ekspor Excel** di setiap layar menghasilkan berkas `.xlsx` asli dengan kop
PT. Diande Putra Mandiri, judul laporan, tabel berwarna, filter otomatis,
angka rupiah, dan ringkasan total — formatnya sama dengan ekspor aplikasi
desktop.

## API

Semua dipakai oleh antarmuka web; berguna juga untuk integrasi lain.

```
GET    /api/data                seluruh proyek, kategori, transaksi
GET    /api/meta                daftar kelompok, jenis, status
POST   /api/projects            buat proyek
PUT    /api/projects/:id        ubah proyek
DELETE /api/projects/:id        hapus proyek (transaksinya ikut terhapus)
POST   /api/categories          buat kategori
PUT    /api/categories/:id      ubah kategori
DELETE /api/categories/:id      hapus kategori (ditolak bila masih dipakai)
POST   /api/transactions        buat transaksi proyek
PUT    /api/transactions/:id    ubah transaksi proyek
DELETE /api/transactions/:id    hapus transaksi proyek
GET    /api/cashflow            transaksi cashflow perusahaan
POST   /api/cashflow            buat transaksi cashflow (kind: masuk/keluar)
PUT    /api/cashflow/:id        ubah transaksi cashflow
DELETE /api/cashflow/:id        hapus transaksi cashflow
POST   /api/assets              buat aset perusahaan
PUT    /api/assets/:id          ubah aset perusahaan
DELETE /api/assets/:id          hapus aset perusahaan
POST   /api/export              hasilkan laporan Excel (menerima isi tabel)
GET    /api/health              status server, lokasi data, mode penyimpanan (file/supabase)
POST   /api/register            pendaftaran pengunjung (status menunggu)
GET    /api/auth/google         mulai masuk dengan Google (redirect ke Google)
GET    /api/auth/google/callback  kembali dari Google, membuat sesi
POST   /api/login               masuk, menyetel cookie sesi
POST   /api/logout              keluar, menghapus cookie sesi
GET    /api/me                  akun yang sedang masuk beserta batas proyek
PUT    /api/me                  ganti foto profil sendiri
GET    /api/users               daftar pengguna (pemilik saja)
POST   /api/users               buat pengguna (pemilik saja)
PUT    /api/users/:id           ubah nama, password, atau batas proyek (pemilik saja)
DELETE /api/users/:id           hapus pengguna (pemilik saja)
```

Selain endpoint masuk dan status server, semua permintaan harus membawa cookie
sesi; tanpa itu jawabannya `401`. Permintaan ke data pengguna lain dijawab
`404` agar keberadaan datanya tidak terbocorkan.

Kesalahan dikembalikan sebagai `{"error": "pesan"}` dengan status 4xx/5xx.

## Struktur

```
web/
├── server.mjs            # server HTTP: API, berkas statis, ekspor
├── lib/
│   ├── store.mjs         # penyimpanan JSON + validasi
│   └── xlsx.mjs          # penulis .xlsx tanpa dependensi
├── data/
│   ├── seed.json         # opsional, data awal (tidak disertakan di repo)
│   └── lamankeungan.json # data berjalan (dibuat otomatis, diabaikan Git)
└── public/
    ├── index.html
    ├── css/app.css
    ├── js/app.js
    └── assets/           # logo & ikon DPM
```

## Catatan pemakaian

- `LK_NO_OPEN=1 node server.mjs` mematikan pembukaan peramban otomatis.
- Aplikasi ini memakai login akun sendiri (lihat bagian *Akun, login, dan
  batas proyek*) dan bisa diakses dari internet; tetap disarankan memakai
  HTTPS, misalnya lewat Vercel atau reverse proxy Caddy/Nginx.
- Penyimpanan JSON cocok untuk satu kantor dengan beberapa pengguna; tulis
  dilakukan berurutan oleh satu proses server. Untuk pemakaian yang jauh lebih
  besar, pindahkan `lib/store.mjs` ke basis data.
- Aplikasi desktop tetap bisa dipakai berdampingan; keduanya menyimpan data
  terpisah (SQLite vs JSON).
