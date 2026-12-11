# Security Specification — e-Presensi SMA Negeri 9 Surabaya

## 1. Data Invariants
1. **User Profile Ownership & Anti-Privilege Escalation**: A staff user can only read/create/update their own `users/{uid}` document, must have `role == 'staff'` on self-creation (never `'admin'`), and cannot modify `role`, `uid`, `email`, or `createdAt` after creation.
2. **WFH Home Geotag Locking Invariant**: Once `homeLocked == true` on `users/{uid}`, a non-admin user CANNOT update `homeAddress`, `homeLat`, `homeLng`, or `homeLocked`. Only an Admin (`isAdmin()`) can unlock (`homeLocked = false`) or update a locked home coordinate.
3. **Attendance Integrity & Immutability**: A user can only create `attendance/{recordId}` where `uid == request.auth.uid`, `createdAt == request.time`, valid `dateKey`/`monthKey`/`yearKey` patterns, valid `photoDataUrl` under 450KB, and `isWithinRadius == true` (radius <= 200m from SMAN 9 Surabaya for WFO or locked home coordinates for WFH). Attendance records are append-only for regular staff (cannot edit/delete submitted attendance); only Admins can delete/correct if necessary.
4. **PII Isolation**: `users/{uid}` (contains `email`, `homeAddress`, `homeLat`, `homeLng`), `attendance/{recordId}` (contains selfie photo & GPS coordinates), and `unlockRequests/{requestId}` are strictly restricted on `get` and `list` to `owner` or `isAdmin()`. No blanket `isSignedIn()` reads or list queries.
5. **Unlock Requests Terminal Locking**: `unlockRequests/{requestId}` can only be created with `status == 'pending'`. Once `status` is `'approved'` or `'rejected'`, non-admins cannot modify it.
6. **Token Requests Safeguards**: `tokenRequests/{requestId}` requires unguessable `treq_<32hex>` IDs, blocks disabled users via `/loginIndex`, forces initial `status == 'pending'` and `issuedToken == ''`, forbids public `list`, and allows only Admins to issue tokens before automatic login & claim cleanup.
7. **Admin Temporary Token Keep (3 Minutes) & WhatsApp Contact Isolation**: `employees/{empId}` restricts reads to `isAdmin()` or the authenticated owning employee, validates `phone` (<= 30 chars) and `adminVisibleToken` (<= 40 chars) + `adminTokenExpiresAt` numeric bounds, and automatically scrubs `adminVisibleToken` from Firestore after the 3-minute window expires.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Write**: Creating `attendance/att_1` without `request.auth`.
2. **Unverified Email Spoof**: Creating `users/{uid}` when `request.auth.token.email_verified == false`.
3. **Self-Assigned Admin Role**: Creating `users/{uid}` with `role: 'admin'` by non-admin user.
4. **Role Escalation Update**: Updating `users/{uid}` to change `role` from `'staff'` to `'admin'`.
5. **WFH Locked Geotag Bypass**: Updating `homeLat`/`homeLng`/`homeAddress`/`homeLocked` on `users/{uid}` while `existing().homeLocked == true` as non-admin.
6. **Shadow Ghost Field Injection**: Creating `attendance/att_1` with an extra undeclared field `isAdminApproved: true`.
7. **ID Spoofing**: Creating `attendance/att_1` with `uid: 'other_user_uid'` != `request.auth.uid`.
8. **Oversized ID Poisoning**: Creating `attendance/{150-char-invalid-id}` violating `isValidId()`.
9. **Timestamp Forgery**: Creating `attendance/att_1` with a backdated `createdAt` != `request.time`.
10. **PII Blanket Read / Scraping**: Calling `getDocs(collection(db, 'users'))` or `getDocs(collection(db, 'attendance'))` without filtering to `uid == request.auth.uid` as non-admin.
11. **Staff Attendance Tampering**: Staff user updating their own `attendance/{recordId}` to change `status` from `'Terlambat'` to `'Tepat Waktu'`.
12. **Unlock Request Self-Approval**: Staff user creating `unlockRequests/req_1` with `status: 'approved'` or updating `status` from `'pending'` to `'approved'`.
