package com.premierdarkcoffee.loyalty.billing

import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import java.sql.Connection
import java.sql.Date
import java.sql.Timestamp
import java.util.Locale

private data class TransferCharge(val description: String, val dueOn: String, val currency: String, val remaining: Long)

private data class ReportForReview(val state: String, val paymentId: String?, val reason: String?, val payment: RecordPayment)

private fun transferCharge(c: Connection, tenant: String, invoice: String, cut: Boolean): TransferCharge =
    c.one("""SELECT i.description,i.due_on,i.currency,CASE WHEN i.voided_at IS NOT NULL OR i.amount_minor<=i.paid_minor THEN 0
        WHEN ? THEN CASE WHEN i.wallet_due THEN (SELECT sum(j.amount_minor-j.paid_minor) FROM billing_invoices j
            WHERE j.tenant_id=i.tenant_id AND j.due_on=i.due_on AND j.wallet_due AND j.voided_at IS NULL) ELSE 0 END
        ELSE i.amount_minor-i.paid_minor END AS remaining
        FROM billing_invoices i WHERE i.tenant_id=? AND i.id=?""",cut,tenant,uuid(invoice)) {
        TransferCharge(it.getString("description"),it.getDate("due_on").toString(),it.getString("currency"),it.getLong("remaining"))
    } ?: throw Problem(404,"NOT_FOUND","Cargo no encontrado.")

fun CommercialService.transferQuote(tenant: String, invoice: String, cut: Boolean, previous: String?=null): JsonObject = db.tx { c ->
    val charge=transferCharge(c,tenant,invoice,cut)
    val draft=previous?.let { id ->
        c.one("""SELECT reference,amount_minor,paid_on FROM billing_transfer_reports WHERE tenant_id=? AND id=?
            AND invoice_id=? AND wallet_cut=? AND state='DECLINED'""",tenant,uuid(id),invoice,cut) {
            obj("reference" to it.getString("reference"),"amountMinor" to it.getLong("amount_minor"),"paidOn" to it.getDate("paid_on"))
        } ?: throw Problem(404,"NOT_FOUND","Aviso de corrección no encontrado.")
    }
    obj("tenant" to tenant,"invoiceId" to invoice,"walletCut" to cut,"description" to charge.description,
        "dueOn" to charge.dueOn,"remainingMinor" to charge.remaining,"currency" to charge.currency,"today" to today(c,tenant),"draft" to draft)
}

internal fun transferActivity(c: Connection, tenant: String): JsonObject? = c.one("""
    SELECT r.id,r.amount_minor,r.reference,r.payment_id,r.reason,i.currency,
        CASE WHEN v.payment_id IS NOT NULL THEN 'REVERSED' ELSE r.state END AS status,
        (SELECT count(*) FROM billing_transfer_reports p WHERE p.tenant_id=r.tenant_id AND p.state='PENDING') AS pending
    FROM billing_transfer_reports r JOIN billing_invoices i ON (i.tenant_id,i.id)=(r.tenant_id,r.invoice_id)
    LEFT JOIN billing_reversals v ON (v.tenant_id,v.payment_id)=(r.tenant_id,r.payment_id)
    WHERE r.tenant_id=? ORDER BY (r.state='PENDING') DESC,coalesce(r.reviewed_at,r.reported_at) DESC,r.id DESC LIMIT 1""",tenant) {
    obj("id" to it.getString("id"),"state" to it.getString("status"),"pending" to it.getLong("pending"),
        "amountMinor" to it.getLong("amount_minor"),"currency" to it.getString("currency"),"reference" to it.getString("reference"),
        "paymentId" to it.getString("payment_id"),"reason" to it.getString("reason"))
}

