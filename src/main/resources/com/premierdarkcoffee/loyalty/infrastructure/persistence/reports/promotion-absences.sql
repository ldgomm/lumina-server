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
