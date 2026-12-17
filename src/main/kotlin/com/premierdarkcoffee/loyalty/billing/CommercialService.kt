package com.premierdarkcoffee.loyalty.billing

import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.access.Staff
import com.premierdarkcoffee.loyalty.application.body
import com.premierdarkcoffee.loyalty.application.key
import com.premierdarkcoffee.loyalty.businesses.normalizedSearch
import com.premierdarkcoffee.loyalty.infrastructure.persistence.Database
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.instant
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.fidelity.description
import com.premierdarkcoffee.loyalty.shared.Problem
import com.premierdarkcoffee.loyalty.shared.id
import com.premierdarkcoffee.loyalty.shared.json
import com.premierdarkcoffee.loyalty.shared.need
import com.premierdarkcoffee.loyalty.shared.obj
import com.premierdarkcoffee.loyalty.shared.text
import com.premierdarkcoffee.loyalty.shared.uuid
import com.premierdarkcoffee.loyalty.wallet.summary

import kotlinx.serialization.encodeToString

import kotlinx.serialization.json.*
import java.sql.Connection
import java.sql.Date
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.*
import java.time.temporal.ChronoUnit
import java.util.Locale

/** Access locks always precede membership, invoice, member and program locks. */
class CommercialService(val db: Database, val clock: Clock = Clock.systemUTC()) {
    private fun stamp() = Timestamp.from(clock.instant())
    internal fun today(c: Connection, tenant: String) = LocalDate.now(clock.withZone(ZoneId.of(
        c.one("SELECT timezone FROM tenants WHERE id=?", uuid(tenant)) { it.getString(1) }
            ?: throw Problem(404, "NOT_FOUND", "Negocio no encontrado.")
    )))
    internal fun lock(c: Connection, tenant: String, exclusive: Boolean = true): JsonObject = c.one(
        "SELECT * FROM business_access WHERE tenant_id=? FOR " + if (exclusive) "UPDATE" else "SHARE", uuid(tenant)
    ) { obj("state" to it.getString("state"), "reason" to it.getString("reason"), "version" to it.getInt("version"), "changedAt" to it.instant("changed_at")) }
        ?: throw Problem(404, "NOT_FOUND", "Negocio no encontrado.")
    internal fun plan(c: Connection, tenant: String) = c.one("SELECT config::text,version,next_on FROM billing_memberships WHERE tenant_id=?", tenant) {
        Triple(json.decodeFromString<MembershipPlan>(it.getString(1)), it.getInt(2), it.getDate(3).toLocalDate())
    }
    private fun audit(c: Connection, tenant: String, action: String, target: String) {
        c.exec("INSERT INTO audit_events(id,tenant_id,actor_id,action,target_id,created_at) VALUES(?,?,'platform',?,?,?)", id(), tenant, action, target, stamp())
    }
    private fun calendarPlan(c:Connection,tenant:String,plan:MembershipPlan):Boolean =
        plan.walletAgreement!=null || c.one(
            "SELECT EXISTS(SELECT 1 FROM lumina_business_registrations WHERE tenant_id=?)",tenant){it.getBoolean(1)}==true

    internal fun catalogTakesOver(c:Connection,tenant:String):LocalDate? = c.one(
        "SELECT min(starts_on) FROM wallet_catalog_schedules WHERE tenant_id=? AND consent_on IS NOT NULL AND replaces_legacy AND (ends_before IS NULL OR starts_on<ends_before)",
        tenant){it.getDate(1)?.toLocalDate()}

