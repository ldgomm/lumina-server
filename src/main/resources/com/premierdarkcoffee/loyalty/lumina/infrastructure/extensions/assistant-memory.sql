-- The subject is an opaque, business-scoped identifier. Keep only encrypted
-- personalisation data here. An empty revision prevents stale writes on erasure.
CREATE TABLE assistant_memories (
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK(channel IN ('whatsapp','web')),
    subject TEXT NOT NULL,
    revision TEXT NOT NULL,
    payload TEXT,
    PRIMARY KEY(company_id,channel,subject)
) STRICT;
CREATE TABLE assistant_return_boundaries (
    thread_id INTEGER PRIMARY KEY REFERENCES assistant_threads(id) ON DELETE CASCADE,
    since INTEGER NOT NULL,
    last_sent INTEGER NOT NULL
) STRICT;
CREATE TABLE assistant_history_cuts (
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK(channel IN ('whatsapp','web')),
    thread TEXT NOT NULL,
    through_seq INTEGER NOT NULL,
    PRIMARY KEY(company_id,channel,thread)
) STRICT;
ALTER TABLE assistant_ai_calls ADD COLUMN message_key TEXT;
ALTER TABLE assistant_ai_calls ADD COLUMN attempt INTEGER NOT NULL DEFAULT 1 CHECK(attempt>0);
ALTER TABLE assistant_ai_calls ADD COLUMN issue TEXT;
CREATE INDEX assistant_ai_message ON assistant_ai_calls(company_id,channel,thread,message_key);
