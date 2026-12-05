PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS sales_accounts (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 external_key TEXT NOT NULL, name TEXT NOT NULL, website TEXT, industry TEXT, source TEXT NOT NULL DEFAULT 'import',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(tenant_id, external_key)
);
CREATE TABLE IF NOT EXISTS sales_contacts (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 account_id TEXT REFERENCES sales_accounts(id) ON DELETE SET NULL, external_key TEXT NOT NULL,
 name TEXT NOT NULL DEFAULT '', email TEXT, role TEXT, consent_status TEXT NOT NULL DEFAULT 'unknown',
 source TEXT NOT NULL DEFAULT 'import', last_activity_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(tenant_id, external_key)
);
CREATE TABLE IF NOT EXISTS sales_deals (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 account_id TEXT REFERENCES sales_accounts(id) ON DELETE SET NULL, contact_id TEXT REFERENCES sales_contacts(id) ON DELETE SET NULL,
 external_key TEXT NOT NULL, name TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'lead',
 amount_minor INTEGER, currency TEXT NOT NULL DEFAULT 'USD', probability REAL NOT NULL DEFAULT 0.1,
 expected_close_date TEXT, last_activity_at TEXT, next_step TEXT, source TEXT NOT NULL DEFAULT 'import',
 notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','won','lost','archived')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(tenant_id, external_key)
);
CREATE TABLE IF NOT EXISTS sales_activities (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 deal_id TEXT REFERENCES sales_deals(id) ON DELETE SET NULL, contact_id TEXT REFERENCES sales_contacts(id) ON DELETE SET NULL,
 activity_type TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','scheduled','completed','failed')),
 source TEXT NOT NULL DEFAULT 'nodus', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sales_import_batches (
 id TEXT PRIMARY KEY, tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 source TEXT NOT NULL, row_count INTEGER NOT NULL DEFAULT 0, inserted_count INTEGER NOT NULL DEFAULT 0,
 failed_count INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_sales_accounts_tenant ON sales_accounts(tenant_id,name);
CREATE INDEX IF NOT EXISTS idx_sales_contacts_tenant ON sales_contacts(tenant_id,email);
CREATE INDEX IF NOT EXISTS idx_sales_deals_tenant ON sales_deals(tenant_id,status,stage,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sales_activities_tenant ON sales_activities(tenant_id,created_at DESC);