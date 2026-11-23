# DOKUMENTASI USER-CENTERED DESIGN (ISO 9241-210), EVALUASI USABILITY, DAN PEMETAAN PIPELINE DATA EDULAB 2026

> **Catatan Metodologis:** Dokumen ini menyajikan kerangka kerja resmi UCD ISO 9241-210, artefak perencanaan dan riset (persona, user journey, spesifikasi kebutuhan, serta skenario usability testing), pemetaan 6 komponen pipeline data, dan spesifikasi pemilihan trigger n8n untuk platform **Beasiswa EduLab 2026**. Sesuai kaidah ilmiah dan integritas rekayasa, **tidak ada data hasil wawancara fiktif atau skor pengujian dummy** yang diklaim di dalam dokumen ini; seluruh instrumen disediakan untuk pengumpulan data empiris oleh pengguna nyata (*Participant* dan *Admin*).

---

## 1. ENAM PRINSIP UCD (ISO 9241-210) PADA EDULAB

| No | Prinsip ISO 9241-210 | Penerapan Nyata pada Sistem Beasiswa EduLab 2026 |
|---|---|---|
| 1 | **Desain didasarkan pada pemahaman eksplisit tentang pengguna, tugas, dan lingkungan** | Memisahkan konteks penggunaan antara **Participant** (mahasiswa yang mencari informasi, mendaftar, mengunggah berkas, dan memantau hasil seleksi) dengan **Admin** (tim penyeleksi yang memverifikasi dokumen, menilai dengan rubrik terstruktur, dan memublikasikan keputusan). |
| 2 | **Pengguna dilibatkan di seluruh proses desain dan pengembangan** | Menyediakan kanal keterlibatan langsung di dalam dashboard berupa **Kuesioner SUS 10 Butir Standar**, **Formulir Feedback Pengguna Terkategorisasi**, serta **Pencatat Skenario Usability Testing**. |
| 3 | **Desain digerakkan dan disempurnakan oleh evaluasi yang berpusat pada pengguna** | Setiap perubahan antarmuka diukur menggunakan 5 metrik kuantitatif: *SUS Score*, *Task Completion Rate*, *Task Completion Time / Time-to-Insight*, *Fatal Error Count*, dan *Feedback Count*. |
| 4 | **Proses bersifat iteratif** | Mengikuti siklus berkelanjutan **Plan → Research → Design → Measure → Adapt**, di mana hambatan (*pain points*) yang tercatat saat pengujian digunakan sebagai daftar prioritas perbaikan (*backlog adaptasi*). |
| 5 | **Desain mencakup keseluruhan pengalaman pengguna** | Meliputi pengalaman dari halaman sambutan (*Landing Page*), kemudahan autentikasi, kejelasan panduan di halaman *Tentang Beasiswa* & *FAQ*, bantuan instan *EduLab AI Chatbot*, pengisian formulir dengan *draft recovery*, hingga transparansi halaman *Hasil Seleksi* dan notifikasi otomatis via n8n. |
| 6 | **Tim desain melibatkan keterampilan dan perspektif multidisiplin** | Mengintegrasikan perspektif *UX Engineering* (kemudahan alur & aksesibilitas), *Frontend Engineering* (kinerja SPA & tema Light/Dark), *Database Security* (Supabase RLS & isolasi data pribadi), serta *Workflow Automation* (n8n event-driven & scheduled triggers). |

---

## 2. PEMETAAN AKTIVITAS UCD & ARTEFAK EDULAB

Empat aktivitas inti UCD menurut ISO 9241-210 (**Understand context of use**, **Specify user requirements**, **Produce design solutions**, **Evaluate design against requirements**) dipetakan ke dalam lima tahapan operasional berikut:

