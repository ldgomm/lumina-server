CREATE TABLE billing_transfer_cut_items (
    tenant_id TEXT NOT NULL, report_id TEXT NOT NULL, invoice_id TEXT NOT NULL,
    amount_minor BIGINT NOT NULL CHECK (amount_minor > 0), exact_cut BOOLEAN NOT NULL DEFAULT TRUE,
    PRIMARY KEY (tenant_id, report_id, invoice_id),
    FOREIGN KEY (tenant_id, report_id) REFERENCES billing_transfer_reports(tenant_id, id),
    FOREIGN KEY (tenant_id, invoice_id) REFERENCES billing_invoices(tenant_id, id)
);

-- Freeze the invoices included in the transfer, even if another branch is billed later.
CREATE FUNCTION capture_wallet_transfer_cut() RETURNS trigger LANGUAGE plpgsql AS $capture$
BEGIN
    INSERT INTO billing_transfer_cut_items(tenant_id, report_id, invoice_id, amount_minor)
    SELECT i.tenant_id, NEW.id, i.id, i.amount_minor-i.paid_minor
    FROM billing_invoices anchor JOIN billing_invoices i USING (tenant_id, due_on)
    WHERE anchor.tenant_id=NEW.tenant_id AND anchor.id=NEW.invoice_id AND anchor.wallet_due
      AND i.wallet_due AND i.voided_at IS NULL AND i.amount_minor>i.paid_minor;
    RETURN NEW;
END $capture$;
CREATE TRIGGER billing_capture_transfer_cut AFTER INSERT ON billing_transfer_reports
    FOR EACH ROW WHEN (NEW.wallet_cut AND NEW.state='PENDING') EXECUTE FUNCTION capture_wallet_transfer_cut();

-- Older reports recorded the whole cut. Reconstruct their coverage from invoices, receipts
-- and reversals as of that moment. Settle by these items only when the total and anchor match
-- and the timestamps determine which transactions were present.
WITH receipts AS (
    SELECT p.tenant_id, coalesce(a.invoice_id,p.invoice_id) AS invoice_id,
           coalesce(a.amount_minor,p.amount_minor) AS amount, p.created_at, v.created_at AS reversed_at
    FROM billing_payments p LEFT JOIN wallet_payment_allocations a ON (a.tenant_id,a.payment_id)=(p.tenant_id,p.id)
    LEFT JOIN billing_reversals v ON (v.tenant_id,v.payment_id)=(p.tenant_id,p.id)
), amounts AS (
    SELECT r.tenant_id,r.id AS report_id,r.invoice_id AS anchor_id,r.amount_minor AS reported,i.id AS invoice_id,i.created_at,
           CASE WHEN i.voided_at=r.reported_at THEN 0 ELSE greatest(0,i.amount_minor-coalesce(sum(p.amount)
                FILTER (WHERE p.reversed_at IS NULL OR p.reversed_at>r.reported_at),0)) END AS at_reporting,
           i.created_at=r.reported_at OR coalesce(i.voided_at=r.reported_at,FALSE) OR
                coalesce(bool_or(p.created_at=r.reported_at OR p.reversed_at=r.reported_at),FALSE) AS simultaneous
    FROM billing_transfer_reports r JOIN billing_invoices anchor ON (anchor.tenant_id,anchor.id)=(r.tenant_id,r.invoice_id)
    JOIN billing_invoices i ON (i.tenant_id,i.due_on)=(anchor.tenant_id,anchor.due_on)
    LEFT JOIN receipts p ON (p.tenant_id,p.invoice_id)=(i.tenant_id,i.id) AND p.created_at<=r.reported_at
    WHERE r.state='PENDING' AND r.wallet_cut AND i.wallet_due AND i.created_at<=r.reported_at
      AND (i.voided_at IS NULL OR i.voided_at>=r.reported_at)
    GROUP BY r.tenant_id,r.id,i.tenant_id,i.id
), capped AS (
    SELECT *, least(at_reporting,greatest(0,reported-coalesce(sum(at_reporting) OVER (
        PARTITION BY tenant_id,report_id ORDER BY created_at,invoice_id ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0))) AS amount,
        sum(at_reporting) OVER cut=reported AND bool_or(invoice_id=anchor_id AND at_reporting>0) OVER cut
            AND NOT bool_or(simultaneous) OVER cut AS exact_cut
    FROM amounts WINDOW cut AS (PARTITION BY tenant_id,report_id)
)
INSERT INTO billing_transfer_cut_items(tenant_id,report_id,invoice_id,amount_minor,exact_cut)
    SELECT tenant_id,report_id,invoice_id,amount,exact_cut FROM capped WHERE amount>0;

CREATE VIEW billing_invoice_transfer_coverage AS
    SELECT i.tenant_id,i.id AS invoice_id,least(i.amount_minor-i.paid_minor,sum(p.amount_minor))::bigint AS covered
    FROM (
        SELECT tenant_id,invoice_id,amount_minor FROM billing_transfer_reports WHERE state='PENDING' AND NOT wallet_cut
        UNION ALL
        SELECT s.tenant_id,s.invoice_id,s.amount_minor FROM billing_transfer_cut_items s JOIN billing_transfer_reports r
            ON (r.tenant_id,r.id)=(s.tenant_id,s.report_id) WHERE r.state='PENDING'
    ) p JOIN billing_invoices i ON (i.tenant_id,i.id)=(p.tenant_id,p.invoice_id)
    WHERE i.voided_at IS NULL AND i.amount_minor>i.paid_minor
    GROUP BY i.tenant_id,i.id,i.amount_minor,i.paid_minor;
