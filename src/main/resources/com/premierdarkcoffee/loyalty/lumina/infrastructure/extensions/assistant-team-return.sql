-- Opt-in per business. No change to existing holds, message history or OAuth data.
CREATE TABLE assistant_team_settings (
  company_id TEXT PRIMARY KEY REFERENCES assistant_profiles(company_id) ON DELETE CASCADE,
  minutes INTEGER NOT NULL CHECK (minutes IN (0,5,10,15,30,60,120)),
  version INTEGER NOT NULL CHECK (version>0)
) STRICT;
-- A staff hold alone can also be a routing rule. Only a confirmed human reply arms a timer.
CREATE TABLE assistant_team_turns (
  thread_id INTEGER PRIMARY KEY REFERENCES assistant_pauses(thread_id) ON DELETE CASCADE,
  answered_at INTEGER NOT NULL,
  through_seq INTEGER NOT NULL,
  ticket TEXT NOT NULL
) STRICT;
CREATE INDEX assistant_team_idle ON assistant_team_turns(answered_at);
