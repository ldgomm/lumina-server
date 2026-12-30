-- Existing reservations and links keep their identifiers and earlier consent.
ALTER TABLE agenda_bookings ADD COLUMN detail TEXT NOT NULL DEFAULT '' CHECK(length(detail)<=240);
ALTER TABLE agenda_bookings ADD COLUMN share_detail INTEGER NOT NULL DEFAULT 0 CHECK(share_detail IN (0,1));
ALTER TABLE agenda_google ADD COLUMN renew_required INTEGER NOT NULL DEFAULT 0 CHECK(renew_required IN (0,1));
ALTER TABLE agenda_google ADD COLUMN refresh_expires INTEGER NOT NULL DEFAULT 0;