    internal fun nextWalletCharge(c:Connection,tenant:String,p:Triple<MembershipPlan,Int,LocalDate>?,
                                  addition: UpcomingBranchCharge? = nextBranchCharge(c,tenant)):LocalDate? {
        val pending=c.one("""SELECT min(starts_on) FROM wallet_opening_periods o JOIN billing_plan_versions v ON v.tenant_id=o.tenant_id AND v.version=o.version WHERE o.tenant_id=? AND NOT o.billed AND ((v.config->'walletAgreement'->>'version' LIKE 'wallet-%' AND v.config->'walletAgreement'->>'version'>='wallet-2026-11-29-') OR v.config->'walletAgreement'->>'activationOn'>='2027-01-01') AND starts_on>=(v.config->'walletAgreement'->>'paidFrom')::date""",
            tenant){it.getDate(1)?.toLocalDate()}
        val scheduled=c.one("""SELECT min(next_start) FROM wallet_catalog_schedules WHERE tenant_id=?
            AND consent_on IS NOT NULL AND fee_minor>other_minor AND (ends_before IS NULL OR next_start<ends_before)""",
            tenant){it.getDate(1)?.toLocalDate()}
        val transfer=if(p!=null)catalogTakesOver(c,tenant) else null
        val legacy=p?.takeIf{paidAgreement(it.first) && it.first.recurring && it.first.feeMinor>0 && (transfer==null || it.third<transfer)}?.third
        val planCut=listOfNotNull(pending,scheduled,legacy).minOrNull()?.let(::nextCalendarCut)
        return listOfNotNull(planCut, addition?.cutOn).minOrNull()
    }
    private fun paidAgreement(p:MembershipPlan) = p.walletAgreement?.authorizesPayment()==true
    internal fun effective(c: Connection, tenant: String, access: JsonObject, date: LocalDate): JsonObject {
        val p = plan(c, tenant)
        val unpaidWallet = c.one("""SELECT EXISTS(SELECT 1 FROM billing_invoices WHERE tenant_id=? AND wallet_due
            AND voided_at IS NULL AND paid_minor<amount_minor AND due_on<?)""",tenant,Date.valueOf(date)) { it.getBoolean(1) }!!
        val lateBefore=date.withDayOfMonth(1).minusMonths(if(date.dayOfMonth>15)0 else 1)
        val unbilled = c.one("""SELECT EXISTS(SELECT 1 FROM wallet_catalog_schedules WHERE tenant_id=?
            AND next_start<least(bill_before,coalesce(ends_before,'infinity'::date),?::date)
            AND consent_on IS NOT NULL AND fee_minor>other_minor)""",tenant,Date.valueOf(lateBefore)) { it.getBoolean(1) }!!
        val calendar=p!=null && calendarPlan(c,tenant,p.first)
        val transfer=if(calendar)catalogTakesOver(c,tenant) else null
        val calendarLate = p != null && paidAgreement(p.first) && calendar && (transfer==null || p.third<transfer) && p.first.recurring && p.first.feeMinor>0 &&
            invoiceDate(p.third).withDayOfMonth(15)<date
        val late = unpaidWallet || unbilled || calendarLate || p != null && !calendar && p.first.autoSuspend && (
            c.one("SELECT count(*) FROM billing_invoices WHERE tenant_id=? AND voided_at IS NULL AND paid_minor<amount_minor AND due_on<?", tenant, Date.valueOf(date.minusDays(p.first.graceDays.toLong()))) { it.getInt(1) }!! > 0 ||
            (p.first.recurring && p.first.feeMinor > 0 && p.third.plusDays((p.first.dueDays + p.first.graceDays).toLong()) < date)
        )
        val catalog = c.one("""SELECT count(*) FILTER(WHERE consent_on IS NOT NULL AND starts_on<=? AND (ends_before IS NULL OR ends_before>?)),
            count(*)
            FROM wallet_catalog_schedules WHERE tenant_id=?""",Date.valueOf(date),Date.valueOf(date),tenant) {
            it.getInt(1) to it.getInt(2)
        }!!
        val nativeEnded = p?.first?.walletEndsOn?.let { date>=billingDate(it) } ?: false
        val linked=c.one("SELECT EXISTS(SELECT 1 FROM lumina_business_registrations WHERE tenant_id=?)",tenant){it.getBoolean(1)}!!
        val trial=c.one("SELECT trial_active,trial_ends_before FROM wallet_catalog_calendars WHERE tenant_id=?",tenant){
            (it.getObject(1) as? Boolean) to it.getDate(2)?.toLocalDate()
        }
        val choice=trial?.first
        val trialEnd=trial?.second ?: WALLET_PROMOTION_END
        val withinTrial=date<trialEnd
        val prepaidAfterConsent = linked && !withinTrial && date>=WALLET_PROMOTION_END && c.one("""SELECT EXISTS(
            SELECT 1 FROM wallet_catalog_schedules old WHERE old.tenant_id=? AND NOT old.replaces_legacy
            AND old.starts_on<=? AND old.ends_before>? AND EXISTS(
                SELECT 1 FROM wallet_catalog_schedules chosen WHERE chosen.tenant_id=old.tenant_id AND chosen.consent_on<=?
                AND chosen.starts_on>? AND (chosen.ends_before IS NULL OR chosen.starts_on<chosen.ends_before)))""",
            tenant,Date.valueOf(date),Date.valueOf(date),Date.valueOf(date),Date.valueOf(date)){it.getBoolean(1)}!!
        val paid=catalog.first>0 || prepaidAfterConsent || p!=null && paidAgreement(p.first) && !nativeEnded
        val ended=if(linked) {
            if(withinTrial && !paid) choice==false || choice==null && catalog.second==0 && p==null
            else !paid
        } else catalog.first==0 && (nativeEnded || catalog.second>0 && p?.first?.recurring!=true)
        val manual = access.getValue("state").jsonPrimitive.content
        return JsonObject(access + mapOf("effectiveState" to JsonPrimitive(if (manual == "ACTIVE" && (late || ended)) "SUSPENDED" else manual),
            "walletSubscriptionState" to JsonPrimitive(if(late)"OVERDUE" else if(!linked)"LEGACY" else if(withinTrial && !paid && !ended)"TRIAL" else if(paid)"ACTIVE" else "INACTIVE"),
            "trialUntil" to (trial?.second?.minusDays(1)?.toString()?.let { JsonPrimitive(it) } ?: JsonNull),
            "overdueSuspension" to JsonPrimitive(manual == "ACTIVE" && late)))
    }
    fun requireActive(c: Connection, tenant: String) {
        val state = effective(c, tenant, lock(c, tenant, false), today(c, tenant))
        need(state.getValue("effectiveState").jsonPrimitive.content == "ACTIVE", "BUSINESS_SUSPENDED",
            "El negocio tiene pausadas las nuevas operaciones. Tu tarjeta e historial se conservan.", 423)
    }
    fun walletAccess(c: Connection, tenant: String): JsonObject = effective(c, tenant, lock(c, tenant, false), today(c, tenant))
    fun publicAccess(tenant: String): JsonObject = db.tx { c ->
        val state = effective(c, tenant, lock(c, tenant, false), today(c, tenant))
        obj("state" to state.getValue("effectiveState"), "canOperate" to (state.getValue("effectiveState").jsonPrimitive.content == "ACTIVE"))
    }
    internal fun sync(c: Connection, tenant: String, date: LocalDate) {
        captureCut(c,tenant,date)
        issueBranchAdditions(c,tenant,date)
        syncCatalog(c,tenant,date)
        syncOpeningPeriods(c,tenant,date)
        val p = plan(c, tenant) ?: return
        if (!p.first.recurring) return
        var next = p.third
        val currency = c.one("SELECT currency FROM tenants WHERE id=?", tenant) { it.getString(1) }!!
        var cycles = 0
        val calendar=calendarPlan(c,tenant,p.first)
        val transfer=if(calendar)catalogTakesOver(c,tenant) else null
        if(calendar && !paidAgreement(p.first))return
        if(calendar)next=maxOf(next,p.first.walletAgreement?.paidFrom?.let(::billingDate) ?: next)
        while ((if(calendar) invoiceDate(next) else next) <= date && (transfer==null || next<transfer)) {
            need(++cycles <= 1200, "BILLING_BACKLOG", "Revisa las fechas de membresía antes de continuar.", 409)
            if(calendar) {
                issueWalletPeriod(c,tenant,next,p.first,p.second)
                next=walletPeriodEnd(next,p.first.intervalMonths)
            } else {
                val end=nextBillingDate(next,p.first.intervalMonths,p.first.anchorDay)
                c.exec("INSERT INTO billing_invoices(tenant_id,id,description,amount_minor,currency,due_on,period_start,period_end,plan_version,created_at,wallet_due) VALUES(?,?,?,?,?,?,?,?,?,?,FALSE) ON CONFLICT(tenant_id,period_start) DO NOTHING",
                    tenant,id(),p.first.name,p.first.feeMinor,currency,Date.valueOf(next.plusDays(p.first.dueDays.toLong())),Date.valueOf(next),Date.valueOf(end),p.second,stamp())
                next=end
            }
        }
        if (transfer!=null && transfer<=date && next>=transfer) {
            savePlan(c,tenant,p.first.copy(recurring=false,nextChargeOn=transfer.toString(),walletEndsOn=transfer.toString()),p.second+1)
        } else if (next != p.third) c.exec("UPDATE billing_memberships SET next_on=? WHERE tenant_id=?", Date.valueOf(next), tenant)
    }
    fun sweep(): Int {
        // Tenant-local dates are evaluated inside sync; one failure cannot starve another business.
        val tenants = db.tx { c ->
            val tomorrow=Date.valueOf(LocalDate.now(clock).plusDays(1))
            c.rows("""SELECT tenant_id FROM billing_memberships WHERE (config->>'recurring')::boolean AND next_on<=?
                UNION SELECT tenant_id FROM wallet_opening_periods WHERE NOT billed AND starts_on<date_trunc('month',?::date)::date
                UNION SELECT tenant_id FROM wallet_catalog_schedules WHERE next_start<bill_before AND next_start<=date_trunc('month',?::date)::date
                AND (ends_before IS NULL OR next_start<ends_before)
                UNION SELECT tenant_id FROM wallet_branch_additions WHERE invoice_id IS NULL AND amount_minor>0 AND cut_on<=?""",tomorrow,tomorrow,tomorrow,tomorrow) { it.getString(1) }
        }
        var failures = 0
        tenants.forEach { tenant -> try { db.tx { c -> lock(c, tenant); sync(c, tenant, today(c, tenant)) } } catch (_: Exception) { failures++ } }
        return failures
    }
    internal fun savePlan(c: Connection, tenant: String, input: MembershipPlan, version: Int) {
        val config = json.encodeToString(input)
        c.exec("INSERT INTO billing_plan_versions(tenant_id,version,config,created_at) VALUES(?,?,?::jsonb,?)", tenant, version, config, stamp())
        c.exec("INSERT INTO billing_memberships(tenant_id,version,config,next_on) VALUES(?,?,?::jsonb,?) ON CONFLICT(tenant_id) DO UPDATE SET version=excluded.version,config=excluded.config,next_on=excluded.next_on",
            tenant, version, config, Date.valueOf(billingDate(input.nextChargeOn)))
    }
    fun configure(tenant: String, input: MembershipChange): JsonObject = db.tx { c ->
        val access = lock(c, tenant); val date = today(c, tenant)
        need(!input.plan.recurring || !calendarPlan(c,tenant,input.plan),"WALLET_ACCEPTANCE_REQUIRED","El dueño elige el plan de Wallet desde Lúmina.",403)
        need(input.plan.walletAgreement==null && plan(c,tenant)?.first?.walletAgreement==null,"WALLET_ACCEPTANCE_REQUIRED","La suscripción Wallet se acepta y cancela desde la cuenta del negocio en Lúmina.",403)
        need(!input.plan.recurring || c.one("""SELECT count(*) FROM wallet_catalog_schedules WHERE tenant_id=? AND replaces_legacy
            AND (ends_before IS NULL OR ends_before>? AND starts_on<ends_before)""",tenant,Date.valueOf(date)){it.getInt(1)}==0,
            "CATALOG_ACTIVE","Gestiona esta suscripción desde el catálogo de Lúmina.",409)
        input.plan.validate(date); sync(c, tenant, date)
        val current = plan(c, tenant)
        need(input.expectedVersion == (current?.second ?: 0), "VERSION_CONFLICT", "La membresía cambió. Recarga antes de editar.", 409)
        need(access.getValue("state").jsonPrimitive.content != "CLOSED" || !input.plan.recurring, "BUSINESS_CLOSED", "Reactiva el negocio antes de reiniciar la membresía.", 409)
        val last = c.one("SELECT max(period_start) FROM billing_invoices WHERE tenant_id=?", tenant) { it.getDate(1)?.toLocalDate() }
        need(last == null || billingDate(input.plan.nextChargeOn) > last, "DUPLICATE_PERIOD", "El próximo cargo debe ser posterior al último período emitido.", 409)
        if(current!=null && current.first.recurring && calendarPlan(c,tenant,current.first)){
            if(input.plan.recurring)need(billingDate(input.plan.nextChargeOn)>=coveredUntil(current,date),
                "OVERLAPPING_PERIOD","Este período ya está cubierto. El cambio comienza al terminarlo.",409)
            retainEarnedPeriod(c,tenant,current,date)
        }
        val version = (current?.second ?: 0) + 1
        val fee = input.plan.feeMinor
        val nextPlan = if (fee % 100 == 99L && fee != current?.first?.feeMinor) input.plan.copy(feeMinor=fee+1) else input.plan
        savePlan(c, tenant, nextPlan, version); sync(c, tenant, date); audit(c, tenant, "BILLING_PLAN", version.toString())
        obj("version" to version)
    }
    fun accessState(tenant:String):JsonObject = db.tx { c -> effective(c,tenant,lock(c,tenant,false),today(c,tenant)) }
    fun changeAccess(tenant: String, input: AccessChange): JsonObject = db.tx { c ->
        need(input.state in setOf("ACTIVE", "SUSPENDED", "CLOSED"), "INVALID_STATE", "Estado inválido."); text(input.reason, 500)
        val access = lock(c, tenant)
        val change = {
            need(input.expectedVersion == access.getValue("version").jsonPrimitive.int, "VERSION_CONFLICT", "El estado cambió. Recarga antes de editar.", 409)
            val date=today(c,tenant)
            sync(c,tenant,date)
            if (input.state == "CLOSED") plan(c, tenant)?.let { p ->
                if (p.first.recurring) {
                    val calendar=calendarPlan(c,tenant,p.first)
                    if(calendar)retainEarnedPeriod(c,tenant,p,date)
                    savePlan(c,tenant,p.first.copy(recurring=false,nextChargeOn=p.third.toString(),walletEndsOn=if(calendar)coveredUntil(p,date).toString() else null),p.second+1)
                }
            }
            c.exec("UPDATE business_access SET state=?,reason=?,version=version+1,changed_at=? WHERE tenant_id=?", input.state, input.reason.trim(), stamp(), tenant)
            c.exec("INSERT INTO business_access_history(tenant_id,version,state,reason,created_at) VALUES(?,?,?,?,?)", tenant, input.expectedVersion + 1, input.state, input.reason.trim(), stamp())
            // Same transaction: durable refresh of both providers, no network or identity rotation.
            c.exec("UPDATE wallet_passes SET next_scan_at=LEAST(next_scan_at,?) WHERE tenant_id=?",stamp(),tenant)
            audit(c, tenant, "BUSINESS_${input.state}", tenant)
            obj("state" to input.state, "version" to input.expectedVersion + 1)
        }
        if(input.commandId==null) change() else once(c,tenant,"access",input.commandId,json.encodeToString(input),change)
    }
    internal fun once(c: Connection, tenant: String, operation: String, key: String, payload: String, action: () -> JsonObject): JsonObject {
        need(key.matches(Regex("[A-Za-z0-9._:-]{8,100}")), "IDEMPOTENCY_REQUIRED", "Falta una clave única de operación.")
        // The tenant access row already serializes billing writes, including distinct keys.
        val previous = c.one("SELECT request_hash,response::text FROM idempotency WHERE tenant_id=? AND operation=? AND key=?", tenant, "billing:$operation", key) { it.getString(1) to it.getString(2) }
        val hash = Security.hash(payload)
        if (previous != null) {
            need(previous.first == hash, "IDEMPOTENCY_CONFLICT", "Esta clave ya se usó con otros datos.", 409)
            return JsonObject(json.parseToJsonElement(previous.second).jsonObject + ("replayed" to JsonPrimitive(true)))
        }
        val result = JsonObject(action() + ("replayed" to JsonPrimitive(false)))
        c.exec("INSERT INTO idempotency(tenant_id,operation,key,request_hash,response) VALUES(?,?,?,?,?::jsonb)", tenant, "billing:$operation", key, hash, result.toString())
        return result
    }
    fun charge(tenant: String, input: NewCharge, key: String): JsonObject = db.tx { c ->
        lock(c, tenant); text(input.description, 200)
        need(input.amountMinor in 1..1_000_000_000, "INVALID_AMOUNT", "Monto inválido.")
        val due = billingDate(input.dueOn); val date = today(c, tenant)
        need(due >= date.minusYears(1) && due <= date.plusYears(5), "INVALID_DATE", "Revisa la fecha de vencimiento.")
        once(c, tenant, "charge", key, json.encodeToString(input)) {
            val invoice = id(); val currency = c.one("SELECT currency FROM tenants WHERE id=?", tenant) { it.getString(1) }!!
            c.exec("INSERT INTO billing_invoices(tenant_id,id,description,amount_minor,currency,due_on,created_at) VALUES(?,?,?,?,?,?,?)", tenant, invoice, input.description.trim(), input.amountMinor, currency, Date.valueOf(due), stamp())
            audit(c, tenant, "BILLING_CHARGE", invoice); obj("id" to invoice)
        }
    }
    fun pay(tenant: String, input: RecordPayment, key: String): JsonObject = db.tx { c ->
        lock(c, tenant)
        recordPayment(c, tenant, input, key)
    }
    internal fun recordPayment(c: Connection, tenant: String, input: RecordPayment, key: String): JsonObject {
        uuid(input.invoiceId); text(input.reference, 100)
        need(input.amountMinor in 1..1_000_000_000 && input.method in setOf("TRANSFER", "CASH", "CARD", "OTHER"), "INVALID_PAYMENT", "Revisa el monto y el medio de pago.")
        val date = billingDate(input.paidOn); val today = today(c, tenant)
        need(date <= today && date >= today.minusYears(10), "INVALID_DATE", "El pago no puede tener una fecha futura.")
        val normalized = input.copy(reference = input.reference.trim().uppercase(Locale.ROOT))
        val payload=json.encodeToJsonElement(normalized).jsonObject
        val fingerprint=if(input.walletCut)payload.toString() else JsonObject(payload-"walletCut").toString()
        return once(c, tenant, "payment", key, fingerprint) {
            val invoice = c.one("SELECT amount_minor-paid_minor AS remaining,voided_at FROM billing_invoices WHERE tenant_id=? AND id=? FOR UPDATE", tenant, input.invoiceId) { it.getLong(1) to (it.getTimestamp(2) != null) }
                ?: throw Problem(404, "NOT_FOUND", "Cargo no encontrado.")
            val allocations = if (input.walletCut) {
                reportedCutAllocations(c,tenant,normalized,date).ifEmpty {
                    c.rows("""SELECT i.id,i.amount_minor-i.paid_minor FROM billing_invoices i JOIN billing_invoices anchor
                        ON i.tenant_id=anchor.tenant_id AND i.due_on=anchor.due_on WHERE anchor.tenant_id=? AND anchor.id=? AND anchor.wallet_due
                        AND i.wallet_due AND i.voided_at IS NULL AND i.amount_minor>i.paid_minor ORDER BY i.id FOR UPDATE OF i""",tenant,input.invoiceId) {
                        it.getString(1) to it.getLong(2)
                    }
                }
            } else listOf(input.invoiceId to input.amountMinor)
            need(!input.walletCut || allocations.sumOf{it.second}==input.amountMinor && allocations.any{it.first==input.invoiceId},
                "CUT_CHANGED","El saldo de este corte cambió. Revisa el total antes de registrar el pago.",409)
            need(!invoice.second && (input.walletCut || input.amountMinor <= invoice.first), "PAYMENT_EXCEEDS_BALANCE", "El cargo está anulado o el pago supera su saldo pendiente.", 409)
            need(c.one("SELECT id FROM billing_payments WHERE tenant_id=? AND reference=?", tenant, normalized.reference) { it.getString(1) } == null, "DUPLICATE_PAYMENT", "La referencia de pago ya está registrada; revisa el historial.", 409)
            verifyTransferReference(c,tenant,normalized,date,allocations)
            val payment = id()
            c.exec("INSERT INTO billing_payments(tenant_id,id,invoice_id,amount_minor,reference,method,paid_on,created_at) VALUES(?,?,?,?,?,?,?,?)", tenant, payment, input.invoiceId, input.amountMinor, normalized.reference, input.method, Date.valueOf(date), stamp())
            for((invoiceId,amount) in allocations){
                if(input.walletCut)c.exec("INSERT INTO wallet_payment_allocations VALUES(?,?,?,?)",tenant,payment,invoiceId,amount)
                c.exec("UPDATE billing_invoices SET paid_minor=paid_minor+? WHERE tenant_id=? AND id=?",amount,tenant,invoiceId)
            }
            if (input.method == "TRANSFER") {
                c.exec("""UPDATE billing_transfer_reports r SET state='CONFIRMED',payment_id=?,reviewed_at=?
                    WHERE r.tenant_id=? AND r.reference=? AND r.amount_minor=? AND r.paid_on=? AND r.state='PENDING'
                    AND (r.invoice_id=? OR (r.wallet_cut AND EXISTS(SELECT 1 FROM wallet_payment_allocations a
                        WHERE a.tenant_id=r.tenant_id AND a.payment_id=? AND a.invoice_id=r.invoice_id)))""",
                    payment,stamp(),tenant,normalized.reference,input.amountMinor,Date.valueOf(date),input.invoiceId,payment)
            }
            c.exec("UPDATE wallet_passes SET next_scan_at=least(next_scan_at,?) WHERE tenant_id=?",stamp(),tenant)
            audit(c, tenant, "BILLING_PAYMENT", payment); obj("id" to payment)
        }
    }
    fun reverse(tenant: String, payment: String, input: Correction, key: String): JsonObject = db.tx { c ->
        lock(c, tenant); uuid(payment); text(input.reason, 500)
        once(c, tenant, "reverse:$payment", key, json.encodeToString(input)) {
            val p = c.one("SELECT invoice_id,amount_minor FROM billing_payments WHERE tenant_id=? AND id=?", tenant, payment) { it.getString(1) to it.getLong(2) }
                ?: throw Problem(404, "NOT_FOUND", "Pago no encontrado.")
            need(c.one("SELECT payment_id FROM billing_reversals WHERE tenant_id=? AND payment_id=?", tenant, payment) { it.getString(1) } == null, "ALREADY_REVERSED", "Este pago ya fue revertido.", 409)
            c.exec("INSERT INTO billing_reversals(tenant_id,payment_id,reason,created_at) VALUES(?,?,?,?)", tenant, payment, input.reason.trim(), stamp())
            val allocations=c.rows("SELECT invoice_id,amount_minor FROM wallet_payment_allocations WHERE tenant_id=? AND payment_id=?",tenant,payment){
                it.getString(1) to it.getLong(2)
            }.ifEmpty{listOf(p)}
            for((invoiceId,amount) in allocations)c.exec("UPDATE billing_invoices SET paid_minor=paid_minor-? WHERE tenant_id=? AND id=?",amount,tenant,invoiceId)
            c.exec("UPDATE wallet_passes SET next_scan_at=least(next_scan_at,?) WHERE tenant_id=?",stamp(),tenant)
            audit(c, tenant, "BILLING_REVERSAL", payment); obj("id" to payment)
        }
    }
    fun void(tenant: String, invoice: String, input: Correction, key: String): JsonObject = db.tx { c ->
        lock(c, tenant); uuid(invoice); text(input.reason, 500)
        once(c, tenant, "void:$invoice", key, json.encodeToString(input)) {
            val changed = c.exec("UPDATE billing_invoices SET voided_at=?,void_reason=? WHERE tenant_id=? AND id=? AND voided_at IS NULL AND paid_minor=0", stamp(), input.reason.trim(), tenant, invoice)
            need(changed == 1, "CANNOT_VOID", "El cargo no existe, ya fue anulado o tiene pagos activos.", 409)
            c.exec("UPDATE wallet_passes SET next_scan_at=least(next_scan_at,?) WHERE tenant_id=?",stamp(),tenant)
            audit(c, tenant, "BILLING_VOID", invoice); obj("id" to invoice)
        }
    }
    fun notify(tenant: String, input: BusinessNotice, key: String): JsonObject = db.tx { c ->
        lock(c, tenant); text(input.title, 120); text(input.body, 2000)
        need(input.severity in setOf("INFO", "WARNING", "URGENT"), "INVALID_SEVERITY", "Prioridad inválida.")
        val expires = input.expiresOn?.let { billingDate(it) }
        need(expires == null || expires >= today(c, tenant), "INVALID_DATE", "El aviso no puede expirar antes de hoy.")
        once(c, tenant, "notice", key, json.encodeToString(input)) {
            val notice = id()
            c.exec("INSERT INTO business_notices(tenant_id,id,title,body,severity,expires_on,created_at) VALUES(?,?,?,?,?,?,?)", tenant, notice, input.title.trim(), input.body.trim(), input.severity, expires?.let { Date.valueOf(it) }, stamp())
            audit(c, tenant, "BUSINESS_NOTICE", notice); obj("id" to notice)
        }
    }
    fun acknowledge(s: Staff, notice: String): JsonObject { s.owner(); return db.tx { c ->
        need(c.one("SELECT id FROM business_notices WHERE tenant_id=? AND id=?", s.tenant, uuid(notice)) { it.getString(1) } != null, "NOT_FOUND", "Aviso no encontrado.", 404)
        c.exec("INSERT INTO business_notice_reads(tenant_id,notice_id,staff_id,read_at) VALUES(?,?,?,?) ON CONFLICT DO NOTHING", s.tenant, notice, s.id, stamp()); obj("ok" to true)
    } }
    private fun invoice(r: ResultSet, date: LocalDate): JsonObject {
        val amount = r.getLong("amount_minor"); val paid = r.getLong("paid_minor"); val due = r.getDate("due_on").toLocalDate(); val voided = r.getTimestamp("voided_at") != null
        val status = when { voided -> "VOID"; amount == paid -> "PAID"; due < date -> "OVERDUE"; paid > 0 -> "PARTIAL"; else -> "OPEN" }
        return obj("id" to r.getString("id"), "description" to r.getString("description"), "amountMinor" to amount, "paidMinor" to paid,
            "walletDue" to r.getBoolean("wallet_due"), "remainingMinor" to if (voided) 0 else amount - paid, "currency" to r.getString("currency"), "dueOn" to due.toString(), "status" to status,
            "periodStart" to (r.getDate("period_start") ?: r.getDate("calendar_start"))?.toString(), "periodEnd" to r.getDate("period_end")?.toString(), "planVersion" to r.getObject("plan_version"),
            "voidReason" to r.getString("void_reason"), "createdAt" to r.instant("created_at"))
    }
    internal fun administrationSnapshot(c: Connection, tenant: String, staffId: String?): JsonObject {
        val date=today(c,tenant)
        val access=c.one("SELECT state,reason,version FROM business_access WHERE tenant_id=?",tenant) {
            obj("state" to it.getString(1),"reason" to it.getString(2),"version" to it.getInt(3))
        } ?: throw Problem(404,"NOT_FOUND","Negocio no encontrado.")
        val p=plan(c,tenant)
        val summary=c.one("SELECT coalesce(sum(amount_minor-paid_minor) FILTER(WHERE voided_at IS NULL),0),coalesce(sum(amount_minor-paid_minor) FILTER(WHERE voided_at IS NULL AND due_on<?),0),min(due_on) FILTER(WHERE voided_at IS NULL AND amount_minor>paid_minor) FROM billing_invoices WHERE tenant_id=?",Date.valueOf(date),tenant) {
            obj("balanceMinor" to it.getLong(1),"overdueMinor" to it.getLong(2),"nextDueOn" to it.getDate(3)?.toString())
        }
        val notices=c.one("SELECT count(*),count(*) FILTER(WHERE r.read_at IS NULL) FROM business_notices n LEFT JOIN business_notice_reads r ON r.tenant_id=n.tenant_id AND r.notice_id=n.id AND r.staff_id=? WHERE n.tenant_id=? AND (n.expires_on IS NULL OR n.expires_on>=?)",staffId,tenant,Date.valueOf(date)) {
            obj("active" to it.getLong(1),"unread" to if(staffId==null)null else it.getLong(2))
        }
        return obj("today" to date,"access" to effective(c,tenant,access,date),"summary" to summary,"notices" to notices,
            "membership" to p?.let { obj("name" to it.first.name,"recurring" to it.first.recurring,"nextChargeOn" to if(calendarPlan(c,tenant,it.first)) nextWalletCharge(c,tenant,it) else it.third,"feeMinor" to it.first.feeMinor,"intervalMonths" to it.first.intervalMonths) })
    }
    internal fun requirePaymentOwner(c:Connection, tenant:String, staff:Staff) {
        staff.owner()
        need(staff.tenant == tenant && c.one("SELECT version FROM staff_tokens WHERE tenant_id=? AND id=? AND role='OWNER' AND revoked_at IS NULL AND archived_at IS NULL", tenant, staff.id) {
            staff.version == null || it.getInt(1) == staff.version
        } == true, "STAFF_ACCESS_CHANGED", "Tu acceso cambió. Ingresa nuevamente.", 401)
    }

