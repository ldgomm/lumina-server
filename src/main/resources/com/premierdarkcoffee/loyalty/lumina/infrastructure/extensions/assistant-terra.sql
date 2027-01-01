-- Previous calls retain the exact provider amount and their original rate.
-- The multiplier is captured before generation, including for non-billable use.
ALTER TABLE assistant_ai_calls ADD COLUMN rate_percent INTEGER NOT NULL DEFAULT 100 CHECK(rate_percent IN (100,137));

CREATE INDEX assistant_message_period ON assistant_messages(received,thread_id,source,state);
CREATE INDEX assistant_web_message_period ON assistant_web_messages(sent,thread_id,author);

CREATE TABLE assistant_terra_terms (
    company_id TEXT NOT NULL,
    agreement_id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    accepted_at TEXT NOT NULL,
    terms TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    rate_percent INTEGER NOT NULL CHECK(rate_percent=137),
    FOREIGN KEY(company_id,agreement_id) REFERENCES assistant_agreements(company_id,id)
) STRICT;
