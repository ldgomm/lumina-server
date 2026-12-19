-- Additive. Existing app credentials, receipts, chat states and history stay in place.
CREATE TABLE assistant_options (
  company_id TEXT PRIMARY KEY REFERENCES assistant_profiles(company_id) ON DELETE CASCADE,
  minutes INTEGER NOT NULL CHECK(minutes IN (0,5,10,15,30,60,120)),
  tables_mode TEXT NOT NULL CHECK(tables_mode IN ('auto','on','off')),
  version INTEGER NOT NULL CHECK(version>0)
) STRICT;
CREATE TABLE assistant_pauses (
  thread_id INTEGER PRIMARY KEY REFERENCES assistant_threads(id) ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK(reason IN ('question','person','staff','media','review','table','failure')),
  since INTEGER NOT NULL
) STRICT;
CREATE TABLE assistant_table_drafts (
  thread_id INTEGER PRIMARY KEY REFERENCES assistant_threads(id) ON DELETE CASCADE,
  details TEXT NOT NULL CHECK(json_valid(details)),
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX assistant_pending_drafts ON assistant_table_drafts(expires);
