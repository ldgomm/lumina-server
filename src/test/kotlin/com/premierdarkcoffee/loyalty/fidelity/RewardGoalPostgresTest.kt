package com.premierdarkcoffee.loyalty.fidelity

import com.premierdarkcoffee.loyalty.access.Member
import com.premierdarkcoffee.loyalty.access.Staff
import com.premierdarkcoffee.loyalty.application.key
import com.premierdarkcoffee.loyalty.businesses.identity
import com.premierdarkcoffee.loyalty.infrastructure.persistence.Database
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.marketing.Benefit
import com.premierdarkcoffee.loyalty.marketing.PurchaseItem
import com.premierdarkcoffee.loyalty.marketing.receiptQuote
import com.premierdarkcoffee.loyalty.shared.Confirm
import com.premierdarkcoffee.loyalty.shared.GoalDecision
import com.premierdarkcoffee.loyalty.shared.GoalPreview
import com.premierdarkcoffee.loyalty.shared.Kind
import com.premierdarkcoffee.loyalty.shared.NewBranch
import com.premierdarkcoffee.loyalty.shared.NewStaff
import com.premierdarkcoffee.loyalty.shared.NewTenant
import com.premierdarkcoffee.loyalty.shared.Problem
import com.premierdarkcoffee.loyalty.shared.Program
import com.premierdarkcoffee.loyalty.shared.ProgramChange
import com.premierdarkcoffee.loyalty.shared.Purchase
import com.premierdarkcoffee.loyalty.shared.Reserve
import com.premierdarkcoffee.loyalty.shared.Reward
import com.premierdarkcoffee.loyalty.shared.id
import com.premierdarkcoffee.loyalty.shared.json
import com.premierdarkcoffee.loyalty.wallet.CounterRedemption
import com.premierdarkcoffee.loyalty.wallet.WalletCipher
import com.premierdarkcoffee.loyalty.wallet.WalletEnrollment
import com.premierdarkcoffee.loyalty.wallet.WalletPass
import com.premierdarkcoffee.loyalty.wallet.WalletService
import com.premierdarkcoffee.loyalty.wallet.enrollWithoutPassword
import com.premierdarkcoffee.loyalty.wallet.presentation.journey
import com.premierdarkcoffee.loyalty.wallet.providers.appleExperienceFields
import com.premierdarkcoffee.loyalty.wallet.providers.googleExperienceFields
import com.premierdarkcoffee.loyalty.wallet.redeemAtCounter
import com.premierdarkcoffee.loyalty.wallet.summary

import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.serialization.json.*
import org.junit.jupiter.api.*
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.sql.Timestamp
import java.time.*
import java.util.Base64
import java.util.concurrent.*
import kotlin.test.*

/** Existing business scenarios that explicitly choose the new cost for future redemptions. */
internal fun LoyaltyService.applyNewGoal(owner:Staff, input:Reward, reward:String, version:Int):JsonObject {
    val preview = goalImpact(owner,reward,GoalPreview(version,input.cost))
    return saveReward(owner,input,reward,version,GoalDecision(false,preview.getValue("impact").jsonPrimitive.content))
}

