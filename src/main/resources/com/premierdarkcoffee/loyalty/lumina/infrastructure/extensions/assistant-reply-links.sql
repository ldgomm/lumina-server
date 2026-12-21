-- A short reply such as "Aquí" can refer to an earlier question.
-- Store only a relationship between messages, never a copy of their text.
CREATE TABLE assistant_reply_links (
  seq INTEGER PRIMARY KEY REFERENCES assistant_messages(seq) ON DELETE CASCADE,
  quoted_seq INTEGER NOT NULL REFERENCES assistant_messages(seq) ON DELETE CASCADE,
  CHECK(quoted_seq < seq)
) STRICT;
CREATE INDEX assistant_reply_links_source ON assistant_reply_links(quoted_seq);
