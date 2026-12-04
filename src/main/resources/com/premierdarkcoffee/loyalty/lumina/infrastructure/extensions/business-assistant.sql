CREATE TABLE assistant_profiles (
  company_id TEXT PRIMARY KEY REFERENCES companies(id),
  offering TEXT NOT NULL DEFAULT '',
  details TEXT NOT NULL DEFAULT '',
  voice TEXT NOT NULL DEFAULT '',
  escalation TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  waba_id TEXT,
  phone_id TEXT UNIQUE,
  display_phone TEXT UNIQUE,
  sealed_token TEXT,
  connect_lock TEXT,
  connect_until INTEGER NOT NULL DEFAULT 0,
  linked_at INTEGER NOT NULL DEFAULT 0,
  connected INTEGER NOT NULL DEFAULT 0 CHECK (connected IN (0,1)),
  contact_sync INTEGER NOT NULL DEFAULT 0,
  history_sync INTEGER NOT NULL DEFAULT 0,
  enabled_since INTEGER,
  CHECK (enabled_since IS NULL OR (connected = 1 AND length(offering) > 0)),
  CHECK (connected = 0 OR (sealed_token IS NOT NULL AND phone_id IS NOT NULL AND waba_id IS NOT NULL AND display_phone IS NOT NULL))
) STRICT;

CREATE TABLE assistant_threads (
  id INTEGER PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
  phone_id TEXT NOT NULL,
  peer TEXT NOT NULL,
  last_in INTEGER NOT NULL DEFAULT 0,
  resumed_at INTEGER NOT NULL DEFAULT 0,
  human INTEGER NOT NULL DEFAULT 0 CHECK (human IN (0,1)),
  UNIQUE(company_id, phone_id, peer)
) STRICT;

CREATE TABLE assistant_messages (
  seq INTEGER PRIMARY KEY,
  thread_id INTEGER NOT NULL REFERENCES assistant_threads(id),
  external_id TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('CUSTOMER','MEDIA','TEAM')),
  body TEXT NOT NULL,
  received INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('PENDING','WORKING','SENDING','SENT','HELD','REVIEW','SKIPPED')),
  response TEXT,
  outbound_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  available INTEGER NOT NULL DEFAULT 0,
  claim TEXT,
  UNIQUE(thread_id, external_id)
) STRICT;
CREATE INDEX assistant_message_queue ON assistant_messages(state, available, seq);
CREATE INDEX assistant_message_history ON assistant_messages(thread_id, seq);
CREATE INDEX assistant_human_inbox ON assistant_threads(company_id, phone_id, human, last_in);

CREATE TABLE assistant_receipts (
  company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
  phone_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  PRIMARY KEY(company_id, phone_id, message_id)
) STRICT;
