ALTER TABLE assistant_profiles ADD COLUMN review_state TEXT NOT NULL DEFAULT 'DRAFT'
  CHECK (review_state IN ('DRAFT','PENDING','CHANGES','APPROVED'));
ALTER TABLE assistant_profiles ADD COLUMN submitted_at TEXT;
ALTER TABLE assistant_profiles ADD COLUMN reviewed_at TEXT;
ALTER TABLE assistant_profiles ADD COLUMN reviewed_by TEXT REFERENCES accounts(id);
ALTER TABLE assistant_profiles ADD COLUMN review_note TEXT NOT NULL DEFAULT '';
ALTER TABLE assistant_profiles ADD COLUMN draft_json TEXT CHECK (draft_json IS NULL OR json_valid(draft_json));
ALTER TABLE assistant_profiles ADD COLUMN sheet_revision INTEGER NOT NULL DEFAULT 1 CHECK (sheet_revision > 0);

-- Earlier owners could only save a sheet, and active lines had no separate approval.
UPDATE assistant_profiles AS p SET review_state = CASE
  WHEN p.enabled_since IS NOT NULL OR EXISTS (
    SELECT 1 FROM audit a WHERE a.company_id=p.company_id AND a.subject='SERVICE'
    AND a.subject_id='AI' AND a.action='RESPUESTAS_ACTIVADAS'
  ) THEN 'APPROVED'
  WHEN length(trim(p.offering))>0 THEN 'PENDING'
  ELSE 'DRAFT' END,
  submitted_at=(SELECT max(a.happened_at) FROM audit a WHERE a.company_id=p.company_id
    AND a.subject='SERVICE' AND a.subject_id='AI' AND a.action='INFORMACIÓN_ACTUALIZADA');
CREATE INDEX assistant_review_queue ON assistant_profiles(review_state,submitted_at,company_id);

-- A previous portal can finish saving a sheet while a new production slot is starting.
CREATE TRIGGER assistant_legacy_submission AFTER INSERT ON audit
WHEN NEW.subject='SERVICE' AND NEW.subject_id='AI' AND NEW.action='INFORMACIÓN_ACTUALIZADA'
BEGIN
  UPDATE assistant_profiles SET review_state='PENDING',submitted_at=NEW.happened_at,sheet_revision=sheet_revision+1
    WHERE company_id=NEW.company_id AND review_state<>'APPROVED' AND length(trim(offering))>0;
END;

CREATE TRIGGER assistant_approval_before_replies BEFORE UPDATE OF enabled_since,review_state ON assistant_profiles
WHEN NEW.enabled_since IS NOT NULL AND NEW.review_state<>'APPROVED'
BEGIN
  SELECT RAISE(ABORT,'Se requiere la aprobación de Lúmina IA');
END;
