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
