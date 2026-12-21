package com.premierdarkcoffee.loyalty.wallet.customer

import com.premierdarkcoffee.loyalty.fidelity.applyNewGoal

import com.premierdarkcoffee.loyalty.access.*
import com.premierdarkcoffee.loyalty.analytics.CustomerRemoval
import com.premierdarkcoffee.loyalty.analytics.removeCustomer
import com.premierdarkcoffee.loyalty.application.loyaltyRoutes
import com.premierdarkcoffee.loyalty.billing.AccessChange
import com.premierdarkcoffee.loyalty.businesses.ManagedBranchChange
import com.premierdarkcoffee.loyalty.businesses.SimplePromotionSetup
import com.premierdarkcoffee.loyalty.businesses.createSimplePromotion
import com.premierdarkcoffee.loyalty.businesses.editManagedBranch
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.marketing.*
import com.premierdarkcoffee.loyalty.notifications.*
import com.premierdarkcoffee.loyalty.shared.*
import com.premierdarkcoffee.loyalty.wallet.*
import com.premierdarkcoffee.loyalty.wallet.artwork.artwork
import com.premierdarkcoffee.loyalty.wallet.presentation.rewardFocus
import com.premierdarkcoffee.loyalty.wallet.providers.appleExperienceFields
import com.premierdarkcoffee.loyalty.wallet.providers.applePosterFields
import com.premierdarkcoffee.loyalty.wallet.providers.googleExperienceFields
import com.premierdarkcoffee.loyalty.wallet.providers.walletLogo
import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.server.config.MapApplicationConfig
import io.ktor.server.testing.testApplication
import kotlinx.serialization.json.*
import org.junit.jupiter.api.*
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.time.*
import java.util.Base64
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.test.*

