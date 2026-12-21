-- The service choice is separate from agreed dates, charges and access grants.
CREATE TABLE service_pauses (
 seq INTEGER PRIMARY KEY,
 id TEXT NOT NULL UNIQUE,
 company_id TEXT NOT NULL REFERENCES companies(id),
 service TEXT NOT NULL CHECK(service IN ('WALLET','AI','SOCIAL','MAPS','WEB','BRAND')),
 owner_id TEXT NOT NULL REFERENCES accounts(id),
 action TEXT NOT NULL CHECK(action IN ('pause','resume')),
 starts_on TEXT NOT NULL,
 period_end TEXT,
 renewal TEXT NOT NULL CHECK(renewal IN ('stop','none')),
 decision TEXT NOT NULL,
 created_at TEXT NOT NULL
) STRICT;
CREATE INDEX service_pauses_current ON service_pauses(company_id,service,seq DESC);
CREATE VIEW latest_service_pauses AS
 SELECT p.* FROM service_pauses p WHERE p.seq=(
  SELECT max(s.seq) FROM service_pauses s WHERE s.company_id=p.company_id AND s.service=p.service
 );
