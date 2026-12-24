-- End-to-end encryption: devices seal memos before they leave, and this
-- database holds what only the owner's passcode (or recovery code) opens.
-- The columns are additive, so the release before this one keeps working on
-- the migrated schema until the notebook itself is encrypted from the app.

-- One row once encryption has been set up. `migrating` while an existing
-- notebook is being sealed: the old passcode still signs in, no memo is
-- served, and `auth_hash` waits to replace the old hash when nothing is left
-- in the clear. Everything here is either public (KDF settings, the inbox's
-- public key) or ciphertext under a key the server never has.
CREATE TABLE e2ee_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  status TEXT NOT NULL CHECK (status IN ('migrating', 'active')),
  kdf_json TEXT NOT NULL,
  wrapped_key TEXT NOT NULL,
  auth_hash TEXT NOT NULL,
  recovery_hash TEXT NOT NULL,
  recovery_wrapped_key TEXT NOT NULL,
  inbox_public TEXT NOT NULL,
  sealed_inbox TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- content_format gains 'e2e1'. `sealed_key` is the memo's own key sealed to
-- the notebook's inbox, for memos written by an access key that cannot read
-- the notebook; NULL means the key derives from the notebook key. `origin`
-- names the access key that wrote the memo, NULL for the owner.
ALTER TABLE memos ADD COLUMN sealed_key TEXT;
ALTER TABLE memos ADD COLUMN origin TEXT;

-- A sealed image keeps its type and dimensions in `sealed_meta`; mime, width
-- and height hold placeholders.
ALTER TABLE memo_images ADD COLUMN format TEXT NOT NULL DEFAULT 'plain';
ALTER TABLE memo_images ADD COLUMN sealed_meta TEXT;
CREATE INDEX idx_memo_images_format_id ON memo_images (format, id);

-- `path` becomes a keyed hash of the tag's name, `sealed_path` the name.
ALTER TABLE tag_meta ADD COLUMN sealed_path TEXT;

-- Access keys for AI assistants (the MCP server). The scopes are in the
-- clear because the server enforces them; names, tag rules and keys are not.
CREATE TABLE access_keys (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  -- none: may not read. listed: only memos in access_shares. all: any memo.
  read_scope TEXT NOT NULL CHECK (read_scope IN ('none', 'listed', 'all')),
  can_images INTEGER NOT NULL DEFAULT 0,
  can_create INTEGER NOT NULL DEFAULT 0,
  edit_scope TEXT NOT NULL DEFAULT 'none' CHECK (edit_scope IN ('none', 'own', 'readable')),
  trash_scope TEXT NOT NULL DEFAULT 'none' CHECK (trash_scope IN ('none', 'own', 'readable')),
  -- Writes allowed per UTC day; NULL for no limit.
  daily_writes INTEGER,
  paused INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  -- Sealed for the owner (name, rules, the key's secret) and for the holder.
  owner_record TEXT NOT NULL,
  bundle TEXT NOT NULL,
  -- Advances with the settings, so a device cannot share memos by rules that
  -- have been replaced; share_rev advances with the shares.
  rev INTEGER NOT NULL DEFAULT 1,
  share_rev INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_used_at TEXT,
  writes_day TEXT NOT NULL DEFAULT '',
  writes_count INTEGER NOT NULL DEFAULT 0,
  write_token TEXT NOT NULL DEFAULT ''
);

-- Which memos a 'listed' key may read: each row is that memo's key, sealed
-- for that access key. Without the row the server refuses the memo, and the
-- holder could not open it anyway.
CREATE TABLE access_shares (
  access_id TEXT NOT NULL,
  memo_id TEXT NOT NULL,
  sealed_key TEXT NOT NULL,
  PRIMARY KEY (access_id, memo_id)
) WITHOUT ROWID;
CREATE INDEX idx_access_shares_memo ON access_shares (memo_id);

CREATE TRIGGER access_keys_deleted AFTER DELETE ON access_keys
BEGIN
  DELETE FROM access_shares WHERE access_id = OLD.id;
END;

CREATE TRIGGER memos_deleted_shares AFTER DELETE ON memos
BEGIN
  DELETE FROM access_shares WHERE memo_id = OLD.id;
END;

-- What a key may read is decided from a memo's text, on the owner's device.
-- New text takes the memo back from every key but the one that wrote it,
-- until a device has looked at it again: removing a tag ends an assistant's
-- access with that very edit.
CREATE TRIGGER memos_rewritten_shares AFTER UPDATE OF content ON memos
BEGIN
  DELETE FROM access_shares
  WHERE memo_id = NEW.id
    AND access_id NOT IN (SELECT id FROM access_keys WHERE write_token = NEW.mutation_token);
END;
