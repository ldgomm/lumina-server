package com.premierdarkcoffee.loyalty.billing

import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import java.sql.Connection
import java.sql.Date
import java.sql.Timestamp
import java.time.Instant
import java.time.LocalDate
import java.time.temporal.ChronoUnit
import java.util.Locale

private data class TransferCharge(val description: String, val dueOn: String, val currency: String, val remaining: Long, val pending: Long)

private data class ReportForReview(val state: String, val paymentId: String?, val reason: String?, val payment: RecordPayment)

// Older notices have no explicit correction link. A later report is only a reference for the owner.
private const val laterReportId = """CASE WHEN r.state='DECLINED' THEN (SELECT newer.id FROM billing_transfer_reports newer
    WHERE newer.tenant_id=r.tenant_id AND newer.invoice_id=r.invoice_id AND newer.id<>r.id
      AND newer.previous_report_id IS NULL AND newer.reported_at>=r.reviewed_at
    ORDER BY newer.reported_at DESC,newer.id DESC LIMIT 1) END"""

// A grouped correction must wait for every overlapping notice. A single invoice can still accept another partial transfer.
private const val correctionInReview = """EXISTS(SELECT 1 FROM billing_invoice_transfer_coverage p
    JOIN billing_invoices j ON (j.tenant_id,j.id)=(p.tenant_id,p.invoice_id)
    WHERE p.tenant_id=r.tenant_id AND ((r.wallet_cut AND j.wallet_due AND j.due_on=i.due_on)
        OR (NOT r.wallet_cut AND j.id=i.id AND p.covered>=i.amount_minor-i.paid_minor)))"""

private fun transferCharge(c: Connection, tenant: String, invoice: String, cut: Boolean): TransferCharge {
    val scope = if (cut) "i.wallet_due AND j.wallet_due AND j.due_on=i.due_on" else "j.id=i.id"
    return c.one("""SELECT i.description,i.due_on,i.currency,coalesce(sum(j.amount_minor-j.paid_minor),0) AS remaining,
            coalesce(sum(p.covered),0) AS pending
        FROM billing_invoices i LEFT JOIN billing_invoices j ON j.tenant_id=i.tenant_id AND ($scope)
            AND i.voided_at IS NULL AND i.amount_minor>i.paid_minor AND j.voided_at IS NULL AND j.amount_minor>j.paid_minor
        LEFT JOIN billing_invoice_transfer_coverage p ON (p.tenant_id,p.invoice_id)=(j.tenant_id,j.id)
        WHERE i.tenant_id=? AND i.id=? GROUP BY i.tenant_id,i.id""",tenant,uuid(invoice)) {
        TransferCharge(it.getString("description"),it.getDate("due_on").toString(),it.getString("currency"),
            it.getLong("remaining"),it.getLong("pending"))
    } ?: throw Problem(404,"NOT_FOUND","Cargo no encontrado.")
}

fun CommercialService.transferQuote(tenant: String, invoice: String, cut: Boolean, previous: String?=null): JsonObject = db.tx { c ->
    val charge=transferCharge(c,tenant,invoice,cut)
    val draft=previous?.let { id ->
        c.one("""SELECT r.reference,r.amount_minor,r.paid_on,r.reason,child.id AS corrected_id
            FROM billing_transfer_reports r LEFT JOIN billing_transfer_reports child
              ON (child.tenant_id,child.previous_report_id)=(r.tenant_id,r.id)
            WHERE r.tenant_id=? AND r.id=? AND r.invoice_id=? AND r.wallet_cut=? AND r.state='DECLINED'""",tenant,uuid(id),invoice,cut) {
            obj("reference" to it.getString("reference"),"amountMinor" to it.getLong("amount_minor"),"paidOn" to it.getDate("paid_on"),
                "reason" to it.getString("reason"),"replacementId" to it.getString("corrected_id"))
        } ?: throw Problem(404,"NOT_FOUND","Aviso de corrección no encontrado.")
    }
    obj("tenant" to tenant,"invoiceId" to invoice,"walletCut" to cut,"description" to charge.description,
        "dueOn" to charge.dueOn,"remainingMinor" to charge.remaining,"pendingMinor" to charge.pending,"currency" to charge.currency,"today" to today(c,tenant),"draft" to draft)
}

