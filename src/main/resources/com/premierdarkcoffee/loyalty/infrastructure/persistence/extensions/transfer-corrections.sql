ALTER TABLE billing_transfer_reports
  ADD COLUMN previous_report_id TEXT,
  ADD FOREIGN KEY (tenant_id,previous_report_id) REFERENCES billing_transfer_reports(tenant_id,id),
  ADD CHECK (previous_report_id IS DISTINCT FROM id);
CREATE UNIQUE INDEX billing_transfer_one_correction
  ON billing_transfer_reports(tenant_id,previous_report_id) WHERE previous_report_id IS NOT NULL;
CREATE INDEX billing_transfer_invoice_activity
  ON billing_transfer_reports(tenant_id,invoice_id,reported_at) WHERE previous_report_id IS NULL;
