-- Recently deleted: what each save removed, kept for 30 days so it can be restored.
CREATE TABLE deleted_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  item_id TEXT NOT NULL,
  title TEXT NOT NULL,
  deleted_at INTEGER NOT NULL,
  payload TEXT NOT NULL
);

CREATE INDEX deleted_items_deleted_at ON deleted_items(deleted_at);
