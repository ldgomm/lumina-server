package com.premierdarkcoffee.loyalty.wallet.customer

import com.premierdarkcoffee.loyalty.fidelity.goalJoin
import com.premierdarkcoffee.loyalty.fidelity.effectiveGoal
import com.premierdarkcoffee.loyalty.fidelity.goalDetails
import com.premierdarkcoffee.loyalty.fidelity.memberGoalFields
import com.premierdarkcoffee.loyalty.access.Member
import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.fidelity.rewardBenefitDescription
import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.marketing.*
import com.premierdarkcoffee.loyalty.shared.*
import com.premierdarkcoffee.loyalty.wallet.presentation.walletEarningRules
import com.premierdarkcoffee.loyalty.wallet.presentation.usesIndividualStamps
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.sql.Connection
import java.sql.Timestamp
import java.time.Instant
import java.time.ZoneId

/**
 * The collection ID is taken exclusively from the authenticated device.
 * Card identifiers are collection references, not card codes or member IDs.
 */
private data class Card(
    val id: String, val member: Member, val company: String, val slug: String, val currency: String,
    val zone: ZoneId, val state: String, val revision: Long, val holder: String,
    val preferences: CustomerPreferences, val design: WalletDesign, val designVersion: Int, val logo: Boolean, val favorite: Boolean
)

private fun Connection.cards(wallet: String, only: String? = null) = rows("""
    SELECT c.id,c.tenant_id,c.member_id,c.favorite,t.name AS company,t.slug,t.currency,t.timezone,a.state,
           m.revision,m.name AS holder,p.birthday,p.marketing_consent,(d.config::jsonb - 'logoPng')::text AS design,
           d.version AS design_version,(d.config->>'logoPng' IS NOT NULL) AS has_logo
    FROM customer_wallet_cards c JOIN members m ON m.tenant_id=c.tenant_id AND m.id=c.member_id
    JOIN tenants t ON t.id=c.tenant_id
    JOIN business_access a ON a.tenant_id=c.tenant_id
    LEFT JOIN member_preferences p ON p.tenant_id=m.tenant_id AND p.member_id=m.id
    LEFT JOIN wallet_designs d ON d.tenant_id=t.id
    WHERE c.wallet_id=? AND m.removed_at IS NULL AND (?::text IS NULL OR c.id=?)
    ORDER BY c.favorite DESC,c.added_at DESC,c.id
""", wallet, only, only) { r ->
    Card(r.getString("id"), Member(r.getString("tenant_id"), r.getString("member_id")),
        r.getString("company"), r.getString("slug"), r.getString("currency"), ZoneId.of(r.getString("timezone")),
        r.getString("state"), r.getLong("revision"), r.getString("holder"),
        CustomerPreferences(r.getString("birthday"), r.getBoolean("marketing_consent")),
        r.getString("design")?.let { json.decodeFromString<WalletDesign>(it) } ?: WalletDesign(),
        r.getInt("design_version"), r.getBoolean("has_logo"), r.getBoolean("favorite"))
}

private fun Connection.card(device: Device, card: String): Card =
    cards(device.wallet, uuid(card)).singleOrNull() ?: missingCard()

