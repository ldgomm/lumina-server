-- Web is opt-in. No WhatsApp line, pending job, timer or calendar is migrated.
CREATE TABLE assistant_web_sites (
  company_id TEXT PRIMARY KEY REFERENCES assistant_profiles(company_id),
  embed_id TEXT UNIQUE NOT NULL,
  origin TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
  version INTEGER NOT NULL CHECK(version>0)
) STRICT;

CREATE TABLE assistant_web_threads (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES assistant_web_sites(company_id),
  web_version INTEGER NOT NULL,
  expires INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  human INTEGER NOT NULL DEFAULT 0 CHECK(human IN (0,1)),
  draft TEXT CHECK(draft IS NULL OR json_valid(draft)),
  lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX assistant_web_latest ON assistant_web_threads(company_id,last_at DESC,id);
CREATE TABLE assistant_web_messages (
  seq INTEGER PRIMARY KEY,
  thread_id TEXT NOT NULL REFERENCES assistant_web_threads(id) ON DELETE CASCADE,
  author TEXT NOT NULL CHECK(author IN ('visitor','ai','team')),
  body TEXT NOT NULL,
  sent INTEGER NOT NULL,
  message_id TEXT NOT NULL,
  UNIQUE(thread_id,message_id,author)
) STRICT;
CREATE INDEX assistant_web_history ON assistant_web_messages(thread_id,seq DESC);


-- The production sheet stays in assistant_profiles. Only a reviewed snapshot can replace it.
CREATE TABLE assistant_sheet_updates (
  company_id TEXT PRIMARY KEY REFERENCES assistant_profiles(company_id),
  sheet TEXT NOT NULL CHECK(json_valid(sheet)),
  state TEXT NOT NULL CHECK(state IN ('PENDING','CHANGES','PUBLISHING')),
  submitted_at TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT,
  reviewed_by TEXT REFERENCES accounts(id)
) STRICT;

-- Identify legacy self-published edits after the last approval, without losing the current live data.
INSERT INTO assistant_sheet_updates(company_id,sheet,state,submitted_at)
SELECT p.company_id,json_object('offering',p.offering,'details',p.details,'voice',p.voice,'escalation',p.escalation),
  'PENDING',strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM assistant_profiles p
WHERE p.review_state='APPROVED' AND p.reviewed_by IS NOT NULL AND (
  SELECT a.action FROM audit a WHERE a.company_id=p.company_id AND a.subject='SERVICE' AND a.subject_id='AI'
    AND a.action IN ('FICHA_APROBADA','INFORMACIÓN_ACTUALIZADA') ORDER BY a.seq DESC LIMIT 1
)='INFORMACIÓN_ACTUALIZADA';

CREATE TRIGGER assistant_guard_published BEFORE UPDATE OF offering,details,voice,escalation ON assistant_profiles
WHEN OLD.review_state='APPROVED' AND (NEW.offering<>OLD.offering OR NEW.details<>OLD.details
  OR NEW.voice<>OLD.voice OR NEW.escalation<>OLD.escalation)
AND NOT EXISTS (SELECT 1 FROM assistant_sheet_updates u JOIN accounts a ON a.id=u.reviewed_by
  WHERE u.company_id=OLD.company_id AND u.state='PUBLISHING' AND a.kind='AGENCY'
  AND json_extract(u.sheet,'$.offering')=NEW.offering AND json_extract(u.sheet,'$.details')=NEW.details
  AND json_extract(u.sheet,'$.voice')=NEW.voice AND json_extract(u.sheet,'$.escalation')=NEW.escalation)
BEGIN SELECT RAISE(ABORT,'Hace falta aprobación de Admin'); END;

CREATE VIEW inbox_review_sources AS
SELECT s.* FROM inbox_sources s WHERE s.kind<>'ai' OR NOT EXISTS(
  SELECT 1 FROM assistant_sheet_updates u WHERE u.company_id=s.company_id)
UNION ALL
SELECT 'ai',u.company_id,u.company_id,'AI','AI','Cambios de ficha de Lúmina IA',u.note,u.state,
  u.submitted_at,coalesce(u.reviewed_at,u.submitted_at),
  CASE WHEN u.state='PENDING' THEN 'AGENCY' ELSE 'BUSINESS' END,
  0,'inbox',coalesce(u.reviewed_at,u.submitted_at)
FROM assistant_sheet_updates u;
