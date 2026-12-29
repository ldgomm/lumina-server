-- No inherited consent. The most recent decision applies to one connection.
CREATE TABLE assistant_media_options (
  id INTEGER PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
  phone_id TEXT NOT NULL,
  waba_id TEXT NOT NULL,
  linked_at INTEGER NOT NULL,
  owner_id TEXT NOT NULL REFERENCES accounts(id),
  origin TEXT NOT NULL CHECK(origin IN ('OWNER','OWNER_REQUEST')),
  audio INTEGER NOT NULL CHECK(audio IN (0,1)),
  image INTEGER NOT NULL CHECK(image IN (0,1)),
  since INTEGER NOT NULL
) STRICT;
CREATE INDEX assistant_media_line ON assistant_media_options(company_id,phone_id,waba_id,linked_at,id);
-- Only the signed webhook's reference, never the binary, token or download URL.
CREATE TABLE assistant_media_inputs (
  seq INTEGER PRIMARY KEY REFERENCES assistant_messages(seq) ON DELETE CASCADE,
  decision INTEGER NOT NULL REFERENCES assistant_media_options(id),
  kind TEXT NOT NULL CHECK(kind IN ('audio','image')),
  payload TEXT,
  outcome TEXT CHECK(outcome IN ('read','review','unclear','person'))
) STRICT;
CREATE TRIGGER assistant_media_forget AFTER UPDATE OF state ON assistant_messages
WHEN OLD.source='MEDIA' AND NEW.state NOT IN ('PENDING','WORKING')
BEGIN
  UPDATE assistant_media_inputs SET payload=NULL WHERE seq=NEW.seq AND payload IS NOT NULL;
END;
