package com.premierdarkcoffee.loyalty.analytics

import com.premierdarkcoffee.loyalty.access.Staff
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.json.*
import java.math.BigInteger
import java.sql.Connection
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.ZoneId

private fun promotionQuery(name: String) = requireNotNull(LoyaltyService::class.java.getResource(
    "/com/premierdarkcoffee/loyalty/infrastructure/persistence/reports/promotion-$name.sql")).readText()

private val activitySql by lazy { promotionQuery("activity") }
private val performanceSql by lazy { activitySql + promotionQuery("performance") }
private val absencesSql by lazy { activitySql + promotionQuery("absences") }

private fun ResultSet.amount(field: String): BigInteger = getBigDecimal(field)?.toBigIntegerExact() ?: BigInteger.ZERO

/** All monetary aggregates travel as exact integer strings. Discounts have already reduced net sales.
 * Estimate the pre-discount contribution first, then subtract each incentive exactly once. */
private fun ResultSet.performance(marginBps: Int?): JsonObject {
    val level = getString("level")
    val paid = amount("paid")
    val discount = amount("discount")
    val cost = amount("cost")
    val retail = amount("retail")
    val missingCosts = getLong("missing_costs")
    val missingPrices = getLong("missing_prices")
    val incentive = if (missingCosts == 0L) cost + discount else null
    val value = if (missingPrices == 0L) retail + discount else null
    val contribution = if (marginBps != null && incentive != null) {
        val base = (paid + discount) * marginBps.toBigInteger()
        (base + 5000.toBigInteger()) / 10000.toBigInteger() - incentive
    } else null
    return obj("level" to level,"id" to getString("id"),"kind" to getString("kind"),"name" to getString("name"),
        "state" to getString("state"),"tickets" to getLong("tickets"),"shared" to getLong("shared"),
        "paidMinor" to paid.toString(),"previousPaidMinor" to amount("prior_paid").toString(),
        "discountMinor" to discount.toString(),"buyers" to getLong("buyers"),"repeatBuyers" to getLong("returning"),
        "previousBuyers" to getLong("prior_buyers"),"absent" to getLong("absent"),
        "claims" to getLong("claims"),"standalone" to getLong("separate"),
        "earned" to if (level=="TOTAL") null else amount("earned").toString(),
        "spent" to if (level=="TOTAL") null else amount("spent").toString(),
        "knownCostMinor" to cost.toString(),"knownRetailMinor" to retail.toString(),
        "missingCosts" to missingCosts,"missingPrices" to missingPrices,
        "incentiveMinor" to incentive?.toString(),"benefitMinor" to value?.toString(),
        "contributionMinor" to contribution?.toString())
}

private fun Connection.rewardEstimates(tenant: String, from: Timestamp, until: Timestamp, branch: String?) =
    rows("""
        WITH delivered AS (
            SELECT d.reward_id,count(*) AS quantity FROM redemptions d
            WHERE d.tenant_id=? AND d.status='CONSUMED' AND d.consumed_at BETWEEN ? AND ?
                AND (?::text IS NULL OR d.confirmed_branch_id=?)
                AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.tenant_id=d.tenant_id AND p.redemption_id=d.id)
            GROUP BY d.reward_id
        )
        SELECT r.id,r.name,r.program_id,c.quantity,e.unit_cost_minor,e.retail_minor
        FROM rewards r JOIN programs p ON p.tenant_id=r.tenant_id AND p.id=r.program_id
        LEFT JOIN delivered c ON c.reward_id=r.id
        LEFT JOIN promotion_reward_estimates e ON e.tenant_id=r.tenant_id AND e.reward_id=r.id
        WHERE r.tenant_id=? AND r.benefit IS NULL
            AND (c.quantity>0 OR (p.deleted_at IS NULL AND r.active))
        ORDER BY c.quantity DESC NULLS LAST,r.name,r.id
    """,tenant,from,until,branch,branch,tenant) {
        obj("rewardId" to it.getString("id"),"programId" to it.getString("program_id"),
            "name" to it.getString("name"),"quantity" to it.getLong("quantity"),
            "unitCostMinor" to it.getObject("unit_cost_minor"),"retailMinor" to it.getObject("retail_minor"))
    }