fun CommercialService.transfers(tenant: String, offset: Int, focus: String?=null): JsonObject = db.tx { c ->
    val wanted=focus?.let(::uuid)
    need(offset in 0..1_000_000,"INVALID_PAGE","Página inválida.")
    val rows=c.rows("""SELECT r.*,i.description,i.due_on,i.currency,
        CASE WHEN v.payment_id IS NOT NULL THEN 'REVERSED' ELSE r.state END AS status
        FROM billing_transfer_reports r JOIN billing_invoices i ON (i.tenant_id,i.id)=(r.tenant_id,r.invoice_id)
        LEFT JOIN billing_reversals v ON (v.tenant_id,v.payment_id)=(r.tenant_id,r.payment_id)
        WHERE r.tenant_id=? AND (?::text IS NULL OR r.id=?) ORDER BY (r.state='PENDING') DESC,
        coalesce(r.reviewed_at,r.reported_at) DESC,r.id DESC LIMIT 21 OFFSET ?""",uuid(tenant),wanted,wanted,if(wanted==null)offset else 0) {
        obj("id" to it.getString("id"),"invoiceId" to it.getString("invoice_id"),"description" to it.getString("description"),
            "dueOn" to it.getDate("due_on"),"walletCut" to it.getBoolean("wallet_cut"),"currency" to it.getString("currency"),
            "amountMinor" to it.getLong("amount_minor"),"reference" to it.getString("reference"),"paidOn" to it.getDate("paid_on"),
            "state" to it.getString("status"),"reason" to it.getString("reason"),"paymentId" to it.getString("payment_id"))
    }
    obj("tenant" to tenant,"rows" to rows.take(20),"hasMore" to (rows.size>20))
}

fun CommercialService.reportTransfer(tenant: String, input: RecordPayment, key: String): JsonObject = db.tx { c ->
    lock(c,tenant)
    val invoice=uuid(input.invoiceId)
    val reportId=uuid(key)
    val reference=input.reference.trim().uppercase(Locale.ROOT)
    text(reference,100)
    val date=billingDate(input.paidOn)
    val local=today(c,tenant)
    need(input.method=="TRANSFER" && input.amountMinor in 1..1_000_000_000,"INVALID_PAYMENT","Revisa el importe transferido.")
    need(date<=local && date>=local.minusYears(10),"INVALID_DATE","Revisa la fecha de la transferencia.")
    once(c,tenant,"transfer-report",reportId,json.encodeToString(input.copy(invoiceId=invoice,reference=reference))) {
        val prior=c.one("""SELECT id,invoice_id=? AND wallet_cut=? AND amount_minor=? AND paid_on=? AS matches
            FROM billing_transfer_reports WHERE tenant_id=? AND reference=? AND state<>'DECLINED'""",
            invoice,input.walletCut,input.amountMinor,Date.valueOf(date),tenant,reference) { it.getString("id") to it.getBoolean("matches") }
        if(prior!=null){
            need(prior.second,"TRANSFER_REFERENCE_USED","Ya informaste esta referencia con otros datos. Revisa tus transferencias.",409)
            return@once obj("tenant" to tenant,"id" to prior.first)
        }
        need(c.one("SELECT id FROM billing_payments WHERE tenant_id=? AND reference=?",tenant,reference){it.getString(1)}==null,
            "DUPLICATE_PAYMENT","La referencia ya tiene un comprobante. Revisa los pagos registrados.",409)
        val charge=transferCharge(c,tenant,invoice,input.walletCut)
        need(input.amountMinor<=charge.remaining && (!input.walletCut || input.amountMinor==charge.remaining),
            "BALANCE_CHANGED","El saldo del cargo cambió. Revisa el importe antes de enviar el aviso.",409)
        c.exec("""INSERT INTO billing_transfer_reports(tenant_id,id,invoice_id,wallet_cut,amount_minor,reference,paid_on,reported_at)
            VALUES(?,?,?,?,?,?,?,?)""",tenant,reportId,invoice,input.walletCut,input.amountMinor,reference,Date.valueOf(date),Timestamp.from(clock.instant()))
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
