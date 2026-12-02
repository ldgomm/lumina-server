ALTER TABLE package_orders ADD COLUMN after_trial INTEGER NOT NULL DEFAULT 0 CHECK(after_trial IN (0,1));
-- Pending deliveries from older versions may have sent a time-dependent trial flag.
UPDATE wallet_calendar_sync SET revision=revision+1
WHERE sent<revision AND company_id IN (SELECT company_id FROM wallet_trials);