private fun LoyaltyService.withPromotionWindow(
    staff: Staff, query: OperationsQuery,
    read: (Connection, String?, String, ZoneId, ReportWindow) -> JsonObject
): JsonObject {
    staff.owner()
    need(staff.id != "platform","FORBIDDEN","Solo el dueño puede consultar este informe.",403)
    need(query.actorId == null && query.asOf == null,"INVALID_FILTER","Usa el período y la sucursal para filtrar el informe.")
    val tenant = staff.tenant
    val branchId = query.branchId?.let(::uuid)
    return db.tx { c ->
        c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        need(c.one("""SELECT version FROM staff_tokens WHERE tenant_id=? AND id=? AND role='OWNER'
            AND revoked_at IS NULL AND archived_at IS NULL""",tenant,staff.id) {
            staff.version == null || staff.version == it.getInt(1)
        } == true,"STAFF_ACCESS_CHANGED","Tu acceso cambió. Inicia sesión de nuevo.",401)
        if (branchId != null) branch(c,tenant,branchId)
        val (currency,zone) = c.one("SELECT currency,timezone FROM tenants WHERE id=?",tenant) {
            it.getString(1) to ZoneId.of(it.getString(2))
        } ?: throw Problem(404,"NOT_FOUND","Negocio no encontrado.")
        val window = reportWindow(clock.instant(),zone,query.days,query.fromDate,query.throughDate,null)
        read(c,branchId,currency,zone,window)
    }
}

/** Personal details are requested separately and never included in exports or the main summary. */
fun LoyaltyService.promotionAbsences(staff: Staff, query: OperationsQuery, group: String, offset: Int): JsonObject =
    withPromotionWindow(staff,query) { c,branchId,_,zone,window ->
        need(offset in 0..1_000_000,"INVALID_PAGE","Página inválida.")
        val bucket = when (group) {
            "ALL","STAMPS","POINTS","CASHBACK" -> group
            else -> uuid(group).also { program ->
                need(c.one("SELECT id FROM programs WHERE tenant_id=? AND id=?",staff.tenant,program) {
                    it.getString(1)
                } != null,"NOT_FOUND","Promoción no encontrada.",404)
            }
        }
        c.one(absencesSql,staff.tenant,Timestamp.from(window.previousFrom),Timestamp.from(window.from),
            Timestamp.from(window.until),zone.id,branchId,bucket,offset) {
            val total = it.getLong("total")
            val people = json.parseToJsonElement(it.getString("people")).jsonArray
            obj("items" to people,"total" to total,"offset" to offset,"hasMore" to (offset+people.size < total),
                "fromDate" to window.fromDate,"throughDate" to window.throughDate)
        }!!
    }

fun LoyaltyService.promotionPerformance(staff: Staff, query: OperationsQuery = OperationsQuery()): JsonObject =
    withPromotionWindow(staff,query) { c,branchId,currency,zone,window ->
        val tenant = staff.tenant
        val from = Timestamp.from(window.from)
        val until = Timestamp.from(window.until)
        val settings = c.one("SELECT revision,margin_bps,edited_at FROM promotion_cost_settings WHERE tenant_id=?",tenant) {
            Triple(it.getInt(1),it.getObject("margin_bps") as? Int,it.getTimestamp("edited_at")?.toInstant())
        }
        val rows = c.rows(performanceSql,tenant,Timestamp.from(window.previousFrom),from,until,zone.id,branchId) {
            it.performance(settings?.second)
        }
        fun level(key: String) = rows.filter { it.getValue("level").jsonPrimitive.content == key }
        val sales = c.one("""SELECT count(*) AS n,coalesce(sum(amount_minor),0) AS paid FROM purchases
            WHERE tenant_id=? AND created_at BETWEEN ? AND ? AND (?::text IS NULL OR branch_id=?)""",
            tenant,from,until,branchId,branchId) {
            obj("tickets" to it.getLong("n"),"paidMinor" to it.getString("paid"))
        }!!
        obj("currency" to currency,"timezone" to zone.id,"branchId" to branchId,"asOf" to window.until,
            "days" to window.days,"fromDate" to window.fromDate,"throughDate" to window.throughDate,
            "previousFromDate" to window.fromDate.minusDays(window.days.toLong()),
            "previousThroughDate" to window.fromDate.minusDays(1),
            "branches" to c.rows("SELECT id,name FROM branches WHERE tenant_id=? ORDER BY name,id",tenant) {
                obj("id" to it.getString(1),"name" to it.getString(2))
            },
            "sales" to sales,"summary" to level("TOTAL").single(),"byKind" to level("TYPE"),"programs" to level("PROGRAM"),
            "settings" to obj("revision" to (settings?.first ?: 0),"marginBps" to settings?.second,
                "editedAt" to settings?.third,"rewards" to c.rewardEstimates(tenant,from,until,branchId)))
    }
