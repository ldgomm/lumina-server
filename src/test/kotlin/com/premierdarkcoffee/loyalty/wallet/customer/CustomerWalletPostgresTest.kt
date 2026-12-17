package com.premierdarkcoffee.loyalty.wallet.customer

import com.premierdarkcoffee.loyalty.access.*
import com.premierdarkcoffee.loyalty.analytics.CustomerRemoval
import com.premierdarkcoffee.loyalty.analytics.removeCustomer
import com.premierdarkcoffee.loyalty.application.loyaltyRoutes
import com.premierdarkcoffee.loyalty.billing.AccessChange
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.marketing.*
import com.premierdarkcoffee.loyalty.notifications.*
import com.premierdarkcoffee.loyalty.shared.*
import com.premierdarkcoffee.loyalty.wallet.*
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
