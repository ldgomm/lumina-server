-- Only new, verified inbound turns are eligible. Never replay a historical hold.
CREATE TABLE assistant_waiting (
  seq INTEGER PRIMARY KEY REFERENCES assistant_messages(seq) ON DELETE CASCADE,
  thread_id INTEGER NOT NULL REFERENCES assistant_threads(id) ON DELETE CASCADE,
  can_reply INTEGER NOT NULL CHECK(can_reply IN (0,1)),
  reply_seq INTEGER REFERENCES assistant_messages(seq) ON DELETE CASCADE
) STRICT;
CREATE INDEX assistant_waiting_thread ON assistant_waiting(thread_id,reply_seq,seq);
CREATE TABLE assistant_manual_holds (
  thread_id INTEGER PRIMARY KEY REFERENCES assistant_pauses(thread_id) ON DELETE CASCADE
) STRICT;

-- A reply clears its own pending turn. Further customer messages never move the first timestamp.
CREATE VIEW assistant_return_pauses AS
SELECT h.*, EXISTS(SELECT 1 FROM assistant_manual_holds b WHERE b.thread_id=h.thread_id) AS pinned,
  (SELECT m.received FROM assistant_waiting w JOIN assistant_messages m ON m.seq=w.seq
    WHERE w.thread_id=h.thread_id AND w.reply_seq IS NULL ORDER BY w.seq LIMIT 1) AS first_pending
FROM assistant_pauses h;