// Use the same active promotion view and priority as the native passes. Do not truncate the
// list to the number of rewards that fit on a pass. Keep BIGINT amounts exact for browsers.
private fun rewards(c: Connection, card: Card): List<JsonObject> {
    val design = card.design
    return c.rows("""
        SELECT r.id,r.name,$memberGoalFields,r.program_id,r.benefit,p.kind,p.config->>'name' AS program,
               coalesce(b.available,0) AS balance,coalesce(p.config->>'walletProgressMode','AUTOMATIC') AS mode
        FROM rewards r JOIN customer_programs p ON p.tenant_id=r.tenant_id AND p.id=r.program_id
        LEFT JOIN balances b ON b.tenant_id=r.tenant_id AND b.program_id=r.program_id AND b.member_id=?
        $goalJoin
        WHERE r.tenant_id=? AND r.active ORDER BY $rewardProgressOrder
    """, card.member.id, card.member.tenant, design.featuredRewardId, design.featuredProgramId, design.featuredProgramId) { r ->
        val goal = r.getLong("cost")
        val balance = r.getLong("balance")
        JsonObject(r.goalDetails(balance) + obj("id" to r.getString("id"), "name" to r.getString("name"), "program" to r.getString("program"),
            "programId" to r.getString("program_id"), "kind" to r.getString("kind"), "balance" to balance.toString(),
            "goal" to goal.toString(), "remaining" to maxOf(0L, goal - balance).toString(), "mode" to r.getString("mode"),
            "individualStamps" to usesIndividualStamps(r.getString("kind"),goal,r.getString("mode")),
            "conditions" to rewardBenefitDescription(r.getString("benefit"))))
    }
}

private data class CardProgram(val balance: JsonObject, val version: Int, val program: Program)

// Match the native balance fallback when there is no active reward. A preference wins,
// followed by booked balances and finally programs with no ledger entry yet.
private fun programs(c: Connection, card: Card) =
    c.rows("""SELECT p.id,p.current_version,p.config::text,coalesce(b.available,0) AS balance FROM customer_programs p
        LEFT JOIN balances b ON b.tenant_id=p.tenant_id AND b.program_id=p.id AND b.member_id=?
        WHERE p.tenant_id=? ORDER BY CASE WHEN p.id=? THEN 0 WHEN b.program_id IS NOT NULL THEN 1 ELSE 2 END,p.id""",
        card.member.id, card.member.tenant, card.design.featuredProgramId) { r ->
        val program = json.decodeFromString<Program>(r.getString("config"))
        CardProgram(obj("id" to r.getString("id"), "name" to program.name, "kind" to program.kind.name,
            "balance" to r.getString("balance")), r.getInt("current_version"), program)
    }

private fun announcements(c: Connection, card: Card, now: Instant, active: Boolean): List<JsonObject> {
    if (!active || !card.preferences.marketingConsent) return emptyList()
    val day = now.atZone(card.zone).toLocalDate()
    val current = c.rows("""SELECT id,title,body,ends_at FROM customer_events
        WHERE tenant_id=? AND active AND starts_at<=? AND ends_at>? ORDER BY starts_at DESC,id""",
        card.member.tenant, Timestamp.from(now), Timestamp.from(now)) {
        obj("id" to it.getString(1), "title" to it.getString(2), "body" to it.getString(3), "until" to it.instant("ends_at"))
    }
    if (!card.preferences.celebrates(day)) return current
    // Reuse the one greeting selected for this year by either native pass.
    val greeting = birthdayAnnouncement(c, card.member, card.design, day, now) ?: return current
    return listOf(greeting) + current
}

private fun LoyaltyService.activeCard(c: Connection, card: Card, now: Instant): Boolean {
    // Observe billing status without issuing charges, exposing the reason or touching a pass.
    val access = commercial.effective(c, card.member.tenant, obj("state" to card.state), now.atZone(card.zone).toLocalDate())
    return access.getValue("effectiveState").jsonPrimitive.content == "ACTIVE"
}