@Tag("postgres")
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class CustomerWalletPostgresTest {
    private val schema = "pocket_"+id().replace("-", "")
    private val url = requireNotNull(System.getenv("TEST_DATABASE_URL"))
    private val user = System.getenv("TEST_DATABASE_USER") ?: "postgres"
    private val pass = System.getenv("TEST_DATABASE_PASSWORD") ?: ""
    private lateinit var db: Database
    private lateinit var service: LoyaltyService
    private class TestClock(var now: Instant = Instant.parse("2026-12-17T14:00:00Z")) : Clock() {
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId): Clock = Clock.fixed(now, zone)
        override fun instant(): Instant = now
    }
    private lateinit var clock: TestClock
    @BeforeAll fun create() {
        DriverManager.getConnection(url,user,pass).use { it.createStatement().execute("CREATE SCHEMA $schema") }
        db = Database(HikariDataSource(HikariConfig().apply {
            jdbcUrl=url; username=user; password=pass; maximumPoolSize=6
            connectionInitSql="SET search_path TO ${this@CustomerWalletPostgresTest.schema}"
        }))
        db.migrate()
    }
    @BeforeEach fun setup() {
        clock=TestClock()
        service=LoyaltyService(db, Security.token(), clock)
    }
    @AfterAll fun cleanup() {
        if (::db.isInitialized) db.close()
        DriverManager.getConnection(url,user,pass).use { it.createStatement().execute("DROP SCHEMA $schema CASCADE") }
    }
    private fun JsonObject.str(k: String)=getValue(k).jsonPrimitive.content
    private fun JsonObject.list(k: String)=getValue(k).jsonArray.map { it.jsonObject }
    private data class Shop(val slug:String,val staff:Staff,val branch:String,val token:String,val member:Member,
                            val program:String,val reward:String)
    private fun shop(name:String="Café del Río", kind:Kind=Kind.POINTS):Shop {
        val slug="cafe-"+id().take(9)
        val tenant=service.createTenant(NewTenant(name,slug))
        val owner=service.staff(tenant.str("ownerToken"))
        val branch=service.newBranch(owner,NewBranch("Centro","01")).str("id")
        val token=service.enrollWithoutPassword(slug,WalletEnrollment("Camila","DEMO10001",true,phone="0991234567")).str("token")
        val program=service.newProgram(owner,Program("Acumula",kind,cashbackBps=500)).str("id")
        val reward=service.saveReward(owner,Reward(program,"Café gratis",5)).str("id")
        return Shop(slug,owner,branch,token,service.member(token),program,reward)
    }
    private fun save(shop: Shop, session: String?=null) = service.saveCard(session,shop.token,"iPhone")
    private fun Saved.card()=response.str("card")
    private fun Saved.detail()=service.customerCard(cookie,card())
    private fun Saved.summary()=service.customerWallet(cookie).list("cards").single { it.str("id")==card() }
    private fun nativeWallet()=WalletService(service,"https://example.test",
        WalletCipher(Base64.getEncoder().encodeToString(ByteArray(32){7})))
    private fun buy(shop: Shop, amount: Long=2000) =
        service.purchase(shop.staff,Purchase(shop.member.id,shop.branch,id(),amount,"USD"),id())
    private fun code(access: Saved)=service.deviceCode(access.cookie).str("code")
    private fun restore(shop: Shop):String {
        val link=service.issueRestore(shop.staff,RestoreIssue(shop.member.id,"DEVICE_CHANGE",true)).str("path")
        return service.useRestore(shop.slug,RestoreUse(link.substringAfter("#restore="))).str("token")
    }
    private fun denied(status:Int, block:()->Any?)=assertEquals(status,assertFailsWith<Problem>{block()}.status)
    private fun race(block:()->Saved):List<Any> {
        val pool=Executors.newFixedThreadPool(4)
        return try {
            List(4){pool.submit(Callable<Any>{try{block()}catch(e:Problem){e}})}.map { it.get(20,TimeUnit.SECONDS) }
        } finally { pool.shutdownNow() }
    }

    @Test fun `same document in two businesses requires two proofs and keeps balances separate`() {
        val a=shop(); val b=shop("Flor del Valle",Kind.STAMPS)
        val session=save(a)
        assertEquals(1,service.customerWallet(session.cookie).list("cards").size)
        val second=save(b,session.cookie)
        assertNull(second.cookie)
        assertEquals(second.card(),save(b,session.cookie).card())
        buy(a);buy(b)
        val cards=service.customerWallet(session.cookie).list("cards")
        assertEquals(setOf(a.slug,b.slug),cards.map{it.str("slug")}.toSet())
        assertEquals("20",session.detail().list("rewards").single().str("balance"))
        assertEquals("1",service.customerCard(session.cookie,second.card()).list("programs").single().str("balance"))
        val qr=service.customerQr(session.cookie,second.card())
        assertEquals(service.card(b.member).getValue("member").jsonObject.str("cardCode"),qr)
        assertNotEquals(qr,service.customerQr(session.cookie,session.card()))
        for(secret in listOf(a.token,b.token,qr,"DEMO10001","0991234567",a.member.id,b.member.id,a.staff.tenant)) {
            assertFalse(cards.toString().contains(secret))
            assertFalse(session.detail().toString().contains(secret))
        }
    }
    @Test fun `document phone staff token and checkout QR cannot attach or unlock a wallet`() {
        val shop=shop();val session=save(shop)
        for (proof in listOf("DEMO10001","0991234567",shop.member.id,shop.staff.id,
            service.customerQr(session.cookie,session.card()),session.cookie!!)){
            denied(401){service.saveCard(null,proof,"Android")}
        }
        denied(401){service.member(session.cookie!!)}
        assertEquals("false",service.customerWallet(shop.token).str("connected"))
        denied(409){save(shop)}
    }
    @Test fun `cross-wallet access fails for every operation including QR activity preferences and native links`() {
        val a=save(shop()); val b=save(shop("Otra tienda"))
        denied(404){service.customerCard(a.cookie,b.card())}
        denied(404){service.customerQr(a.cookie,b.card())}
        denied(404){service.customerActivity(a.cookie,b.card(),"ALL",null)}
        denied(404){service.customerOptIn(a.cookie,b.card(),CustomerOptIn(null,true,"1"))}
        denied(404){service.customerPass(a.cookie,b.card(),"apple")}
        denied(404){service.forgetCard(a.cookie,b.card())}
        denied(404){service.disconnectDevice(a.cookie,service.walletDevices(b.cookie).list("devices").single().str("id"))}
        denied(401){service.customerCard(null,a.card())}
        assertEquals("Otra tienda",b.detail().str("business"))
    }
    @Test fun `favorites only reorder the private collection and synchronize across its devices`() {
        val merchant=shop()
        val a=save(merchant)
        val other=save(shop())
        clock.now=clock.now.plusSeconds(2)
        val b=save(shop(),a.cookie)
        val paired=service.acceptCode(null,code(a),"Mac")
        fun order()=service.customerWallet(paired.cookie).list("cards").map { it.str("id") }
        assertEquals(listOf(b.card(),a.card()),order())
        val original=a.detail()
        denied(401){service.favoriteCard(null,a.card(),true)}
        denied(404){service.favoriteCard(other.cookie,a.card(),true)}
        repeat(2){service.favoriteCard(a.cookie,a.card(),true)}
        assertEquals(listOf(a.card(),b.card()),order())
        assertNotEquals(original.str("snapshot"),a.detail().str("snapshot"))
        assertEquals(original.str("revision"),a.detail().str("revision"))
        service.favoriteCard(paired.cookie,a.card(),false)
        assertEquals(original,a.detail())
        assertEquals(listOf(b.card(),a.card()),order())
    }

    @Test fun `promotions without prizes show each available balance and never double count a reward`() {
        val s=shop()
        val a=save(s)
        assertTrue(a.detail().list("otherBalances").isEmpty())
        val program=service.newProgram(s.staff,Program("Beneficio sin premio",Kind.STAMPS)).str("id")
        buy(s)
        val detail=a.detail()
        val extra=detail.list("otherBalances").single()
        assertEquals("1",extra.str("balance"))
        assertEquals(program,extra.str("id"))
        assertFalse(extra.containsKey("branches")||extra.containsKey("rules"))
        assertEquals(detail.str("snapshot"),service.customerWallet(a.cookie).list("cards").single().str("snapshot"))
        service.editProgram(s.staff,program,ProgramChange(1,Program("Beneficio sin premio",Kind.STAMPS,active=false)))
        assertTrue(a.detail().list("otherBalances").isEmpty())
    }

    @Test fun `one wallet never overwrites another membership at the same business`() {
        val s=shop();val session=save(s)
        val other=service.enrollWithoutPassword(s.slug,WalletEnrollment("Diego","DEMO10002",true,phone="0992222222"))
        denied(409){service.saveCard(session.cookie,other.str("token"),"Android")}
        assertEquals("Camila",session.detail().str("holder"))
    }
    @Test fun `owner verified recovery drops this card from all devices and keeps the member and balance`() {
        val shop=shop();val access=save(shop);val second=save(shop(),access.cookie)
        val paired=service.acceptCode(null,code(access),"Mac")
        buy(shop)
        val qr=service.customerQr(access.cookie,access.card())
        val proof=restore(shop)
        denied(401){save(shop,access.cookie)}
        denied(404){access.detail()}
        denied(404){service.customerQr(paired.cookie,access.card())}
        assertEquals(second.card(),service.customerWallet(paired.cookie).list("cards").single().str("id"))
        val fresh=service.saveCard(null,proof,"Android")
        assertEquals(qr,service.customerQr(fresh.cookie,fresh.card()))
        assertEquals("20",fresh.detail().list("programs").single().str("balance"))
    }
    @Test fun `deleting a customer immediately removes the card and fresh proof`() {
        val shop=shop();val access=save(shop)
        service.removeCustomer(shop.staff,shop.member.id,CustomerRemoval(0,true),id())
        assertTrue(service.customerWallet(access.cookie).list("cards").isEmpty())
        denied(401){save(shop)}
        denied(404){service.customerQr(access.cookie,access.card())}
    }
    @Test fun `pairing code grants one device once and identical retries cannot replay it`() {
        val a=save(shop());val code=code(a)
        val results=race { service.acceptCode(null,code,"Android") }
        val b=results.filterIsInstance<Saved>().single()
        assertEquals(3,results.filterIsInstance<Problem>().count{it.status==410})
        assertEquals(a.card(),service.customerWallet(b.cookie).list("cards").single().str("id"))
        val otherId=service.walletDevices(a.cookie).list("devices").single{it.str("current")=="false"}.str("id")
        val stale=code(b)
        service.disconnectDevice(a.cookie,otherId)
        denied(401){service.customerCard(b.cookie,a.card())}
        denied(410){service.acceptCode(null,stale,"iPhone")}
        assertEquals(1,service.walletDevices(a.cookie).list("devices").size)
    }
    @Test fun `revocation replacement expiration and wrong account cannot silently combine two wallets`() {
        val a=save(shop());val b=save(shop())
        val old=code(a);val current=code(a)
        denied(410){service.acceptCode(null,old,"Mac")}
        denied(409){service.acceptCode(b.cookie,current,"Mac")}
        service.cancelDeviceCode(a.cookie)
        denied(410){service.acceptCode(null,current,"Mac")}
        val expired=code(a)
        clock.now=clock.now.plusSeconds(180)
        denied(410){service.acceptCode(null,expired,"Mac")}
        clock.now=clock.now.plusSeconds(DEVICE_SECONDS.toLong())
        denied(401){a.detail()}
        assertEquals("false",service.customerWallet(a.cookie).str("connected"))
    }
    @Test fun `renewal notice follows the server clock and renewal preserves a collection using another trusted device once`() {
        val s=shop()
        val first=save(s)
        buy(s)
        val qr=service.customerQr(first.cookie,first.card())
        val created=clock.now
        val until=created.plusSeconds(DEVICE_SECONDS.toLong())
        val original=service.walletDevices(first.cookie).list("devices").single()
        clock.now=until.minusSeconds(14*86400L+1)
        assertFalse("renewal" in service.customerWallet(first.cookie))
        clock.now=clock.now.plusSeconds(1)
        fun warning()=service.customerWallet(first.cookie).getValue("renewal").jsonObject
        assertEquals(obj("until" to until.toString(),"other" to false),warning())
        val backup=service.acceptCode(null,code(first),"Android")
        assertEquals("true",warning().str("other"))
        assertFalse("renewal" in service.customerWallet(backup.cookie))
        val grant=code(backup)
        val stale=code(first)
        denied(409){service.acceptCode(first.cookie,grant,"iPhone")}
        val attempts=race {service.acceptCode(first.cookie,grant,"iPhone",true)}
        val renewed=attempts.filterIsInstance<Saved>().single()
        assertEquals(3,attempts.filterIsInstance<Problem>().size)
        assertEquals(obj("connected" to true,"renewed" to true),renewed.response)
        assertNotEquals(first.cookie,renewed.cookie)
        assertEquals(obj("connected" to false),service.customerWallet(first.cookie))
        assertFalse("renewal" in service.customerWallet(renewed.cookie))
        denied(410){service.acceptCode(null,stale,"Mac")}
        denied(410){service.acceptCode(null,grant,"Mac")}
        val devices=service.walletDevices(renewed.cookie).list("devices")
        assertEquals(2,devices.size)
        val here=devices.single{it.str("current")=="true"}
        assertEquals(original.str("id"),here.str("id"))
        assertEquals(original.str("added"),here.str("added"))
        assertEquals(clock.now.plusSeconds(DEVICE_SECONDS.toLong()),Instant.parse(here.str("expires")))
        clock.now=until
        assertEquals(qr,service.customerQr(renewed.cookie,first.card()))
        assertEquals("20",service.customerCard(renewed.cookie,first.card()).list("programs").single().str("balance"))
        assertEquals(first.card(),service.customerWallet(backup.cookie).list("cards").single().str("id"))
    }
    @Test fun `renewal refuses self proof foreign wallets registration grants early and expired access`() {
        val a=save(shop())
        val b=service.acceptCode(null,code(a),"Mac")
        val other=save(shop())
        denied(409){service.acceptCode(a.cookie,code(b),"iPhone",true)}
        clock.now=clock.now.plusSeconds(DEVICE_SECONDS-60L)
        denied(409){service.acceptCode(a.cookie,code(a),"iPhone",true)}
        denied(409){service.acceptCode(a.cookie,code(other),"iPhone",true)}
        val grant=service.cardCodeForApp(shop().token).str("code")
        denied(410){service.acceptCode(a.cookie,grant,"iPhone",true)}
        val fresh=service.acceptCode(null,code(b),"Mac")
        val approval=code(fresh)
        denied(401){service.acceptCode(null,approval,"iPhone",true)}
        clock.now=clock.now.plusSeconds(60)
        denied(401){service.acceptCode(a.cookie,approval,"iPhone",true)}
        assertEquals(obj("connected" to false),service.customerWallet(a.cookie))
        assertEquals(1,service.walletDevices(fresh.cookie).list("devices").size)
    }
    @Test fun `fresh browser handoff adds only that card to an existing installed app`() {
        val a=save(shop());val b=shop()
        val transfer=service.cardCodeForApp(b.token).str("code")
        val linked=service.acceptCode(a.cookie,transfer.lowercase().chunked(4).joinToString("-"),"iPhone")
        assertNull(linked.cookie)
        denied(410){service.acceptCode(a.cookie,transfer,"iPhone")}
        assertEquals(2,service.customerWallet(a.cookie).list("cards").size)
        val pending=shop()
        val stale=service.cardCodeForApp(pending.token).str("code")
        restore(pending)
        denied(410){service.acceptCode(a.cookie,stale,"iPhone")}
    }
    @Test fun `unlinked and disconnected cards keep real balances and native membership`() {
        val a=shop();val access=save(a);buy(a)
        service.forgetCard(access.cookie,access.card())
        denied(409){save(a)}
        denied(409){service.cardCodeForApp(a.token)}
        assertEquals(a.member,service.member(a.token))
        denied(404){access.detail()}
        val device=service.walletDevices(access.cookie).list("devices").single()
        assertEquals("",service.disconnectDevice(access.cookie,device.str("id")).cookie)
        denied(401){service.walletDevices(access.cookie)}
        assertEquals("20",service.card(a.member).list("balances").single().str("available"))
    }
    @Test fun `all rewards including zero progress and different balance types use the correct promotion`() {
        val s=shop(kind=Kind.STAMPS);val access=save(s)
        val wallet=service.newProgram(s.staff,Program("Crédito",Kind.CASHBACK,cashbackBps=500)).str("id")
        service.saveReward(s.staff,Reward(wallet,"Crédito de la tienda",100))
        repeat(22){service.saveReward(s.staff,Reward(s.program,"Premio $it",10L+it))}
        val empty=access.detail()
        assertEquals(24,empty.list("rewards").size)
        assertTrue(empty.list("rewards").all{it.str("balance")=="0"})
        assertEquals(2,empty.list("programs").size)
        buy(s)
        val after=access.detail()
        assertEquals("1",after.str("ready"))
        val highlight=after.getValue("highlight").jsonObject
        assertEquals("CASHBACK",highlight.str("kind"))
        assertEquals("100",highlight.str("balance"))
        assertTrue(after.list("rewards").filter{it.str("kind")=="STAMPS"}.all{it.str("balance")=="1"})
        assertTrue(after.list("programs").all{it.getValue("rules").jsonArray.isNotEmpty()})
    }
    @Test fun `independent artwork follows purchases and redemption without replacing either installed card`() {
        val shop=shop(kind=Kind.STAMPS)
        val owner=shop.staff
        val token=service.enrollWithoutPassword(shop.slug,WalletEnrollment("Sol","DEMO10002",true,phone="0992222222")).str("token")
        val second=shop.copy(token=token,member=service.member(token))
        val access=save(shop)
        val other=save(second)
        val wallet=nativeWallet()
        val before=wallet.materialize(shop.member)
        val beforeOther=wallet.materialize(second.member)
        val points=service.createSimplePromotion(owner,SimplePromotionSetup(Program("Puntos",Kind.POINTS),"Postre",100),id())
        val pointId=points.str("programId")
        val base=WalletDesign(displayName="Café del Río",composition="PATH",featuredProgramId=shop.program)
        val stamps=base.appearance(null).copy(composition="MOSAIC",stampSymbol="♥",background="#381544")
        val purchases=base.appearance(null).copy(composition="PRECISION",stampSymbol="★",background="#082253")
        val design=base.copy(stampDesign=stamps,pointDesign=purchases)
        service.saveDesign(owner,WalletDesignChange(0,design))
        fun sale(who:Shop, program:String, amount:Long) {
            val request=Purchase(who.member.id,who.branch,id(),amount,"USD",programIds=setOf(program))
            val review=service.receiptQuote(owner,request)
            service.purchase(owner,request.copy(expectedEarningReview=review.str("earningReview")),id())
        }
        fun verify(who:Shop, card:Saved, original:WalletPass, expected:WalletAppearance):WalletPass {
            val pass=wallet.materialize(who.member)
            assertEquals(original.serial,pass.serial)
            assertEquals(original.token,pass.token)
            assertEquals(original.snapshot["cardCode"],pass.snapshot["cardCode"])
            assertEquals(service.customerQr(card.cookie,card.card()),pass.snapshot.str("cardCode"))
            val theme=card.summary().getValue("theme").jsonObject
            assertEquals(theme,card.detail()["theme"])
            assertEquals(expected.background,theme.str("background"))
            assertEquals(expected.stampSymbol,theme.str("symbol"))
            assertEquals(stamps.stampSymbol,theme.str("stampSymbol"))
            assertEquals(expected.composition,theme.str("composition"))
            assertEquals(expected.composition,pass.artwork().composition)
            assertEquals(walletRgb(expected.background),pass.appleJson("pass.test","team","https://example.test").str("backgroundColor"))
            val google=pass.googleJson("123."+original.serial,"123.shop","https://example.test")
            assertContains(google.getValue("heroImage").toString(),pass.artwork().path())
            return pass
        }
        repeat(4){sale(shop,shop.program,100)}
        sale(shop,pointId,5000)
        sale(second,pointId,9000)
        val firstPass=verify(shop,access,before,stamps)
        val otherPass=verify(second,other,beforeOther,purchases)
        assertEquals(firstPass.googleBrand("https://example.test"),otherPass.googleBrand("https://example.test"))
        sale(shop,pointId,5000)
        assertTrue(verify(shop,access,before,purchases).tag>firstPass.tag)
        val redemption=CounterRedemption(shop.member.id,shop.branch,points.str("rewardId"),access.detail().str("revision").toLong(),1,true,true)
        val key=id()
        service.redeemAtCounter(owner,redemption,key)
        service.redeemAtCounter(owner,redemption,key)
        assertEquals(4,verify(shop,access,before,stamps).artwork().filled)
        assertEquals(mapOf(shop.program to "4",pointId to "0"),access.detail().list("programs").associate{ it.str("id") to it.str("balance") })
        assertEquals(otherPass.tag,verify(second,other,beforeOther,purchases).tag)
    }

    @Test fun `design edits are atomic versioned scoped and reversible without changes to balances`() {
        val company=shop()
        val other=shop("Otra tienda")
        val owner=company.staff
        val wallet=nativeWallet()
        buy(company)
        val before=wallet.materialize(company.member)
        val untouched=wallet.materialize(other.member)
        val design=WalletDesign()
        val look=design.appearance(null)
        val custom=design.copy(stampDesign=look.copy(composition="ATELIER"),pointDesign=look.copy(composition="PRECISION"))
        service.saveDesign(owner,WalletDesignChange(0,custom))
        val after=wallet.materialize(company.member)
        assertEquals(custom,after.design())
        assertEquals("PRECISION",after.artwork().composition)
        assertEquals(before.snapshot["balances"],after.snapshot["balances"])
        assertEquals(before.serial,after.serial)
        val saved=service.design(owner)
        assertEquals(custom,json.decodeFromJsonElement<WalletDesign>(saved.getValue("design")))
        denied(409){service.saveDesign(owner,WalletDesignChange(0,design))}
        denied(400){service.saveDesign(owner,WalletDesignChange(1,custom.copy(stampDesign=look.copy(label=look.background),pointDesign=null)))}
        assertEquals(saved,service.design(owner))
        assertEquals(after.tag,wallet.materialize(company.member).tag)
        service.saveDesign(owner,WalletDesignChange(1,custom.copy(pointDesign=null)))
        val reset=wallet.materialize(company.member)
        assertEquals(custom.stampDesign,reset.design().stampDesign)
        assertNull(reset.design().pointDesign)
        assertEquals(before.artwork(),reset.artwork())
        assertEquals(untouched.tag,wallet.materialize(other.member).tag)
    }

    @Test fun `one membership switches between stamps points and cashback across checkout app and both passes`() {
        val shop=shop(kind=Kind.STAMPS)
        val owner=shop.staff
        val access=save(shop)
        val wallet=nativeWallet()
        val qr=service.customerQr(access.cookie,access.card())
        val design=WalletDesign(featuredProgramId=shop.program,featuredRewardId=shop.reward,
            composition="TICKET",stampSymbol="☕",displayName="Café del Río")
        service.saveDesign(owner,WalletDesignChange(0,design))
        val original=wallet.materialize(shop.member)
        val points=service.createSimplePromotion(owner,SimplePromotionSetup(
            Program("Puntos",Kind.POINTS),"Postre",100),id())
        val cash=service.createSimplePromotion(owner,SimplePromotionSetup(
            Program("Saldo",Kind.CASHBACK,cashbackBps=500),"Bono",500),id())
        val pointId=points.str("programId")
        val cashId=cash.str("programId")
        val selected=setOf(shop.program,pointId,cashId)
        fun sale(amount:Long,programs:Set<String>) : JsonObject {
            val p=Purchase(shop.member.id,shop.branch,id(),amount,"USD",programIds=programs)
            val review=service.receiptQuote(owner,p)
            return service.purchase(owner,p.copy(expectedEarningReview=review.str("earningReview")),id())
        }
        fun balance(id:String)=access.detail().list("programs").single{it.str("id")==id}.str("balance").toLong()
        fun winner(id:String, name:String, filled:Int, total:Int) {
            val detail=access.detail()
            val highlight=detail.getValue("highlight").jsonObject
            assertEquals(id,highlight.str("id"))
            assertEquals(highlight,access.summary()["highlight"])
            assertEquals(highlight,detail.list("rewards").first())
            assertEquals(id,service.lookup(owner,Lookup(memberId=shop.member.id)).list("rewards").first().str("id"))
            val pass=wallet.materialize(shop.member)
            assertEquals(id,pass.rewardFocus().target?.id)
            assertEquals(original.serial,pass.serial)
            assertEquals(original.token,pass.token)
            assertEquals(original.snapshot["cardCode"],pass.snapshot["cardCode"])
            assertEquals(qr,service.customerQr(access.cookie,access.card()))
            assertEquals(design,pass.design())
            assertEquals(filled,pass.artwork().filled)
            assertEquals(total,pass.artwork().total)
            assertEquals(if(total==100) "TICKET" else "STAMPBOOK",pass.artwork().composition)
            for(fields in listOf(pass.appleExperienceFields(),pass.applePosterFields())) {
                val front=listOf("primaryFields","secondaryFields","auxiliaryFields")
                    .flatMap { fields[it]?.jsonArray.orEmpty() }.map { it.jsonObject }
                assertEquals(name,front.single { it.str("key")=="featured_reward" }.str("value"))
            }
            assertEquals(name,pass.googleExperienceFields().list("textModulesData").single { it.str("id")=="headline" }.str("body"))
        }
        winner(shop.reward,"Café gratis",0,5)
        val first=sale(1000,selected)
        assertEquals(3,first.list("earned").size)
        assertEquals(listOf(1L,10L,50L),selected.map(::balance))
        assertTrue(sale(9999,emptySet()).list("earned").isEmpty())
        assertEquals(listOf(1L,10L,50L),selected.map(::balance))
        winner(shop.reward,"Café gratis",1,5)
        sale(1000,setOf(pointId)) // 20% for both, the shop prefers stamps.
        winner(shop.reward,"Café gratis",1,5)
        sale(6000,setOf(pointId))
        winner(points.str("rewardId"),"Postre",80,100)
        sale(9000,setOf(cashId))
        winner(cash.str("rewardId"),"Bono",100,100)
        val redeem=CounterRedemption(shop.member.id,shop.branch,cash.str("rewardId"),access.detail().str("revision").toLong(),1,true,true)
        val result=service.redeemAtCounter(owner,redeem,id())
        assertEquals(points.str("rewardId"),result.getValue("walletReward").jsonObject.str("id"))
        winner(points.str("rewardId"),"Postre",80,100)
        repeat(4){ sale(100,setOf(shop.program)) }
        winner(shop.reward,"Café gratis",5,5)
        sale(2000,setOf(pointId))
        assertEquals("2",access.summary().str("ready"))
        winner(shop.reward,"Café gratis",5,5)
        service.saveDesign(owner,WalletDesignChange(1,design.copy(featuredProgramId=pointId,featuredRewardId=points.str("rewardId"))))
        assertEquals(points.str("rewardId"),access.summary().getValue("highlight").jsonObject.str("id"))
        assertEquals(points.str("rewardId"),wallet.materialize(shop.member).rewardFocus().target?.id)
        assertEquals(listOf(5L,100L,0L),selected.map(::balance))
    }

    @Test fun `a points business can add unit and visit stamps with a different leading prize per customer`() {
        val first=shop()
        val staff=first.staff
        val token=service.enrollWithoutPassword(first.slug,WalletEnrollment("Sol","DEMO10002",true,phone="0992222222")).str("token")
        val second=first.copy(token=token,member=service.member(token))
        val a=save(first)
        val b=save(second)
        val wallet=nativeWallet()
        val initial=wallet.materialize(second.member)
        val item=service.createPromotion(staff,PromotionTemplate("Bebidas","Café",4,5000,true,"Café al 50 %"),id())
        val basket=service.createPromotion(staff,PromotionTemplate("Visitas","Café",2,2500,false,"Descuento en cafés"),id())
        val units=item.str("programId")
        val visits=basket.str("programId")
        val selected=setOf(first.program,units,visits)
        fun balances()=b.detail().list("programs").associate { it.str("id") to it.str("balance").toLong() }
        service.purchase(staff,Purchase(first.member.id,first.branch,id(),400,"USD",programIds=setOf(first.program)),id())
        service.purchase(staff,Purchase(second.member.id,second.branch,id(),500,"USD",
            listOf(PurchaseItem("Cortado","Café",3,100),PurchaseItem("Pastel","Postres",1,200)),setOf(units)),id())
        val points=wallet.materialize(first.member)
        val stamps=wallet.materialize(second.member)
        assertEquals(mapOf(first.program to 0L,units to 3L,visits to 0L),balances())
        assertEquals(first.reward,a.summary().getValue("highlight").jsonObject.str("id"))
        assertEquals(item.str("rewardId"),b.detail().getValue("highlight").jsonObject.str("id"))
        assertEquals(first.reward,points.rewardFocus().target?.id)
        assertEquals(item.str("rewardId"),stamps.rewardFocus().target?.id)
        assertEquals(initial.serial,stamps.serial)
        assertNotEquals(points.serial,stamps.serial)
        assertEquals(points.googleBrand("https://example.test"),stamps.googleBrand("https://example.test"))
        assertEquals(80,points.artwork().filled)
        assertEquals(100,points.artwork().total)
        assertEquals(3,stamps.artwork().filled)
        assertEquals(3,stamps.artwork().total)
        val otherSnapshot=a.summary().str("snapshot")
        fun redeem(reward:String,discount:Long) {
            val purchase=Purchase(second.member.id,second.branch,id(),600-discount,"USD",
                listOf(PurchaseItem("Latte","Café",1,300),PurchaseItem("Cortado","Café",1,100),PurchaseItem("Pastel","Postres",1,200)),
                selected,reward,b.detail().str("revision").toLong(),1,true,true)
            val quote=service.receiptQuote(staff,purchase)
            assertEquals(discount,quote.str("discountMinor").toLong())
            val result=service.purchase(staff,purchase.copy(expectedEarningReview=quote.str("earningReview")),id())
            assertEquals(quote["amountMinor"],result["amountMinor"])
            assertEquals(quote["discountMinor"],result["discountMinor"])
        }
        // Only the cheapest coffee gets 50% off. The other programs count the paid total and one visit.
        redeem(item.str("rewardId"),50)
        assertEquals(mapOf(first.program to 5L,units to 0L,visits to 1L),balances())
        // 25% of all coffees, excluding the cake. The redeemed visit earns no new visit.
        redeem(basket.str("rewardId"),100)
        assertEquals(mapOf(first.program to 10L,units to 2L,visits to 0L),balances())
        assertEquals(first.reward,wallet.materialize(second.member).rewardFocus().target?.id)
        assertEquals(points.tag,wallet.materialize(first.member).tag)
        assertEquals(otherSnapshot,a.summary().str("snapshot"))
    }

    @Test fun `new programs refresh existing cards and the 20 stamp boundary and bar override match both passes`() {
        val s=shop()
        val a=save(s)
        val wallet=nativeWallet()
        val first=wallet.materialize(s.member)
        val program=Program("Visitas",Kind.STAMPS)
        val visits=service.newProgram(s.staff,program).str("id")
        assertTrue(db.tx { c->c.one("SELECT next_scan_at<=? FROM wallet_passes WHERE serial=?",
            java.sql.Timestamp.from(clock.instant()),first.serial){it.getBoolean(1)}!! })
        val reward=service.saveReward(s.staff,Reward(visits,"Visita gratis",20)).str("id")
        service.saveDesign(s.staff,WalletDesignChange(0,WalletDesign(featuredProgramId=visits)))
        fun checkMode(individual:Boolean) {
            val featured=a.summary().getValue("highlight").jsonObject
            assertEquals(reward,featured.str("id"))
            assertEquals(individual,featured.getValue("individualStamps").jsonPrimitive.boolean)
            val pass=wallet.materialize(s.member)
            assertEquals(first.serial,pass.serial)
            assertEquals(individual,pass.rewardFocus().target?.individualStamps)
            assertEquals(if(individual) 20 else 100,pass.artwork().total)
        }
        checkMode(true)
        service.editProgram(s.staff,visits,ProgramChange(1,program.copy(walletProgressMode=WalletProgressMode.BAR)))
        checkMode(false)
        service.editProgram(s.staff,visits,ProgramChange(2,program))
        checkMode(true)
        service.applyNewGoal(s.staff,Reward(visits,"Visita gratis",21),reward,1)
        checkMode(false)
    }

    @Test fun `changing only earning rules refreshes an open card with no change to its money or identity`() {
        val s=shop()
        val a=save(s)
        buy(s)
        val before=a.detail()
        val program=Program("Acumula",Kind.POINTS,cashbackBps=500,pointsPerUnit=3,branchIds=setOf(s.branch))
        service.editProgram(s.staff,s.program,ProgramChange(1,program))
        val after=a.detail()
        assertNotEquals(before.str("snapshot"),a.summary().str("snapshot"))
        assertEquals(after.str("snapshot"),a.summary().str("snapshot"))
        assertEquals(before["rewards"],after["rewards"])
        assertEquals(before["revision"],after["revision"])
        assertContains(after.list("programs").single().getValue("rules").toString(),"3 puntos")
        assertEquals(JsonArray(listOf(JsonPrimitive("Centro"))),after.list("programs").single()["branches"])
        assertEquals("UNIT_CHANGE_REQUIRES_NEW_PROGRAM",assertFailsWith<Problem>{
            service.editProgram(s.staff,s.program,ProgramChange(2,program.copy(kind=Kind.STAMPS)))
        }.code)
        assertEquals(after,a.detail())
    }

    @Test fun `an eligible branch rename or logo replacement refreshes existing cards independently of purchases`() {
        val s=shop()
        val a=save(s)
        val wallet=nativeWallet()
        service.editProgram(s.staff,s.program,ProgramChange(1,Program("Acumula",Kind.POINTS,branchIds=setOf(s.branch))))
        val before=a.detail()
        service.editManagedBranch(s.staff,s.branch,ManagedBranchChange(1,"Centro histórico","01","Cambio de nombre comercial"),id())
        val renamed=a.detail()
        assertNotEquals(before.str("snapshot"),renamed.str("snapshot"))
        assertEquals(renamed.str("snapshot"),a.summary().str("snapshot"))
        assertEquals(JsonArray(listOf(JsonPrimitive("Centro histórico"))),renamed.list("programs").single()["branches"])
        fun logo(size:Int)=WalletDesign(logoPng=Base64.getEncoder().encodeToString(walletLogo(size)))
        service.saveDesign(s.staff,WalletDesignChange(0,logo(29)))
        val one=wallet.materialize(s.member)
        val previous=a.summary()
        service.saveDesign(s.staff,WalletDesignChange(1,logo(87)))
        val two=wallet.materialize(s.member)
        val latest=a.detail()
        assertNotEquals(previous.str("snapshot"),latest.str("snapshot"))
        assertNotEquals(previous.getValue("theme").jsonObject["logoVersion"],latest.getValue("theme").jsonObject["logoVersion"])
        assertEquals(latest.str("snapshot"),a.summary().str("snapshot"))
        assertEquals(one.serial,two.serial)
        assertEquals(one.token,two.token)
        assertFalse(one.brandLogo(3).contentEquals(two.brandLogo(3)))
        assertNotEquals(one.googleBrand("https://example.test")["programLogo"],two.googleBrand("https://example.test")["programLogo"])
        assertEquals(before["highlight"],latest["highlight"])
        assertEquals(before["revision"],latest["revision"])
    }

    @Test fun `without rewards the app and native passes choose the same preferred balance`() {
        val s=shop()
        val a=save(s)
        val wallet=nativeWallet()
        val other=service.newProgram(s.staff,Program("Z visitas",Kind.STAMPS)).str("id")
        service.saveDesign(s.staff,WalletDesignChange(0,WalletDesign(featuredProgramId=other)))
        assertEquals(s.reward,a.summary().getValue("highlight").jsonObject.str("id"))
        service.saveReward(s.staff,Reward(s.program,"Café gratis",5,active=false),s.reward,1)
        val detail=a.detail()
        assertEquals(JsonNull,detail["highlight"])
        assertEquals(other,detail.getValue("balance").jsonObject.str("id"))
        assertEquals(other,wallet.materialize(s.member).rewardFocus().balances.first().str("programId"))
        assertEquals(2,detail.list("otherBalances").size)
        service.editProgram(s.staff,other,ProgramChange(1,Program("Z visitas",Kind.STAMPS,active=false)))
        assertEquals(s.program,a.summary().getValue("balance").jsonObject.str("id"))
    }

    @Test fun `paused promotion never leaks its balances rewards or redemptions`() {
        val s=shop();val access=save(s);buy(s)
        val revision=access.detail().str("revision").toLong()
        service.redeemAtCounter(s.staff,CounterRedemption(s.member.id,s.branch,s.reward,revision,1,true,true),id())
        assertEquals(1,service.customerActivity(access.cookie,access.card(),"REWARD",null).list("items").size)
        service.editProgram(s.staff,s.program,ProgramChange(1,Program("Acumula",Kind.POINTS,active=false)))
        val card=access.detail()
        assertTrue(card.list("rewards").isEmpty())
        assertTrue(card.list("programs").isEmpty())
        assertTrue(service.customerActivity(access.cookie,access.card(),"REWARD",null).list("items").isEmpty())
        assertTrue(service.customerActivity(access.cookie,access.card(),"PURCHASE",null).list("items").single().list("earned").isEmpty())
    }
    @Test fun `a suspended shop keeps customer balance history and stops presenting available prizes`() {
        val s=shop();val access=save(s);buy(s)
        service.commercial.changeAccess(s.staff.tenant,AccessChange("SUSPENDED","Motivo comercial privado",1))
        val card=access.detail()
        assertEquals("false",card.str("active"))
        assertEquals("0",card.str("ready"))
        assertEquals("20",card.list("programs").single().str("balance"))
        assertTrue(card.list("announcements").isEmpty())
        assertFalse(card.toString().contains("Motivo comercial privado"))
        assertEquals("2000",service.customerActivity(access.cookie,access.card(),"ALL",null).list("items").single().str("paid"))
    }
    @Test fun `events and local birthday require consent and preferences are revision checked`() {
        val s=shop();val access=save(s)
        val event=CustomerEvent("Club","Una sorpresa",clock.now.minusSeconds(60).toString(),clock.now.plusSeconds(120).toString())
        service.createCustomerEvent(s.staff,event,id())
        val before=access.detail()
        assertTrue(before.list("announcements").isEmpty())
        denied(400){service.customerOptIn(access.cookie,access.card(),CustomerOptIn("13-31",true,before.str("revision")))}
        val settings=CustomerOptIn("12-17",true,before.str("revision"))
        service.customerOptIn(access.cookie,access.card(),settings)
        denied(409){service.customerOptIn(access.cookie,access.card(),settings)}
        val after=access.detail()
        assertEquals(2,after.list("announcements").size)
        assertEquals(after.list("announcements"),access.detail().list("announcements"))
        assertFalse(service.customerWallet(access.cookie).toString().contains("\"birthday\":"))
        clock.now=clock.now.plusSeconds(120)
        assertEquals(1,access.detail().list("announcements").size)
        service.customerOptIn(access.cookie,access.card(),CustomerOptIn(null,false,after.str("revision")))
        assertTrue(access.detail().list("announcements").isEmpty())
    }
    @Test fun `stable activity pages include earned amounts and only completed rewards for this customer`() {
        val s=shop();val access=save(s)
        for(i in 1..23)buy(s,100L*i)
        val revision=access.detail().str("revision").toLong()
        service.redeemAtCounter(s.staff,CounterRedemption(s.member.id,s.branch,s.reward,revision,1,true,true),id())
        val page=service.customerActivity(access.cookie,access.card(),"PURCHASE",null)
        assertEquals(20,page.list("items").size)
        val all=page.list("items")+service.customerActivity(access.cookie,access.card(),"PURCHASE",page.str("next")).list("items")
        assertEquals((1..23).toList(),all.map{it.str("paid").toInt()/100}.sorted())
        for(item in all)assertEquals(item.str("paid").toLong()/100L,item.list("earned").single().str("amount").toLong())
        val used=service.customerActivity(access.cookie,access.card(),"REWARD",null).list("items").single()
        assertEquals("Café gratis",used.str("name"))
        assertEquals("5",used.str("cost"))
        assertEquals("Centro",used.str("branch"))
        denied(400){service.customerActivity(access.cookie,access.card(),"INVALID",null)}
        denied(400){service.customerActivity(access.cookie,access.card(),"ALL","bad")}
    }
    @Test fun `concurrent saves cannot assign the card to two wallets`() {
        val s=shop()
        val results=race { save(s) }
        assertEquals(1,results.filterIsInstance<Saved>().size)
        assertEquals(3,results.filterIsInstance<Problem>().count{it.status==409})
    }
    @Test fun `HTTP renewal rotates only the near expiry device cookie after an explicit same wallet request`() = testApplication {
        environment { config=MapApplicationConfig() }
        val origin="https://wallet.example.test"
        application { loyaltyRoutes(service,Security.token(),origin) }
        val here=save(shop())
        clock.now=clock.now.plusSeconds(DEVICE_SECONDS-86400L)
        val backup=service.acceptCode(null,code(here),"Android")
        val proof=code(backup)
        suspend fun renew(domain:String,explicit:Boolean)=client.post("/api/pocket/connect"){
            header("X-Lumina-Wallet","1");header(HttpHeaders.Origin,domain)
            header(HttpHeaders.Cookie,"__Host-lumina-wallet="+here.cookie)
            contentType(ContentType.Application.Json)
            setBody(obj("code" to proof,"renew" to explicit).toString())
        }
        assertEquals(HttpStatusCode.Forbidden,renew("https://unrelated.example.test",true).status)
        assertEquals(HttpStatusCode.Conflict,renew(origin,false).status)
        val success=renew(origin,true)
        assertEquals(HttpStatusCode.OK,success.status)
        val cookie=success.headers[HttpHeaders.SetCookie]!!
        assertTrue(cookie.startsWith("__Host-lumina-wallet="))
        for(part in listOf("Secure","HttpOnly","Path=/","SameSite=Strict","Max-Age="+DEVICE_SECONDS))assertContains(cookie,part)
        val rotated=cookie.substringAfter('=').substringBefore(';')
        assertNotEquals(here.cookie,rotated)
        assertEquals(obj("connected" to true,"renewed" to true),json.parseToJsonElement(success.bodyAsText()))
        assertEquals(here.card(),service.customerWallet(rotated).list("cards").single().str("id"))
        assertEquals(HttpStatusCode.Gone,renew(origin,true).status)
    }
    @Test fun `HTTP wallet requires a custom header and same origin and returns only a host scoped cookie`() = testApplication {
        environment { config=MapApplicationConfig() }
        application { loyaltyRoutes(service,Security.token(),"https://wallet.example.test") }
        val s=shop()
        val origin="https://wallet.example.test"
        val path="/api/pocket/cards"
        suspend fun save(originValue:String, confirmed:Boolean=true) = client.post(path){
            header("X-Lumina-Wallet","1");header(HttpHeaders.Origin,originValue);bearerAuth(s.token)
            contentType(ContentType.Application.Json);setBody("""{"confirmed":$confirmed}""")
        }
        assertEquals(HttpStatusCode.Forbidden,client.get("/api/pocket").status)
        assertEquals(HttpStatusCode.Forbidden,save("https://others.example.test").status)
        assertEquals(HttpStatusCode.BadRequest,save(origin,false).status)
        val saved=save(origin)
        assertEquals(HttpStatusCode.OK,saved.status)
        val cookie=saved.headers[HttpHeaders.SetCookie]!!
        assertTrue(cookie.startsWith("__Host-lumina-wallet="))
        for (part in listOf("Secure","HttpOnly","Path=/","SameSite=Strict"))assertContains(cookie,part)
        assertFalse(cookie.contains("Domain="))
        val out=saved.bodyAsText()
        assertFalse(out.contains(s.token))
        assertFalse(out.contains(cookie.substringAfter('=').substringBefore(';')))
        val key=json.parseToJsonElement(out).jsonObject.str("card")
        val image=client.get("$path/$key/qr"){
            header("X-Lumina-Wallet","1");header(HttpHeaders.Cookie,cookie.substringBefore(';'))
        }
        assertEquals(HttpStatusCode.OK,image.status)
        assertEquals(ContentType.Image.PNG,image.contentType()?.withoutParameters())
        assertEquals("no-store",image.headers[HttpHeaders.CacheControl])
        assertEquals(HttpStatusCode.Unauthorized,client.get("$path/$key/qr"){header("X-Lumina-Wallet","1")}.status)
        assertEquals(HttpStatusCode.Forbidden,client.get("$path/$key/qr"){
            header("X-Lumina-Wallet","1");header("Sec-Fetch-Site","cross-site");header(HttpHeaders.Cookie,cookie.substringBefore(';'))
        }.status)
    }
    @Test fun `public customer app has a dedicated install identity and no merchant entry points`() = testApplication {
        environment { config=MapApplicationConfig() }
        application { loyaltyRoutes(service,Security.token(),"http://localhost") }
        for(path in listOf("/app","/app/install","/app/add")){
            val page=client.get(path)
            assertEquals(HttpStatusCode.OK,page.status)
            val html=page.bodyAsText()
            assertContains(html,"/app/manifest.webmanifest")
            assertContains(html,"Lúmina Wallet")
            assertFalse(html.contains("/api/staff")||html.contains("/platform")||html.contains("/login"))
        }
        val manifest=json.parseToJsonElement(client.get("/app/manifest.webmanifest").bodyAsText()).jsonObject
        assertEquals("/app",manifest.str("start_url"))
        assertEquals("/app",manifest.str("id"))
        assertEquals("standalone",manifest.str("display"))
        assertEquals(setOf(192,512),manifest.list("icons").map{it.str("sizes").substringBefore("x").toInt()}.toSet())
        val worker=client.get("/wallet-sw.js").bodyAsText()
        assertContains(worker,"credentials:'omit'")
        assertFalse(worker.contains("/api/"))
        assertEquals(HttpStatusCode.OK,client.get("/app/offline").status)
    }
    private val sealedKey=WalletCipher(java.util.Base64.getEncoder().encodeToString(ByteArray(32).also(java.security.SecureRandom()::nextBytes)))
    private fun transport(sender:(java.net.http.HttpRequest)->Int={201}) =
        WebPush(db,sealedKey,clock,sender).also{service.webPush=it}
    private fun subscription(push:WebPush, quiet:Boolean=false) = CustomerAlerts(
        true,rewards=true,messages=true,quiet=quiet,key=push.applicationKey(PushApplication.WALLET),
        subscription=BrowserSubscription("https://web.push.apple.com/"+Security.token(),
            BrowserKeys(java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(newKeyPair().publicBytes()),
                java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(16).also(java.security.SecureRandom()::nextBytes)))))
    @AfterEach fun clearAlertTestData(){
        if(::db.isInitialized)db.tx { it.exec("DELETE FROM customer_wallet_alerts") }
    }

    @Test fun `private portal transport isolates credentials validation and generic delivery`() = testApplication {
        environment { config=MapApplicationConfig() }
        val token=Security.token()
        val requests=mutableListOf<java.net.http.HttpRequest>()
        val engine=transport { requests.add(it);201 }
        val portalKey=engine.applicationKey(PushApplication.PORTAL)
        val details=subscription(engine)
        val sub=json.encodeToJsonElement(details.subscription)
        val path="/api/platform/lumina/browser-push"
        application { loyaltyRoutes(service,token,"https://wallet.example.test",pushDelivery=true) }
        assertEquals(HttpStatusCode.Unauthorized,client.get(path).status)
        assertEquals(HttpStatusCode.Unauthorized,client.post(path){bearerAuth(Security.token())}.status)
        val response=client.get(path){bearerAuth(token)}
        assertEquals(obj("publicKey" to portalKey),json.parseToJsonElement(response.bodyAsText()))
        suspend fun relay(key:String,ref:String,validate:Boolean)=client.post(path){
            bearerAuth(token)
            contentType(ContentType.Application.Json)
            setBody(obj("key" to key,"ref" to ref,"subscription" to sub,"validateOnly" to validate).toString())
        }
        val ref=Security.hash("novedad")
        assertEquals(HttpStatusCode.Conflict,relay(details.key!!,ref,false).status)
        assertEquals(HttpStatusCode.BadRequest,relay(portalKey,"https://example.test/",false).status)
        assertEquals(obj("status" to "VALID"),json.parseToJsonElement(relay(portalKey,ref,true).bodyAsText()))
        assertTrue(requests.isEmpty())
        assertEquals(obj("status" to "SENT"),json.parseToJsonElement(relay(portalKey,ref,false).bodyAsText()))
        val auth=requests.single().headers().firstValue("Authorization").get()
        assertTrue(auth.endsWith(", k=$portalKey"))
    }

    @Test fun `push identity is persistent private and independent from portal signing`() {
        val requests=mutableListOf<java.net.http.HttpRequest>()
        val engine=transport { requests.add(it);201 }
        val s=shop();val access=save(s)
        val settings=subscription(engine)
        val key=engine.applicationKey(PushApplication.WALLET)
        assertEquals(key,WebPush(db,sealedKey,clock).applicationKey(PushApplication.WALLET))
        assertNotEquals(key,engine.applicationKey(PushApplication.PORTAL))
        service.changeCustomerAlerts(access.cookie,settings)
        val info=service.customerAlerts(access.cookie)
        assertEquals("true",info.str("enabled"))
        assertFalse(info.toString().contains(settings.subscription!!.endpoint))
        val row=db.tx{c->c.one("SELECT target_sealed FROM customer_wallet_alerts"){it.getString(1)}!!}
        assertFalse(row.contains(settings.subscription.endpoint)||row.contains(settings.subscription.keys.auth))
        assertFails { sealedKey.decrypt(row,"wrong-device") }
        assertEquals(0,service.sendCustomerAlerts())
        buy(s)
        clock.now=clock.now.plusSeconds(60)
        assertEquals(1,service.sendCustomerAlerts())
        val request=requests.single()
        assertEquals("POST",request.method())
        assertEquals("aes128gcm",request.headers().firstValue("Content-Encoding").get())
        assertEquals("600",request.headers().firstValue("TTL").get())
        val auth=request.headers().firstValue("Authorization").get()
        assertTrue(auth.startsWith("vapid t=")&&auth.endsWith(", k=$key"))
        val jwt=auth.substringAfter("t=").substringBefore(',').split('.')
        val decoder=java.util.Base64.getUrlDecoder()
        val claims=json.parseToJsonElement(String(decoder.decode(jwt[1]))).jsonObject
        assertEquals("https://web.push.apple.com",claims.str("aud"))
        assertEquals(clock.now.epochSecond+3600,claims.str("exp").toLong())
        val publicKey=db.tx{c->c.one("SELECT public_key FROM browser_push_keys WHERE app='WALLET'"){it.getString(1)}!!}
        val verifier=java.security.Signature.getInstance("SHA256withECDSAinP1363Format")
        verifier.initVerify(java.security.KeyFactory.getInstance("EC").generatePublic(
            java.security.spec.X509EncodedKeySpec(decoder.decode(publicKey))))
        verifier.update(jwt.take(2).joinToString(".").toByteArray())
        assertTrue(verifier.verify(decoder.decode(jwt[2])))
        clock.now=clock.now.plusSeconds(120)
        assertEquals(0,service.sendCustomerAlerts())
        assertEquals(1,requests.size)
    }

    @Test fun `reading new alerts only acknowledges the displayed collection on that device`() {
        val engine=transport()
        val s=shop();val a=save(s)
        fun snapshots()=service.customerWallet(a.cookie).getValue("cards").jsonArray.map { it.jsonObject.str("snapshot") }
        denied(401){service.viewedCustomerNews(null,emptyList())}
        assertEquals("false",service.viewedCustomerNews(a.cookie,snapshots()).str("viewed"))
        service.changeCustomerAlerts(a.cookie,subscription(engine))
        val before=snapshots()
        buy(s)
        assertEquals("false",service.viewedCustomerNews(a.cookie,before).str("viewed"))
        assertEquals("true",service.viewedCustomerNews(a.cookie,snapshots()).str("viewed"))
        clock.now=clock.now.plusSeconds(120)
        assertEquals(0,service.sendCustomerAlerts())
    }

    @Test fun `subscriptions require both device authorization and explicit preferences`() {
        val engine=transport()
        val access=save(shop());val other=save(shop())
        val settings=subscription(engine)
        denied(401){service.customerAlerts(null)}
        denied(401){service.changeCustomerAlerts("fake",settings)}
        denied(400){service.changeCustomerAlerts(access.cookie,settings.copy(rewards=false,messages=false))}
        denied(400){service.changeCustomerAlerts(access.cookie,settings.copy(timezone="No/Such/Zone"))}
        denied(409){service.changeCustomerAlerts(access.cookie,settings.copy(key="old"))}
        service.changeCustomerAlerts(access.cookie,settings)
        denied(409){service.changeCustomerAlerts(other.cookie,settings)}
        assertEquals("false",service.customerAlerts(other.cookie).str("enabled"))
        service.changeCustomerAlerts(access.cookie,CustomerAlerts(false))
        assertEquals("false",service.customerAlerts(access.cookie).str("enabled"))
        service.changeCustomerAlerts(other.cookie,settings)
        val target=service.walletDevices(other.cookie).list("devices").single().str("id")
        service.disconnectDevice(other.cookie,target)
        assertEquals(0,db.tx{c->c.one("SELECT count(*) FROM customer_wallet_alerts"){it.getInt(1)}})
    }

    @Test fun `silent hours coalesce available rewards and discard expired or unauthorized messages`() {
        var calls=0
        val engine=transport { calls++;201 }
        val s=shop();val a=save(s)
        clock.now=Instant.parse("2026-12-18T02:30:00Z") // 21:30 in Guayaquil
        service.changeCustomerAlerts(a.cookie,subscription(engine,true))
        buy(s)
        clock.now=clock.now.plusSeconds(120)
        assertEquals(0,service.sendCustomerAlerts())
        clock.now=Instant.parse("2026-12-18T13:00:00Z")
        assertEquals(1,service.sendCustomerAlerts())
        val event=CustomerEvent("Evento","Invitación",clock.now.toString(),clock.now.plusSeconds(900).toString())
        service.createCustomerEvent(s.staff,event,id())
        clock.now=clock.now.plusSeconds(100)
        assertEquals(0,service.sendCustomerAlerts())
        service.customerOptIn(a.cookie,a.card(),CustomerOptIn(null,true,a.detail().str("revision")))
        clock.now=clock.now.plusSeconds(100)
        assertEquals(1,service.sendCustomerAlerts())
        service.createCustomerEvent(s.staff,event.copy(title="Evento corto",endsAt=clock.now.plusSeconds(60).toString()),id())
        clock.now=clock.now.plusSeconds(120)
        assertEquals(0,service.sendCustomerAlerts())
        assertEquals(2,calls)
    }
    @Test fun `a failed delivery backs off and a stale provider subscription is removed`() {
        var calls=0
        val engine=transport { calls++;if(calls==1)503 else 410 }
        val s=shop();val a=save(s)
        service.changeCustomerAlerts(a.cookie,subscription(engine))
        buy(s)
        clock.now=clock.now.plusSeconds(61)
        assertEquals(0,service.sendCustomerAlerts())
        clock.now=clock.now.plusSeconds(30)
        assertEquals(0,service.sendCustomerAlerts())
        assertEquals(1,calls)
        clock.now=clock.now.plusSeconds(31)
        assertEquals(0,service.sendCustomerAlerts())
        assertEquals(2,calls)
        assertEquals("false",service.customerAlerts(a.cookie).str("enabled"))
    }
}
