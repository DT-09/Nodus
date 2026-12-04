PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(
 id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,company TEXT NOT NULL,password_hash TEXT NOT NULL,created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,token_hash TEXT NOT NULL UNIQUE,expires_at TEXT NOT NULL,created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS leads(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,company TEXT NOT NULL,email TEXT NOT NULL DEFAULT '',website TEXT NOT NULL DEFAULT '',context TEXT NOT NULL DEFAULT '',stage TEXT NOT NULL DEFAULT 'new',created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_runs(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,lead_id TEXT NOT NULL,status TEXT NOT NULL,input TEXT NOT NULL,output TEXT,model TEXT,error TEXT,created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS tasks(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,lead_id TEXT NOT NULL,title TEXT NOT NULL,due_at TEXT,status TEXT NOT NULL DEFAULT 'open',source_run_id TEXT,created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS access_requests(
 id TEXT PRIMARY KEY,email TEXT NOT NULL,company TEXT NOT NULL,description TEXT NOT NULL,created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_subscriptions(
 id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,paypal_subscription_id TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sales_operator_keys(
 id TEXT PRIMARY KEY,token_hash TEXT NOT NULL UNIQUE,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_leads_user_stage ON leads(user_id,stage);
CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user ON user_subscriptions(user_id,updated_at DESC);
