-- The case key points to the existing service record. Folder changes affect one side only.
CREATE TABLE inbox_messages (
  seq INTEGER PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK(kind IN ('work','ai','order')),
  item_id TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES accounts(id),
  actor_name TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('AGENCY','BUSINESS')),
  submission_key TEXT NOT NULL,
  body TEXT NOT NULL CHECK(length(trim(body)) BETWEEN 1 AND 4000),
  sent_at TEXT NOT NULL,
  needs_reply INTEGER NOT NULL CHECK(needs_reply IN (0,1)),
  waiting_since TEXT,
  source_mark TEXT NOT NULL,
  UNIQUE(company_id,kind,item_id,actor_id,submission_key)
) STRICT;
CREATE INDEX inbox_history ON inbox_messages(company_id,kind,item_id,seq DESC);

CREATE TABLE inbox_folders (
  company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK(kind IN ('work','ai','order')),
  item_id TEXT NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('AGENCY','BUSINESS')),
  folder TEXT NOT NULL CHECK(folder IN ('inbox','archive','trash','removed')),
  revision INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY(company_id,kind,item_id,side)
) STRICT;
CREATE INDEX inbox_source_events ON audit(company_id,subject,subject_id,seq DESC);

-- Use the purchased plan snapshots even if the public catalogue later changes.
CREATE VIEW inbox_order_areas AS
SELECT company_id,order_id,'WALLET' AS area FROM package_order_lines WHERE wallet IN ('GIFT','INCLUDED')
UNION
SELECT l.company_id,l.order_id,CASE
  WHEN j.value->>'service' IN ('WALLET','WALLET_DESIGN','LOYALTY_PROGRAM') THEN 'WALLET'
  WHEN j.value->>'service' IN ('WEB','WEBSITE','STORE','CATALOG','MENU','BOOKING','LANDING','MAINTENANCE') THEN 'WEB'
  WHEN j.value->>'service' IN ('MAPS','MAPS_PROFILE','MAPS_INFO','MAPS_PHOTO','MAPS_RESPONSES','MAPS_PERFORMANCE','REVIEWS') THEN 'MAPS'
  WHEN j.value->>'service' IN ('LOGO','IDENTITY','BRAND_GUIDE') THEN 'BRAND'
  WHEN j.value->>'service' IN ('SOCIAL','VIDEO','PHOTO','EDITING','POST','CAROUSEL','STORY','GRAPHIC','COPY','PUBLICATION','REEL','SHORT') THEN 'SOCIAL'
  ELSE 'PACKAGES' END FROM package_order_lines l JOIN json_each(l.items_json) j;

CREATE VIEW inbox_sources(kind,id,company_id,channel,type,title,summary,state,created_at,source_at,source_wait,closed,initial_folder,turn_at) AS
SELECT 'work',r.id,r.company_id,r.channel,r.type,r.title,r.brief,r.status,r.created_at,
  coalesce((SELECT happened_at FROM audit WHERE company_id=r.company_id AND subject='REQUEST' AND subject_id=r.id ORDER BY seq DESC LIMIT 1),r.created_at),
  CASE r.status WHEN 'NEW' THEN 'AGENCY' WHEN 'QUOTED' THEN 'BUSINESS' END,
  r.status IN ('DELIVERED','CANCELLED'),'inbox',
  coalesce((SELECT happened_at FROM audit WHERE company_id=r.company_id AND subject='REQUEST' AND subject_id=r.id
    AND (action GLOB 'ESTADO_*' OR action IN ('SOLICITUD_RECIBIDA','COTIZACIÓN_ENVIADA','COTIZACIÓN_ACEPTADA'))
    ORDER BY seq DESC LIMIT 1),r.created_at) FROM requests r
UNION ALL
SELECT 'ai',p.company_id,p.company_id,'AI','AI','Activación de Lúmina IA',
  CASE WHEN p.review_state='CHANGES' THEN p.review_note ELSE '' END,p.review_state,
  coalesce((SELECT happened_at FROM audit WHERE company_id=p.company_id AND subject='SERVICE' AND subject_id='AI'
    AND action='FICHA_ENVIADA_A_REVISIÓN' ORDER BY seq LIMIT 1),p.submitted_at,c.created_at),
  coalesce(CASE WHEN p.review_state='PENDING' THEN p.submitted_at ELSE p.reviewed_at END,p.submitted_at,c.created_at),
  CASE p.review_state WHEN 'PENDING' THEN 'AGENCY' WHEN 'CHANGES' THEN 'BUSINESS' END,
  p.review_state='APPROVED','inbox',NULL FROM assistant_profiles p JOIN companies c ON c.id=p.company_id WHERE p.review_state<>'DRAFT'
UNION ALL
SELECT 'order',o.id,o.company_id,coalesce((SELECT CASE WHEN count(*)=1 THEN min(area) ELSE 'PACKAGES' END
  FROM inbox_order_areas WHERE company_id=o.company_id AND order_id=o.id),'PACKAGES'),'ORDER',
  coalesce((SELECT group_concat(name,' + ' ORDER BY name,id) FROM package_order_lines WHERE company_id=o.company_id AND order_id=o.id),'Contratación de servicios'),
  o.notes,o.status,o.created_at,coalesce((SELECT happened_at FROM audit WHERE company_id=o.company_id AND subject='ORDER' AND subject_id=o.id
    ORDER BY seq DESC LIMIT 1),o.activated_at,o.accepted_at,o.created_at),
  CASE WHEN o.trial_archive=0 THEN CASE o.status WHEN 'REQUESTED' THEN 'AGENCY' WHEN 'QUOTED' THEN 'BUSINESS' WHEN 'ACCEPTED' THEN 'AGENCY' END END,
  o.trial_archive=1 OR o.status IN ('ACTIVE','CANCELLED'),CASE WHEN o.trial_archive=1 THEN 'archive' ELSE 'inbox' END,NULL FROM package_orders o;