internal fun LoyaltyService.alertMarks(c: Connection, wallet: String, now: Instant, prizes: Boolean, messages: Boolean): Set<String> {
    // Only evaluate a business on the background path if it has a potential alert.
    val marks = sortedSetOf<String>()
    for (card in c.cards(wallet)) {
        val ids = mutableListOf<String>()
        if (prizes) ids += c.rows("""SELECT r.id FROM rewards r
            JOIN customer_programs p ON p.tenant_id=r.tenant_id AND p.id=r.program_id
            JOIN balances b ON b.tenant_id=p.tenant_id AND b.program_id=p.id AND b.member_id=?
            $goalJoin
            WHERE r.tenant_id=? AND r.active AND b.available>=$effectiveGoal""",card.member.id,card.member.tenant) {
            "reward:"+it.getString(1)
        }
        if (messages && card.preferences.marketingConsent) {
            ids += c.rows("""SELECT id FROM customer_events WHERE tenant_id=? AND active AND starts_at<=? AND ends_at>?""",
                card.member.tenant,Timestamp.from(now),Timestamp.from(now)) { "message:"+it.getString(1) }
            val day = now.atZone(card.zone).toLocalDate()
            if (card.preferences.celebrates(day) && birthdaySettings(c,card.member.tenant,card.design).enabled) {
                ids += "birthday:"+day.year
            }
        }
        if (ids.isNotEmpty() && activeCard(c,card,now)) ids.forEach { marks.add(Security.hash(card.id+":"+it)) }
    }
    return marks
}

private fun LoyaltyService.describe(c: Connection, card: Card, now: Instant, detail: Boolean): JsonObject {
    val active = activeCard(c,card,now)
    val rewards = rewards(c, card)
    val programs = programs(c, card)
    val balances = programs.map { it.balance }
    val branchIds = programs.flatMapTo(mutableSetOf()) { it.program.branchIds }
    val branches = if (!active || branchIds.isEmpty()) emptyMap() else c.rows(
        "SELECT id,name FROM branches WHERE tenant_id=? ORDER BY id", card.member.tenant
    ) { it.getString(1) to it.getString(2) }.filter { it.first in branchIds }.toMap()
    val rewardedPrograms = rewards.mapTo(mutableSetOf()) { it.getValue("programId") }
    val otherBalances = balances.filterNot { it["id"] in rewardedPrograms }
    val first = rewards.firstOrNull() // rewardProgressOrder already ranks all affordable rewards first.
    val news = announcements(c, card, now, active)
    val design = card.design
    val look = design.appearance(if (active) first?.get("kind")?.jsonPrimitive?.content else null)
    val base = obj("id" to card.id, "business" to card.company, "slug" to card.slug, "active" to active,
        "currency" to card.currency, "timezone" to card.zone.id,
        "theme" to obj("name" to design.displayName.ifBlank { card.company }, "background" to look.background,
            "foreground" to look.foreground, "accent" to look.artworkAccent, "symbol" to look.stampSymbol,
            "stampSymbol" to design.detailStampSymbol,
            "logo" to card.logo, "logoVersion" to card.designVersion, "style" to look.artworkStyle, "composition" to look.composition),
        "ready" to if (active) rewards.count { it.getValue("remaining").jsonPrimitive.content == "0" } else 0,
        "highlight" to first, "balance" to if (first != null) null else balances.firstOrNull(),
        "favorite" to card.favorite, "otherBalances" to otherBalances,
        "news" to news.size, "announcements" to news, "rewards" to rewards,
        // Compute the same fingerprint for list and detail, even if only the earning rules,
        // an eligible branch name or the logo changed since the customer's last purchase.
        "snapshot" to Security.hash(listOf(card.id, card.company, card.slug, card.zone, card.currency, active, card.revision,
            design, card.designVersion, card.logo, card.favorite, balances, programs.map { it.version }, branches, rewards, news).joinToString("|")))
    if (!detail) return base
    val rules = programs.sortedBy { it.program.name }.map { (balance, _, program) ->
        JsonObject(balance + obj(
            "rules" to if (active) walletEarningRules(program, card.currency, card.zone).lines().drop(1) else emptyList<String>(),
            "branches" to program.branchIds.mapNotNull { branches[it] }))
    }
    return JsonObject(base + obj("holder" to card.holder, "usage" to design.usage, "welcome" to design.welcome,
        "programs" to rules,
        "preferences" to obj("marketingConsent" to card.preferences.marketingConsent, "birthday" to card.preferences.birthday),
        "revision" to card.revision.toString(), "providers" to wallets.availability()))
}

