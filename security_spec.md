# Firestore Security Specification

## 1. Data Invariants
1. A `WorkspaceBackup` document at `/users/{userId}/backups/{backupId}` can only exist when its parent `/users/{userId}` document exists and `userId == request.auth.uid`.
2. Users may only read, list, create, update, or delete their own `/users/{userId}` document and `/users/{userId}/backups/{backupId}` subcollection documents, and writes require a verified email (`request.auth.token.email_verified == true`).
3. Shadow fields, oversized strings, unverified timestamps (`createdAt != request.time` or `updatedAt != request.time`), immutable field mutations (`ownerId`, `uid`, `createdAt`), and binary/base64 image arrays (`images.size() > 0`) are strictly rejected.
4. `list` queries on `/users/{userId}/backups` explicitly require `resource.data.ownerId == request.auth.uid`.

## 2. "Dirty Dozen" Adversarial Payloads (All Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1/backups/latest`.
2. Authenticated user `uid2` reading `/users/uid1` (PII blanket test).
3. Authenticated user `uid2` listing `/users/uid1/backups` without owning `uid1`.
4. Authenticated user `uid1` creating `/users/uid1/backups/latest` with `ownerId: "uid2"` (identity spoofing).
5. Authenticated user `uid1` creating `/users/uid1/backups/latest` with an unverified email (`email_verified: false`).
6. Authenticated user `uid1` injecting a shadow field (`isAdmin: true`) into `/users/uid1` or `/users/uid1/backups/latest`.
7. Authenticated user `uid1` creating a backup with a client-forged `createdAt` timestamp instead of `request.time`.
8. Authenticated user `uid1` mutating `ownerId` or `createdAt` during an `update` on `/users/uid1/backups/latest`.
9. Authenticated user `uid1` passing a malformed `sha256Checksum` (e.g. `"abc"` or > 64 chars).
10. Authenticated user `uid1` passing an oversized `name` (> 120 chars) or junk document ID (> 128 chars or invalid characters).
11. Authenticated user `uid1` attempting to store base64 image blobs in `images` (`images: [{ id: "x", mimeType: "image/webp", base64: "..." }]`).
12. Authenticated user `uid1` creating `/users/uid1/backups/latest` when `/users/uid1` parent document does not exist.
