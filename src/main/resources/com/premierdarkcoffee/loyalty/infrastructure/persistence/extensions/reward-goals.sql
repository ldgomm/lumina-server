-- A protected price spends the ordinary program balance. It is never a second balance.
CREATE TABLE reward_goal_credits (
    tenant_id TEXT NOT NULL,
    reward_id TEXT NOT NULL,
    member_id TEXT NOT NULL,
    unit_cost BIGINT NOT NULL CHECK (unit_cost > 0),
    remaining BIGINT NOT NULL CHECK (remaining >= 0),
    PRIMARY KEY (tenant_id, reward_id, member_id, unit_cost),
    FOREIGN KEY (tenant_id, reward_id) REFERENCES rewards(tenant_id, id),
    FOREIGN KEY (tenant_id, member_id) REFERENCES members(tenant_id, id)
);
-- Keep the right while a customer has a five-minute reservation. Its price is already on the redemption.
CREATE TABLE reward_goal_holds (
    tenant_id TEXT NOT NULL,
    redemption_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id, redemption_id),
    FOREIGN KEY (tenant_id, redemption_id) REFERENCES redemptions(tenant_id, id)
);
