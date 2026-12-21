-- Informational activity only. No price, renewal, balance or payment instruction.
CREATE TABLE assistant_channel_terms (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    channel TEXT NOT NULL CHECK(channel IN ('AI','AI_WEB')),
    accepted_at TEXT NOT NULL,
    terms TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    UNIQUE(company_id,channel)
) STRICT;

-- Only eligible WhatsApp replies staged by this version can receive an acknowledgement.
CREATE TABLE assistant_reply_usage (
    seq INTEGER PRIMARY KEY REFERENCES assistant_messages(seq),
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
    confirmed_on TEXT,
    receipt TEXT,
    CHECK ((confirmed_on IS NULL) = (receipt IS NULL)),
    UNIQUE(company_id,receipt)
) STRICT;
CREATE INDEX assistant_usage_day ON assistant_reply_usage(company_id,confirmed_on);
CREATE INDEX assistant_usage_outbound ON assistant_messages(outbound_id) WHERE outbound_id IS NOT NULL;

-- The existing web message transaction deduplicates each visitor turn.
CREATE TABLE assistant_web_usage (
    company_id TEXT NOT NULL REFERENCES assistant_profiles(company_id),
    day TEXT NOT NULL,
    replies INTEGER NOT NULL CHECK(replies>0),
    PRIMARY KEY(company_id,day)
) STRICT;
