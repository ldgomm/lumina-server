package com.premierdarkcoffee.loyalty.fidelity

import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.access.Staff
import com.premierdarkcoffee.loyalty.access.authorizeStaff
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.json.JsonObject
import java.math.BigInteger
import java.sql.Connection

private data class Earned(val member: String, val units: Long, val atRisk: Boolean)
private data class Impact(val fingerprint: String, val earned: List<Earned>, val reserved: Int) {
    fun summary() = obj("impact" to fingerprint, "eligibleCustomers" to earned.size,
        "atRisk" to earned.count { it.atRisk }, "reserved" to reserved,
        "redemptions" to earned.sumOf { BigInteger.valueOf(it.units) }.toString())
}

// No IDs, names or balances leave this transaction. A changed cohort with the same size still
// needs a fresh decision. Unrelated changes below a threshold do not invalidate the review.
private fun impact(c: Connection, tenant: String, reward: String, program: String, version: Int,
                   old: Long, proposed: Long): Impact {
    val earned = c.rows("""
        WITH existing AS (
            SELECT member_id,sum(unit_cost::numeric*remaining) AS covered
            FROM reward_goal_credits WHERE tenant_id=? AND reward_id=? AND remaining>0 GROUP BY member_id
        )
        SELECT b.member_id,div(b.available-coalesce(e.covered,0),?::numeric) AS units,
               e.member_id IS NULL AND b.available<? AS at_risk
        FROM balances b JOIN members m ON m.tenant_id=b.tenant_id AND m.id=b.member_id
        LEFT JOIN existing e ON e.member_id=b.member_id
        WHERE b.tenant_id=? AND b.program_id=? AND m.removed_at IS NULL AND b.available-coalesce(e.covered,0)>=?
        ORDER BY b.member_id
    """,tenant,reward,old,proposed,tenant,program,old) {
        Earned(it.getString("member_id"),it.getLong("units"),it.getBoolean("at_risk"))
    }
    val holds = c.rows("""SELECT id FROM redemptions WHERE tenant_id=? AND reward_id=? AND status='RESERVED' ORDER BY id""",
        tenant,reward) { it.getString(1) }
    val fingerprint = Security.hash(buildString {
        appendLine("$tenant|$reward|$version|$old|$proposed")
        earned.forEach { appendLine("${it.member}|${it.units}|${it.atRisk}") }
        holds.forEach { appendLine("hold|$it") }
    })
    return Impact(fingerprint, earned, holds.size)
}

fun LoyaltyService.goalImpact(staff: Staff, reward: String, request: GoalPreview): JsonObject {
    staff.owner()
    uuid(reward)
    return db.tx { c ->
        authorizeStaff(c,staff)
        commercial.requireActive(c,staff.tenant)
        val (program, version, old) = c.one("""
            SELECT r.program_id,r.version,r.cost FROM rewards r
            JOIN programs p ON p.tenant_id=r.tenant_id AND p.id=r.program_id AND p.deleted_at IS NULL
            WHERE r.tenant_id=? AND r.id=?
        """, staff.tenant, reward) { Triple(it.getString(1),it.getInt(2),it.getLong(3)) }
            ?: throw Problem(404,"NOT_FOUND","Premio no encontrado.")
        need(version == request.expectedVersion,"VERSION_CONFLICT","El premio cambió. Recarga sus condiciones.",409)
        need(request.cost > old && request.cost <= 1_000_000_000,"INVALID_COST","Indica una meta mayor que la actual.")
        impact(c,staff.tenant,reward,program,version,old,request.cost).summary()
    }
}

// Hold the business access lock first, just as for removal of a promotion. Expiration and
// cancellation are also allowed without paid access, so serialize those members explicitly.
internal fun changeGoal(c: Connection, tenant: String, reward: String, version: Int, old: Long,
                        input: Reward, decision: GoalDecision?) {
    if (input.cost == old) return
    c.rows("""
        SELECT m.id FROM members m WHERE m.tenant_id=? AND EXISTS (
            SELECT 1 FROM redemptions d WHERE d.tenant_id=m.tenant_id AND d.member_id=m.id
                AND d.program_id=? AND d.status='RESERVED'
        ) ORDER BY m.id FOR UPDATE
    """, tenant,input.programId) { it.getString(1) }
    if (input.cost < old) {
        // Keep unspent rights if a later price increase follows a temporary decrease.
        c.exec("""
            WITH cheaper AS (
                DELETE FROM reward_goal_credits WHERE tenant_id=? AND reward_id=? AND unit_cost>?
                RETURNING tenant_id,reward_id,member_id,remaining
            )
            INSERT INTO reward_goal_credits(tenant_id,reward_id,member_id,unit_cost,remaining)
                SELECT tenant_id,reward_id,member_id,?,sum(remaining) FROM cheaper WHERE remaining>0
                GROUP BY tenant_id,reward_id,member_id
            ON CONFLICT (tenant_id,reward_id,member_id,unit_cost)
                DO UPDATE SET remaining=reward_goal_credits.remaining+excluded.remaining
        """,tenant,reward,input.cost,input.cost)
        return
    }
    need(decision != null,"GOAL_REVIEW_REQUIRED","Revisa el efecto de subir la meta antes de guardarla.",409)
    val current = impact(c,tenant,reward,input.programId,version,old,input.cost)
    need(current.fingerprint == decision!!.impact,"GOAL_IMPACT_CHANGED",
        "Cambió el número de canjes o de clientes afectados. Revisa otra vez antes de guardar.",409)
    if (!decision.protect) return
    c.prepareStatement("""
        INSERT INTO reward_goal_credits(tenant_id,reward_id,member_id,unit_cost,remaining) VALUES(?,?,?,?,?)
        ON CONFLICT (tenant_id,reward_id,member_id,unit_cost)
            DO UPDATE SET remaining=reward_goal_credits.remaining+excluded.remaining
    """).use { insert ->
        current.earned.chunked(500).forEach { batch ->
            batch.forEach {
                insert.setString(1,tenant)
                insert.setString(2,reward)
                insert.setString(3,it.member)
                insert.setLong(4,old)
                insert.setLong(5,it.units)
                insert.addBatch()
            }
            insert.executeBatch()
        }
    }
    c.exec("""
        INSERT INTO reward_goal_holds(tenant_id,redemption_id)
        SELECT tenant_id,id FROM redemptions WHERE tenant_id=? AND reward_id=? AND status='RESERVED' AND cost=?
        ON CONFLICT DO NOTHING
    """,tenant,reward,old)
}
