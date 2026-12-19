-- Independent of the existing WhatsApp registration, secrets and membership calendar.
CREATE TABLE agenda_resources (
 id TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id),
 name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('slot','party','night')),
 mode TEXT NOT NULL CHECK(mode IN ('auto','review','manual','closed')),
 capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 100000),
 duration INTEGER NOT NULL CHECK(duration BETWEEN 5 AND 1440),
 step INTEGER NOT NULL CHECK(step BETWEEN 5 AND 1440),
 notice INTEGER NOT NULL CHECK(notice BETWEEN 0 AND 525600),
 horizon INTEGER NOT NULL CHECK(horizon BETWEEN 1 AND 365),
 hours TEXT NOT NULL CHECK(json_valid(hours)), revision INTEGER NOT NULL DEFAULT 1,
 UNIQUE(company_id,id), UNIQUE(company_id,name COLLATE NOCASE)
) STRICT;

CREATE TABLE agenda_bookings (
 id TEXT PRIMARY KEY, company_id TEXT NOT NULL, resource_id TEXT NOT NULL,
 code TEXT NOT NULL, name TEXT NOT NULL, contact TEXT NOT NULL,
 start_at INTEGER NOT NULL, end_at INTEGER NOT NULL CHECK(end_at>start_at),
 units INTEGER NOT NULL CHECK(units>0), nights INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL CHECK(status IN ('pending','confirmed','cancelled')),
 source TEXT NOT NULL CHECK(source IN ('portal','whatsapp','block')),
 thread_id INTEGER REFERENCES assistant_threads(id), revision INTEGER NOT NULL DEFAULT 1,
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, reminder INTEGER NOT NULL DEFAULT 0,
 UNIQUE(company_id,code), UNIQUE(company_id,id),
 FOREIGN KEY(company_id,resource_id) REFERENCES agenda_resources(company_id,id)
) STRICT;
CREATE INDEX agenda_capacity ON agenda_bookings(company_id,resource_id,end_at,start_at) WHERE status!='cancelled';
CREATE INDEX agenda_day ON agenda_bookings(company_id,start_at,end_at);
CREATE INDEX agenda_whatsapp ON agenda_bookings(company_id,thread_id,end_at);
CREATE TABLE agenda_log (
 id INTEGER PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES agenda_bookings(id),
 action TEXT NOT NULL, actor TEXT NOT NULL, at INTEGER NOT NULL, rev INTEGER NOT NULL
) STRICT;
CREATE TABLE agenda_drafts (
 thread_id INTEGER PRIMARY KEY REFERENCES assistant_threads(id) ON DELETE CASCADE,
 expires INTEGER NOT NULL, details TEXT NOT NULL CHECK(json_valid(details))
) STRICT;
CREATE TABLE agenda_turns (
 seq INTEGER PRIMARY KEY REFERENCES assistant_messages(seq) ON DELETE CASCADE,
 response TEXT NOT NULL, booking_id TEXT REFERENCES agenda_bookings(id), rev INTEGER
) STRICT;
CREATE TABLE agenda_alerts (
 seq INTEGER PRIMARY KEY REFERENCES assistant_messages(seq) ON DELETE CASCADE,
 booking_id TEXT NOT NULL REFERENCES agenda_bookings(id), rev INTEGER NOT NULL
) STRICT;
CREATE INDEX agenda_remind ON agenda_bookings(reminder,start_at) WHERE reminder=1;
CREATE TABLE agenda_oauth_client (
 id INTEGER PRIMARY KEY CHECK(id=1), client TEXT NOT NULL, secret TEXT NOT NULL, rev INTEGER NOT NULL
) STRICT;
CREATE TABLE agenda_auth (
 state TEXT PRIMARY KEY, company_id TEXT NOT NULL REFERENCES companies(id), actor TEXT NOT NULL,
 session TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL, rev INTEGER NOT NULL,
 code TEXT, UNIQUE(company_id)
) STRICT;
CREATE TABLE agenda_google (
 company_id TEXT PRIMARY KEY REFERENCES companies(id), calendar TEXT NOT NULL UNIQUE, token TEXT,
 generation TEXT NOT NULL, last_sync INTEGER NOT NULL DEFAULT 0, next_sync INTEGER NOT NULL DEFAULT 0,
 lease INTEGER NOT NULL DEFAULT 0, failure TEXT NOT NULL DEFAULT '', attempts INTEGER NOT NULL DEFAULT 0,
 conflict INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE agenda_busy (
 company_id TEXT NOT NULL REFERENCES agenda_google(company_id) ON DELETE CASCADE,
 start_at INTEGER NOT NULL, end_at INTEGER NOT NULL CHECK(end_at>start_at)
) STRICT;
CREATE INDEX agenda_google_busy ON agenda_busy(company_id,end_at);
CREATE TABLE agenda_exports (
 company_id TEXT NOT NULL, booking_id TEXT PRIMARY KEY, event_id TEXT NOT NULL,
 synced INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1, UNIQUE(company_id,event_id),
 FOREIGN KEY(company_id,booking_id) REFERENCES agenda_bookings(company_id,id)
) STRICT;
CREATE INDEX agenda_pending_sync ON agenda_exports(company_id,dirty);
