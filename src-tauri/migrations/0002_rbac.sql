-- RBAC: peran + permission + relasi (M:N), dan kolom roleId pada User.
-- Pengisian data (katalog permission, peran bawaan, backfill user lama, akun
-- superadmin) dilakukan di sisi TypeScript (sqlite-repo seedRbac) agar sinkron
-- dengan katalog di domain/rbac.ts.

CREATE TABLE IF NOT EXISTS Role (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  isSuperadmin INTEGER NOT NULL DEFAULT 0,
  isSystem     INTEGER NOT NULL DEFAULT 0,
  createdAt    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Permission (
  key    TEXT PRIMARY KEY,
  label  TEXT NOT NULL,
  module TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS RolePermission (
  roleId        TEXT NOT NULL REFERENCES Role(id) ON DELETE CASCADE,
  permissionKey TEXT NOT NULL REFERENCES Permission(key) ON DELETE CASCADE,
  PRIMARY KEY (roleId, permissionKey)
);

ALTER TABLE User ADD COLUMN roleId TEXT REFERENCES Role(id);
