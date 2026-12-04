PRAGMA foreign_keys = ON;

-- Shared merchant identity and policy foundation.
CREATE TABLE IF NOT EXISTS tenants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  plan TEXT NOT NULL DEFAULT 'trial' CHECK (plan IN ('trial','starter','growth','scale','suspended')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS memberships (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner','admin','operator','viewer')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tenant_id,email)
);

CREATE TABLE IF NOT EXISTS agent_policies (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
  autonomy_level TEXT NOT NULL DEFAULT 'recommend' CHECK (autonomy_level IN ('recommend','approval_required','bounded_autonomy')),
  allowed_actions TEXT NOT NULL DEFAULT '[]',
  blocked_actions TEXT NOT NULL DEFAULT '[]',
  max_daily_messages INTEGER NOT NULL DEFAULT 0,
  max_daily_discount_percent REAL NOT NULL DEFAULT 0,
  require_approval_for_campaigns INTEGER NOT NULL DEFAULT 1,
  require_approval_for_customer_messages INTEGER NOT NULL DEFAULT 1,
  pause_all INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS commerce_snapshots (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  currency TEXT,
  metrics_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_memberships_tenant ON memberships(tenant_id,email);
CREATE INDEX IF NOT EXISTS idx_commerce_snapshots_tenant ON commerce_snapshots(tenant_id,created_at DESC);
