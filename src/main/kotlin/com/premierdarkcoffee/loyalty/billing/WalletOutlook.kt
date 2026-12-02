package com.premierdarkcoffee.loyalty.billing

import com.premierdarkcoffee.loyalty.access.Staff
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.sql.Date
import java.sql.ResultSet
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.temporal.ChronoUnit

/** The first partial month of an annual subscription is followed by full years. */
private fun periodInMonth(first:LocalDate, months:Int, month:LocalDate):LocalDate? {
    if(first>=month.plusMonths(1))return null
    if(first>=month)return first
    val anchor=if(first.dayOfMonth==1)first else nextCalendarCut(first)
    return month.takeIf { ChronoUnit.MONTHS.between(anchor,it)%months==0L }
}

private fun outlookLine(name:String,start:LocalDate,end:LocalDate,months:Int,unit:Long,branches:Long?,wallet:Long,other:Long,branchNames:List<String>,kind:String="PLAN") =
    obj("kind" to kind,"name" to name,"from" to start,"through" to end.minusDays(1),"months" to months,"unitMinor" to unit,
        "branchCount" to branches,"branchNames" to branchNames,"walletMinor" to wallet,"otherMinor" to other)

private data class OutlookBranch(val id: String, val name: String, val opened: LocalDateTime)

internal fun CommercialService.forecast(c:java.sql.Connection,tenant:String,day:LocalDate):JsonObject {
    val month=day.withDayOfMonth(1)
    val cut=month.plusMonths(1)
    val roster=c.rows("SELECT b.id,b.name,(b.created_at AT TIME ZONE t.timezone) AS opened FROM branches b JOIN tenants t ON t.id=b.tenant_id WHERE b.tenant_id=? ORDER BY b.created_at,b.id",tenant) {
        OutlookBranch(it.getString("id"), it.getString("name"), it.getObject("opened", LocalDateTime::class.java))
    }
    fun atStart(start: LocalDate) = roster.filter { it.opened <= start.atStartOfDay() }
    val revision=c.one("SELECT revision FROM wallet_catalog_calendars WHERE tenant_id=?",tenant){it.getLong(1)}?:0L
    val lines=mutableListOf<JsonObject>()
    val schedules=c.rows("""SELECT * FROM wallet_catalog_schedules WHERE tenant_id=? AND starts_on<?
        AND (ends_before IS NULL OR ends_before>?) ORDER BY starts_on,id""",tenant,Date.valueOf(cut),Date.valueOf(month),read=::readCatalogSchedule)
    for(row in schedules) {
        val activation=billingDate(row.startsOn)
        val start=periodInMonth(activation,row.months,month)?:continue
        val end=minOf(walletPeriodEnd(start,row.months),row.endsBefore?.let(::billingDate)?:LocalDate.MAX)
        if(start>=end || row.consentOn==null && (row.otherMinor==0L || end>billingDate(requireNotNull(row.billBefore))))continue
        val from=catalogCoveredFrom(c,tenant,row,start,end)
        val count=catalogBranchCount(c,tenant,row,start,activation)
        val locations=when {
            !row.perBranch -> emptyList()
            start==activation && roster.size.toLong()==count -> roster
            start!=activation || row.consentOn!=row.startsOn -> atStart(start)
            else -> emptyList() // The signed count alone cannot identify these locations.
        }
        val names=locations.takeIf { it.size.toLong()==count }.orEmpty().map { it.name }
        val line=outlookLine(row.name,start,end,row.months,row.feeMinor-row.otherMinor,count.takeIf{row.perBranch},
            catalogWalletFee(row,start,end,from,count),periodFee(row.otherMinor,start,end,row.months),names)
        lines+=if(from>start) JsonObject(line + obj("coveredThrough" to from.minusDays(1))) else line
    }
    val native=linkedMapOf<LocalDate,MembershipPlan>()
    val transfer=catalogTakesOver(c,tenant)
    val legacy=plan(c,tenant)
    legacy?.let { (plan,_,next) ->
        if(plan.recurring && plan.walletAgreement!=null)periodInMonth(next,plan.intervalMonths,month)?.let { start ->
            if(transfer==null || start<transfer)native[start]=plan
        }
    }
    c.rows("""SELECT o.starts_on,v.config::text FROM wallet_opening_periods o JOIN billing_plan_versions v
        ON v.tenant_id=o.tenant_id AND v.version=o.version WHERE o.tenant_id=? AND NOT o.billed AND o.starts_on>=? AND o.starts_on<?""",
        tenant,Date.valueOf(month),Date.valueOf(cut)){it.getDate(1).toLocalDate() to json.decodeFromString<MembershipPlan>(it.getString(2))}.forEach { (s,p)->native[s]=p }
    for((start,old) in native) {
        val agreement=old.walletAgreement?:continue
        if(!agreement.authorizesPayment())continue
        val branches=walletPeriodBranches(c,tenant,agreement,start)
        val locations=if(start.toString()==agreement.paidFrom && agreement.paidFrom==agreement.activationOn) {
            val signed=agreement.firstBranchIds.toSet()
            roster.filter { it.id in signed }
        } else atStart(start)
        val names=locations.takeIf { it.size==branches }.orEmpty().map { it.name }
        val end=walletPeriodEnd(start,old.intervalMonths)
        val amount=periodFee(Math.multiplyExact(old.feeMinor,branches.toLong()),start,end,old.intervalMonths)
        lines+=outlookLine(old.name,start,end,old.intervalMonths,old.feeMinor,branches.toLong(),amount,0,names)
    }
    lines+=c.rows("SELECT * FROM wallet_branch_additions WHERE tenant_id=? AND cut_on=? ORDER BY from_on,branch_id",tenant,Date.valueOf(cut)){
        outlookLine("Alta de "+it.getString("branch_name"),it.getDate("from_on").toLocalDate(),it.getDate("ends_before").toLocalDate(),it.getInt("months"),
            it.getLong("unit_minor"),1L,it.getLong("amount_minor"),0,listOf(it.getString("branch_name")),kind="BRANCH_OPENING")
    }
    val history=roster.groupingBy { branch ->
        val opened=branch.opened
        if(opened.toLocalTime()==java.time.LocalTime.MIDNIGHT)opened.toLocalDate() else opened.toLocalDate().plusDays(1)
    }.eachCount().map { (effective,count)->obj("on" to effective,"count" to count) }
    val legacyActive=legacy!=null && legacy.first.walletAgreement?.let{it.authorizesPayment() && billingDate(it.activationOn)<=day}==true &&
        (transfer==null || day<transfer) && (legacy.first.recurring || legacy.first.walletEndsOn?.let(::billingDate)?.let{day<it}==true)
    return obj("branchHistory" to history,"legacyActive" to legacyActive,"cut" to cut,"due" to cut.withDayOfMonth(15),"revision" to revision,"branches" to roster.size,"lines" to lines)
}

