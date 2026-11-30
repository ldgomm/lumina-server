UPDATE plans SET published=0 WHERE id IN (SELECT plan_id FROM seasonal_offers);

CREATE TEMP TABLE retired_drafts AS
  SELECT DISTINCT o.id, o.company_id FROM package_orders o
  JOIN package_order_lines l ON l.order_id=o.id
  JOIN seasonal_offers s ON s.plan_id=l.plan_id
  WHERE o.status IN ('REQUESTED','QUOTED');
INSERT INTO audit(company_id,actor_name,subject,subject_id,action,details,happened_at)
  SELECT company_id,'Lúmina','ORDER',id,'OFERTA_RETIRADA',
    'La oferta fue retirada antes de la aceptación.',strftime('%Y-%m-%dT%H:%M:%fZ','now')
  FROM retired_drafts;
UPDATE package_orders SET status='CANCELLED',revision=revision+1 WHERE id IN (SELECT id FROM retired_drafts);
DROP TABLE retired_drafts;

CREATE TRIGGER seasonal_offers_closed BEFORE INSERT ON seasonal_offers BEGIN
  SELECT RAISE(ABORT,'Oferta retirada');
END;