internal fun reportedCutAllocations(c: Connection, tenant: String, input: RecordPayment, date: LocalDate): List<Pair<String,Long>> {
    if(input.method!="TRANSFER") return emptyList()
    return c.rows("""
        SELECT s.invoice_id,s.amount_minor,i.voided_at IS NULL AND i.amount_minor-i.paid_minor>=s.amount_minor AS payable
        FROM billing_transfer_reports r JOIN billing_transfer_cut_items s ON (s.tenant_id,s.report_id)=(r.tenant_id,r.id)
        JOIN billing_invoices i ON (i.tenant_id,i.id)=(s.tenant_id,s.invoice_id)
        WHERE r.tenant_id=? AND r.reference=? AND r.amount_minor=? AND r.paid_on=? AND r.state='PENDING'
          AND s.exact_cut AND EXISTS(SELECT 1 FROM billing_transfer_cut_items anchor
              WHERE (anchor.tenant_id,anchor.report_id)=(r.tenant_id,r.id) AND anchor.invoice_id=?)
        ORDER BY s.invoice_id FOR UPDATE OF i""",tenant,input.reference,input.amountMinor,Date.valueOf(date),input.invoiceId) {
        need(it.getBoolean("payable"),"CUT_CHANGED","Un cargo incluido en la transferencia cambió. Revisa los abonos antes de confirmar.",409)
        it.getString("invoice_id") to it.getLong("amount_minor")
    }
}

internal fun verifyTransferReference(c: Connection, tenant: String, input: RecordPayment, date: LocalDate, allocations: List<Pair<String,Long>>) {
    val valid=c.one("""SELECT r.invoice_id,r.wallet_cut,r.amount_minor=? AND r.paid_on=? AS same_transfer,
        (SELECT count(*) FROM billing_transfer_cut_items s WHERE (s.tenant_id,s.report_id)=(r.tenant_id,r.id) AND s.exact_cut) AS cut_size,
        EXISTS(SELECT 1 FROM billing_transfer_cut_items s WHERE (s.tenant_id,s.report_id)=(r.tenant_id,r.id) AND s.invoice_id=?) AS in_cut
        FROM billing_transfer_reports r WHERE r.tenant_id=? AND r.reference=? AND r.state='PENDING'""",
        input.amountMinor,Date.valueOf(date),input.invoiceId,tenant,input.reference) {
        val invoice=it.getString("invoice_id")
        val cutSize=it.getLong("cut_size")
        val sameScope=if (it.getBoolean("wallet_cut")) {
            allocations.any { item -> item.first==invoice } && (cutSize==0L || it.getBoolean("in_cut")) && (input.walletCut || cutSize<=1)
        } else allocations.singleOrNull()?.first==invoice
        input.method=="TRANSFER" && it.getBoolean("same_transfer") && sameScope
    }
    need(valid!=false,"TRANSFER_REFERENCE_MISMATCH","La referencia pertenece a una transferencia en revisión. Abre el aviso para confirmar sus datos o pedir una corrección.",409)
}

internal fun transferActivity(c: Connection, tenant: String): JsonObject? = c.one("""
    SELECT r.id,r.amount_minor,r.reference,r.payment_id,r.reason,i.currency,
        CASE WHEN v.payment_id IS NOT NULL THEN 'REVERSED' ELSE r.state END AS status,
        (SELECT count(*) FROM billing_transfer_reports p WHERE p.tenant_id=r.tenant_id AND p.state='PENDING') AS pending
    FROM billing_transfer_reports r JOIN billing_invoices i ON (i.tenant_id,i.id)=(r.tenant_id,r.invoice_id)
    LEFT JOIN billing_reversals v ON (v.tenant_id,v.payment_id)=(r.tenant_id,r.payment_id)
    WHERE r.tenant_id=? ORDER BY (r.state='PENDING') DESC,coalesce(v.created_at,r.reviewed_at,r.reported_at) DESC,r.id DESC LIMIT 1""",tenant) {
    obj("id" to it.getString("id"),"state" to it.getString("status"),"pending" to it.getLong("pending"),
        "amountMinor" to it.getLong("amount_minor"),"currency" to it.getString("currency"),"reference" to it.getString("reference"),
        "paymentId" to it.getString("payment_id"),"reason" to it.getString("reason"))
}

