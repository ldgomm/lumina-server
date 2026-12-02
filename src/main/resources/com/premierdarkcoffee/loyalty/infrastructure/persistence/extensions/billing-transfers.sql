CREATE TABLE billing_transfer_reports (
  tenant_id TEXT NOT NULL, id TEXT NOT NULL, invoice_id TEXT NOT NULL, wallet_cut BOOLEAN NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor BETWEEN 1 AND 1000000000),
  reference TEXT NOT NULL, paid_on DATE NOT NULL, reported_at TIMESTAMPTZ NOT NULL,
  state TEXT NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','CONFIRMED','DECLINED')),
  payment_id TEXT, reason TEXT, reviewed_at TIMESTAMPTZ,
  PRIMARY KEY (tenant_id,id),
  FOREIGN KEY (tenant_id,invoice_id) REFERENCES billing_invoices(tenant_id,id),
  FOREIGN KEY (tenant_id,payment_id) REFERENCES billing_payments(tenant_id,id),
  CHECK ((state='CONFIRMED') = (payment_id IS NOT NULL)),
  CHECK ((state='DECLINED') = (reason IS NOT NULL)),
  CHECK ((state='PENDING') = (reviewed_at IS NULL))
);
CREATE UNIQUE INDEX billing_transfer_reference ON billing_transfer_reports(tenant_id,reference) WHERE state<>'DECLINED';
CREATE INDEX billing_transfer_review ON billing_transfer_reports(tenant_id,state,reported_at,id);