| Aktivitas Operasional | Aktivitas Inti ISO 9241-210 | Artefak EduLab | Status Artefak |
|---|---|---|---|
| **Plan** | Perencanaan proses UCD | Tujuan evaluasi, lingkup dua peran (*Participant* & *Admin*), sasaran metrik awal ($SUS \ge 70$, *Task Completion* $100\%$, *Fatal Error* $= 0$), dan jadwal siklus evaluasi. | Tersedia di dokumen ini & modul Evaluasi Usability |
| **Research** | *1. Understand context of use*<br>*2. Specify user requirements* | Profil Persona (*Participant* & *Admin*), Peta Perjalanan Pengguna (*User Journey Map*), Daftar Kebutuhan Fungsional & Non-Fungsional, serta Template Catatan Wawancara/Observasi. | Tersedia (Template siap diisi data pengujian nyata) |
| **Design** | *3. Produce design solutions* | Arsitektur SPA terpisah pra-login & pasca-login, desain *Clean Light Modern SaaS Dashboard*, mode Terang/Gelap, formulir pendaftaran terintegrasi database, *Admin Scholarship Review*, dan *Hasil Seleksi Participant*. | Terimplementasi pada aplikasi |
| **Measure** | *4. Evaluate design against requirements* | Instrumen Kuesioner **SUS (10 butir standar Likert 1–5)** terpisah untuk *Participant* dan *Admin*, Formulir **Feedback Pengguna**, dan **Timer & Pencatat Skenario Usability Testing** (6 tugas *Participant*, 6 tugas *Admin*). | Terimplementasi pada menu `Evaluasi & Feedback` (`data-page="usability"`) |
| **Adapt** | Iterasi perbaikan berbasis hasil evaluasi | Rekapitulasi masalah usability, matriks prioritas perbaikan (*Severity × Frequency*), dan perbandingan metrik *Before vs After*. | Template & panel rekapitulasi tersedia di dashboard |

---

## 3. ARTEFAK RESEARCH: PERSONA & USER JOURNEY

### 3.1 Profil Persona Utama (Hipotesis Kerja untuk Diuji)

#### Persona A — Participant (Calon Penerima Beasiswa)
- **Peran:** Mahasiswa Perguruan Tinggi Aktif (Semester 2–6)
- **Tujuan Utama:**
  1. Memahami syarat, benefit, dokumen wajib, dan jadwal seleksi Beasiswa EduLab 2026 tanpa kebingungan.
  2. Mengisi formulir pendaftaran dan mengunggah dokumen pendukung dengan kepastian bahwa data berhasil tersimpan di server.
  3. Memantau status verifikasi dan melihat keputusan hasil seleksi resmi secara aman dan privat.
- **Potensi Hambatan (*Pain Points* yang Perlu Diuji):**
  - Ketidakpastian apakah format/ukuran dokumen memenuhi syarat sebelum dikirim.
  - Kekhawatiran kehilangan isian formulir ketika berpindah menu di dalam dashboard.
  - Kebingungan membedakan antara status pendaftaran *"Terkirim (Submitted)"* dengan keputusan akhir *"Menunggu Hasil Seleksi"*.

#### Persona B — Admin (Tim Penyeleksi & Verifikator Beasiswa)
- **Peran:** Staf Operasional & Komite Seleksi Beasiswa EduLab
- **Tujuan Utama:**
  1. Menemukan dan memfilter data pendaftar dengan cepat (*low Time-to-Insight*).
  2. Memeriksa kelengkapan biodata dan memverifikasi keabsahan dokumen peserta dalam satu tampilan terpadu.
  3. Memberikan skor objektif sesuai bobot kriteria (Ekonomi 40%, Akademik 30%, Nonakademik 15%, Motivasi 15%), menetapkan keputusan (*Selected* / *Rejected*), dan memublikasikan hasil seleksi secara terkontrol.
- **Potensi Hambatan (*Pain Points* yang Perlu Diuji):**
  - Waktu pencarian peserta yang lama jika daftar pengajuan bertambah banyak.
  - Risiko salah memublikasikan keputusan seleksi sebelum seluruh kriteria selesai dinilai.
  - Kebutuhan memisahkan catatan evaluasi internal (*admin_note*) agar tidak pernah bocor ke tampilan peserta.

---

### 3.2 Peta Perjalanan Pengguna (*User Journey Map*)

