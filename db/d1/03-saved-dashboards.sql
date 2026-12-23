CREATE TABLE IF NOT EXISTS saved_dashboards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  widgets_json TEXT NOT NULL,
  slicers_json TEXT NOT NULL DEFAULT '[]',
  source_session_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saved_dashboards_user_updated ON saved_dashboards(user_id, updated_at DESC);
