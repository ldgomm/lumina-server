package com.premierdarkcoffee.loyalty.billing

import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.shared.need
import com.premierdarkcoffee.loyalty.shared.obj
import com.premierdarkcoffee.loyalty.shared.uuid
import kotlinx.serialization.json.JsonObject
import java.sql.Date
import java.sql.Timestamp
import java.time.LocalDate

/** Platform only. No invoice generation, membership updates or access changes when reading a report. */
fun CommercialService.agencyFinance(tenants: List<String>, year: Int): JsonObject {
    need(year in 2000..2100 && tenants.size in 1..50 && tenants.distinct().size == tenants.size,
        "INVALID_PAGE", "Revisa el año y los negocios del informe.")
    val ids = tenants.map(::uuid)
    val parameters = ids.joinToString(",") { "?" }
    val start = LocalDate.of(year, 1, 1)
    return db.tx { c ->
        c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        // Count each confirmed payment once, including payments spread across several Wallet invoices.
        // Do not return bank details, references or the description of a manual charge.
        val payments = c.rows("""
            SELECT p.tenant_id, extract(month FROM p.paid_on)::int AS month_number,
                   i.wallet_due, CASE WHEN i.wallet_due THEN NULL ELSE i.id END AS invoice,
                   sum(p.amount_minor) AS amount
            FROM billing_payments p
            JOIN billing_invoices i ON (i.tenant_id,i.id)=(p.tenant_id,p.invoice_id)
            WHERE p.tenant_id IN ($parameters) AND p.paid_on>=? AND p.paid_on<?
              AND i.voided_at IS NULL AND NOT EXISTS (
                  SELECT 1 FROM billing_reversals r WHERE (r.tenant_id,r.payment_id)=(p.tenant_id,p.id))
            GROUP BY 1,2,3,4 ORDER BY 1,2,3,4
        """, *ids.toTypedArray(), Date.valueOf(start), Date.valueOf(start.plusYears(1))) { r ->
            r.getString("tenant_id") to obj("month" to r.getInt("month_number"),
                "invoice" to r.getString("invoice"), "wallet" to r.getBoolean("wallet_due"), "amount" to r.getLong("amount"))
        }.groupBy({ it.first }, { it.second })
        val rows = c.rows("""
            WITH clients AS (
                SELECT id,currency,timezone(timezone, ?::timestamptz)::date AS today FROM tenants WHERE id IN ($parameters)
            )
            SELECT t.id,t.currency,coalesce(sum(i.amount_minor-i.paid_minor),0) AS balance,
                   coalesce(sum(i.amount_minor-i.paid_minor) FILTER (WHERE i.due_on<t.today),0) AS overdue,
                   coalesce(sum(p.covered),0) AS pending,
                   min(i.due_on) FILTER (WHERE i.amount_minor>i.paid_minor) AS first_due
              FROM clients t
              LEFT JOIN billing_invoices i ON i.tenant_id=t.id AND i.voided_at IS NULL
              LEFT JOIN billing_invoice_transfer_coverage p ON (p.tenant_id,p.invoice_id)=(i.tenant_id,i.id)
             GROUP BY t.id,t.currency ORDER BY t.id
        """, Timestamp.from(clock.instant()), *ids.toTypedArray()) { r ->
            val tenant = r.getString("id")
            obj("tenant" to tenant, "currency" to r.getString("currency"),
                "balance" to r.getLong("balance"), "overdue" to r.getLong("overdue"), "pending" to r.getLong("pending"),
                "due" to r.getDate("first_due")?.toString(), "payments" to payments[tenant].orEmpty())
        }
        obj("year" to year, "rows" to rows)
    }
}