    /** Reading a payment never synchronizes invoices, changes access or calls Wallet providers. */
    fun paymentReceipt(tenant: String, payment: String, staff: Staff? = null): JsonObject = db.tx { c ->
        c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        uuid(tenant); uuid(payment)
        if(staff!=null)requirePaymentOwner(c,tenant,staff)
        val business = c.one("SELECT name,currency FROM tenants WHERE id=?", tenant) { obj("id" to tenant, "name" to it.getString(1), "currency" to it.getString(2)) }
            ?: throw Problem(404, "NOT_FOUND", "Negocio no encontrado.")
        val date = today(c, tenant)
        val record = c.one("SELECT p.*,r.reason AS reversal_reason,r.created_at AS reversed_at FROM billing_payments p LEFT JOIN billing_reversals r ON r.tenant_id=p.tenant_id AND r.payment_id=p.id WHERE p.tenant_id=? AND p.id=?", tenant, payment) {
            obj("id" to it.getString("id"), "invoiceId" to it.getString("invoice_id"), "amountMinor" to it.getLong("amount_minor"), "reference" to it.getString("reference"),
                "method" to it.getString("method"), "paidOn" to it.getDate("paid_on").toString(), "createdAt" to it.instant("created_at"),
                "reversed" to (it.getTimestamp("reversed_at") != null), "reversalReason" to it.getString("reversal_reason"), "reversedAt" to it.getTimestamp("reversed_at")?.toInstant())
        } ?: throw Problem(404, "NOT_FOUND", "Pago no encontrado.")
        val bill = c.one("SELECT * FROM billing_invoices WHERE tenant_id=? AND id=?", tenant, record.getValue("invoiceId").jsonPrimitive.content) { invoice(it, date) }!!
        val allocations=c.rows("""SELECT i.description,a.amount_minor,i.id,
            CASE WHEN i.voided_at IS NULL THEN i.amount_minor-i.paid_minor ELSE 0 END AS remaining
            FROM wallet_payment_allocations a JOIN billing_invoices i
            ON i.tenant_id=a.tenant_id AND i.id=a.invoice_id WHERE a.tenant_id=? AND a.payment_id=? ORDER BY i.description,i.id""",tenant,payment){
            obj("description" to it.getString(1),"amountMinor" to it.getLong(2),"invoiceId" to it.getString(3),"remainingMinor" to it.getLong(4))
        }
        obj("business" to business, "payment" to record, "invoice" to bill,"allocations" to allocations,"today" to date.toString())
    }
    /** The collection list and the individual payment form use the same posted balances. */
    private fun walletBalances(c: Connection, tenants: List<String>, day: LocalDate? = null): List<JsonObject> {
        val placeholders = tenants.joinToString(",") { "?" }
        return c.rows("""
            WITH businesses AS (
                SELECT t.id, t.currency,
                       coalesce(?::date, timezone(t.timezone, ?::timestamptz)::date) AS today
                FROM tenants t WHERE t.id IN ($placeholders)
            ), cuts AS (
                SELECT b.id AS tenant, b.today, i.due_on, min(i.id) AS invoice_id,
                       count(*) AS invoice_count, sum(i.amount_minor-i.paid_minor) AS remaining, coalesce(sum(p.covered),0) AS pending
                FROM businesses b JOIN billing_invoices i ON i.tenant_id=b.id
                LEFT JOIN billing_invoice_transfer_coverage p ON (p.tenant_id,p.invoice_id)=(i.tenant_id,i.id)
                WHERE i.wallet_due AND i.voided_at IS NULL AND i.amount_minor>i.paid_minor
                GROUP BY b.id,b.today,i.due_on
            ), balances AS (
                SELECT cuts.*, sum(remaining) OVER (PARTITION BY tenant) AS balance,
                       sum(remaining) FILTER (WHERE due_on<today) OVER (PARTITION BY tenant) AS overdue,
                       row_number() OVER (PARTITION BY tenant ORDER BY due_on) AS cut_rank
                FROM cuts
            )
            SELECT b.id,b.currency,b.today,s.invoice_id,s.invoice_count,s.due_on,s.remaining,s.pending,
                   coalesce(latest.n,0) AS transfers,latest.id AS transfer_id,latest.reported_at,
                   coalesce(s.balance,0) AS balance,coalesce(s.overdue,0) AS overdue
            FROM businesses b LEFT JOIN balances s ON s.tenant=b.id AND s.cut_rank=1
            LEFT JOIN LATERAL (
                SELECT r.id,r.reported_at,count(*) OVER () AS n FROM billing_transfer_reports r
                WHERE r.tenant_id=b.id AND r.state='PENDING'
                ORDER BY r.reported_at DESC,r.id DESC LIMIT 1
            ) latest ON true
            ORDER BY b.id
        """, day?.toString(), clock.instant().toString(), *tenants.toTypedArray()) { rs ->
            val cut = rs.getDate("due_on")?.let { due ->
                obj("invoiceId" to rs.getString("invoice_id"), "invoiceCount" to rs.getLong("invoice_count"),
                    "dueOn" to due.toString(), "remainingMinor" to rs.getLong("remaining"), "pendingMinor" to rs.getLong("pending"))
            }
            obj("tenant" to rs.getString("id"), "today" to rs.getDate("today").toString(), "currency" to rs.getString("currency"), "pendingTransfers" to rs.getLong("transfers"),
                "latestTransfer" to rs.getString("transfer_id")?.let { obj("id" to it, "reportedAt" to rs.instant("reported_at")) },
                "walletBilling" to obj("balanceMinor" to rs.getLong("balance"), "overdueMinor" to rs.getLong("overdue"), "nextCut" to cut))
        }
    }

