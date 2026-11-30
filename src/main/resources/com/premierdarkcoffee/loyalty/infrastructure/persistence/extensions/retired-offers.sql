-- Retire only programs created with the old built-in template. Their versions,
-- balances, redemptions and ledger remain available for historical records.
ALTER TABLE program_versions ADD CONSTRAINT retired_offer_config
  CHECK (config->>'blackFridayYear' IS NULL AND coalesce(config->>'blackFridayMessage','')='') NOT VALID;
WITH retired AS (
  UPDATE programs p SET deleted_at=CURRENT_TIMESTAMP
  FROM program_versions v
  WHERE v.tenant_id=p.tenant_id AND v.program_id=p.id AND v.version=p.current_version
    AND p.deleted_at IS NULL AND (v.config->>'blackFridayYear' IS NOT NULL OR coalesce(v.config->>'blackFridayMessage','')<>'')
  RETURNING p.tenant_id
)
UPDATE wallet_passes SET next_scan_at=TIMESTAMPTZ '1970-01-01 00:00:00+00'
WHERE tenant_id IN (SELECT tenant_id FROM retired);

CREATE OR REPLACE VIEW customer_programs AS
  SELECT p.tenant_id,p.id,p.kind,p.current_version,v.config
  FROM programs p JOIN program_versions v
    ON v.tenant_id=p.tenant_id AND v.program_id=p.id AND v.version=p.current_version
  WHERE p.deleted_at IS NULL AND coalesce((v.config->>'active')::boolean,true)
    AND v.config->>'blackFridayYear' IS NULL AND coalesce(v.config->>'blackFridayMessage','')='';
DROP FUNCTION black_friday_available(jsonb,timestamptz);
