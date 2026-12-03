CREATE TABLE workspace_pins (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  workspace TEXT NOT NULL,
  task_key TEXT NOT NULL,
  PRIMARY KEY (account_id, workspace, task_key)
) STRICT;
