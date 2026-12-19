PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS guest_intelligence_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  ip_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')),
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS guest_website_assets (
  id TEXT PRIMARY KEY,
  guest_session_id TEXT NOT NULL REFERENCES guest_intelligence_sessions(id) ON DELETE CASCADE,
  source_url TEXT NOT NULL,
  asset_json TEXT NOT NULL,
  versions_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS website_intelligence_limits (
  bucket_hash TEXT PRIMARY KEY,
  window_started_at INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_guest_sessions_expiry ON guest_intelligence_sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_guest_assets_session ON guest_website_assets(guest_session_id,updated_at);
CREATE INDEX IF NOT EXISTS idx_guest_assets_expiry ON guest_website_assets(expires_at);