@Serializable data class WalletBusinessList(val tenants:List<String>)

/** Look up lifetime activity in bounded batches. No customer identities leave the engine. */
fun CommercialService.firstPurchaseStates(input:WalletBusinessList):JsonObject = db.tx { c ->
    c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    need(input.tenants.size in 1..100,"INVALID_PAGE","Revisa el grupo de negocios.")
    val ids=input.tenants.map(::uuid).distinct()
    val businesses=c.rows("""SELECT t.id,a.state,EXISTS(SELECT 1 FROM purchases p WHERE p.tenant_id=t.id) AS purchased
        FROM tenants t JOIN business_access a ON a.tenant_id=t.id
        WHERE t.id IN (${ids.joinToString(","){"?"}})""",*ids.toTypedArray()){
        Triple(it.getString("id"),it.getString("state"),it.getBoolean("purchased"))
    }
    obj("rows" to businesses.map { (id,state,purchased) ->
        val active=!purchased && state=="ACTIVE" && effective(c,id,obj("state" to state),today(c,id))["effectiveState"]?.jsonPrimitive?.content=="ACTIVE"
        obj("tenant" to id,"purchased" to purchased,"active" to active)
    })
}

internal fun CommercialService.captureCut(c:java.sql.Connection,tenant:String,day:LocalDate) {
    val outlook=forecast(c,tenant,day)
    c.exec("""INSERT INTO wallet_cut_previews VALUES(?,?,?::jsonb,?)
        ON CONFLICT(tenant_id,cut_on) DO UPDATE SET lines=excluded.lines,observed_on=excluded.observed_on
        WHERE wallet_cut_previews.lines<>excluded.lines""",tenant,Date.valueOf(outlook.getValue("cut").jsonPrimitive.content),
        outlook.getValue("lines").toString(),Date.valueOf(day))
}

private fun ResultSet.walletCutBill() = obj(
    "id" to getString("id"),"name" to getString("description"),
    "issued" to getLong("amount_minor"),"paid" to getLong("paid_minor"),
    "void" to (getTimestamp("voided_at")!=null),"dueOn" to getDate("due_on").toLocalDate()
)

