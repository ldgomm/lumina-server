ALTER TABLE package_orders ADD COLUMN rolling_wallet INTEGER NOT NULL DEFAULT 0 CHECK(rolling_wallet IN (0,1));
CREATE TABLE wallet_trials (
    company_id TEXT PRIMARY KEY REFERENCES companies(id) ON DELETE CASCADE,
    started_on TEXT NOT NULL,
    ends_before TEXT NOT NULL CHECK(ends_before > started_on)
) STRICT;
-- Recover the first use, including a trial that has since been paused.
WITH previous AS (
    SELECT company_id, date(happened_at,'-5 hours') AS first_day
    FROM audit WHERE action='PRUEBA_ACTIVADA'
    UNION ALL
    SELECT company_id,date(activated_at,'-5 hours') FROM company_services
    WHERE service='WALLET' AND status='ACTIVE'
), first_use AS (
    SELECT company_id,min(first_day) AS day FROM previous GROUP BY company_id
)
INSERT INTO wallet_trials
SELECT company_id,day,
    max('2027-01-01',date(min(date(day,'start of month','+2 months','-1 day'),
        date(day,'start of month','+1 month','+' || (cast(strftime('%d',day) AS integer)-1) || ' days')),'+1 day'))
FROM first_use WHERE day IS NOT NULL
AND NOT EXISTS(SELECT 1 FROM wallet_schedules s WHERE s.company_id=first_use.company_id AND s.consent_on IS NOT NULL)
AND NOT EXISTS(SELECT 1 FROM package_orders o JOIN package_order_lines l ON l.order_id=o.id WHERE o.company_id=first_use.company_id AND l.wallet<>'NONE' AND date(o.accepted_at,'-5 hours')>='2027-01-01');
INSERT INTO wallet_calendar_sync(company_id) SELECT company_id FROM wallet_trials WHERE true
ON CONFLICT(company_id) DO UPDATE SET revision=revision+1;