internal fun transferUpdates(c: Connection, tenant: String, now: Instant): List<JsonObject> =
    c.rows("""SELECT r.id,r.invoice_id,r.wallet_cut,r.amount_minor,r.reference,r.payment_id,i.currency,
        coalesce(v.reason,r.reason) AS reason,coalesce(v.created_at,r.reviewed_at,r.reported_at) AS changed_at,
        CASE WHEN v.payment_id IS NOT NULL THEN 'REVERSED' ELSE r.state END AS status,
        ($laterReportId) IS NOT NULL AS later_unlinked
        FROM billing_transfer_reports r JOIN billing_invoices i ON (i.tenant_id,i.id)=(r.tenant_id,r.invoice_id)
        LEFT JOIN billing_reversals v ON (v.tenant_id,v.payment_id)=(r.tenant_id,r.payment_id)
        WHERE r.tenant_id=? AND NOT EXISTS (SELECT 1 FROM billing_transfer_reports child
            WHERE (child.tenant_id,child.previous_report_id)=(r.tenant_id,r.id))
          AND (r.state='PENDING' OR (r.state='DECLINED' AND i.voided_at IS NULL AND i.amount_minor>i.paid_minor AND NOT ($correctionInReview))
            OR (r.state='CONFIRMED' AND coalesce(v.created_at,r.reviewed_at)>=?))
        ORDER BY (r.state='DECLINED') DESC,changed_at DESC,r.id DESC LIMIT 20""",tenant,Timestamp.from(now.minus(30,ChronoUnit.DAYS))) {
        obj("id" to it.getString("id"),"invoiceId" to it.getString("invoice_id"),"walletCut" to it.getBoolean("wallet_cut"),
            "amountMinor" to it.getLong("amount_minor"),"reference" to it.getString("reference"),"currency" to it.getString("currency"),
            "paymentId" to it.getString("payment_id"),"reason" to it.getString("reason"),"state" to it.getString("status"),
            "changedAt" to it.instant("changed_at"),"laterUnlinked" to it.getBoolean("later_unlinked"))
    }

fun CommercialService.transfers(tenant: String, offset: Int, focus: String?=null): JsonObject = db.tx { c ->
    val wanted=focus?.let(::uuid)
    need(offset in 0..1_000_000,"INVALID_PAGE","Página inválida.")
    val rows=c.rows("""SELECT r.*,i.description,i.due_on,i.currency,child.id AS corrected_id,$laterReportId AS later_report_id,
        coalesce(v.reason,r.reason) AS state_reason,
        (i.voided_at IS NULL AND i.amount_minor>i.paid_minor) AS charge_open,
        CASE WHEN r.state='DECLINED' THEN $correctionInReview ELSE FALSE END AS waits_for_review,
        CASE WHEN v.payment_id IS NOT NULL THEN 'REVERSED' ELSE r.state END AS status
        FROM billing_transfer_reports r JOIN billing_invoices i ON (i.tenant_id,i.id)=(r.tenant_id,r.invoice_id)
        LEFT JOIN billing_transfer_reports child ON (child.tenant_id,child.previous_report_id)=(r.tenant_id,r.id)
        LEFT JOIN billing_reversals v ON (v.tenant_id,v.payment_id)=(r.tenant_id,r.payment_id)
        WHERE r.tenant_id=? AND (?::text IS NULL OR r.id=?) ORDER BY (r.state='PENDING') DESC,
        coalesce(v.created_at,r.reviewed_at,r.reported_at) DESC,r.id DESC LIMIT 21 OFFSET ?""",uuid(tenant),wanted,wanted,if(wanted==null)offset else 0) {
        obj("id" to it.getString("id"),"invoiceId" to it.getString("invoice_id"),"description" to it.getString("description"),
            "dueOn" to it.getDate("due_on"),"walletCut" to it.getBoolean("wallet_cut"),"currency" to it.getString("currency"),
            "amountMinor" to it.getLong("amount_minor"),"reference" to it.getString("reference"),"paidOn" to it.getDate("paid_on"),
            "state" to it.getString("status"),"reason" to it.getString("state_reason"),"paymentId" to it.getString("payment_id"),
            "previousId" to it.getString("previous_report_id"),"replacementId" to it.getString("corrected_id"),"laterReportId" to it.getString("later_report_id"),
            "chargeOpen" to it.getBoolean("charge_open"),"waitsForReview" to it.getBoolean("waits_for_review"))
    }
    obj("tenant" to tenant,"rows" to rows.take(20),"hasMore" to (rows.size>20))
}