    fun walletCollections(tenants: List<String>): JsonObject = db.tx { c ->
        c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        need(tenants.size in 1..50, "INVALID_PAGE", "Revisa el grupo de negocios.")
        obj("rows" to walletBalances(c, tenants.map(::uuid).distinct()))
    }
    fun ownerAccount(s: Staff, offset: Int = 0, includeTransfers: Boolean = false): JsonObject { s.owner(); return account(s.tenant, s.id, offset, includeTransfers) }
    fun account(tenant: String, staffId: String? = null, offset: Int = 0, includeTransfers: Boolean = false, noticeSnapshot: Boolean = false): JsonObject = db.tx { c ->
        need(offset in 0..1_000_000, "INVALID_PAGE", "Página inválida.")
        // The notification bell reads already posted changes. Polling must not close a period or issue a charge.
        val access = lock(c, tenant, exclusive = !noticeSnapshot)
        val date = today(c, tenant)
        if (!noticeSnapshot) sync(c, tenant, date)
        val p = plan(c, tenant)
        val addition = nextBranchCharge(c, tenant)
        val nextWallet = nextWalletCharge(c, tenant, p, addition)
        val usesCalendar = p != null && calendarPlan(c, tenant, p.first)
        val business = c.one("SELECT * FROM tenants WHERE id=?", tenant) { obj("id" to tenant, "name" to it.getString("name"), "slug" to it.getString("slug"), "currency" to it.getString("currency"), "timezone" to it.getString("timezone"), "joinedAt" to it.instant("created_at"), "tenureDays" to maxOf(0, ChronoUnit.DAYS.between(it.instant("created_at").atZone(ZoneId.of(it.getString("timezone"))).toLocalDate(), date))) }!!
        val summary = c.one("""SELECT coalesce(sum(amount_minor-paid_minor) FILTER (WHERE voided_at IS NULL),0) AS balance,
            coalesce(sum(amount_minor-paid_minor) FILTER (WHERE voided_at IS NULL AND due_on<?),0) AS overdue,
            min(due_on) FILTER (WHERE voided_at IS NULL AND amount_minor>paid_minor) AS next_due,
            count(*) AS total,coalesce(sum(p.covered),0) AS pending
            FROM billing_invoices i LEFT JOIN billing_invoice_transfer_coverage p ON (p.tenant_id,p.invoice_id)=(i.tenant_id,i.id)
            WHERE i.tenant_id=?""", Date.valueOf(date), tenant) {
            obj("balanceMinor" to it.getLong("balance"), "overdueMinor" to it.getLong("overdue"), "nextDueOn" to it.getDate("next_due")?.toString(),
                "invoiceCount" to it.getLong("total"), "pendingMinor" to it.getLong("pending"))
        }!!
        val notices = c.rows("SELECT n.*,r.read_at FROM business_notices n LEFT JOIN business_notice_reads r ON r.tenant_id=n.tenant_id AND r.notice_id=n.id AND r.staff_id=? WHERE n.tenant_id=? AND (expires_on IS NULL OR expires_on>=?) ORDER BY created_at DESC,id DESC LIMIT 100", staffId, tenant, Date.valueOf(date)) {
            obj("id" to it.getString("id"), "title" to it.getString("title"), "body" to it.getString("body"), "severity" to it.getString("severity"), "read" to (it.getTimestamp("read_at") != null), "createdAt" to it.instant("created_at"))
        }
        obj("business" to business, "today" to date.toString(), "access" to effective(c, tenant, access, date), "summary" to summary,
            "transferActivity" to transferActivity(c,tenant),
            "transferUpdates" to if(includeTransfers) transferUpdates(c,tenant,clock.instant()) else null,
            "walletBilling" to walletBalances(c, listOf(tenant), date).single().getValue("walletBilling"),
            "branchCount" to c.one("SELECT count(*) FROM branches WHERE tenant_id=?",tenant){it.getInt(1)},
            "nextWalletChargeOn" to nextWallet, "nextBranchCharge" to addition?.summary(),
            "membership" to p?.let { obj("version" to it.second, "plan" to json.encodeToJsonElement(it.first), "coveredUntil" to coveredUntil(it,date), "nextChargeOn" to (if(usesCalendar) nextWallet else it.third), "nextDueOn" to (if(usesCalendar) nextWallet?.withDayOfMonth(15) else it.third.plusDays(it.first.dueDays.toLong())), "branchMonthlyMinor" to if(it.first.walletAgreement!=null)Math.multiplyExact(it.first.feeMinor,c.one("SELECT count(*) FROM branches WHERE tenant_id=?",tenant){r->r.getLong(1)}!!)else null) },
            "invoices" to c.rows("""SELECT i.*,sum(CASE WHEN wallet_due AND voided_at IS NULL THEN amount_minor-paid_minor ELSE 0 END)
                OVER(PARTITION BY due_on) AS wallet_cut, coalesce(p.covered,0) AS pending
                FROM billing_invoices i LEFT JOIN billing_invoice_transfer_coverage p ON (p.tenant_id,p.invoice_id)=(i.tenant_id,i.id)
                WHERE i.tenant_id=? ORDER BY created_at DESC,id DESC LIMIT 100 OFFSET ?""",tenant,offset){
                JsonObject(invoice(it,date)+mapOf("walletCutMinor" to JsonPrimitive(it.getLong("wallet_cut")), "pendingMinor" to JsonPrimitive(it.getLong("pending"))))
            },
            "payments" to c.rows("SELECT p.*,i.description AS invoice_description,r.reason AS reversal_reason,r.created_at AS reversed_at FROM billing_payments p JOIN billing_invoices i ON i.tenant_id=p.tenant_id AND i.id=p.invoice_id LEFT JOIN billing_reversals r ON r.tenant_id=p.tenant_id AND r.payment_id=p.id WHERE p.tenant_id=? ORDER BY p.created_at DESC,p.id DESC LIMIT 100 OFFSET ?", tenant, offset) {
                obj("id" to it.getString("id"), "invoiceId" to it.getString("invoice_id"), "invoiceDescription" to it.getString("invoice_description"), "amountMinor" to it.getLong("amount_minor"), "reference" to it.getString("reference"), "method" to it.getString("method"), "paidOn" to it.getDate("paid_on").toString(), "reversed" to (it.getTimestamp("reversed_at") != null), "reversalReason" to it.getString("reversal_reason")) },
            "paymentCount" to c.one("SELECT count(*) FROM billing_payments WHERE tenant_id=?", tenant) { it.getLong(1) }, "offset" to offset, "notices" to notices,
            "accessHistory" to c.rows("SELECT state,reason,created_at FROM business_access_history WHERE tenant_id=? ORDER BY version DESC LIMIT 50", tenant) { obj("state" to it.getString(1), "reason" to it.getString(2), "at" to it.getTimestamp(3).toInstant()) },
            "history" to c.rows("SELECT action,target_id,created_at FROM audit_events WHERE tenant_id=? AND (action LIKE 'BILLING_%' OR action LIKE 'BUSINESS_%' OR action LIKE 'WALLET_SUBSCRIPTION_%') ORDER BY created_at DESC,id DESC LIMIT 50", tenant) { obj("action" to it.getString(1), "target" to it.getString(2), "at" to it.getTimestamp(3).toInstant()) })
    }
    fun businesses(query: String = "", offset: Int = 0): JsonObject = db.tx { c ->
        need(query.length <= 100 && offset in 0..1_000_000, "INVALID_PAGE", "Búsqueda inválida.")
        val q=normalizedSearch(query)
        val ids = c.rows("SELECT t.id FROM tenants t LEFT JOIN business_profiles p ON p.tenant_id=t.id WHERE position(? in translate(lower(concat_ws(' ',t.name,t.slug,p.config->>'ruc',p.config->>'legalName')),'áéíóúüñ','aeiouun'))>0 ORDER BY t.created_at DESC,t.id LIMIT 51 OFFSET ?",q,offset) { it.getString(1) }
        obj("items" to ids.take(50).map { tenant ->
            val date = today(c, tenant)
            // Dashboard reads do not generate charges. Detail/worker performs the synchronization.
            val a = effective(c, tenant, lock(c, tenant, false), date)
            c.one("SELECT t.*,p.config->>'ruc' AS ruc,p.config->>'legalName' AS legal_name,p.config->>'city' AS city, (SELECT count(*) FROM members WHERE tenant_id=t.id) AS clients FROM tenants t LEFT JOIN business_profiles p ON p.tenant_id=t.id WHERE t.id=?", tenant) { r ->
                val p = plan(c, tenant)
                obj("id" to tenant, "name" to r.getString("name"), "slug" to r.getString("slug"), "currency" to r.getString("currency"), "joinedAt" to r.instant("created_at"), "clients" to r.getLong("clients"), "state" to a.getValue("effectiveState"), "ruc" to r.getString("ruc"), "legalName" to r.getString("legal_name"), "city" to r.getString("city"),
                    "pendingProfileRequests" to c.one("SELECT count(*) FROM business_profile_requests WHERE tenant_id=? AND status='PENDING'",tenant) { it.getInt(1) },
                    "nextChargeOn" to if (p != null && !calendarPlan(c,tenant,p.first)) p.third.takeIf { p.first.recurring } else nextWalletCharge(c,tenant,p),
                    "balanceMinor" to c.one("SELECT coalesce(sum(amount_minor-paid_minor),0) FROM billing_invoices WHERE tenant_id=? AND voided_at IS NULL", tenant) { it.getLong(1) })
            }!!
        }, "nextOffset" to if (ids.size > 50) offset + 50 else null)
    }
    fun ownerMetrics(s: Staff, days: Int): JsonObject { s.owner(); return metrics(s.tenant, days) }
    fun metrics(tenant: String, days: Int): JsonObject = db.tx { c ->
        need(days in setOf(7, 30, 90, 365), "INVALID_WINDOW", "Elige 7, 30, 90 o 365 días.")
        c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        val date = today(c, tenant)
        val zone = c.one("SELECT timezone FROM tenants WHERE id=?", tenant) { it.getString(1) }!!
        val start = Timestamp.from(date.minusDays(days.toLong() - 1).atStartOfDay(ZoneId.of(zone)).toInstant()); val end = stamp()
        val previous = Timestamp.from(date.minusDays(days.toLong() * 2 - 1).atStartOfDay(ZoneId.of(zone)).toInstant())
        val counts = c.one("SELECT count(*) AS total, count(*) FILTER(WHERE created_at>=? AND created_at<=?) AS fresh, count(*) FILTER(WHERE created_at>=? AND created_at<?) AS previous FROM members WHERE tenant_id=?", start, end, previous, start, tenant) { Triple(it.getLong(1), it.getLong(2), it.getLong(3)) }!!
        val purchases = c.one("SELECT count(*),coalesce(sum(amount_minor),0),count(DISTINCT member_id) FROM purchases WHERE tenant_id=? AND created_at>=? AND created_at<=?", tenant, start, end) { Triple(it.getLong(1), it.getLong(2), it.getLong(3)) }!!
        val repeat = c.one("SELECT count(*) FROM (SELECT member_id FROM purchases WHERE tenant_id=? AND created_at>=? AND created_at<=? GROUP BY member_id HAVING count(*)>=2) p", tenant, start, end) { it.getLong(1) }!!
        val prior = c.one("SELECT count(*),coalesce(sum(amount_minor),0) FROM purchases WHERE tenant_id=? AND created_at>=? AND created_at<?",tenant,previous,start) { it.getLong(1) to it.getLong(2) }!!
        obj("days" to days, "from" to start.toInstant(), "through" to end.toInstant(), "fromDate" to date.minusDays(days.toLong() - 1).toString(), "throughDate" to date.toString(), "totalClients" to counts.first, "newClients" to counts.second, "previousNewClients" to counts.third,
            "growthPercent" to if (counts.third == 0L) null else (counts.second - counts.third) * 100.0 / counts.third,
            "purchases" to purchases.first, "salesMinor" to purchases.second, "activeClients" to purchases.third, "repeatClients" to repeat,
            "previousPurchases" to prior.first, "previousSalesMinor" to prior.second,
            "previousFromDate" to date.minusDays(days.toLong()*2-1).toString(), "previousThroughDate" to date.minusDays(days.toLong()).toString(),
            "branches" to c.rows("""
                SELECT b.id,b.name,coalesce(p.purchases,0),coalesce(p.sales,0),coalesce(p.clients,0),coalesce(r.claims,0)
                FROM branches b LEFT JOIN (
                    SELECT branch_id,count(*) AS purchases,sum(amount_minor) AS sales,count(DISTINCT member_id) AS clients
                    FROM purchases WHERE tenant_id=? AND created_at>=? AND created_at<=? GROUP BY branch_id
                ) p ON p.branch_id=b.id LEFT JOIN (
                    SELECT confirmed_branch_id,count(*) AS claims FROM redemptions
                    WHERE tenant_id=? AND status='CONSUMED' AND consumed_at>=? AND consumed_at<=? GROUP BY confirmed_branch_id
                ) r ON r.confirmed_branch_id=b.id WHERE b.tenant_id=? ORDER BY coalesce(p.sales,0) DESC,b.name,b.id LIMIT 50
            """.trimIndent(),tenant,start,end,tenant,start,end,tenant) { obj("id" to it.getString(1),"name" to it.getString(2),"purchases" to it.getLong(3),"salesMinor" to it.getLong(4),"clients" to it.getLong(5),"redemptions" to it.getLong(6)) },
            "detailedPurchases" to c.one("SELECT count(*) FROM purchases WHERE tenant_id=? AND created_at>=? AND created_at<=? AND jsonb_array_length(items)>0",tenant,start,end) { it.getLong(1) },
            "categories" to c.rows("""
                SELECT min(item->>'group') AS category,sum((item->>'quantity')::bigint) AS units
                FROM purchases p CROSS JOIN LATERAL jsonb_array_elements(p.items) item
                WHERE p.tenant_id=? AND p.created_at>=? AND p.created_at<=? AND coalesce(item->>'group','')<>''
                GROUP BY lower(item->>'group') ORDER BY units DESC,category LIMIT 8
            """.trimIndent(),tenant,start,end) { obj("name" to it.getString(1),"units" to it.getLong(2)) },
            "topRewards" to c.rows("""
                SELECT reward_id,(array_agg(reward_name ORDER BY consumed_at DESC,id DESC))[1],count(*) AS claims
                FROM redemptions WHERE tenant_id=? AND status='CONSUMED' AND consumed_at>=? AND consumed_at<=?
                GROUP BY reward_id ORDER BY claims DESC,reward_id LIMIT 8
            """.trimIndent(),tenant,start,end) { obj("id" to it.getString(1),"name" to it.getString(2),"claims" to it.getLong(3)) },
            "repeatRate" to if (purchases.third == 0L) 0.0 else repeat * 100.0 / purchases.third,
            "redemptions" to c.one("SELECT count(*) FROM redemptions WHERE tenant_id=? AND status='CONSUMED' AND consumed_at>=? AND consumed_at<=?", tenant, start, end) { it.getLong(1) },
            "daily" to c.rows("SELECT (created_at AT TIME ZONE ?)::date AS day,count(*) AS purchases,count(DISTINCT member_id) AS clients,sum(amount_minor) AS sales FROM purchases WHERE tenant_id=? AND created_at>=? AND created_at<=? GROUP BY day ORDER BY day", zone, tenant, start, end) { obj("day" to it.getDate(1).toString(), "purchases" to it.getLong(2), "clients" to it.getLong(3), "salesMinor" to it.getLong(4)) })
    }
}