#### A. User Journey — Participant
| Tahap | Tindakan Pengguna | Titik Sentuh (*Touchpoint*) | Kebutuhan Informasi / Evaluasi Usability |
|---|---|---|---|
| **1. Orientasi & Autentikasi** | Membuka website, membuat akun, dan login ke portal | `#landingPage`, `#registerPage`, `#loginPage` | Apakah pemisahan halaman sambutan dan dashboard memudahkan fokus login/registrasi? |
| **2. Eksplorasi Informasi** | Membaca syarat, benefit, dokumen, kriteria, timeline, atau bertanya ke chatbot | Menu `Home`, `Tentang Beasiswa`, `FAQ`, `EduLab AI Chatbot` | Seberapa cepat peserta menemukan daftar 5 dokumen persyaratan wajib? |
| **3. Pendaftaran & Unggah Berkas** | Mengisi biodata, kondisi ekonomi, esai motivasi, dan mengunggah dokumen | Menu `Pendaftaran` (`data-page="registration"`) | Apakah validasi input dan pesan konfirmasi penyimpanan ke database sudah jelas? |
| **4. Pemantauan & Pengumuman** | Memeriksa status seleksi dan membaca pengumuman keputusan resmi | Menu `Hasil Seleksi` (`data-page="results"`) & Email Notifikasi (WF-04) | Apakah status *Menunggu Hasil*, *Diterima*, atau *Belum Diterima* mudah dipahami? |
| **5. Evaluasi Pengalaman** | Mengisi kuesioner SUS dan mengirim laporan kendala/saran | Menu `Evaluasi & Feedback` (`data-page="usability"`) | Apakah peserta dapat menyelesaikan 10 butir SUS dan mengirim feedback tanpa hambatan? |

#### B. User Journey — Admin
| Tahap | Tindakan Pengguna | Titik Sentuh (*Touchpoint*) | Kebutuhan Informasi / Evaluasi Usability |
|---|---|---|---|
| **1. Pemantauan Ringkasan** | Login sebagai admin dan melihat KPI pendaftar | `Scholarship Review` — KPI Summary Cards | Berapa detik yang dibutuhkan admin untuk mengetahui jumlah pendaftar berstatus *Submitted*? (*Time-to-Insight*) |
| **2. Pencarian & Filter** | Mencari nama/nomor registrasi atau memfilter status pengajuan | Search Bar & Filter Dropdown pada `Scholarship Review` | Apakah pencarian dan filter merespons secara instan dan akurat? |
| **3. Verifikasi Dokumen** | Membuka drawer detail peserta dan memeriksa berkas unggahan | Detail Drawer — Tab/Bagian *Application Documents* | Apakah perubahan status dokumen (*Approved* / *Rejected*) mudah dilakukan dan memicu notifikasi (WF-03)? |
| **4. Penilaian & Keputusan** | Mengisi skor rubrik, menulis `admin_note`, memilih keputusan, dan klik *Publish* | Detail Drawer — *Scoring Rubrics* & *Final Selection Decision* | Apakah perhitungan total skor otomatis akurat dan status publikasi (`published_at`) jelas? |
| **5. Evaluasi & Monitoring** | Mengisi SUS Admin dan meninjau rekapitulasi metrik usability & feedback | Menu `Evaluasi & Feedback` (`data-page="usability"`) | Apakah data SUS *Participant* dan *Admin* terpisah dengan benar di laporan rekapitulasi? |

---

## 4. SPESIFIKASI KEBUTUHAN PENGGUNA (*USER REQUIREMENTS*)