fun CommercialService.reportTransfer(tenant: String, input: RecordPayment, key: String, previous: String?=null): JsonObject = db.tx { c ->
    lock(c,tenant)
    val invoice=uuid(input.invoiceId)
    val reportId=uuid(key)
    val parent=previous?.let(::uuid)
    val reference=input.reference.trim().uppercase(Locale.ROOT)
    text(reference,100)
    val date=billingDate(input.paidOn)
    val local=today(c,tenant)
    need(input.method=="TRANSFER" && input.amountMinor in 1..1_000_000_000,"INVALID_PAYMENT","Revisa el importe transferido.")
    need(date<=local && date>=local.minusYears(10),"INVALID_DATE","Revisa la fecha de la transferencia.")
    val payload=json.encodeToString(input.copy(invoiceId=invoice,reference=reference))+(parent?.let { "\ncorrection:$it" } ?: "")
    once(c,tenant,"transfer-report",reportId,payload) {
        if(parent!=null) {
            val original=c.one("""SELECT child.id,child.reference=? AND child.amount_minor=? AND child.paid_on=? AS matches
                FROM billing_transfer_reports r LEFT JOIN billing_transfer_reports child
                  ON (child.tenant_id,child.previous_report_id)=(r.tenant_id,r.id)
                WHERE r.tenant_id=? AND r.id=? AND r.invoice_id=? AND r.wallet_cut=? AND r.state='DECLINED'""",
                reference,input.amountMinor,Date.valueOf(date),tenant,parent,invoice,input.walletCut) { it.getString("id") to it.getBoolean("matches") }
                ?: throw Problem(404,"NOT_FOUND","Aviso de corrección no encontrado.")
            if(original.first!=null) {
                need(original.second,"TRANSFER_ALREADY_CORRECTED","Ya enviaste una corrección para este aviso.",409)
                return@once obj("tenant" to tenant,"id" to original.first)
            }
        }
        val prior=c.one("""SELECT id,invoice_id=? AND wallet_cut=? AND amount_minor=? AND paid_on=? AS matches
            FROM billing_transfer_reports WHERE tenant_id=? AND reference=? AND state<>'DECLINED'""",
            invoice,input.walletCut,input.amountMinor,Date.valueOf(date),tenant,reference) { it.getString("id") to it.getBoolean("matches") }
        if(prior!=null){
            need(prior.second && parent==null,"TRANSFER_REFERENCE_USED","Esta referencia ya figura en tus transferencias. Revisa el aviso existente.",409)
            return@once obj("tenant" to tenant,"id" to prior.first)
        }
        need(c.one("SELECT id FROM billing_payments WHERE tenant_id=? AND reference=?",tenant,reference){it.getString(1)}==null,
            "DUPLICATE_PAYMENT","La referencia ya tiene un comprobante. Revisa los pagos registrados.",409)
        val charge=transferCharge(c,tenant,invoice,input.walletCut)
        if (charge.pending > 0) {
            need(!input.walletCut && input.amountMinor<=charge.remaining-charge.pending,"TRANSFER_IN_REVIEW",
                if (input.walletCut) "Hay una transferencia en revisión para este vencimiento. Consulta los cargos para informar otro abono."
                else "Ya informaste parte o todo este cargo. Revisa el importe disponible antes de enviar otro aviso.",409)
        }
        need(input.amountMinor<=charge.remaining && (!input.walletCut || input.amountMinor==charge.remaining),
            "BALANCE_CHANGED","El saldo del cargo cambió. Revisa el importe antes de enviar el aviso.",409)
        c.exec("""INSERT INTO billing_transfer_reports(tenant_id,id,invoice_id,wallet_cut,amount_minor,reference,paid_on,reported_at,previous_report_id)
            VALUES(?,?,?,?,?,?,?,?,?)""",tenant,reportId,invoice,input.walletCut,input.amountMinor,reference,Date.valueOf(date),Timestamp.from(clock.instant()),parent)
        obj("tenant" to tenant,"id" to reportId)
    }
}

fun CommercialService.reviewTransfer(tenant: String, report: String, reason: String?): JsonObject = db.tx { c ->
    lock(c,tenant)
    val reportId=uuid(report)
    val row=c.one("SELECT * FROM billing_transfer_reports WHERE tenant_id=? AND id=? FOR UPDATE",tenant,reportId) {
        ReportForReview(it.getString("state"),it.getString("payment_id"),it.getString("reason"),RecordPayment(it.getString("invoice_id"),it.getLong("amount_minor"),
            it.getString("reference"),"TRANSFER",it.getDate("paid_on").toString(),it.getBoolean("wallet_cut")))
    } ?: throw Problem(404,"NOT_FOUND","Aviso de transferencia no encontrado.")
    val (state,payment,priorReason,input)=row
    if(reason!=null){
        val note=reason.trim()
        need(note.length in 5..350,"INVALID_REASON","Explica qué debe revisar el negocio.")
        need(state!="CONFIRMED","TRANSFER_REVIEWED","Este aviso ya tiene un pago registrado.",409)
        need(state!="DECLINED" || priorReason==note,"TRANSFER_REVIEWED","El aviso ya tiene otro motivo de corrección.",409)
        if(state=="PENDING")c.exec("UPDATE billing_transfer_reports SET state='DECLINED',reason=?,reviewed_at=? WHERE tenant_id=? AND id=?",
            note,Timestamp.from(clock.instant()),tenant,reportId)
        return@tx obj("tenant" to tenant,"id" to reportId,"state" to "DECLINED")
    }
    need(state!="DECLINED","TRANSFER_REVIEWED","La agencia ya solicitó una corrección para este aviso.",409)
    val receipt=payment ?: recordPayment(c,tenant,input,"transfer:"+reportId).getValue("id").jsonPrimitive.content
    obj("tenant" to tenant,"id" to reportId,"state" to "CONFIRMED","paymentId" to receipt)
}
