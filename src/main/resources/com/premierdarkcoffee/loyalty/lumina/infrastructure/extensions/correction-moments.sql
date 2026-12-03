ALTER TABLE piece_corrections ADD COLUMN resolved_seconds INTEGER
  CHECK (resolved_seconds IS NULL OR (resolved_file IS NOT NULL AND resolved_seconds >= 0));
