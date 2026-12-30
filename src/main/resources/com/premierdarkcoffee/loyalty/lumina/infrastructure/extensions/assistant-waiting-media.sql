-- Only a new, signed webhook received during a timed wait may create a row.
-- A reply or a manual return removes the waiting row and the reference with it.
CREATE TABLE assistant_waiting_media (
  seq INTEGER PRIMARY KEY REFERENCES assistant_waiting(seq) ON DELETE CASCADE,
  decision INTEGER NOT NULL REFERENCES assistant_media_options(id),
  kind TEXT NOT NULL CHECK(kind IN ('audio','image')),
  payload TEXT NOT NULL
) STRICT;
CREATE TRIGGER assistant_waiting_media_pin AFTER INSERT ON assistant_manual_holds
BEGIN
  DELETE FROM assistant_waiting_media WHERE seq IN (
    SELECT seq FROM assistant_waiting WHERE thread_id=NEW.thread_id
  );
END;
CREATE TRIGGER assistant_waiting_media_consent AFTER INSERT ON assistant_media_options
BEGIN
  DELETE FROM assistant_waiting_media WHERE decision IN (
    SELECT id FROM assistant_media_options WHERE company_id=NEW.company_id AND phone_id=NEW.phone_id
  );
END;
