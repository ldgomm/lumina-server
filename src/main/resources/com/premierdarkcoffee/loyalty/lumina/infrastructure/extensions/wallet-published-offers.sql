ALTER TABLE package_order_lines ADD COLUMN source_plan_id TEXT REFERENCES plans(id);

CREATE VIEW wallet_schedule_offers AS
  SELECT s.*, coalesce(l.name,p.name) AS name, l.source_plan_id
  FROM wallet_schedules s
  JOIN plans p ON p.id=s.plan_id
  LEFT JOIN contracts c ON c.id=s.id AND c.company_id=s.company_id
  LEFT JOIN package_order_lines l ON l.id=c.order_line_id AND l.company_id=s.company_id;
