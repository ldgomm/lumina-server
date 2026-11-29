CREATE TABLE december_video_orders (
    request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
    production_on TEXT NOT NULL CHECK(production_on BETWEEN '2026-12-01' AND '2026-12-31'),
    units INTEGER NOT NULL CHECK(units>0)
) STRICT;
CREATE TABLE december_video_deliveries (
    piece_id TEXT PRIMARY KEY REFERENCES pieces(id) ON DELETE CASCADE,
    produced_on TEXT NOT NULL CHECK(produced_on BETWEEN '2026-12-01' AND '2026-12-31'),
    unit_minor INTEGER NOT NULL CHECK(unit_minor=1000)
) STRICT;