| ID | Kelompok Pengguna | Kebutuhan Pengguna (*Requirement*) | Kriteria Penerimaan (*Acceptance Criteria*) |
|---|---|---|---|
| **UR-P01** | Participant | Menemukan informasi & persyaratan beasiswa | Sub-navigasi anchor pada halaman `Tentang Beasiswa` mengarahkan langsung ke bagian Persyaratan & Dokumen. |
| **UR-P02** | Participant | Membuat akun & masuk ke sistem | Validasi email & password memberikan umpan balik jelas; sesi login mengarahkan ke `Home Dashboard`. |
| **UR-P03** | Participant | Mengisi formulir & mengunggah dokumen | Data tersimpan ke tabel `applications`, `applicant_details`, dan `application_documents` dengan nomor registrasi unik. |
| **UR-P04** | Participant | Melihat status & hasil seleksi secara aman | Halaman `Hasil Seleksi` hanya menampilkan pengajuan milik `auth.uid()` dan hanya menampilkan keputusan jika `published_at IS NOT NULL`. |
| **UR-P05** | Participant | Memperoleh bantuan instan | Widget `EduLab AI Chatbot` dapat dibuka dari halaman dashboard mana pun tanpa merusak state halaman. |
| **UR-A01** | Admin | Melihat & mencari daftar pendaftar | Tabel `Scholarship Review` memuat daftar pengajuan dilengkapi fitur pencarian, filter status, dan pengurutan. |
| **UR-A02** | Admin | Memeriksa data & memverifikasi dokumen | Drawer detail menampilkan profil lengkap, data ekonomi, esai, serta kontrol status verifikasi tiap dokumen. |
| **UR-A03** | Admin | Memberikan penilaian & memublikasikan keputusan | Admin dapat menyimpan skor per kriteria, menghitung skor akhir, menyimpan *draft* keputusan, dan memublikasikan hasil (`published_at`). |
| **UR-U01** | Participant & Admin | Mengevaluasi usability secara terukur | Sistem menyediakan kuesioner SUS 10 butir standar, form feedback terkategorisasi, dan pencatat skenario uji dengan pemisahan peran (`participant` vs `admin`). |

---

## 5. SKENARIO PENGUJIAN USABILITY (*USABILITY TESTING PROTOCOL*)

> **Penting:** Tabel di bawah adalah protokol resmi untuk menjalankan pengujian bersama pengguna nyata. Jangan mengisi angka fiktif; gunakan fitur **Pencatat Skenario Usability Testing** pada menu `Evaluasi & Feedback` saat sesi pengujian berlangsung.

### 5.1 Skenario Pengujian Participant (6 Tugas Inti)
| Kode Tugas | Nama Tugas | Instruksi Skenario untuk Partisipan Uji | Kriteria Keberhasilan (*Success Criteria*) |
|---|---|---|---|
| **UT-P1** | Menemukan informasi beasiswa | *"Dari halaman Home setelah login, temukan halaman yang memuat penjelasan lengkap mengenai program dan benefit Beasiswa EduLab 2026."* | Pengguna berhasil membuka menu `Tentang Beasiswa` dan menampilkan bagian Deskripsi & Benefit. |
| **UT-P2** | Menemukan persyaratan | *"Temukan daftar persyaratan peserta dan 5 dokumen wajib yang harus disiapkan."* | Pengguna berhasil menavigasi ke bagian Persyaratan Peserta dan Dokumen Persyaratan. |
| **UT-P3** | Menyelesaikan pendaftaran | *"Buka halaman Pendaftaran, lengkapi seluruh kolom identitas, akademik, ekonomi, dan esai motivasi."* | Seluruh field wajib terisi valid tanpa pesan error yang membingungkan. |
| **UT-P4** | Mengunggah dokumen | *"Pilih berkas dokumen persyaratan pada formulir pendaftaran dan kirimkan pengajuan Anda."* | Pengajuan berhasil tersimpan ke database dan pengguna menerima Nomor Registrasi. |
| **UT-P5** | Melihat status pengajuan | *"Periksa apakah pengajuan Anda sudah tercatat beserta status proses seleksinya saat ini."* | Pengguna menemukan status pengajuan dan nomor registrasinya. |
| **UT-P6** | Melihat hasil seleksi | *"Buka menu Hasil Seleksi dan periksa keputusan resmi serta tanggal pengumuman beasiswa Anda."* | Pengguna membuka menu `Hasil Seleksi` (`data-page="results"`) dan membaca kartu status hasil seleksi miliknya. |

