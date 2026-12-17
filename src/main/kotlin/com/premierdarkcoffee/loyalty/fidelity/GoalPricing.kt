package com.premierdarkcoffee.loyalty.fidelity

import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.shared.json
import com.premierdarkcoffee.loyalty.shared.obj
import kotlinx.serialization.json.*
import java.sql.Connection
import java.sql.ResultSet

// All customer-facing queries use rewards r and the member's balances b. Keep the join optional
// so that a new customer with no ledger entry still sees every available reward.
internal const val goalJoin = """
    LEFT JOIN LATERAL (
        SELECT min(g.unit_cost) AS goal, jsonb_agg(jsonb_build_array(g.unit_cost,g.remaining)
            ORDER BY g.unit_cost) AS tiers
        FROM reward_goal_credits g
        WHERE g.tenant_id=r.tenant_id AND g.reward_id=r.id AND g.member_id=b.member_id
          AND g.remaining>0 AND g.unit_cost<r.cost
    ) protected ON true
"""
internal const val effectiveGoal = "coalesce(protected.goal,r.cost)"
internal const val memberGoalFields = "$effectiveGoal AS cost,r.cost AS standard_cost,protected.tiers"

// Several raises may leave a member with e.g. two redemptions at 10, one at 15 and then 20.
// Dividing the entire balance by 10 would overstate the number they can actually redeem.
internal fun ResultSet.goalDetails(available: Long): JsonObject {
    val data = getString("tiers") ?: return JsonObject(emptyMap())
    val tiers = json.parseToJsonElement(data).jsonArray
    val standard = getLong("standard_cost")
    var funds = available
    var count = 0L
    for (tier in tiers) {
        val (cost, uses) = tier.jsonArray
        val price = cost.jsonPrimitive.long
        val paid = minOf(funds / price, uses.jsonPrimitive.long)
        count += paid
        funds -= paid * price
    }
    val first = tiers.first().jsonArray
    val uses = first[1].jsonPrimitive.long
    val next = if (uses > 1) first[0].jsonPrimitive.long else tiers.getOrNull(1)?.jsonArray?.first()?.jsonPrimitive?.long ?: standard
    return obj("protection" to obj("standardCost" to standard, "uses" to uses.toString(),
        "nextCost" to next, "affordable" to (count + funds / standard).toString()))
}

// The caller holds the member and reward locks. A protected price never waives the balance check.
internal fun redemptionCost(c: Connection, tenant: String, member: String, reward: String, standard: Long): Long =
    c.one("""SELECT unit_cost FROM reward_goal_credits WHERE tenant_id=? AND reward_id=? AND member_id=?
        AND remaining>0 AND unit_cost<? ORDER BY unit_cost LIMIT 1""", tenant, reward, member, standard) { it.getLong(1) } ?: standard

/** This runs in the same transaction as the unique ledger entry and the balance mutation. */
internal fun recordGoalMovement(c: Connection, tenant: String, member: String, kind: String, redemption: String) {
    when (kind) {
        "RESERVE" -> c.exec("""
            WITH spent AS (
                UPDATE reward_goal_credits g SET remaining=g.remaining-1
                FROM redemptions d
                WHERE d.tenant_id=? AND d.member_id=? AND d.id=? AND g.tenant_id=d.tenant_id
                    AND g.member_id=d.member_id AND g.reward_id=d.reward_id AND g.unit_cost=d.cost AND g.remaining>0
                RETURNING d.tenant_id,d.id,d.status
            )
            INSERT INTO reward_goal_holds(tenant_id,redemption_id)
                SELECT tenant_id,id FROM spent WHERE status='RESERVED'
        """, tenant, member, redemption)
        "RELEASE" -> c.exec("""
            WITH released AS (
                DELETE FROM reward_goal_holds WHERE tenant_id=? AND redemption_id=? RETURNING tenant_id,redemption_id
            )
            INSERT INTO reward_goal_credits(tenant_id,reward_id,member_id,unit_cost,remaining)
                SELECT d.tenant_id,d.reward_id,d.member_id,least(d.cost,r.cost),1 FROM released h
                JOIN redemptions d ON d.tenant_id=h.tenant_id AND d.id=h.redemption_id
                JOIN rewards r ON r.tenant_id=d.tenant_id AND r.id=d.reward_id
                WHERE d.member_id=?
            ON CONFLICT (tenant_id,reward_id,member_id,unit_cost)
                DO UPDATE SET remaining=reward_goal_credits.remaining+1
        """, tenant, redemption, member)
    }
}
