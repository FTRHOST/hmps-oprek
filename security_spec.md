# Security Specification — HMPS TI UIN Salatiga Open Recruitment Portal

## 1. Data Invariants
1. **Global Safety Net**: Default-deny catch-all `match /{document=**} { allow read, write: if false; }` is the first block inside `match /databases/{database}/documents`.
2. **Configuration Integrity (`portal_settings/{settingId}`)**:
   - Only valid document IDs matching `^[a-zA-Z0-9_\-]+$` (`<= 128` chars) are permitted.
   - `judul` must be a non-empty string (`1..120` chars).
   - `subJudul` must be a non-empty string (`1..500` chars).
   - `waktuPengumuman` must be either a Firestore `timestamp` or a non-empty ISO string (`1..64` chars).
   - `linkPendaftaran` must be an HTTP/HTTPS URL (`8..500` chars, matching `^https?://.+`).
   - Only verified admins (`isAdmin()` + `email_verified == true`) may create, update, or delete `portal_settings`. Public list queries are disabled (`allow list: if false`).
3. **Candidate Result Lookup (`candidates/{candidateId}`)**:
   - Single-document `get` is permitted only with a valid `candidateId` matching `^[a-zA-Z0-9_\-]+$`, keyed by the secret `kodeUnik`.
   - `allow list` is restricted exclusively to verified admins (`isAdmin()`) so public/unauthenticated users cannot enumerate candidates while `/mimin` admins can manage them.
   - `divisi` is restricted to `['Humas', 'RnD', 'Medinfo', 'PSDM', 'Ecotif']`.
   - `status` is restricted to `['DITERIMA', 'CADANGAN', 'BELUM LOLOS']`.
   - Only verified admins may create, update, or delete candidate documents, with `createdAt` immutable and `updatedAt == request.time`.
4. **Admin Registry (`admins/{adminId}`)**:
   - Users may only read their own `/admins/{uid}` document (`request.auth.uid == adminId`), unless they are the verified primary admin (`isPrimaryAdmin()`).
   - Listing, adding, updating, and removing `/admins/{adminId}` records are restricted exclusively to the verified primary admin (`fathironmy4@gmail.com` with `email_verified == true`), blocking self-promotion.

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
