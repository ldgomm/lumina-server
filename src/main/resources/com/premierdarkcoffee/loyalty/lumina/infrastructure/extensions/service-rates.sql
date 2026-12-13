-- A requested project and its price agreement share one immutable identity.
CREATE TABLE service_agreements (
    id TEXT PRIMARY KEY,
    company_id TEXT NOT NULL,
    owner_id TEXT NOT NULL REFERENCES accounts(id),
    area TEXT NOT NULL CHECK(area IN ('WEB','MAPS','BRAND','SOCIAL')),
    months INTEGER NOT NULL CHECK(months IN (0,1,12)),
    units INTEGER NOT NULL CHECK(units BETWEEN 1 AND 100),
    rate_minor INTEGER NOT NULL CHECK(rate_minor>0),
    starts_on TEXT NOT NULL,
    stops_before TEXT,
    next_start TEXT NOT NULL,
    accepted_at TEXT NOT NULL,
    terms TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    UNIQUE(company_id,id),
    CHECK((area IN ('WEB','MAPS') AND months IN (1,12) AND units=1) OR (area IN ('BRAND','SOCIAL') AND months=0)),
    CHECK(stops_before IS NULL OR stops_before>=starts_on),
    FOREIGN KEY(company_id,id) REFERENCES requests(company_id,id)
) STRICT;
CREATE UNIQUE INDEX one_open_service_rate ON service_agreements(company_id,area) WHERE months>0 AND stops_before IS NULL;
CREATE INDEX service_rate_cycle ON service_agreements(next_start) WHERE months>0;
CREATE TABLE service_charges (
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
    FOREIGN KEY(company_id,agreement_id) REFERENCES service_agreements(company_id,id)
) STRICT;
CREATE INDEX service_charge_waiting ON service_charges(retry_after,due_on) WHERE invoice_id IS NULL;
