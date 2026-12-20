-- Previously used lines and sites retain their original arrangement. No price is inferred.
CREATE TABLE assistant_prior_access (
    company_id TEXT PRIMARY KEY REFERENCES assistant_profiles(company_id)
) STRICT;
INSERT INTO assistant_prior_access(company_id)
SELECT p.company_id FROM assistant_profiles p
WHERE p.enabled_since IS NOT NULL
   OR EXISTS (SELECT 1 FROM assistant_web_sites w WHERE w.company_id=p.company_id)
   OR EXISTS (SELECT 1 FROM audit a WHERE a.company_id=p.company_id AND a.subject='SERVICE' AND a.subject_id='AI' AND a.action='RESPUESTAS_ACTIVADAS');

CREATE TABLE assistant_trials (
    company_id TEXT PRIMARY KEY REFERENCES assistant_profiles(company_id),
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    started_on TEXT NOT NULL,
    ends_before TEXT NOT NULL CHECK(ends_before>started_on)
) STRICT;
CREATE INDEX assistant_trial_expiry ON assistant_trials(ends_before);

CREATE TABLE assistant_agreements (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    offer TEXT NOT NULL CHECK(offer IN ('AI','AI_WEB')),
    rate_minor INTEGER NOT NULL CHECK(rate_minor>0),
    accepted_at TEXT NOT NULL,
    terms TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    starts_on TEXT NOT NULL,
    stops_before TEXT CHECK(stops_before IS NULL OR stops_before>=starts_on),
    next_start TEXT NOT NULL CHECK(next_start>=starts_on),
    UNIQUE(company_id,id)
) STRICT;
CREATE UNIQUE INDEX assistant_one_renewal ON assistant_agreements(company_id) WHERE stops_before IS NULL;
CREATE INDEX assistant_periods ON assistant_agreements(company_id,starts_on DESC);
CREATE INDEX assistant_expiry ON assistant_agreements(stops_before);

-- An older slot can finish an activation while the additive migration is being applied.
-- New activations already have a trial or signed agreement inside their transaction.
CREATE TRIGGER assistant_prior_line AFTER INSERT ON audit
WHEN NEW.subject='SERVICE' AND NEW.subject_id='AI'
 AND NEW.action IN ('RESPUESTAS_ACTIVADAS','CHAT_WEB_ACTIVADO')
 AND NOT EXISTS(SELECT 1 FROM assistant_trials WHERE company_id=NEW.company_id)
 AND NOT EXISTS(SELECT 1 FROM assistant_agreements WHERE company_id=NEW.company_id)
BEGIN
    INSERT INTO assistant_prior_access(company_id) VALUES(NEW.company_id) ON CONFLICT DO NOTHING;
END;

CREATE TABLE assistant_charges (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    agreement_id TEXT NOT NULL,
    service_from TEXT NOT NULL,
    through_day TEXT NOT NULL,
    due_on TEXT NOT NULL,
    amount_minor INTEGER NOT NULL CHECK(amount_minor>0),
    description TEXT NOT NULL,
    invoice_id TEXT,
    tenant_id TEXT,
    attempts INTEGER NOT NULL DEFAULT 0,
    retry_after TEXT,
    UNIQUE(agreement_id,service_from),
    UNIQUE(tenant_id,invoice_id),
    FOREIGN KEY(company_id,agreement_id) REFERENCES assistant_agreements(company_id,id)
) STRICT;
CREATE INDEX assistant_charge_waiting ON assistant_charges(retry_after,due_on) WHERE invoice_id IS NULL;