@Tag("postgres") @TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RewardGoalPostgresTest {
    private val url = requireNotNull(System.getenv("TEST_DATABASE_URL"))
    private val user = System.getenv("TEST_DATABASE_USER") ?: "postgres"
    private val password = System.getenv("TEST_DATABASE_PASSWORD") ?: ""
    private val schema = "goal_" + id().replace("-", "")
    private val at = Instant.parse("2026-11-08T12:00:00Z")
    private lateinit var db: Database
    private lateinit var service: LoyaltyService
    private lateinit var wallet: WalletService
    @BeforeAll fun setup() {
        DriverManager.getConnection(url,user,password).use { it.createStatement().use { s -> s.execute("CREATE SCHEMA $schema") } }
        db = Database(HikariDataSource(HikariConfig().apply {
            jdbcUrl=url;username=user;this.password=this@RewardGoalPostgresTest.password
            maximumPoolSize=(System.getenv("TEST_DATABASE_POOL_SIZE") ?: "10").toInt()
            connectionInitSql="SET search_path TO ${this@RewardGoalPostgresTest.schema}"
        }))
        db.migrate();service=LoyaltyService(db,"reward-goal-test-pepper-long-enough",Clock.fixed(at,ZoneOffset.UTC))
        wallet=WalletService(service,"https://example.test",WalletCipher(Base64.getEncoder().encodeToString(ByteArray(32){6})))
    }
    @AfterAll fun cleanup() {
        if (::db.isInitialized) db.close()
        DriverManager.getConnection(url,user,password).use { it.createStatement().use { s -> s.execute("DROP SCHEMA $schema CASCADE") } }
    }
    private fun JsonObject.str(k:String)=getValue(k).jsonPrimitive.content
    private fun JsonObject.num(k:String)=getValue(k).jsonPrimitive.long
    private data class F(val owner:Staff,val member:Member,val branch:String,val program:String,val reward:String,val input:Reward)
    private fun fixture(kind:Kind=Kind.POINTS,goal:Long=100,benefit:Benefit?=null):F {
        val slug="goal-"+id().take(12);val tenant=service.createTenant(NewTenant("Metas",slug));val owner=service.staff(tenant.str("ownerToken"))
        val branch=service.newBranch(owner,NewBranch("Centro","C")).str("id")
        val program=service.newProgram(owner,Program("Promoción",kind,cashbackBps=500,productGroup=benefit?.group ?: "",countUnits=kind==Kind.STAMPS)).str("id")
        val member=service.member(service.enrollWithoutPassword(slug,WalletEnrollment("Cliente de prueba","DEMO10001",true, phone = "0991234567")).str("token"))
        val input=Reward(program,"Premio",goal,benefit=benefit)
        return F(owner,member,branch,program,service.saveReward(owner,input).str("id"),input)
    }
    private fun earn(f:F,amount:Long)=service.purchase(f.owner,Purchase(f.member.id,f.branch,id(),amount,"USD"),id())
    private fun balance(f:F)=db.tx { c -> c.one("SELECT available FROM balances WHERE tenant_id=? AND member_id=? AND program_id=?",f.owner.tenant,f.member.id,f.program){it.getLong(1)} ?: 0L }
    private fun count(f:F,table:String)=db.tx { c -> c.one("SELECT count(*) FROM $table WHERE tenant_id=?",f.owner.tenant){it.getLong(1)}!! }
    private fun current(f:F)=service.dashboard(f.owner).getValue("rewards").jsonArray.first{it.jsonObject.str("id")==f.reward}.jsonObject
    private fun request(f:F)=CounterRedemption(f.member.id,f.branch,f.reward,service.card(f.member).getValue("member").jsonObject.num("revision"),1,true,true)
    private fun preview(f:F,cost:Long,version:Int=1)=service.goalImpact(f.owner,f.reward,GoalPreview(version,cost))
    private fun edit(f:F,cost:Long,version:Int=1,protect:Boolean=false):JsonObject {
        val decision = if (cost>current(f).num("cost") && cost<=1_000_000_000)
            GoalDecision(protect,preview(f,cost,version).str("impact")) else null
        return service.saveReward(f.owner,f.input.copy(cost=cost),f.reward,version,decision)
    }
    private fun memberReward(f:F)=service.card(f.member).getValue("rewards").jsonArray.first { it.jsonObject.str("id")==f.reward }.jsonObject
    private fun use(f:F,version:Int)=service.redeemAtCounter(f.owner,request(f).copy(expectedRewardVersion=version),id())
    private fun stamps(f:F,units:Int)=service.purchase(f.owner,Purchase(f.member.id,f.branch,id(),units*100L,"USD",
        listOf(PurchaseItem("Café","café",units,100))),id())
    private fun assertNative(pass:WalletPass,summary:String) {
        assertTrue(pass.appleExperienceFields().toString().contains(summary))
        assertTrue(pass.googleExperienceFields().toString().contains(summary))
    }
    @Test fun `sequential points goal queues both providers preserving identity ledger and other business`() {
        val f=fixture();val other=fixture();earn(f,15000)
        val before=wallet.materialize(f.member);val untouched=wallet.materialize(other.member)
        // Bind fictional IDs without signing, sending push messages or contacting either provider.
        db.tx { c -> c.exec("UPDATE wallet_passes SET apple_type='pass.test',google_id='issuer.object',google_class='issuer.class' WHERE serial=?",before.serial) }
        val bound=wallet.materialize(f.member);val ledger=count(f,"ledger");val purchases=count(f,"purchases")
        val wake=db.tx { c -> c.rows("SELECT provider,wake_revision FROM wallet_delivery WHERE serial=? ORDER BY provider",before.serial){it.getString(1) to it.getLong(2)} }
        val stale=request(f);assertEquals(2,edit(f,200).num("version"))
        assertTrue(db.tx { c -> c.one("SELECT next_scan_at<=? FROM wallet_passes WHERE serial=?",Timestamp.from(at),before.serial){it.getBoolean(1)} }!!)
        assertFalse(db.tx { c -> c.one("SELECT next_scan_at<=? FROM wallet_passes WHERE serial=?",Timestamp.from(at),untouched.serial){it.getBoolean(1)} }!!)
        val after=wallet.materialize(f.member)
        assertEquals(before.serial,after.serial);assertEquals(before.token,after.token);assertEquals(bound.googleId,after.googleId);assertEquals(bound.googleClass,after.googleClass);assertEquals(bound.appleType,after.appleType)
        assertEquals(before.snapshot["cardCode"],after.snapshot["cardCode"]);assertTrue(after.tag>before.tag)
        assertEquals(150,balance(f));assertEquals(50,after.journey()!!.remaining);assertNative(after,"150 de 200 puntos")
        val now=db.tx { c -> c.rows("SELECT provider,wake_revision FROM wallet_delivery WHERE serial=? ORDER BY provider",before.serial){it.getString(1) to it.getLong(2)} }
        assertEquals(listOf("APPLE","GOOGLE"),now.map{it.first});assertTrue(now.zip(wake).all{(a,b)->a.second>b.second})
        assertEquals("REWARD_CHANGED",assertFailsWith<Problem>{service.redeemAtCounter(f.owner,stale,id())}.code)
        assertEquals(ledger,count(f,"ledger"));assertEquals(purchases,count(f,"purchases"));assertEquals(100,current(other).num("cost"))
        edit(f,50,2);assertEquals(0,wallet.materialize(f.member).journey()!!.remaining);assertEquals(150,balance(f))
    }
    @Test fun `sequential discount goal changes invalidate quote and keep discount conditions`() {
        val f=fixture(Kind.STAMPS,4,Benefit(5000,"café"))
        service.purchase(f.owner,Purchase(f.member.id,f.branch,id(),1500,"USD",listOf(PurchaseItem("Café","café",5,300))),id())
        val revision=service.card(f.member).getValue("member").jsonObject.num("revision")
        val purchase=Purchase(f.member.id,f.branch,id(),150,"USD",listOf(PurchaseItem("Café","café",1,300)),rewardId=f.reward,expectedRevision=revision,expectedRewardVersion=1,identityVerified=true,customerConfirmed=true)
        assertEquals(150,service.receiptQuote(f.owner,purchase).num("discountMinor"))
        edit(f,7);assertEquals(5,balance(f));assertNative(wallet.materialize(f.member),"5 de 7 sellos")
        assertEquals("REWARD_CHANGED",assertFailsWith<Problem>{service.purchase(f.owner,purchase,id())}.code)
        assertEquals("INSUFFICIENT_BALANCE",assertFailsWith<Problem>{service.receiptQuote(f.owner,purchase.copy(expectedRewardVersion=2))}.code)
        assertEquals(json.encodeToJsonElement(f.input.benefit),current(f)["benefit"])
        edit(f,3,2);service.purchase(f.owner,purchase.copy(expectedRewardVersion=3),id());assertEquals(2,balance(f))
    }
    @Test fun `sequential cashback meta preserves cents and paused programs stay hidden`() {
        val f=fixture(Kind.CASHBACK,500);earn(f,15000);val before=wallet.materialize(f.member)
        edit(f,1025);val pass=wallet.materialize(f.member)
        assertEquals(750,balance(f));assertEquals(275,pass.journey()!!.remaining);assertNative(pass,"7.50 de 10.25 USD")
        service.editProgram(f.owner,f.program,ProgramChange(1,Program("Promoción",Kind.CASHBACK,active=false,cashbackBps=500)))
        edit(f,2000,2);val paused=wallet.materialize(f.member)
        assertEquals(before.serial,paused.serial);assertTrue(paused.snapshot.getValue("rewardProgress").jsonArray.isEmpty());assertEquals(750,balance(f))
        service.editProgram(f.owner,f.program,ProgramChange(2,Program("Promoción",Kind.CASHBACK,cashbackBps=500)))
        assertNative(wallet.materialize(f.member),"7.50 de 20.00 USD")
    }
    @Test fun `sequential existing reservations and consumed receipts retain original cost`() {
        val f=fixture();earn(f,40000);val used=service.redeemAtCounter(f.owner,request(f),id())
        val hold=service.reserve(f.member,Reserve(f.reward),id());assertEquals(200,balance(f))
        edit(f,200);val key=id();val confirmed=service.confirm(f.owner,Confirm(hold.str("token"),f.branch),key)
        assertEquals(confirmed.str("receipt"),service.confirm(f.owner,Confirm(hold.str("token"),f.branch),key).str("receipt"))
        val rows=db.tx { c -> c.rows("SELECT id,cost,reward_version,status FROM redemptions WHERE tenant_id=?",f.owner.tenant){listOf(it.getString(1),it.getLong(2),it.getInt(3),it.getString(4))} }
        assertEquals(2,rows.size);assertTrue(rows.all{it[1]==100L && it[2]==1 && it[3]=="CONSUMED"});assertTrue(rows.any{it[0]==used.str("receipt")});assertEquals(200,balance(f))
    }
    @Test fun `sequential goal edits enforce versions permissions bounds tenant and preserve other rewards`() {
        val f=fixture();val other=fixture();val sibling=service.saveReward(f.owner,f.input.copy(name="Alternativa",cost=300)).str("id")
        val cashier=service.staff(service.newStaff(f.owner,NewStaff("CASHIER",f.branch)).str("token"))
        assertEquals(403,assertFailsWith<Problem>{service.saveReward(cashier,f.input.copy(cost=200),f.reward,1)}.status)
        assertEquals(404,assertFailsWith<Problem>{service.saveReward(other.owner,f.input.copy(cost=200),f.reward,1)}.status)
        for (cost in listOf(0L,-1L,1000000001L)) assertEquals("INVALID_COST",assertFailsWith<Problem>{edit(f,cost)}.code)
        edit(f,200);assertEquals("VERSION_CONFLICT",assertFailsWith<Problem>{edit(f,400)}.code);assertEquals(200,current(f).num("cost"))
        assertEquals(300,service.dashboard(f.owner).getValue("rewards").jsonArray.first{it.jsonObject.str("id")==sibling}.jsonObject.num("cost"))
        assertEquals(2,db.tx{c->c.one("SELECT count(*) FROM reward_versions WHERE tenant_id=? AND reward_id=?",f.owner.tenant,f.reward){it.getLong(1)}})
    }
    private fun parallel(first:()->JsonObject,second:()->JsonObject):List<Any> {
        val executor=Executors.newFixedThreadPool(2);val barrier=CyclicBarrier(2)
        return try { listOf(first,second).map { work -> executor.submit<Any>{barrier.await(10,TimeUnit.SECONDS);try{work()}catch(e:Problem){e}} }.map{it.get(40,TimeUnit.SECONDS)} } finally { executor.shutdownNow() }
    }
    @Test fun `concurrent editors create a single next version`() {
        val f=fixture();val results=parallel({edit(f,200)},{edit(f,300)})
        assertEquals(1,results.count{it is JsonObject});assertEquals("VERSION_CONFLICT",results.filterIsInstance<Problem>().single().code)
        assertEquals(2,current(f).num("version"));assertTrue(current(f).num("cost") in setOf(200L,300L))
    }
    @Test fun `concurrent edit and counter redemption never debit an unreviewed cost`() {
        val f=fixture();earn(f,20000);wallet.materialize(f.member);val input=request(f)
        val results=parallel({edit(f,200)},{service.redeemAtCounter(f.owner,input,id())})
        if (results[0] is Problem) {
            assertEquals("GOAL_IMPACT_CHANGED",(results[0] as Problem).code)
            assertIs<JsonObject>(results[1]);assertEquals(100,balance(f));assertEquals(100,current(f).num("cost"))
            return
        }
        assertIs<JsonObject>(results[0]);val redemption=results[1]
        if (redemption is Problem) { assertEquals("REWARD_CHANGED",redemption.code);assertEquals(200,balance(f));assertEquals(0,count(f,"redemptions")) }
        else { assertIs<JsonObject>(redemption);assertEquals(100,balance(f));assertEquals(1,count(f,"redemptions")) }
        assertEquals(200,current(f).num("cost"))
    }

    @Test fun `protecting two stamp rewards leaves five stamps and the same native passes`() {
        val f=fixture(Kind.STAMPS,10)
        stamps(f,25)
        val before=wallet.materialize(f.member)
        val review=preview(f,15)
        assertEquals(1,review.num("eligibleCustomers"))
        assertEquals(0,review.num("atRisk"))
        assertEquals("2",review.str("redemptions"))
        assertFalse(review.toString().contains(f.member.id))
        val ledger=count(f,"ledger")
        edit(f,15,protect=true)
        val after=wallet.materialize(f.member)
        assertEquals(25,balance(f));assertEquals(ledger,count(f,"ledger"))
        assertEquals(before.serial,after.serial);assertEquals(before.snapshot["cardCode"],after.snapshot["cardCode"])
        assertEquals(15,current(f).num("cost"));assertEquals(10,memberReward(f).num("cost"))
        assertNative(after,"Meta protegida de 10 sellos para 2 canjes")
        val first=request(f).copy(expectedRewardVersion=2)
        val key=id()
        val receipt=service.redeemAtCounter(f.owner,first,key)
        assertEquals(10,receipt.num("cost"))
        assertEquals(receipt.str("receipt"),service.redeemAtCounter(f.owner,first,key).str("receipt"))
        assertEquals("1",memberReward(f).getValue("protection").jsonObject.str("uses"))
        assertEquals(10,use(f,2).num("cost"));assertEquals(5,balance(f))
        assertFalse("protection" in memberReward(f));assertEquals(15,memberReward(f).num("cost"))
        assertEquals("INSUFFICIENT_BALANCE",assertFailsWith<Problem>{use(f,2)}.code)
        assertNative(wallet.materialize(f.member),"5 de 15 sellos")
    }

    @Test fun `a review is owner only and cannot be reused for another cohort price or tenant`() {
        val f=fixture();val other=fixture()
        val cashier=service.staff(service.newStaff(f.owner,NewStaff("CASHIER",f.branch)).str("token"))
        assertEquals(403,assertFailsWith<Problem>{service.goalImpact(cashier,f.reward,GoalPreview(1,150))}.status)
        assertEquals(404,assertFailsWith<Problem>{service.goalImpact(other.owner,f.reward,GoalPreview(1,150))}.status)
        for (cost in listOf(99L,100L,1_000_000_001L))
            assertEquals("INVALID_COST",assertFailsWith<Problem>{preview(f,cost)}.code)
        val empty=preview(f,150)
        earn(f,9900)
        assertEquals("0",preview(f,150).str("redemptions"))
        earn(f,100)
        val atRisk=preview(f,150)
        assertEquals(1,atRisk.num("atRisk"));assertEquals("1",atRisk.str("redemptions"))
        fun save(review: JsonObject?)=service.saveReward(f.owner,f.input.copy(cost=150),f.reward,1,
            review?.let{GoalDecision(true,it.str("impact"))})
        assertEquals("GOAL_REVIEW_REQUIRED",assertFailsWith<Problem>{save(null)}.code)
        for (stale in listOf(empty,preview(f,200),preview(other,150)))
            assertEquals("GOAL_IMPACT_CHANGED",assertFailsWith<Problem>{save(stale)}.code)
        assertEquals(100,current(f).num("cost"));assertEquals(0,count(f,"reward_goal_credits"))
        earn(f,5000)
        assertEquals("GOAL_IMPACT_CHANGED",assertFailsWith<Problem>{save(atRisk)}.code)
        edit(f,150)
        assertEquals(150,memberReward(f).num("cost"));assertEquals(150,balance(f))
        assertEquals(0,count(other,"reward_goal_credits"))
    }

    @Test fun `successive raises protect only additional full awards and apply the lowest cost first`() {
        val f=fixture()
        earn(f,10500);edit(f,150,protect=true)
        earn(f,14500)
        assertEquals("1",preview(f,200,2).str("redemptions"))
        edit(f,200,2,true)
        earn(f,5000)
        val pass=wallet.materialize(f.member)
        assertEquals(300,balance(f));assertEquals(2,pass.journey()!!.affordableRedemptions)
        assertNative(pass,"Saldo para 2 canjes")
        fun googleCount(p: WalletPass) = p.googleExperienceFields().getValue("secondaryLoyaltyPoints")
            .jsonObject.getValue("balance").jsonObject.str("string")
        assertEquals("2 canjes",googleCount(pass))
        assertEquals(150,memberReward(f).getValue("protection").jsonObject.num("nextCost"))
        assertEquals(100,use(f,3).num("cost"));assertEquals(150,memberReward(f).num("cost"))
        assertEquals("1 canje",googleCount(wallet.materialize(f.member)))
        assertEquals(150,use(f,3).num("cost"));assertEquals(200,memberReward(f).num("cost"))
        assertEquals(50,balance(f))
        assertEquals("150 puntos",googleCount(wallet.materialize(f.member)))
    }

    @Test fun `cashback respects cents and cheaper terms without renewing spent rights`() {
        val f=fixture(Kind.CASHBACK,505)
        earn(f,20300);edit(f,1025,protect=true)
        assertEquals(1015,balance(f))
        assertNative(wallet.materialize(f.member),"Meta protegida de 5.05 USD para 2 canjes")
        edit(f,450,2)
        assertEquals(450,use(f,3).num("cost"))
        edit(f,900,3,false)
        assertEquals(450,use(f,4).num("cost"));assertEquals(115,balance(f))
        assertEquals(900,memberReward(f).num("cost"))
        assertFalse("protection" in memberReward(f))
    }

    @Test fun `cancellation and expiration return a protected reservation once and confirmation consumes it`() {
        val f=fixture()
        earn(f,10000)
        val pending=service.reserve(f.member,Reserve(f.reward),id())
        val review=preview(f,150)
        assertEquals(1,review.num("reserved"))
        assertEquals("0",review.str("redemptions"))
        edit(f,150,protect=true)
        assertEquals(0,balance(f));assertEquals(1,count(f,"reward_goal_holds"))
        service.cancel(f.member,pending.str("id"),id())
        service.cancel(f.member,pending.str("id"),id())
        assertEquals(100,balance(f));assertEquals("1",memberReward(f).getValue("protection").jsonObject.str("uses"))
        val expires=service.reserve(f.member,Reserve(f.reward),id())
        assertEquals(100,expires.num("cost"));assertEquals(0,balance(f))
        db.tx { c -> c.exec("UPDATE redemptions SET expires_at=? WHERE tenant_id=? AND id=?",
            Timestamp.from(at.minusSeconds(1)),f.owner.tenant,expires.str("id")) }
        service.expireBatch()
        assertEquals(100,balance(f));assertEquals(0,count(f,"reward_goal_holds"))
        assertEquals("1",memberReward(f).getValue("protection").jsonObject.str("uses"))
        val last=service.reserve(f.member,Reserve(f.reward),id())
        service.confirm(f.owner,Confirm(last.str("token"),f.branch),id())
        assertEquals(0,count(f,"reward_goal_holds"));assertEquals(0,balance(f))
        assertEquals(150,memberReward(f).num("cost"))
    }

    @Test fun `protected discount quote and checkout consume the same stamps with fixed purchase conditions`() {
        val f=fixture(Kind.STAMPS,4,Benefit(5000,"café"))
        stamps(f,5)
        edit(f,7,protect=true)
        val p=Purchase(f.member.id,f.branch,id(),150,"USD",listOf(PurchaseItem("Café","café",1,300)),
            rewardId=f.reward,expectedRevision=request(f).expectedRevision,expectedRewardVersion=2,
            identityVerified=true,customerConfirmed=true)
        val quote=service.receiptQuote(f.owner,p)
        assertEquals(150,quote.num("discountMinor"));assertEquals(5,balance(f))
        assertEquals(4,memberReward(f).num("cost"))
        val key=id()
        val reviewed=p.copy(expectedEarningReview=quote.str("earningReview"))
        val sale=service.purchase(f.owner,reviewed,key)
        assertEquals(1,balance(f));assertEquals(7,memberReward(f).num("cost"))
        assertEquals(7,sale.getValue("walletReward").jsonObject.num("goal"))
        assertEquals("true",service.purchase(f.owner,reviewed,key).str("replayed"))
        assertEquals(1,count(f,"redemptions"))
    }

    @Test fun `spending on a sibling reward does not mint funds or consume the protected price`() {
        val f=fixture()
        val other=service.saveReward(f.owner,f.input.copy(name="Otra opción",cost=70)).str("id")
        earn(f,12000)
        edit(f,175,protect=true)
        service.redeemAtCounter(f.owner,request(f).copy(rewardId=other),id())
        assertEquals(50,balance(f));assertEquals(100,memberReward(f).num("cost"))
        assertEquals("INSUFFICIENT_BALANCE",assertFailsWith<Problem>{use(f,2)}.code)
        assertEquals("0",memberReward(f).getValue("protection").jsonObject.str("affordable"))
        earn(f,5000)
        assertEquals(100,use(f,2).num("cost"));assertEquals(0,balance(f))
        assertEquals(175,memberReward(f).num("cost"))
    }

    @Test fun `only one counter can redeem a protected unit at the same revision`() {
        val f=fixture()
        earn(f,10000)
        edit(f,180,protect=true)
        val input=request(f).copy(expectedRewardVersion=2)
        val results=parallel({service.redeemAtCounter(f.owner,input,id())},{service.redeemAtCounter(f.owner,input,id())})
        assertEquals(100,results.filterIsInstance<JsonObject>().single().num("cost"))
        assertEquals("CARD_CHANGED",results.filterIsInstance<Problem>().single().code)
        assertEquals(0,balance(f));assertEquals(180,memberReward(f).num("cost"))
        assertEquals(1,count(f,"redemptions"))
    }
}
