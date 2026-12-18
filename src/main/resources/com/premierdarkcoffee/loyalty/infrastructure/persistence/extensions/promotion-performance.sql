-- These are the owner's current planning assumptions. They never change a receipt or a balance.
CREATE TABLE promotion_cost_settings (
  tenant_id TEXT PRIMARY KEY REFERENCES tenants(id),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  margin_bps INTEGER CHECK (margin_bps BETWEEN 0 AND 10000),
  edited_at TIMESTAMPTZ
);
CREATE TABLE promotion_reward_estimates (
  tenant_id TEXT NOT NULL,
  reward_id TEXT NOT NULL,
  unit_cost_minor BIGINT CHECK (unit_cost_minor BETWEEN 0 AND 1000000000),
  retail_minor BIGINT CHECK (retail_minor BETWEEN 0 AND 1000000000),
  PRIMARY KEY (tenant_id,reward_id),
  FOREIGN KEY (tenant_id,reward_id) REFERENCES rewards(tenant_id,id),
  CHECK (unit_cost_minor IS NOT NULL OR retail_minor IS NOT NULL)
);
CREATE INDEX promotion_earnings_by_receipt ON ledger(tenant_id, reference_id, program_id)
  WHERE kind IN ('EARN','CORRECTION');
CREATE INDEX promotion_receipts_by_redemption ON purchases(tenant_id, redemption_id)
  WHERE redemption_id IS NOT NULL;
