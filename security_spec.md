# Security Specification — HMPS TI UIN Salatiga Open Recruitment Portal

## 1. Data Invariants
1. **Global Safety Net**: Default-deny catch-all `match /{document=**} { allow read, write: if false; }` is the first block inside `match /databases/{database}/documents`.
2. **Configuration Integrity (`portal_settings/{settingId}`)**:
   - Only valid document IDs matching `^[a-zA-Z0-9_\-]+$` (`<= 128` chars) are permitted.
   - `judul` must be a non-empty string (`1..120` chars).
   - `subJudul` must be a non-empty string (`1..500` chars).
   - `waktuPengumuman` must be a Firestore `timestamp` so security rules can compare it directly against `request.time`.
   - `linkPendaftaran` must be an HTTP/HTTPS URL (`8..500` chars, matching `^https?://.+`).
   - Only verified admins (`isAdmin()` + `email_verified == true`) may create, update, or delete `portal_settings`. Public list queries are disabled (`allow list: if false`).
3. **Candidate Result Lookup (`candidates/{candidateId}`)**:
   - Single-document `get` is permitted only with a valid `candidateId` matching `^[a-zA-Z0-9_\-]+$`, keyed by the secret `kodeUnik`, AND only when `request.time >= portal_settings/config.waktuPengumuman` (or when called by verified staff: `isAdmin()`, `hasJudgeSession()`, `hasQueueAdminSession()`, or `hasAcceptedBoardSession()`). Changing the client device clock cannot bypass this gate.
   - `allow list` is restricted exclusively to verified admins (`isAdmin()`), judge session holders (`hasJudgeSession()`), queue admin session holders (`hasQueueAdminSession()`), and `/keterima` session holders (`hasAcceptedBoardSession()`).
   - `divisi` is restricted to `['Humas', 'RnD', 'Medinfo', 'PSDM', 'Ecotif']`.
   - `status` is restricted to `['DITERIMA', 'CADANGAN', 'BELUM LOLOS']`.
   - Only verified admins may create, update, or delete candidate documents, with `createdAt` immutable and `updatedAt == request.time`.
4. **Admin Registry (`admins/{adminId}`)**:
   - Users may only read their own `/admins/{uid}` document (`request.auth.uid == adminId`), unless they are the verified primary admin (`isPrimaryAdmin()`).
   - Listing, adding, updating, and removing `/admins/{adminId}` records are restricted exclusively to the verified primary admin (`fathironmy4@gmail.com` with `email_verified == true`), blocking self-promotion.
5. **Applicant Profile Fields (`candidates/{candidateId}`)**:
   - Besides the core selection fields, admin imports may store applicant profile data (`email`, `noHp`, `tempatTanggalLahir`, `angkatan`, `alamatDomisili`, `motivasi`, `divisiAlternatif`, `alasanDivisi`, `cv`, `suratKesanggupan`, `ktmKhs`, `portofolio`, `fotoFormal`, `buktiFollow`) plus assessment results (`assessments`, `totalScore`), each bounded by an explicit maximum size.
6. **Judge Registry (`judges/{judgeId}`) & Judge Sessions (`judge_sessions/{sessionUid}`)**:
   - `judges` documents may only be read by admins, or by a judge session holder for its own `judgeId`. Password disimpan sebagai `passwordHash` (PBKDF2-SHA256), tidak ada plaintext password.
   - Penilai login di portal `/penilai` memakai Firebase Anonymous Auth lalu membuat `/judge_sessions/{uid}`. Rules hanya mengizinkan pembuatan sesi jika `judgeHash` yang dikirim sama persis dengan `passwordHash` di `/judges/{judgeId}`.
   - Pemegang sesi penilai hanya boleh melihat daftar peserta dan menulis `assessments[judgeId]`/`totalScore` pada dokumen peserta; status, divisi, dan data identitas peserta tidak dapat diubah penilai.
   - Sesi penilai tidak dapat dibaca pengguna lain dan tidak muncul di halaman pengumuman publik.
   - Skor penilai dibatasi 0–10 per peserta per penilai (akumulasi `totalScore` dibatasi 0–1000).
7. **Queue Admin (`queue_admin/account`, `queue_admin_sessions/{sessionUid}`) & Queue State (`queue_state/current`)**:
   - Hanya ada satu dokumen akun `/queue_admin/account` yang dikelola admin lewat tab Admin Antrean; password disimpan sebagai `passwordHash` (PBKDF2-SHA256).
   - Admin antrean login di `/antrean` lewat Firebase Anonymous Auth dan membuat `/queue_admin_sessions/{uid}`; rules memverifikasi `passwordHash` dan `username` terhadap dokumen `/queue_admin/account`.
   - `/queue_state/current` boleh dibaca publik untuk ditampilkan di halaman `/antrean`, tetapi hanya dapat ditulis oleh pemegang sesi admin antrean atau admin, dengan validasi ukuran daftar dan field yang ketat.
   - Halaman `/antrean` tidak memuat tautan ke console admin maupun portal penilai.
8. **Protected Accepted Board (`/keterima`, `/accepted_board_sessions/{sessionUid}`)**:
   - Halaman `/keterima` tidak bersifat publik dan tidak ditampilkan di navigasi portal utama.
   - Akses hanya dibuka setelah pengguna membuat sesi di `/accepted_board_sessions/{uid}` dengan Firebase Anonymous Auth dan hash PBKDF2-SHA256 yang cocok dengan hash password khusus di rules (tanpa menyimpan password plaintext), atau secara otomatis bagi sesi aktif admin (`isAdmin()`), penilai (`hasJudgeSession()`), dan admin antrean (`hasQueueAdminSession()`).
   - Pemegang sesi `/keterima` hanya mendapat akses baca (`allow list`) pada `/candidates` tanpa izin mengubah, menambah, atau menghapus data.
   - Koleksi lama `/accepted_board/{boardId}` ditutup untuk seluruh akses publik (`allow read, create, update: if false`).

## 2. The "Dirty Dozen" Adversarial Payloads (Expected: `PERMISSION_DENIED`)
1. Unauthenticated `setDoc` on `/portal_settings/config` updating `linkPendaftaran` to a phishing URL.
2. Unverified-email user (`email_verified: false`) with admin email attempting `updateDoc` on `/portal_settings/config`.
3. Non-admin authenticated user attempting `updateDoc` on `/portal_settings/config`.
4. Admin sending a shadow field (`isAdmin: true`) inside `/portal_settings/config` create/update payload.
5. Admin sending `judul: ""` (empty string) or `> 120` chars to `/portal_settings/config`.
6. Admin sending `linkPendaftaran: "javascript:alert(1)"` (invalid scheme) to `/portal_settings/config`.
7. Admin attempting to mutate `createdAt` on `/portal_settings/config` update or spoofing a future `updatedAt`.
8. Unauthenticated `list` (`getDocs`) query on `/candidates` attempting to dump all applicants.
9. Unauthenticated `list` (`getDocs`) query on `/portal_settings` attempting to enumerate config docs.
10. Overlong/poisoned document ID (`150` characters or containing spaces) on `/candidates/{id}` or `/portal_settings/{id}`.
11. Authenticated non-admin attempting to create a `/candidates/TI26-999` document or escalate own `/admins/{uid}` document.
12. Admin attempting to write an invalid `status: "HACKED"` or `divisi: "Unknown"` in `/candidates/{id}`.
