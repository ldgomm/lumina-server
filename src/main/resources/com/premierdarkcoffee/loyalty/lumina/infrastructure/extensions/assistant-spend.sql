-- All prices, authorizations and settlements use integer billionths of USD.
-- Thread keys are namespaced by business and channel. No message bodies here.
-- Only new, expressly accepted agreements have an entry. Previous trials,
-- free permissions and fixed-price agreements remain untouched.
CREATE TABLE assistant_metered_channels (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    agreement_id TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    channel TEXT NOT NULL CHECK(channel IN ('AI','AI_WEB')),
    accepted_at TEXT NOT NULL,
    terms TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    UNIQUE(agreement_id,channel),
    FOREIGN KEY(company_id,agreement_id) REFERENCES assistant_agreements(company_id,id)
) STRICT;
CREATE INDEX assistant_paid_business ON assistant_metered_channels(company_id,agreement_id);

CREATE TABLE assistant_spend_controls (
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
    channel TEXT NOT NULL CHECK(channel IN ('all','whatsapp','web')),
    thread TEXT NOT NULL,
    paused INTEGER NOT NULL CHECK(paused IN (0,1)),
    limit_cents INTEGER CHECK(limit_cents BETWEEN 0 AND 100000000),
    revision INTEGER NOT NULL CHECK(revision>0),
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    changed_at INTEGER NOT NULL,
    PRIMARY KEY(company_id,channel,thread),
    CHECK((channel='all' AND thread='') OR (channel!='all' AND thread!='' AND limit_cents IS NULL))
) STRICT;

CREATE TABLE assistant_ai_calls (
    id INTEGER PRIMARY KEY,
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
    channel TEXT NOT NULL CHECK(channel IN ('whatsapp','web','preview')),
    thread TEXT NOT NULL,
    day TEXT NOT NULL,
    started INTEGER NOT NULL,
    model TEXT NOT NULL,
    kind TEXT NOT NULL,
    agreement_id TEXT,
    state TEXT NOT NULL CHECK(state IN ('reserved','settled','unknown','rejected')),
    held INTEGER NOT NULL CHECK(held>=0),
    cost INTEGER NOT NULL DEFAULT 0 CHECK(cost>=0),
    input INTEGER NOT NULL DEFAULT 0 CHECK(input>=0),
    cached INTEGER NOT NULL DEFAULT 0,
    written INTEGER NOT NULL DEFAULT 0,
    output INTEGER NOT NULL DEFAULT 0 CHECK(output>=0),
    seconds INTEGER NOT NULL DEFAULT 0,
    CHECK(cached>=0 AND written>=0 AND cached+written<=input),
    FOREIGN KEY(company_id,agreement_id) REFERENCES assistant_agreements(company_id,id)
) STRICT;
CREATE INDEX assistant_ai_month ON assistant_ai_calls(company_id,day);
CREATE INDEX assistant_ai_thread ON assistant_ai_calls(company_id,channel,thread,day);
CREATE INDEX assistant_ai_global ON assistant_ai_calls(day,company_id);
CREATE INDEX assistant_ai_agreement ON assistant_ai_calls(agreement_id,day);

CREATE TABLE assistant_spend_stops (
    company_id TEXT PRIMARY KEY REFERENCES assistant_profiles(company_id),
    month TEXT NOT NULL,
    revision INTEGER NOT NULL
) STRICT;
