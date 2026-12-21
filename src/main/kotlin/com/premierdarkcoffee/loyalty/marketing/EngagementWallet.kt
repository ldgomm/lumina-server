package com.premierdarkcoffee.loyalty.marketing

import com.premierdarkcoffee.loyalty.fidelity.goalJoin
import com.premierdarkcoffee.loyalty.fidelity.effectiveGoal
import com.premierdarkcoffee.loyalty.fidelity.goalDetails
import com.premierdarkcoffee.loyalty.fidelity.memberGoalFields
import com.premierdarkcoffee.loyalty.access.Member
import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.application.body
import com.premierdarkcoffee.loyalty.application.io
import com.premierdarkcoffee.loyalty.application.key
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.fidelity.rewardBenefitDescription
import com.premierdarkcoffee.loyalty.shared.Program
import com.premierdarkcoffee.loyalty.shared.id
import com.premierdarkcoffee.loyalty.shared.json
import com.premierdarkcoffee.loyalty.shared.obj
import com.premierdarkcoffee.loyalty.shared.text
import com.premierdarkcoffee.loyalty.wallet.WalletPass
import com.premierdarkcoffee.loyalty.wallet.presentation.WalletJourney
import com.premierdarkcoffee.loyalty.wallet.presentation.googleWalletTemplate
import com.premierdarkcoffee.loyalty.wallet.presentation.usesIndividualStamps
import com.premierdarkcoffee.loyalty.wallet.presentation.walletEarningRules
import com.premierdarkcoffee.loyalty.wallet.providers.walletLogo

import kotlinx.serialization.json.*
import java.sql.Connection
import java.sql.ResultSet
import java.sql.Timestamp
import java.time.Instant
import java.time.ZoneId
import java.awt.RenderingHints
import java.awt.image.BufferedImage
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import javax.imageio.ImageIO

// Read both columns from one row version, including when a design is published during a refresh.
private fun versionedDesign(c: Connection, tenant: String): Pair<Int, WalletDesign> =
    c.one("SELECT version,config::text FROM wallet_designs WHERE tenant_id=?", tenant) {
        it.getInt(1) to json.decodeFromString<WalletDesign>(it.getString(2))
    } ?: (0 to WalletDesign())

fun walletDesign(c: Connection, tenant: String): WalletDesign = versionedDesign(c, tenant).second
fun WalletPass.design(): WalletDesign =
    snapshot["design"]?.let { json.decodeFromJsonElement<WalletDesign>(it) } ?: WalletDesign()
// Fifty fractional digits distinguish progress even for two near-equal BIGINT ratios before LIMIT.
internal const val rewardProgressOrder = """
    least(coalesce(b.available,0),$effectiveGoal)::numeric(80,50)/$effectiveGoal DESC,
    CASE WHEN r.id=? AND r.program_id=? THEN 0 ELSE 1 END,
    CASE WHEN r.program_id=? THEN 0 ELSE 1 END, r.program_id,$effectiveGoal,r.id
"""
private fun <T> orderedWalletRewards(c: Connection, member: Member, programId: String?, rewardId: String?, limit: Int, read: (ResultSet) -> T): List<T> =
    c.rows("""
        SELECT r.id,r.name,$memberGoalFields,r.program_id,r.benefit,p.kind,coalesce(b.available,0) AS available,
               coalesce(v.config->>'walletProgressMode','AUTOMATIC') AS wallet_progress_mode
        FROM rewards r JOIN programs p ON p.tenant_id=r.tenant_id AND p.id=r.program_id
        JOIN program_versions v ON v.tenant_id=p.tenant_id AND v.program_id=p.id AND v.version=p.current_version
        LEFT JOIN balances b ON b.tenant_id=r.tenant_id AND b.program_id=r.program_id AND b.member_id=?
        $goalJoin
        WHERE r.tenant_id=? AND r.active AND p.id IN (SELECT id FROM customer_programs WHERE tenant_id=p.tenant_id)
        ORDER BY $rewardProgressOrder LIMIT ?
    """.trimIndent(), member.id, member.tenant, rewardId, programId, programId, limit, read = read)

/** Captured after the ledger entries, in the transaction that creates the receipt. */
internal fun receiptWalletReward(c: Connection, member: Member): JsonObject? {
    val preferred = c.one("SELECT config->>'featuredProgramId', config->>'featuredRewardId' FROM wallet_designs WHERE tenant_id=?", member.tenant) {
        it.getString(1) to it.getString(2)
    }
    return orderedWalletRewards(c, member, preferred?.first, preferred?.second, 1) { row ->
        JsonObject(row.goalDetails(row.getLong("available")) + obj("id" to row.getString("id"), "name" to row.getString("name"), "kind" to row.getString("kind"),
            "goal" to row.getLong("cost"), "available" to row.getString("available"),
            "walletProgressMode" to row.getString("wallet_progress_mode"), "requiresPurchase" to (row.getString("benefit") != null)))
    }.firstOrNull()
}

