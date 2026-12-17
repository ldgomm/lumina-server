-- Browser capabilities belong to one authenticated session, never to a company.
CREATE TABLE browser_alerts (
    session_digest TEXT PRIMARY KEY REFERENCES sessions(digest) ON DELETE CASCADE,
    revision TEXT NOT NULL,
    endpoint_hash TEXT NOT NULL UNIQUE,
    target_sealed TEXT NOT NULL,
    messages INTEGER NOT NULL CHECK(messages IN (0,1)),
    deliveries INTEGER NOT NULL CHECK(deliveries IN (0,1)),
    quiet INTEGER NOT NULL CHECK(quiet IN (0,1)),
    timezone TEXT NOT NULL,
    seen TEXT NOT NULL,
    failures INTEGER NOT NULL DEFAULT 0 CHECK(failures BETWEEN 0 AND 7),
    next_check INTEGER NOT NULL,
    CHECK(messages=1 OR deliveries=1)
) STRICT;
CREATE INDEX browser_alerts_due ON browser_alerts(next_check);