internal fun LoyaltyService.customerWallet(secret: String?) = db.tx { c ->
    c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
    val now = clock.instant()
    val device = c.device(secret, now) ?: return@tx obj("connected" to false)
    val result = obj("connected" to true, "cards" to c.cards(device.wallet).map { describe(c, it, now, false) })
    if (!device.due(now)) return@tx result
    val other = c.one("""SELECT 1 FROM customer_wallet_devices WHERE wallet_id=? AND id<>?
        AND expires_at>? LIMIT 1""", device.wallet, device.id, Timestamp.from(now)) { true } ?: false
    JsonObject(result + obj("renewal" to obj("until" to device.expires.toString(), "other" to other)))
}

// Acknowledge exactly what was on screen. If a second purchase or a new message
// arrived in the meantime, it must remain eligible for an alert.
internal fun LoyaltyService.viewedCustomerNews(secret: String?, snapshots: List<String>) = db.tx { c ->
    c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
    val now = clock.instant()
    val owner = c.requireDevice(secret,now,true)
    val choices = c.one("SELECT rewards,messages FROM customer_wallet_alerts WHERE device_id=? FOR UPDATE",
        owner.id) { it.getBoolean(1) to it.getBoolean(2) } ?: return@tx obj("viewed" to false)
    val current = c.cards(owner.wallet).map { describe(c,it,now,false).getValue("snapshot").jsonPrimitive.content }
    if (current != snapshots) return@tx obj("viewed" to false)
    val marks = alertMarks(c,owner.wallet,now,choices.first,choices.second)
    c.exec("UPDATE customer_wallet_alerts SET seen=?,revision=?,failures=0 WHERE device_id=?",
        marks.joinToString(","),id(),owner.id)
    obj("viewed" to true)
}

internal fun LoyaltyService.customerCard(secret: String?, key: String) = db.tx { c ->
    c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
    val now = clock.instant()
    describe(c, c.card(c.requireDevice(secret, now), key), now, true)
}

internal fun LoyaltyService.customerQr(secret: String?, key: String): String = db.tx { c ->
    val device = c.requireDevice(secret, clock.instant())
    c.one("""SELECT m.card_code FROM customer_wallet_cards a JOIN members m
        ON m.tenant_id=a.tenant_id AND m.id=a.member_id WHERE a.id=? AND a.wallet_id=? AND m.removed_at IS NULL""",
        uuid(key), device.wallet) { it.getString(1) } ?: missingCard()
}

internal fun LoyaltyService.customerPass(secret: String?, key: String, provider: String): JsonObject {
    fun resolve() = db.tx { c -> c.card(c.requireDevice(secret, clock.instant()), key).member }
    val member = resolve()
    rateLimit("wallet-link:${member.tenant}:${member.id}", 10)
    val response = when (provider) {
        "apple" -> wallets.appleLink(member)
        "google" -> wallets.googleLink(member)
        else -> throw Problem(404, "UNKNOWN_WALLET", "Proveedor de Wallet no válido.")
    }
    // No database locks while talking to a provider. Revalidate a delayed response.
    if (resolve() != member) missingCard()
    return response
}

@Serializable
internal data class CustomerOptIn(val birthday: String? = null, val marketingConsent: Boolean, val revision: String)

internal fun LoyaltyService.customerOptIn(secret: String?, key: String, input: CustomerOptIn) = db.tx { c ->
    val device = c.requireDevice(secret, clock.instant())
    val member = c.card(device, key).member
    val preferences = CustomerPreferences(input.birthday, input.marketingConsent)
    preferences.validate()
    if (preferences.marketingConsent) commercial.requireActive(c, member.tenant)
    lockMember(c, member.tenant, member.id)
    c.requireDevice(secret, clock.instant(), true)
    val fresh = c.card(device, key)
    need(fresh.revision.toString() == input.revision, "CARD_CHANGED", "La tarjeta cambió. Vuelve a abrirla y revisa tus preferencias.", 409)
    if (preferences != fresh.preferences) {
        writePreferences(c, member, preferences)
        changed(c, member.tenant, member.id)
        audit(c, member.tenant, member.id, "CUSTOMER_PREFERENCES_CONFIRMED", member.id)
    }
    obj("ok" to true)
}