### 5.2 Skenario Pengujian Admin (6 Tugas Inti)
| Kode Tugas | Nama Tugas | Instruksi Skenario untuk Admin Uji | Kriteria Keberhasilan (*Success Criteria*) |
|---|---|---|---|
| **UT-A1** | Membuka Scholarship Review | *"Dari dashboard Admin, buka halaman pengelolaan dan seleksi pengajuan beasiswa."* | Admin berhasil membuka menu `Scholarship Review` pada kelompok `ANALYTICS ADMIN`. |
| **UT-A2** | Menemukan peserta | *"Gunakan kolom pencarian atau filter untuk menemukan seorang peserta tertentu di dalam tabel."* | Admin berhasil menemukan baris peserta yang dicari dan membuka panel detailnya (*Time-to-Insight* tercatat). |
| **UT-A3** | Memeriksa dokumen | *"Periksa daftar dokumen peserta tersebut dan ubah status verifikasi salah satu dokumen."* | Status verifikasi dokumen berhasil diperbarui dan tersimpan ke database. |
| **UT-A4** | Memberikan skor | *"Masukkan nilai evaluasi pada rubrik penilaian peserta dan simpan skornya."* | Skor rubrik tersimpan dan nilai total terhitung secara akurat. |
| **UT-A5** | Menetapkan keputusan | *"Tetapkan keputusan seleksi (Selected atau Rejected) beserta catatan internal admin sebagai draft."* | Keputusan seleksi dan `admin_note` berhasil disimpan tanpa langsung terekspos ke peserta jika belum dipublikasikan. |
| **UT-A6** | Memublikasikan hasil | *"Publikasikan hasil seleksi peserta tersebut agar dapat dilihat pada halaman Hasil Seleksi peserta."* | Timestamp `published_at` terisi dan status publikasi berubah menjadi *Published*. |

---

## 6. PEMETAAN 6 KOMPONEN PIPELINE DATA EDULAB

```
[1. SUMBER DATA]                 [2. PEMICU (TRIGGER)]          [3. PEMROSESAN (PROCESSING)]
- Form Pendaftaran               - Webhook (Real-time event)    - Validasi skema & kepemilikan (auth.uid)
- Status Pengajuan & Dokumen     - Schedule (Asia/Jakarta)      - Perhitungan rumus SUS ((Σ kontribusi) × 2.5)
- Keputusan Hasil Seleksi        - Manual (Testing & Debug)     - Transformasi payload & deduplikasi event
- Kuesioner SUS (10 butir)                                      - Pemetaan status & rekapitulasi metrik
- Feedback & Log Usability Test
        │                                  │                              │
        ▼                                  ▼                              ▼
[4. PENYIMPANAN (STORAGE)]       [5. PENYAJIAN (PRESENTATION)]  [6. PEMANTAUAN (MONITORING)]
- Supabase PostgreSQL (RLS)      - Dashboard Participant        - n8n Execution Log & Error Log
- Supabase Storage Bucket        - Dashboard Admin & Analytics  - Tabel automation_delivery_logs
  (application-documents)        - Scholarship Review           - Metrik Usability (SUS, Completion, Error)
                                 - Halaman Hasil Seleksi
                                 - Halaman Evaluasi & Feedback
```

### Rincian Pemetaan Komponen Pipeline
1. **Sumber Data (*Data Sources*):**
   - Transaksional Beasiswa: Formulir pendaftaran peserta, status pengajuan (`applications`), status verifikasi dokumen (`application_documents`), skor rubrik (`application_scores`), dan keputusan seleksi (`selection_results`).
   - Evaluasi Usability: Jawaban 10 butir kuesioner SUS (`usability_sus_responses`), laporan kendala/saran (`usability_feedback`), serta log penyelesaian skenario uji (`usability_test_sessions`).
2. **Pemicu (*Triggers*):**
   - **Webhook (Event-Driven Real-Time):** Digunakan ketika pendaftaran dikirim (WF-02), status dokumen diverifikasi (WF-03), hasil seleksi dipublikasikan (WF-04), dan kuesioner SUS dikirim (WF-05).
   - **Schedule (Time-Driven Batch — `Asia/Jakarta`):** Digunakan untuk pengingat pengajuan/revisi dokumen yang belum selesai serta laporan berkala statistik pendaftaran dan rekap usability ke admin (WF-06).
   - **Manual:** Digunakan khusus saat pengujian, pengembangan, dan *debugging* workflow di editor n8n.
3. **Pemrosesan (*Processing*):**
   - Validasi kelengkapan field, rentang nilai Likert 1–5 pada 10 butir SUS, dan perhitungan skor:
     $$SUS = \left( \sum_{i \in \{1,3,5,7,9\}} (x_i - 1) + \sum_{j \in \{2,4,6,8,10\}} (5 - x_j) \right) \times 2.5$$
   - Validasi keamanan (`published_at IS NOT NULL` sebelum pengumuman dikirim; sanitasi agar NIK, alamat, penghasilan, dan `admin_note` tidak pernah dikirim ke pihak yang tidak berhak).
   - Deduplikasi event menggunakan `idempotency_key` (`event_type + entity_id + status/timestamp`) untuk mencegah pengiriman email ganda.
