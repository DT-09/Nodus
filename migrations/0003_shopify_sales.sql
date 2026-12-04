CREATE TABLE IF NOT EXISTS sales_shopify_stores (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 shop_domain TEXT NOT NULL UNIQUE,
 access_token_ciphertext TEXT NOT NULL,
 access_token_iv TEXT NOT NULL,
 refresh_token_ciphertext TEXT NOT NULL,
 refresh_token_iv TEXT NOT NULL,
 access_token_expires_at INTEGER NOT NULL,
 refresh_token_expires_at INTEGER,
 scopes TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'connected' CHECK(status IN ('connected','expired','revoked','error')),
 last_sync_at TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_shopify_oauth_states (
 state_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 shop_domain TEXT NOT NULL,
 expires_at INTEGER NOT NULL,
 created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_webhook_receipts (
 webhook_id TEXT PRIMARY KEY,
 shop_domain TEXT NOT NULL,
 topic TEXT NOT NULL,
 received_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'received'
);
CREATE TABLE IF NOT EXISTS sales_jobs (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 shop_domain TEXT NOT NULL,
 job_type TEXT NOT NULL,
 payload_json TEXT NOT NULL DEFAULT '{}',
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','succeeded','failed','cancelled')),
 attempts INTEGER NOT NULL DEFAULT 0,
 run_after INTEGER NOT NULL,
 last_error TEXT,
 created_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_store_metrics (
 id TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 shop_domain TEXT NOT NULL,
 period_start TEXT NOT NULL,
 period_end TEXT NOT NULL,
 currency TEXT,
 metrics_json TEXT NOT NULL,
 synced_at TEXT NOT NULL,
 UNIQUE(shop_domain,period_start,period_end)
);
CREATE INDEX IF NOT EXISTS idx_sales_jobs_due ON sales_jobs(status,run_after);
CREATE INDEX IF NOT EXISTS idx_sales_shopify_user ON sales_shopify_stores(user_id,status);
