package com.premierdarkcoffee.loyalty.analytics

// Parameterized, read-only report queries. SQL resources in the production
// schema directory are exclusively sealed migrations and additive extensions.
private const val promotionActivity = """
-- One snapshot for the selected interval and the preceding interval of equal length.
WITH scope AS (
    SELECT ?::text AS tenant,?::timestamptz AS previous_from,?::timestamptz AS since_at,
           ?::timestamptz AS until_at,?::text AS zone,?::text AS branch
), catalog AS (
    SELECT p.id,p.kind,v.config->>'name' AS name,
           CASE WHEN p.deleted_at IS NOT NULL THEN 'REMOVED'
                WHEN coalesce((v.config->>'active')::boolean,true) THEN 'ACTIVE' ELSE 'PAUSED' END AS state
    FROM scope s JOIN programs p ON p.tenant_id=s.tenant
    JOIN program_versions v ON v.tenant_id=p.tenant_id AND v.program_id=p.id AND v.version=p.current_version
), all_sales AS (
    SELECT p.tenant_id,p.id,p.member_id,p.branch_id,p.amount_minor AS paid,p.discount_minor AS discount,
           p.created_at>=s.since_at AS recent,(p.created_at AT TIME ZONE s.zone)::date AS day,
           d.program_id AS discount_program
    FROM purchases p JOIN scope s ON p.tenant_id=s.tenant
    LEFT JOIN redemptions d ON d.tenant_id=p.tenant_id AND d.id=p.redemption_id AND d.status='CONSUMED'
    WHERE p.created_at BETWEEN s.previous_from AND s.until_at
), sales AS (
    SELECT p.* FROM all_sales p CROSS JOIN scope s WHERE s.branch IS NULL OR p.branch_id=s.branch
), movements AS (
    -- A correction is a signed delta against the original purchase. Its own date never
    -- moves the sale to a different day. Spent balances are deliberately irrelevant.
    SELECT p.id,l.program_id,l.delta FROM sales p
    JOIN ledger l ON l.tenant_id=p.tenant_id AND l.reference_id=p.id AND l.kind='EARN'
    UNION ALL
    SELECT p.id,l.program_id,l.delta FROM sales p
    JOIN purchase_corrections c ON c.tenant_id=p.tenant_id AND c.purchase_id=p.id
    JOIN ledger l ON l.tenant_id=c.tenant_id AND l.reference_id=c.id AND l.kind='CORRECTION'
    UNION ALL
    SELECT id,discount_program,0 FROM sales WHERE discount_program IS NOT NULL
), programs_per_sale AS (
    SELECT m.id,m.program_id,sum(m.delta) AS earned,
           count(*) OVER (PARTITION BY m.id) AS ways,
           row_number() OVER (PARTITION BY m.id ORDER BY m.program_id) AS position
    FROM movements m JOIN sales s ON s.id=m.id
    GROUP BY m.id,m.program_id,s.discount_program
    HAVING sum(m.delta)>0 OR m.program_id=s.discount_program
), allocated AS (
    -- Split paid cents, not points or stamps. Deterministic remainder assignment keeps
    -- all subtotals additive. Only the redeeming program receives the actual discount.
    SELECT s.id,s.member_id,s.day,s.recent,s.paid>0 AS buyer,a.program_id,c.kind,a.earned,a.ways>1 AS shared,
           s.paid/a.ways + CASE WHEN a.position<=s.paid%a.ways THEN 1 ELSE 0 END AS paid,
           CASE WHEN s.discount_program=a.program_id THEN s.discount ELSE 0 END AS discount
    FROM programs_per_sale a JOIN sales s ON a.id=s.id JOIN catalog c ON c.id=a.program_id
), levels AS (
    SELECT id AS program_id,k AS bucket FROM catalog CROSS JOIN LATERAL (VALUES (id),(kind),('ALL')) AS groups(k)
), visits AS (
    SELECT l.bucket,a.member_id,count(DISTINCT day) FILTER (WHERE recent) AS days,bool_or(NOT recent) AS prior
    FROM allocated a JOIN levels l ON l.program_id=a.program_id WHERE a.buyer GROUP BY l.bucket,a.member_id
), came_back AS (
    SELECT DISTINCT member_id FROM all_sales WHERE recent AND paid>0
),
prior_visits AS (
    SELECT v.bucket,v.member_id,(cb.member_id IS NULL) AS absent
    FROM visits v CROSS JOIN scope s
    JOIN members m ON m.tenant_id=s.tenant AND m.id=v.member_id AND m.removed_at IS NULL
    LEFT JOIN came_back cb ON cb.member_id=v.member_id
    WHERE v.prior
)
"""