fun CommercialService.walletOutlook(tenant:String, requested:String?=null):JsonObject = db.tx { c ->
    c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    val day=today(c,tenant)
    val upcoming=nextCalendarCut(day)
    val cut=requested?.let(::billingDate)?:upcoming
    need(cut.dayOfMonth==1 && cut>=LocalDate.of(2026,12,1) && cut<=upcoming,"INVALID_CUT","Selecciona un corte disponible.")
    val live=cut==upcoming
    val prior=if(!live)c.one("SELECT lines::text,observed_on FROM wallet_cut_previews WHERE tenant_id=? AND cut_on=?",tenant,Date.valueOf(cut)){
        json.parseToJsonElement(it.getString(1)).jsonArray to it.getDate(2).toLocalDate()
    } else null
    val outlook=if(live)forecast(c,tenant,day) else obj("cut" to cut,"due" to cut.withDayOfMonth(15),"revision" to 0,"lines" to (prior?.first?:JsonArray(emptyList())))
    if(requested==null)return@tx outlook
    val bills=c.rows("""SELECT id,description,amount_minor,paid_minor,voided_at,due_on,
          (paid_minor>0 OR id IN (SELECT invoice_id FROM billing_payments WHERE tenant_id=?
                        UNION ALL SELECT invoice_id FROM wallet_payment_allocations WHERE tenant_id=?)) AS has_payments
        FROM billing_invoices WHERE tenant_id=? AND wallet_due AND due_on>=? AND due_on<?
        ORDER BY due_on,description,id""",tenant,tenant,tenant,Date.valueOf(cut),Date.valueOf(cut.plusMonths(1))){
        JsonObject(it.walletCutBill()+obj("hasPayments" to it.getBoolean("has_payments")))
    }
    JsonObject(outlook+obj("referenceAvailable" to (live||prior!=null),"observedOn" to (if(live)day else prior?.second),"today" to day,"bills" to bills))
}

fun CommercialService.walletChargePayments(tenant:String, charge:String, before:String?=null, staff:Staff?=null):JsonObject = db.tx { c ->
    c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
    uuid(tenant); uuid(charge)
    if(staff!=null)requirePaymentOwner(c,tenant,staff)
    val bill=c.one("""SELECT id,description,amount_minor,paid_minor,voided_at,due_on FROM billing_invoices
        WHERE tenant_id=? AND id=? AND wallet_due""",tenant,charge) {
        it.walletCutBill()
    } ?: throw Problem(404,"NOT_FOUND","Cargo de Wallet no encontrado.")
    // A payment without allocations belongs entirely to its original invoice.
    val applied="""WITH applied AS (
        SELECT p.id,p.created_at,p.paid_on,p.reference,p.amount_minor,a.amount_minor AS applied_minor
        FROM wallet_payment_allocations a JOIN billing_payments p ON p.tenant_id=a.tenant_id AND p.id=a.payment_id
        WHERE a.tenant_id=? AND a.invoice_id=?
        UNION ALL
        SELECT p.id,p.created_at,p.paid_on,p.reference,p.amount_minor,p.amount_minor
        FROM billing_payments p WHERE p.tenant_id=? AND p.invoice_id=? AND NOT EXISTS (
            SELECT 1 FROM wallet_payment_allocations a WHERE a.tenant_id=p.tenant_id AND a.payment_id=p.id)
    )"""
    val args=arrayOf(tenant,charge,tenant,charge)
    val cursor=before?.let { id ->
        uuid(id)
        c.one("$applied SELECT created_at FROM applied WHERE id=?",*args,id){it.getTimestamp(1)}
            ?: throw Problem(400,"INVALID_PAGE","Elige una página de abonos de este cargo.")
    }
    val pageSize=20
    val sql=applied+""" SELECT p.*,r.payment_id IS NOT NULL AS reversed
        FROM applied p LEFT JOIN billing_reversals r ON r.tenant_id=? AND r.payment_id=p.id """+
        (if(cursor!=null) "WHERE (p.created_at,p.id)<(?,?) " else "")+
        "ORDER BY p.created_at DESC,p.id DESC LIMIT ?"
    val params=mutableListOf<Any?>(*args,tenant)
    if(cursor!=null){params.add(cursor);params.add(before)}
    params.add(pageSize+1)
    val rows=c.rows(sql,*params.toTypedArray()){
        obj("id" to it.getString("id"),"paidOn" to it.getDate("paid_on").toLocalDate(),"reference" to it.getString("reference"),
            "amountMinor" to it.getLong("amount_minor"),"appliedMinor" to it.getLong("applied_minor"),"reversed" to it.getBoolean("reversed"))
    }
    val page=rows.take(pageSize)
    obj("tenant" to tenant,"bill" to bill,"payments" to page,
        "next" to if(rows.size>pageSize) page.last().getValue("id").jsonPrimitive.content else null)
}