fun walletEngagement(c:Connection,member:Member,at:Instant,canOperate:Boolean=true):JsonObject {
    val (version,design) = versionedDesign(c,member.tenant)
    val (zone, currency) = c.one("SELECT timezone,currency FROM tenants WHERE id=?",member.tenant) {
        ZoneId.of(it.getString(1)) to it.getString(2)
    }!!
    val preferences=c.one("SELECT birthday,marketing_consent FROM member_preferences WHERE tenant_id=? AND member_id=?",member.tenant,member.id){CustomerPreferences(it.getString(1),it.getBoolean(2))}?:CustomerPreferences()
    val progress=orderedWalletRewards(c, member, design.featuredProgramId, design.featuredRewardId, 20) {
        val available=it.getLong("available");val cost=it.getLong("cost");val remaining=maxOf(0,cost-available)
        val message = when {
            !canOperate -> "Canjes pausados. Tu saldo se conserva."
            remaining == 0L -> "Ya puedes canjear: ${it.getString("name")}"
            else -> WalletJourney(available, cost, it.getString("kind"), currency).guidance
        }
        val reward = JsonObject(it.goalDetails(available) + obj("id" to it.getString("id"),"name" to it.getString("name"),"programId" to it.getString("program_id"),"goal" to cost,"available" to available,"remaining" to remaining,"kind" to it.getString("kind"),"message" to message,"benefitText" to rewardBenefitDescription(it.getString("benefit"))))
        if (it.getString("kind") == "STAMPS") JsonObject(reward + obj("walletProgressMode" to it.getString("wallet_progress_mode"))) else reward
    }
    val announcements=mutableListOf<JsonObject>()
    if(canOperate && preferences.marketingConsent){
        val day = at.atZone(zone).toLocalDate()
        if(preferences.celebrates(day))birthdayAnnouncement(c,member,design,day,at)?.let { announcements += it }
        announcements+=c.rows("SELECT id,title,body FROM customer_events WHERE tenant_id=? AND active AND starts_at<=? AND ends_at>? ORDER BY starts_at DESC,id LIMIT 4",member.tenant,Timestamp.from(at),Timestamp.from(at)){obj("id" to it.getString(1),"title" to it.getString(2),"body" to it.getString(3))}
    }
    val earningRules=if(!canOperate)emptyList() else c.rows("SELECT p.id,v.config::text FROM customer_programs p JOIN program_versions v ON v.tenant_id=p.tenant_id AND v.program_id=p.id AND v.version=p.current_version WHERE p.tenant_id=? ORDER BY p.id",member.tenant){
        val program=json.decodeFromString<Program>(it.getString(2))
        obj("programId" to it.getString(1),"programName" to program.name,"kind" to program.kind.name,"text" to walletEarningRules(program,currency,zone))
    }
    return obj("design" to json.parseToJsonElement(json.encodeToString(design)),"designVersion" to version,"rewardProgress" to progress,"announcements" to announcements,"earningRules" to earningRules)
}
fun WalletPass.googleBrand(origin:String):JsonObject {
    val design=design();val name=design.displayName.ifBlank{snapshot.getValue("businessName").jsonPrimitive.content}
    val logo=if(design.logoPng==null)"$origin/wallet/logo.png" else "$origin/wallet/brand/${snapshot.getValue("slug").jsonPrimitive.content}/logo.png?v=${Security.hash(design.logoPng).take(16)}"
    // Google requires resubmitting the review state when an approved class changes.
    return obj("classTemplateInfo" to googleWalletTemplate(design.composition,design.frontFocus),"reviewStatus" to "UNDER_REVIEW","programName" to name,"hexBackgroundColor" to design.background,"programLogo" to obj("sourceUri" to obj("uri" to logo),"contentDescription" to obj("defaultValue" to obj("language" to "es","value" to name))))
}
fun WalletPass.progressFields():List<JsonObject> = snapshot["rewardProgress"]?.jsonArray.orEmpty().map { value ->
    val p=value.jsonObject;val goal=p.getValue("goal").jsonPrimitive.long;val amount=p.getValue("available").jsonPrimitive.long
    val stamps=if(usesIndividualStamps(p.getValue("kind").jsonPrimitive.content,goal,p["walletProgressMode"]?.jsonPrimitive?.contentOrNull)) "\n"+design().detailStampSymbol.repeat(minOf(amount,goal).toInt())+"○".repeat(maxOf(0,goal-amount).toInt()) else ""
    val field=obj("key" to "reward_${p.getValue("id").jsonPrimitive.content}","label" to p.getValue("name"),"value" to (p.getValue("message").jsonPrimitive.content+stamps))
    // Account progress only; birthday and marketing text never use an Apple change message.
    if(snapshot["canOperate"]?.jsonPrimitive?.booleanOrNull!=false && p.getValue("remaining").jsonPrimitive.long<=1 && p.getValue("kind").jsonPrimitive.content=="STAMPS")JsonObject(field+obj("changeMessage" to "%@"))else field
}
fun WalletPass.announcementFields():List<JsonObject> = snapshot["announcements"]?.jsonArray.orEmpty().map{val a=it.jsonObject;obj("key" to "notice_${a.getValue("id").jsonPrimitive.content}","label" to a.getValue("title"),"value" to a.getValue("body"))}
fun WalletPass.brandLogo(scale:Int):ByteArray {
    val data=design().logoPng?:return walletLogo(36*scale)
    val input=ImageIO.read(ByteArrayInputStream(validateWalletLogo(data)))
    val ratio=minOf(160.0*scale/input.width,36.0*scale/input.height)
    val result=BufferedImage(maxOf(1,(input.width*ratio).toInt()),maxOf(1,(input.height*ratio).toInt()),BufferedImage.TYPE_INT_ARGB)
    val g=result.createGraphics();try{g.setRenderingHint(RenderingHints.KEY_INTERPOLATION,RenderingHints.VALUE_INTERPOLATION_BICUBIC);g.drawImage(input,0,0,result.width,result.height,null)}finally{g.dispose()}
    return ByteArrayOutputStream().also{ImageIO.write(result,"png",it)}.toByteArray()
}