internal const val performanceSql = promotionActivity + """
, amounts AS (
    SELECT l.bucket,
        count(DISTINCT a.id) FILTER (WHERE recent) AS tickets,
        count(DISTINCT a.id) FILTER (WHERE recent AND shared) AS shared,
        coalesce(sum(a.paid) FILTER (WHERE recent),0) AS paid,
        coalesce(sum(a.discount) FILTER (WHERE recent),0) AS discount,
        coalesce(sum(a.paid) FILTER (WHERE NOT recent),0) AS prior_paid,
        coalesce(sum(a.earned) FILTER (WHERE recent),0) AS earned
    FROM allocated a JOIN levels l ON l.program_id=a.program_id GROUP BY l.bucket
), audience AS (
    SELECT v.bucket,count(*) FILTER (WHERE days>0) AS buyers,count(*) FILTER (WHERE days>1) AS returning,
        count(p.member_id) AS prior_buyers,count(*) FILTER (WHERE p.absent) AS absent
    FROM visits v LEFT JOIN prior_visits p ON p.bucket=v.bucket AND p.member_id=v.member_id
    GROUP BY v.bucket
), claims AS (
    -- Only completed redemptions. A discount has already reduced the amount collected.
    SELECT d.program_id,d.cost,p.id IS NULL AS separate,e.unit_cost_minor,e.retail_minor
    FROM redemptions d JOIN scope s ON d.tenant_id=s.tenant
    LEFT JOIN purchases p ON p.tenant_id=d.tenant_id AND p.redemption_id=d.id
    LEFT JOIN promotion_reward_estimates e ON e.tenant_id=d.tenant_id AND e.reward_id=d.reward_id
    WHERE d.status='CONSUMED' AND d.consumed_at BETWEEN s.since_at AND s.until_at
        AND (s.branch IS NULL OR d.confirmed_branch_id=s.branch)
), delivered AS (
    SELECT l.bucket,count(*) AS claims,sum(d.cost) AS spent,
        count(*) FILTER (WHERE separate) AS separate,
        count(*) FILTER (WHERE separate AND unit_cost_minor IS NULL) AS missing_costs,
        count(*) FILTER (WHERE separate AND retail_minor IS NULL) AS missing_prices,
        sum(unit_cost_minor) FILTER (WHERE separate) AS cost,
        sum(retail_minor) FILTER (WHERE separate) AS retail
    FROM claims d JOIN levels l ON l.program_id=d.program_id GROUP BY l.bucket
), groups AS (
    SELECT 'TOTAL' AS level,'ALL' AS id,NULL AS kind,'Todas las promociones' AS name,NULL AS state
    UNION ALL SELECT 'TYPE',k,k,NULL,NULL FROM (VALUES ('STAMPS'),('POINTS'),('CASHBACK')) t(k)
    UNION ALL SELECT 'PROGRAM',id,kind,name,state FROM catalog
)
SELECT g.level,g.id,g.kind,g.name,g.state,a.tickets,a.shared,a.paid,a.prior_paid,a.discount,a.earned,
       v.buyers,v.returning,v.prior_buyers,v.absent,d.claims,d.spent,d.separate,d.missing_costs,d.missing_prices,d.cost,d.retail
FROM groups g
LEFT JOIN amounts a ON a.bucket=g.id
LEFT JOIN audience v ON v.bucket=g.id
LEFT JOIN delivered d ON d.bucket=g.id
WHERE g.state IS DISTINCT FROM 'REMOVED' OR a.bucket IS NOT NULL OR d.bucket IS NOT NULL
ORDER BY g.level,g.kind,g.name,g.id;
"""

internal const val absencesSql = promotionActivity + """
, last_paid AS (
    SELECT member_id,max(day) AS day FROM all_sales WHERE NOT recent AND paid>0 GROUP BY member_id
), candidates AS (
    SELECT m.id,m.name,right(m.card_code,4) AS suffix,lp.day
    FROM prior_visits v CROSS JOIN scope s
    JOIN members m ON m.tenant_id=s.tenant AND m.id=v.member_id
    JOIN last_paid lp ON lp.member_id=m.id
    WHERE v.bucket=? AND v.absent
)
SELECT count(*) AS total,(
    SELECT coalesce(jsonb_agg(person ORDER BY person."lastVisit",person.name,person.suffix),'[]'::jsonb)::text
    FROM (
        SELECT name,suffix,day AS "lastVisit" FROM candidates ORDER BY day,name,suffix,id LIMIT 20 OFFSET ?
    ) person
) AS people FROM candidates;
"""