/** Stable pages, including transactions with equal timestamps. No staff, receipt, private notes or member IDs. */
internal fun LoyaltyService.customerActivity(secret: String?, card: String, kind: String, before: String?) = db.tx { c ->
    need(kind in setOf("ALL", "PURCHASE", "REWARD"), "INVALID_FILTER", "Elige compras o canjes.")
    need(before == null || before.matches(Regex("[0-9]{20}[a-f0-9]{64}")), "INVALID_PAGE", "Actualiza el historial.")
    c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
    val member = c.card(c.requireDevice(secret, clock.instant()), card).member
    val page = c.rows("""
        WITH events AS (
            SELECT p.created_at AS at,'PURCHASE' AS kind,p.id,p.branch_id,p.amount_minor,p.discount_minor,
                   NULL::text AS name,NULL::bigint AS cost,NULL::text AS unit
            FROM purchases p WHERE p.tenant_id=? AND p.member_id=?
            UNION ALL
            SELECT r.consumed_at,'REWARD',r.id,r.confirmed_branch_id,NULL,NULL,r.reward_name,r.cost,p.kind
            FROM redemptions r JOIN customer_programs p ON r.program_id=p.id AND p.tenant_id=r.tenant_id
            WHERE r.tenant_id=? AND r.member_id=? AND r.status='CONSUMED'
        ), keyed AS (
            SELECT *, (lpad(((extract(epoch FROM at)*1000000)::bigint)::text,20,'0')
                || encode(sha256(convert_to(kind||id,'UTF8')),'hex')) COLLATE "C" AS position_key
            FROM events WHERE (?='ALL' OR kind=?)
        ), page AS (
            SELECT * FROM keyed WHERE (?::text IS NULL OR position_key<?) ORDER BY position_key DESC LIMIT 21
        )
        SELECT e.*,b.name AS branch,
            CASE WHEN e.kind='PURCHASE' THEN (
                SELECT jsonb_agg(jsonb_build_object('program',s.label,'kind',s.unit,'amount',s.total::text) ORDER BY s.label,s.pid)
                FROM (
                    SELECT p.id AS pid,p.config->>'name' AS label,p.kind AS unit,sum(l.delta) AS total
                    FROM ledger l JOIN customer_programs p ON p.tenant_id=l.tenant_id AND p.id=l.program_id
                    WHERE l.tenant_id=? AND l.member_id=? AND (
                        (l.kind='EARN' AND l.reference_id=e.id) OR (l.kind='CORRECTION' AND EXISTS(
                            SELECT 1 FROM purchase_corrections cc WHERE cc.tenant_id=l.tenant_id
                            AND cc.purchase_id=e.id AND cc.id=l.reference_id)))
                    GROUP BY p.id,p.config->>'name',p.kind HAVING sum(l.delta)>0
                ) s
            )::text END AS earned
        FROM page e LEFT JOIN branches b ON b.tenant_id=? AND b.id=e.branch_id ORDER BY e.position_key DESC
    """, member.tenant, member.id, member.tenant, member.id, kind, kind, before, before, member.tenant,
        member.id, member.tenant) { r ->
        r.getString("position_key") to obj("kind" to r.getString("kind"), "at" to r.instant("at"),
            "branch" to r.getString("branch"), "paid" to r.getString("amount_minor"), "saved" to r.getString("discount_minor"),
            "name" to r.getString("name"), "cost" to r.getString("cost"), "unit" to r.getString("unit"),
            "earned" to (r.getString("earned")?.let { json.parseToJsonElement(it) } ?: JsonArray(emptyList())))
    }
    obj("items" to page.take(20).map { it.second }, "next" to if (page.size > 20) page[19].first else null)
}