4. **Penyimpanan (*Storage*):**
   - **Supabase PostgreSQL** tetap menjadi *Single Source of Truth* dengan perlindungan **Row Level Security (RLS)** dan **Supabase Auth**.
   - **Supabase Storage** mengelola berkas dokumen persyaratan.
   - n8n **tidak** menggantikan fungsi autentikasi, RLS, maupun database utama.
5. **Penyajian (*Presentation*):**
   - Dirender secara dinamis melalui `#app` pada SPA EduLab: *Dashboard Participant*, *Halaman Hasil Seleksi*, *Scholarship Review Admin*, dan halaman *Evaluasi & Feedback Usability*.
6. **Pemantauan (*Monitoring*):**
   - *n8n Execution Log*, pencatatan status pengiriman di tabel `automation_delivery_logs` (`pending`, `sent`, `failed`, `skipped_duplicate`), serta pantauan *Usability Metrics* (rata-rata SUS per peran, *Task Completion Rate*, *Fatal Error Count*, dan daftar feedback terbuka).

---

## 7. MATRIKS PEMILIHAN TRIGGER N8N & ARSITEKTUR WORKFLOW (WF-01 s.d. WF-06)

| Kode | Nama Workflow | Jenis Trigger | Alasan Pemilihan Trigger | Aturan Keamanan & Reliabilitas Utama |
|---|---|---|---|---|
| **WF-01** | **EduLab Chatbot** *(Existing)* | **Webhook** (`POST /webhook/edulab-chat`) | Interaksi percakapan membutuhkan respons sinkron real-time saat pengguna mengirim pesan. | **Dipertahankan tanpa perubahan** agar chatbot yang sudah berjalan tidak terganggu. |
| **WF-02** | **Registration Notification** | **Webhook** (`POST /webhook/edulab-registration-submitted`) | Konfirmasi pendaftaran harus dikirim seketika setelah transaksi database `applications` berhasil (*transactional confirmation*). | Hanya dipicu setelah `INSERT/UPDATE` ke Supabase sukses; tidak mengirim NIK/penghasilan; menggunakan `idempotency_key: reg_{application_id}`. |
| **WF-03** | **Document Review Notification** | **Webhook** (`POST /webhook/edulab-document-reviewed`) | Peserta perlu segera mengetahui jika ada dokumen yang *Rejected* (perlu revisi) atau *Approved* tepat saat admin memverifikasi. | Memvalidasi status baru (`approved`/`rejected`); tidak melampirkan file mentah di payload; mencatat log pengiriman. |
| **WF-04** | **Selection Announcement** | **Webhook** (`POST /webhook/edulab-selection-published`) | Pemberitahuan hasil seleksi bersifat *event-driven* tepat ketika admin menekan tombol publikasi keputusan. | Wajib memverifikasi `published_at IS NOT NULL`; tidak menyertakan `admin_note` atau `total_score`; email bersifat pemberitahuan sedangkan keputusan resmi tetap dilihat di portal EduLab. |
| **WF-05** | **SUS Processing & Validation** | **Webhook** (`POST /webhook/edulab-sus-submitted`) | Memproses dan memvalidasi 10 jawaban SUS secara real-time saat responden mengirim kuesioner serta mengembalikan rincian skor terverifikasi. | Memvalidasi tepat 10 jawaban bernilai integer 1–5; memisahkan `evaluator_role` (`participant` vs `admin`); tidak mengekspos data sensitif. |
| **WF-06** | **Reminder & Admin Report** | **Schedule** (`Cron` — Timezone `Asia/Jakarta`) | Pengingat draft/revisi dan rekapitulasi mingguan adalah proses *batch* berbasis waktu, bukan respons terhadap satu klik pengguna. | Timezone `Asia/Jakarta`; batas maksimum pengiriman reminder (`max_reminder_count = 3`, jeda minimum 48 jam) dan otomatis berhenti jika status sudah `submitted`/`approved`. |
