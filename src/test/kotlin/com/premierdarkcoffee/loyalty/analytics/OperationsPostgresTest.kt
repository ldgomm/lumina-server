package com.premierdarkcoffee.loyalty.analytics

import com.premierdarkcoffee.loyalty.access.Member
import com.premierdarkcoffee.loyalty.access.Staff
import com.premierdarkcoffee.loyalty.access.TeamAction
import com.premierdarkcoffee.loyalty.access.TeamChange
import com.premierdarkcoffee.loyalty.access.editTeamUser
import com.premierdarkcoffee.loyalty.access.teamAction
import com.premierdarkcoffee.loyalty.application.io
import com.premierdarkcoffee.loyalty.application.key
import com.premierdarkcoffee.loyalty.application.loyaltyRoutes
import com.premierdarkcoffee.loyalty.infrastructure.persistence.Database
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.infrastructure.persistence.rows
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.fidelity.StaffPermissions
import com.premierdarkcoffee.loyalty.fidelity.correctSale
import com.premierdarkcoffee.loyalty.fidelity.DeletePromotion
import com.premierdarkcoffee.loyalty.fidelity.previewPromotionRemoval
import com.premierdarkcoffee.loyalty.fidelity.deletePromotion
import com.premierdarkcoffee.loyalty.fidelity.SaleCorrection
import com.premierdarkcoffee.loyalty.shared.ProgramChange
import com.premierdarkcoffee.loyalty.shared.Reserve
import com.premierdarkcoffee.loyalty.marketing.Benefit
import com.premierdarkcoffee.loyalty.marketing.PurchaseItem
import com.premierdarkcoffee.loyalty.marketing.receiptQuote
import com.premierdarkcoffee.loyalty.shared.Confirm
import com.premierdarkcoffee.loyalty.shared.Kind
import com.premierdarkcoffee.loyalty.shared.NewBranch
import com.premierdarkcoffee.loyalty.shared.NewStaff
import com.premierdarkcoffee.loyalty.shared.NewTenant
import com.premierdarkcoffee.loyalty.shared.Problem
import com.premierdarkcoffee.loyalty.shared.Program
import com.premierdarkcoffee.loyalty.shared.Purchase
import com.premierdarkcoffee.loyalty.shared.Reward
import com.premierdarkcoffee.loyalty.shared.id
import com.premierdarkcoffee.loyalty.shared.json
import com.premierdarkcoffee.loyalty.shared.text
import com.premierdarkcoffee.loyalty.wallet.CounterRedemption
import com.premierdarkcoffee.loyalty.wallet.WalletEnrollment
import com.premierdarkcoffee.loyalty.wallet.enrollWithoutPassword
import com.premierdarkcoffee.loyalty.wallet.redeemAtCounter
import com.premierdarkcoffee.loyalty.wallet.summary

import com.zaxxer.hikari.*
import io.ktor.client.request.*
import io.ktor.client.statement.*
import io.ktor.http.*
import io.ktor.server.testing.*
import kotlinx.serialization.json.*
import org.junit.jupiter.api.*
import org.junit.jupiter.api.Test
import java.sql.DriverManager
import java.time.*
import java.util.concurrent.*
import kotlin.test.*

@Tag("postgres") @TestInstance(TestInstance.Lifecycle.PER_CLASS)
class OperationsPostgresTest {
    private val url=requireNotNull(System.getenv("TEST_DATABASE_URL"));private val user=System.getenv("TEST_DATABASE_USER")?:"postgres";private val password=System.getenv("TEST_DATABASE_PASSWORD")?:""
    private val schema="operations_"+id().replace("-","");private lateinit var db:Database;private lateinit var service:LoyaltyService
    private val at=Instant.parse("2026-11-10T18:00:00Z");private val admin="operations-admin-test-only-long-token"
    @BeforeAll fun setup(){DriverManager.getConnection(url,user,password).use{it.createStatement().use{s->s.execute("CREATE SCHEMA $schema")}};db=Database(HikariDataSource(HikariConfig().apply{jdbcUrl=url;username=user;this.password=this@OperationsPostgresTest.password;maximumPoolSize=8;connectionInitSql="SET search_path TO ${this@OperationsPostgresTest.schema}"}));db.migrate();service=atTime(at)}
    @AfterAll fun cleanup(){if(::db.isInitialized)db.close();DriverManager.getConnection(url,user,password).use{it.createStatement().use{s->s.execute("DROP SCHEMA $schema CASCADE")}}}
    private fun atTime(at:Instant)=LoyaltyService(db,"operations-pepper-test-only-long",Clock.fixed(at,ZoneOffset.UTC))
    private fun JsonObject.str(k:String)=getValue(k).jsonPrimitive.content
    private fun JsonObject.num(k:String)=getValue(k).jsonPrimitive.long
    private fun JsonObject.rows(k:String)=getValue(k).jsonArray.map{it.jsonObject}
    private fun JsonObject.summary()=getValue("summary").jsonObject
    private data class F(val owner:Staff,val token:String,val member:Member,val branch:String,val north:String,val program:String,val reward:String)
    private fun fixture():F {val slug="ops-"+id().take(10);val t=service.createTenant(NewTenant("Prueba operaciones",slug));val token=t.str("ownerToken");val owner=service.staff(token);val b=service.newBranch(owner,NewBranch("Centro","C")).str("id");val n=service.newBranch(owner,NewBranch("Norte","N")).str("id");val member=service.member(service.enrollWithoutPassword(slug,WalletEnrollment("=Cliente de prueba","DEMO12345",true, phone = "0991234567")).str("token"));val p=service.newProgram(owner,Program("Club",Kind.POINTS)).str("id");val r=service.saveReward(owner,Reward(p,"Café de cortesía",5)).str("id");return F(owner,token,member,b,n,p,r)}
    private fun hire(f:F,p:StaffPermissions=StaffPermissions(),name:String="Ana Pérez"):JsonObject=service.newStaff(f.owner,NewStaff("CASHIER",f.branch,name,requestId=id(),permissions=p))
    private fun input(f:F,branch:String=f.branch,amount:Long=1000)=Purchase(f.member.id,branch,id(),amount,"USD",programIds=setOf(f.program))
    private fun buy(f:F,s:Staff=f.owner,time:Instant=at,branch:String=f.branch,amount:Long=1000)=atTime(time).purchase(s,input(f,branch,amount),id())
    private fun redeem(f:F,s:Staff=f.owner){val revision=service.card(f.member).getValue("member").jsonObject.num("revision");service.redeemAtCounter(s,CounterRedemption(f.member.id,f.branch,f.reward,revision,1,true,true),id())}
    private fun report(f:F,q:OperationsQuery=OperationsQuery())=service.operationsReport(f.owner,q)
    private fun count(f:F,table:String)=db.tx{it.one("SELECT count(*) FROM $table WHERE tenant_id=?",f.owner.tenant){r->r.getLong(1)}}!!
    @Test fun `purchase-only cashier cannot deliver direct reserved or receipt rewards`() {
        val f=fixture();buy(f);val s=service.staff(hire(f,StaffPermissions(true,false)).str("token"));buy(f,s)
        assertEquals("REWARD_FORBIDDEN",assertFailsWith<Problem>{redeem(f,s)}.code)
        assertEquals("REWARD_FORBIDDEN",assertFailsWith<Problem>{service.confirm(s,Confirm("x".repeat(43),f.branch),id())}.code)
        assertEquals("REWARD_FORBIDDEN",assertFailsWith<Problem>{service.purchase(s,input(f).copy(rewardId=f.reward),id())}.code)
        assertEquals("REWARD_FORBIDDEN",assertFailsWith<Problem>{service.receiptQuote(s,input(f).copy(rewardId=f.reward))}.code)
        assertEquals(0,count(f,"redemptions"));assertEquals(2,count(f,"purchases"))
    }
    @Test fun `reward-only cashier can deliver but cannot record or quote purchases`() {
        val f=fixture();buy(f);val s=service.staff(hire(f,StaffPermissions(false,true)).str("token"));redeem(f,s)
        assertEquals("PURCHASE_FORBIDDEN",assertFailsWith<Problem>{buy(f,s)}.code)
        assertEquals("PURCHASE_FORBIDDEN",assertFailsWith<Problem>{service.receiptQuote(s,input(f))}.code)
        assertEquals(1,count(f,"redemptions"));assertEquals(1,count(f,"purchases"))
    }
    @Test fun `direct service callers cannot forge permission booleans`() {
        val f=fixture();val s=service.staff(hire(f,StaffPermissions(false,true)).str("token"))
        assertEquals("PURCHASE_FORBIDDEN",assertFailsWith<Problem>{buy(f,s.copy(version=null,permissions=StaffPermissions()))}.code)
    }
    @Test fun `permission changes invalidate fetched staff and preserve omitted values`() {
        val f=fixture();val h=hire(f);val s=service.staff(h.str("token"));service.editTeamUser(f.owner,s.id,TeamChange(1,"Ana Pérez","","CASHIER",f.branch,"Revisar permisos",StaffPermissions(true,false)))
        assertEquals(401,assertFailsWith<Problem>{buy(f,s)}.status)
        service.editTeamUser(f.owner,s.id,TeamChange(2,"Ana corregida","","CASHIER",f.branch,"Corregir el nombre"))
        assertEquals(StaffPermissions(true,false),service.staff(h.str("token")).permissions)
        val hst=service.managementActivity(f.owner.tenant,ManagementQuery(actorId=f.owner.id,kind="ADMIN",asOf=Instant.now().plusSeconds(1).coerceAtMost(at).toString()))
        assertFalse(hst.toString().contains(h.str("token")))
    }
    @Test fun `legacy creation hashes accept explicit equivalent default grants`() {
        val f=fixture();val input=NewStaff("CASHIER",f.branch,"Nombre",requestId=id());val a=service.newStaff(f.owner,input);val b=service.newStaff(f.owner,input.copy(permissions=StaffPermissions()))
        assertEquals(a["id"],b["id"]);assertNull(b["token"])
        assertEquals(409,assertFailsWith<Problem>{service.newStaff(f.owner,input.copy(permissions=StaffPermissions(true,false)))}.status)
    }
    @Test fun `no-operation and restricted-owner grants are rejected without adding users`() {
        val f=fixture();assertFailsWith<Problem>{hire(f,StaffPermissions(false,false))};assertFailsWith<Problem>{service.newStaff(f.owner,NewStaff("OWNER",permissions=StaffPermissions(false,true)))}
        assertEquals(1,count(f,"staff_tokens"))
    }
    @Test fun `permission removal serializes before a waiting purchase`() {
        val f=fixture();val h=hire(f);val s=service.staff(h.str("token"));val pool=Executors.newSingleThreadExecutor()
        DriverManager.getConnection(url,user,password).use{c->c.autoCommit=false;c.createStatement().use{it.execute("SET search_path TO $schema")};c.prepareStatement("SELECT tenant_id FROM business_access WHERE tenant_id=? FOR UPDATE").use{it.setString(1,f.owner.tenant);it.executeQuery().close()}
            try {val future=pool.submit<Any>{try{buy(f,s)}catch(e:Problem){e}};assertFailsWith<TimeoutException>{future.get(150,TimeUnit.MILLISECONDS)}
                c.prepareStatement("UPDATE staff_tokens SET allow_purchases=false,version=version+1 WHERE tenant_id=? AND id=?").use{it.setString(1,f.owner.tenant);it.setString(2,s.id);it.executeUpdate()};c.commit()
                assertEquals(401,(future.get(20,TimeUnit.SECONDS) as Problem).status);assertEquals(0,count(f,"purchases"))
            }finally{c.rollback();pool.shutdownNow()}}
    }
    @Test fun `old purchase replay cannot bypass newly restricted permissions`() {
        val f=fixture();val h=hire(f);val s=service.staff(h.str("token"));val p=input(f);val key=id();service.purchase(s,p,key)
        service.editTeamUser(f.owner,s.id,TeamChange(1,"Ana","","CASHIER",f.branch,"Solo entrega de premios",StaffPermissions(false,true)))
        assertEquals("PURCHASE_FORBIDDEN",assertFailsWith<Problem>{service.purchase(service.staff(h.str("token")),p,key)}.code);assertEquals(1,count(f,"purchases"))
    }
    @Test fun `report counts money once and distinct customers without summing groups`() {
        val f=fixture();val s=service.staff(hire(f).str("token"));buy(f,s,time=at.minusSeconds(86400));buy(f,s);buy(f,branch=f.north,amount=1500);redeem(f,s);redeem(f,s)
        val d=report(f);assertEquals(3,d.summary().num("purchases"));assertEquals(3500,d.summary().num("paidMinor"));assertEquals(2,d.summary().num("redemptions"));assertEquals(1,d.summary().num("buyers"));assertEquals(1,d.num("returningOnAnotherDay"));assertEquals(2,d.rows("users").size);assertEquals(2,d.rows("branches").size);assertEquals(3500,d.rows("users").sumOf{it.num("paidMinor")});assertEquals(3500,d.rows("branches").sumOf{it.num("paidMinor")})
    }
    @Test fun `report filters all metrics series users rewards and hours consistently`() {
        val f=fixture();val s=service.staff(hire(f).str("token"));buy(f,s);buy(f,branch=f.north,amount=5000);redeem(f,s)
        val d=report(f,OperationsQuery(branchId=f.branch,actorId=s.id));assertEquals(1000,d.summary().num("paidMinor"));assertEquals(1,d.summary().num("redemptions"));assertEquals(1,d.rows("daily").sumOf{it.num("purchases")});assertEquals(1,d.rows("hours").sumOf{it.num("purchases")});assertEquals(1,d.rows("rewards").sumOf{it.num("claims")});assertEquals(1,d.rows("users").size)
    }
    @Test fun `custom dates compare equal previous calendar periods and local hours`() {
        val f=fixture();buy(f,time=Instant.parse("2026-11-02T06:15:00Z"),amount=2000);buy(f,time=Instant.parse("2026-11-03T04:59:59Z"),amount=3000);buy(f,time=Instant.parse("2026-11-01T18:00:00Z"),amount=7000);buy(f,time=Instant.parse("2026-11-03T05:00:00Z"),amount=9000)
        val d=report(f,OperationsQuery(fromDate="2026-11-02",throughDate="2026-11-02"));assertEquals(5000,d.summary().num("paidMinor"));assertEquals(7000,d.getValue("previous").jsonObject.num("paidMinor"));assertEquals(listOf(1L,23L),d.rows("hours").map{it.num("hour")});assertEquals(1,d.num("days"));assertEquals(1,d.rows("daily").size)
    }
    @Test fun `zero activity includes zero daily series and no invented customers`() {
        val d=report(fixture(),OperationsQuery(days=7));assertEquals(0,d.summary().num("purchases"));assertEquals(7,d.rows("daily").size);assertTrue(d.rows("daily").all{it.num("paidMinor")==0L});assertTrue(d.rows("users").isEmpty());assertEquals(0,d.num("returningOnAnotherDay"))
    }
    @Test fun `reports reject foreign filters and keep archived actors identifiable`() {
        val f=fixture();val foreign=fixture();val h=hire(f);val s=service.staff(h.str("token"));buy(f,s)
        service.teamAction(f.owner,s.id,TeamAction(1,"ARCHIVE","Retiro definitivo",true));val d=report(f,OperationsQuery(actorId=s.id));assertEquals("ARCHIVED",d.rows("users").single().str("state"));assertEquals("Ana Pérez",d.rows("users").single().str("name"))
        assertEquals(404,assertFailsWith<Problem>{report(f,OperationsQuery(branchId=foreign.branch))}.status);assertEquals(404,assertFailsWith<Problem>{report(f,OperationsQuery(actorId=foreign.owner.id))}.status)
    }
    @Test fun `report and csv reads leave accounting member revision and audit untouched`() {
        val f=fixture();buy(f);redeem(f);val tables=listOf("purchases","redemptions","ledger","audit_events");val before=tables.associateWith{count(f,it)};val revision=service.card(f.member).getValue("member").jsonObject.num("revision")
        report(f);service.activityExport(f.owner,ManagementQuery(kind="OPERATIONS"));assertEquals(before,tables.associateWith{count(f,it)});assertEquals(revision,service.card(f.member).getValue("member").jsonObject.num("revision"))
    }
    @Test fun `export includes every page with exact money names receipt and safe formula text`() {
        val f=fixture();repeat(53){service.purchase(f.owner,input(f,amount=1234).copy(receipt="REC-$it",items=listOf(PurchaseItem("Café; grande","cafe",1,1234))),id())}
        val q=ManagementQuery(kind="OPERATIONS",branchId=f.branch);val page=service.managementActivity(f.owner.tenant,q);assertEquals(50,page.rows("items").size)
        val csv=service.activityExport(f.owner,q);assertTrue(csv.startsWith("\uFEFF"));assertEquals(55,csv.split("\r\n").size);assertTrue(csv.contains("\"12.34\""));assertTrue(csv.contains("\"'=Cliente de prueba\""));assertTrue(csv.contains("REC-52"));assertFalse(csv.contains(f.token));assertFalse(csv.contains("card_code"));assertFalse(csv.contains("identity_hash"));assertTrue(csv.contains("Café; grande"))
    }
    @Test fun `export snapshot cutoff filters dates and excludes newer operations`() {
        val f=fixture();buy(f,time=at.minusSeconds(60));val q=ManagementQuery(kind="OPERATIONS",asOf=at.minusSeconds(30).toString());val before=service.activityExport(f.owner,q);buy(f)
        assertEquals(before,service.activityExport(f.owner,q));assertEquals(1,service.managementActivity(f.owner.tenant,q).num("total"));assertEquals(1,report(f,OperationsQuery(asOf=q.asOf)).summary().num("purchases"))
    }
    @Test fun `export refuses excessive histories instead of truncating and requires first page`() {
        val f=fixture();db.tx{c->c.exec("INSERT INTO audit_events(id,tenant_id,actor_id,action,target_id,created_at) SELECT md5(i::text),?,?,'LOOKUP_MEMBER',?,?::timestamptz FROM generate_series(1,10001) i",f.owner.tenant,f.owner.id,f.member.id,at.toString())}
        assertEquals("EXPORT_TOO_LARGE",assertFailsWith<Problem>{service.activityExport(f.owner,ManagementQuery())}.code)
        assertEquals("EXPORT_PAGE",assertFailsWith<Problem>{service.activityExport(f.owner,ManagementQuery(offset=50))}.code)
        assertTrue(service.activityExport(f.owner,ManagementQuery(kind="PURCHASE")).startsWith("\uFEFF"))
    }
    @Test fun `suspended businesses retain reports and export without operational access`() {
        val f=fixture();buy(f);db.tx{it.exec("UPDATE business_access SET state='SUSPENDED' WHERE tenant_id=?",f.owner.tenant)}
        assertEquals(1,report(f).summary().num("purchases"));assertTrue(service.activityExport(f.owner,ManagementQuery(kind="PURCHASE")).contains("Compra"));assertEquals(423,assertFailsWith<Problem>{buy(f)}.status)
    }
    @Test fun `private endpoints authorize owner and platform and enforce date and csv contracts`()=testApplication {
        val f=fixture();val h=hire(f);buy(f);application{loyaltyRoutes(service,admin,"https://loyalty.test")}
        for(path in listOf("/api/staff/operations","/api/staff/activity.csv")){assertEquals(HttpStatusCode.Unauthorized,client.get(path).status);assertEquals(HttpStatusCode.Forbidden,client.get(path){bearerAuth(h.str("token"))}.status);assertEquals(HttpStatusCode.OK,client.get(path){bearerAuth(f.token)}.status)}
        for(suffix in listOf("operations","activity.csv")){val path="/api/platform/tenants/${f.owner.tenant}/$suffix";assertEquals(HttpStatusCode.Unauthorized,client.get(path){bearerAuth(f.token)}.status);assertEquals(HttpStatusCode.OK,client.get(path){bearerAuth(admin)}.status)}
        val csv=client.get("/api/staff/activity.csv?kind=OPERATIONS"){bearerAuth(f.token)};assertTrue(csv.headers[HttpHeaders.ContentType]!!.startsWith("text/csv"));assertEquals("no-store",csv.headers[HttpHeaders.CacheControl]);assertTrue(csv.headers[HttpHeaders.ContentDisposition]!!.contains("attachment"));assertFalse(csv.bodyAsText().contains(f.token))
        assertEquals(HttpStatusCode.BadRequest,client.get("/api/staff/operations?fromDate=2026-11-02"){bearerAuth(f.token)}.status)
    }
    @Test fun `migration reruns preserve credentials grants and ledger`() {
        val f=fixture();val h=hire(f,StaffPermissions(false,true));buy(f);db.migrate();assertEquals(StaffPermissions(false,true),service.staff(h.str("token")).permissions);assertEquals(f.owner,service.staff(f.token));assertEquals(1,count(f,"purchases"));assertEquals(17L,db.tx{it.one("SELECT count(*) FROM comeback_migrations"){r->r.getLong(1)}})
    }

    private fun performance(f:F,q:OperationsQuery=OperationsQuery())=service.promotionPerformance(f.owner,q)
    private fun JsonObject.program(id:String)=rows("programs").single{it.str("id")==id}
    private fun estimates(f:F,margin:Int?=4000,cost:Long?=125,price:Long?=250,revision:Int=0,key:String=id())=
        service.savePromotionEstimates(f.owner,PromotionEstimates(revision,margin,listOf(RewardEstimate(f.reward,cost,price))),key)

    @Test fun `performance separates unassigned sales from receipts shared by multiple promotion types`() {
        val f=fixture()
        val stamps=service.newProgram(f.owner,Program("Visitas",Kind.STAMPS)).str("id")
        val cash=service.newProgram(f.owner,Program("Saldo",Kind.CASHBACK,cashbackBps=500)).str("id")
        service.purchase(f.owner,input(f,amount=1001).copy(programIds=setOf(f.program,stamps,cash)),id())
        service.purchase(f.owner,input(f,amount=310).copy(programIds=emptySet()),id())
        val data=performance(f);val total=data.summary()
        assertEquals("1311",data.getValue("sales").jsonObject.str("paidMinor"))
        assertEquals("1001",total.str("paidMinor"));assertEquals(1,total.num("tickets"))
        assertEquals(1,total.num("shared"));assertEquals(1,total.num("buyers"))
        assertEquals(JsonNull,total["earned"]);assertEquals(JsonNull,total["spent"])
        assertEquals(1001,data.rows("byKind").sumOf{it.num("paidMinor")})
        assertEquals(listOf(333L,334L,334L),data.rows("programs").map{it.num("paidMinor")}.sorted())
        assertEquals("10",data.program(f.program).str("earned"))
        assertEquals("1",data.program(stamps).str("earned"))
        assertEquals("50",data.program(cash).str("earned"))
        assertFalse(data.toString().contains(f.member.id))
    }

    @Test fun `confirmed reward costs are explicit and do not convert point balances into money`() {
        val f=fixture();buy(f);redeem(f)
        val missing=performance(f).summary()
        assertEquals(1,missing.num("missingCosts"));assertEquals(1,missing.num("missingPrices"))
        assertEquals(JsonNull,missing["incentiveMinor"]);assertEquals(JsonNull,missing["benefitMinor"])
        assertEquals(JsonNull,missing["contributionMinor"])
        estimates(f)
        val data=performance(f);val row=data.summary()
        assertEquals("125",row.str("incentiveMinor"));assertEquals("250",row.str("benefitMinor"))
        assertEquals("275",row.str("contributionMinor"));assertEquals(1,row.num("claims"))
        assertEquals("5",data.program(f.program).str("spent"));assertEquals(1,data["settings"]!!.jsonObject.num("revision"))
        estimates(f,cost=0,price=null,revision=1)
        assertEquals("400",performance(f).summary().str("contributionMinor"))
        assertEquals(JsonNull,performance(f).summary()["benefitMinor"])
    }

    @Test fun `performance uses net corrections even when a promotion starts or stops earning`() {
        val f=fixture()
        val shop=service.newProgram(f.owner,Program("Monto mínimo",Kind.STAMPS,minimumSpendMinor=800)).str("id")
        val sale=service.purchase(f.owner,input(f,amount=900).copy(programIds=setOf(f.program,shop)),id()).str("purchaseId")
        fun correct(version:Int,amount:Long){
            val change=SaleCorrection(version,"Registro de importe equivocado",amount)
            val review=service.correctSale(f.owner,sale,change)
            service.correctSale(f.owner,sale,change.copy(review=review.str("review")),id())
        }
        correct(0,550)
        val reduced=performance(f)
        assertEquals(0,reduced.program(shop).num("tickets"));assertEquals("5",reduced.program(f.program).str("earned"))
        assertEquals(550,reduced.program(f.program).num("paidMinor"));assertEquals(0,reduced.summary().num("shared"))
        correct(1,1100)
        val restored=performance(f)
        assertEquals(1,restored.summary().num("tickets"))
        assertEquals(1100,restored.summary().num("paidMinor"));assertEquals(11,restored.program(f.program).num("earned"))
        assertEquals(550,restored.program(shop).num("paidMinor"));assertEquals(1,restored.program(shop).num("earned"))
    }

    @Test fun `actual discounts reduce the margin once even when the same purchase earns points`() {
        val f=fixture()
        val stamps=service.newProgram(f.owner,Program("Menú",Kind.STAMPS)).str("id")
        val reward=service.saveReward(f.owner,Reward(stamps,"Mitad de precio",1,benefit=Benefit(5000,"platos"))).str("id")
        service.purchase(f.owner,input(f,amount=1000).copy(programIds=setOf(stamps)),id())
        val revision=service.card(f.member).getValue("member").jsonObject.num("revision")
        val sale=input(f,amount=500).copy(items=listOf(PurchaseItem("Plato","platos",1,1000)),
            programIds=setOf(stamps,f.program),rewardId=reward,expectedRevision=revision,expectedRewardVersion=1,
            identityVerified=true,customerConfirmed=true)
        service.purchase(f.owner,sale,id())
        estimates(f,cost=null,price=null)
        val data=performance(f)
        assertEquals(2,data.summary().num("tickets"));assertEquals(1,data.summary().num("shared"))
        assertEquals(1500,data.summary().num("paidMinor"));assertEquals(500,data.summary().num("discountMinor"))
        assertEquals(500,data.summary().num("benefitMinor"));assertEquals(500,data.summary().num("incentiveMinor"))
        assertEquals(300,data.summary().num("contributionMinor"))
        assertEquals(1250,data.program(stamps).num("paidMinor"));assertEquals(500,data.program(stamps).num("discountMinor"))
        assertEquals(0,data.program(f.program).num("discountMinor"));assertEquals(250,data.program(f.program).num("paidMinor"))
        assertEquals(0,data.summary().num("standalone"));assertEquals(1,data.summary().num("claims"))
        assertTrue(data["settings"]!!.jsonObject.rows("rewards").none{it.str("rewardId")==reward})
        assertEquals(404,assertFailsWith<Problem>{service.savePromotionEstimates(f.owner,
            PromotionEstimates(1,4000,listOf(RewardEstimate(reward,20,30))),id())}.status)
    }

    @Test fun `visits use local dates and multiple same day receipts are not a return`() {
        val f=fixture()
        val q=OperationsQuery(fromDate="2026-11-02",throughDate="2026-11-03")
        buy(f,time=Instant.parse("2026-11-02T04:59:59Z"))
        buy(f,time=Instant.parse("2026-11-02T05:00:00Z"))
        buy(f,time=Instant.parse("2026-11-03T04:59:59Z"))
        assertEquals(0,performance(f,q).summary().num("repeatBuyers"))
        buy(f,time=Instant.parse("2026-11-03T05:00:00Z"))
        buy(f,time=Instant.parse("2026-11-04T05:00:00Z"))
        val row=performance(f,q).program(f.program)
        assertEquals(3,row.num("tickets"));assertEquals(1,row.num("repeatBuyers"))
        assertEquals(3000,row.num("paidMinor"));assertEquals(1000,row.num("previousPaidMinor"))
        assertEquals(1,row.num("previousBuyers"));assertEquals(0,row.num("absent"))
    }

    @Test fun `absences use the same audience as totals and disclose only a name suffix and last local day`() {
        val f=fixture()
        val q=OperationsQuery(days=7,branchId=f.branch)
        val other=service.newProgram(f.owner,Program("Visitas",Kind.STAMPS)).str("id")
        atTime(at.minusSeconds(10*86400)).purchase(f.owner,input(f).copy(programIds=setOf(f.program,other)),id())
        buy(f,time=at.minusSeconds(9*86400))
        atTime(at.minusSeconds(8*86400)).purchase(f.owner,input(f,branch=f.north).copy(programIds=emptySet()),id())
        val report=performance(f,q)
        assertEquals(1,report.summary().num("absent"))
        for(group in listOf("ALL","POINTS","STAMPS",other,f.program)){
            val list=service.promotionAbsences(f.owner,q,group,0)
            val person=list.rows("items").single()
            assertEquals(setOf("name","suffix","lastVisit"),person.keys)
            assertEquals("=Cliente de prueba",person.str("name"))
            assertEquals(4,person.str("suffix").length)
            assertEquals("2026-11-02",person.str("lastVisit"))
            assertEquals(1,list.num("total"))
            assertFalse(list.toString().contains(f.member.id))
        }
        assertEquals(0,service.promotionAbsences(f.owner,q,"CASHBACK",0).num("total"))
        assertEquals(0,service.promotionAbsences(f.owner,q.copy(branchId=f.north),"ALL",0).num("total"))
        service.purchase(f.owner,input(f,branch=f.north).copy(programIds=emptySet()),id())
        assertEquals(0,service.promotionAbsences(f.owner,q,other,0).num("total"))
        assertEquals(0,performance(f,q).summary().num("absent"))
    }

    @Test fun `removed members and foreign programs cannot be displayed in absences`() {
        val f=fixture();val other=fixture();val q=OperationsQuery(days=7)
        buy(f,time=at.minusSeconds(8*86400))
        fun people()=service.promotionAbsences(f.owner,q,f.program,0)
        assertEquals(1,people().num("total"))
        assertEquals(404,assertFailsWith<Problem>{service.promotionAbsences(f.owner,q,other.program,0)}.status)
        assertEquals(400,assertFailsWith<Problem>{service.promotionAbsences(f.owner,q,"unknown",0)}.status)
        assertEquals(400,assertFailsWith<Problem>{service.promotionAbsences(f.owner,q,"ALL",-1)}.status)
        val contact=service.customerWorkspace(f.owner,f.member.id,CustomerTimelineQuery())["member"]!!.jsonObject.num("contactVersion")
        service.removeCustomer(f.owner,f.member.id,CustomerRemoval(contact.toInt(),true),id())
        assertEquals(0,people().num("total"));assertTrue(people().rows("items").isEmpty())
        val summary=performance(f,q).summary()
        assertEquals(0,summary.num("absent"));assertEquals(0,summary.num("previousBuyers"))
        assertEquals(1000,summary.num("previousPaidMinor"))
    }

    @Test fun `absence pages stay in one business and count each past buyer once`() {
        val f=fixture();val q=OperationsQuery(days=7)
        val slug=db.tx{it.one("SELECT slug FROM tenants WHERE id=?",f.owner.tenant){rs->rs.getString(1)}}!!
        val lastWeek=atTime(at.minusSeconds(9*86400))
        for(index in 1..21){
            val record=service.enrollWithoutPassword(slug,WalletEnrollment("Prueba $index","DEMO678$index",true,phone="0991234567"))
            val person=service.member(record.str("token"))
            lastWeek.purchase(f.owner,input(f).copy(memberId=person.id),id())
        }
        val page=service.promotionAbsences(f.owner,q,"ALL",0)
        val next=service.promotionAbsences(f.owner,q,"ALL",20)
        assertEquals(21,page.num("total"));assertEquals(20,page.rows("items").size)
        assertTrue(page.getValue("hasMore").jsonPrimitive.boolean)
        assertFalse(next.getValue("hasMore").jsonPrimitive.boolean)
        assertEquals(21,(page.rows("items")+next.rows("items")).map{it.str("name")}.toSet().size)
        assertEquals(page.num("total"),performance(f,q).summary().num("absent"))
    }

    @Test fun `lost activity considers a later visit at another branch without reallocating revenue`() {
        val f=fixture()
        val q=OperationsQuery(days=7,branchId=f.branch)
        buy(f,time=at.minusSeconds(8*86400))
        assertEquals(1,performance(f,q).program(f.program).num("absent"))
        service.purchase(f.owner,input(f,branch=f.north,amount=100).copy(programIds=emptySet()),id())
        val row=performance(f,q).program(f.program)
        assertEquals(0,row.num("absent"));assertEquals(0,row.num("tickets"));assertEquals(1000,row.num("previousPaidMinor"))
        assertEquals(0,performance(f,q)["sales"]!!.jsonObject.num("paidMinor"))
        assertEquals(1100,performance(f)["sales"]!!.jsonObject.num("paidMinor"))
    }

    @Test fun `expired and cancelled holds are not expenses and branch rewards can have a negative contribution`() {
        val f=fixture();buy(f,branch=f.north)
        val hold=service.reserve(f.member,Reserve(f.reward),id())
        assertEquals(0,performance(f).summary().num("claims"))
        service.cancel(f.member,hold.str("id"),id())
        assertEquals(0,performance(f).summary().num("claims"))
        val expiring=service.reserve(f.member,Reserve(f.reward),id())
        atTime(at.plusSeconds(360)).expireBatch()
        assertEquals(0,performance(f).summary().num("claims"))
        assertTrue(expiring.str("id").isNotBlank())
        redeem(f);estimates(f)
        val local=performance(f,OperationsQuery(branchId=f.branch)).summary()
        assertEquals(0,local.num("paidMinor"));assertEquals(1,local.num("claims"))
        assertEquals(-125,local.num("contributionMinor"))
        assertEquals(400,performance(f,OperationsQuery(branchId=f.north)).summary().num("contributionMinor"))
    }

    @Test fun `owner cost revisions are isolated atomic and idempotent even for partial changes`() {
        val f=fixture();val other=fixture();buy(f);redeem(f)
        val key=id()
        assertEquals(1,estimates(f,key=key).num("revision"))
        assertEquals("true",estimates(f,key=key).str("replayed"))
        assertEquals("IDEMPOTENCY_CONFLICT",assertFailsWith<Problem>{estimates(f,cost=126,key=key)}.code)
        assertEquals("ESTIMATES_CHANGED",assertFailsWith<Problem>{estimates(f)}.code)
        val mixed=PromotionEstimates(1,1000,listOf(RewardEstimate(f.reward,6,7),RewardEstimate(other.reward,1,2)))
        assertEquals(404,assertFailsWith<Problem>{service.savePromotionEstimates(f.owner,mixed,id())}.status)
        assertEquals(0,performance(other)["settings"]!!.jsonObject.num("revision"))
        assertEquals(275,performance(f).summary().num("contributionMinor"))
        val before=count(f,"ledger")
        service.savePromotionEstimates(f.owner,PromotionEstimates(1,2000,emptyList()),id())
        assertEquals(75,performance(f).summary().num("contributionMinor"))
        estimates(f,margin=null,cost=null,price=null,revision=2)
        assertEquals(1,performance(f).summary().num("missingCosts"))
        assertEquals(before,count(f,"ledger"));assertEquals(1,count(f,"purchases"))
    }

    @Test fun `invalid or duplicate estimates and foreign branch filters fail before any changes`() {
        val f=fixture();val other=fixture()
        assertEquals(404,assertFailsWith<Problem>{performance(f,OperationsQuery(branchId=other.branch))}.status)
        assertEquals(400,assertFailsWith<Problem>{performance(f,OperationsQuery(days=400))}.status)
        assertEquals(400,assertFailsWith<Problem>{performance(f,OperationsQuery(fromDate="2026-01-01"))}.status)
        assertEquals(400,assertFailsWith<Problem>{performance(f,OperationsQuery(actorId=id()))}.status)
        for (bad in listOf(-1,10001)) assertEquals("INVALID_MARGIN",assertFailsWith<Problem>{estimates(f,margin=bad)}.code)
        for (bad in listOf(-1L,1000000001L)) assertEquals("INVALID_ESTIMATE",assertFailsWith<Problem>{estimates(f,cost=bad)}.code)
        val duplicates=List(2){RewardEstimate(f.reward,0,0)}
        assertEquals("INVALID_ESTIMATES",assertFailsWith<Problem>{
            service.savePromotionEstimates(f.owner,PromotionEstimates(0,0,duplicates),id())}.code)
        assertEquals(0,count(f,"promotion_cost_settings"))
        assertEquals(0,count(f,"promotion_reward_estimates"))
    }

    @Test fun `paused and removed promotions retain historical earnings and fulfillment with no new sales`() {
        val f=fixture();buy(f);redeem(f);estimates(f)
        service.editProgram(f.owner,f.program,ProgramChange(1,Program("Club",Kind.POINTS,active=false)))
        val paused=performance(f).program(f.program)
        assertEquals("PAUSED",paused.str("state"))
        val review=service.previewPromotionRemoval(f.owner,f.program)
        service.deletePromotion(f.owner,f.program,DeletePromotion(2,review.str("impactHash"),"ELIMINAR",true),id())
        val archived=performance(f).program(f.program)
        assertEquals("REMOVED",archived.str("state"));assertEquals(10,archived.num("earned"))
        assertEquals(5,archived.num("spent"));assertEquals(1,archived.num("claims"))
        assertEquals(paused["contributionMinor"],archived["contributionMinor"])
    }

    @Test fun `stale owner and cashier cannot read costs and concurrent updates have one winner`() {
        val f=fixture()
        val cashier=service.staff(hire(f).str("token"))
        assertEquals(403,assertFailsWith<Problem>{service.promotionPerformance(cashier)}.status)
        assertEquals(403,assertFailsWith<Problem>{estimates(f.copy(owner=cashier))}.status)
        assertEquals(401,assertFailsWith<Problem>{service.promotionPerformance(f.owner.copy(version=99))}.status)
        val pool=Executors.newFixedThreadPool(3)
        val barrier=CyclicBarrier(3)
        try {
            val results=(1L..3L).map { cost -> pool.submit<String> {
                barrier.await(10,TimeUnit.SECONDS)
                try { estimates(f,cost=cost); "ok" } catch (e:Problem) { e.code }
            }}.map { it.get(30,TimeUnit.SECONDS) }
            assertEquals(1,results.count{it=="ok"});assertEquals(2,results.count{it=="ESTIMATES_CHANGED"})
            assertEquals(1,performance(f)["settings"]!!.jsonObject.num("revision"))
        } finally { pool.shutdownNow() }
    }

    @Test fun `promotion report endpoints keep estimates private to the live owner`()=testApplication {
        val f=fixture();val employee=hire(f).str("token")
        application { loyaltyRoutes(service,admin,"https://loyalty.test") }
        val people="/api/staff/promotion-absences?group=POINTS"
        assertEquals(HttpStatusCode.Unauthorized,client.get(people).status)
        assertEquals(HttpStatusCode.Forbidden,client.get(people){bearerAuth(employee)}.status)
        val empty=client.get(people){bearerAuth(f.token)}
        assertEquals(HttpStatusCode.OK,empty.status)
        assertEquals("no-store",empty.headers[HttpHeaders.CacheControl])
        assertTrue(json.parseToJsonElement(empty.bodyAsText()).jsonObject.rows("items").isEmpty())
        val path="/api/staff/promotion-performance"
        assertEquals(HttpStatusCode.Unauthorized,client.get(path).status)
        assertEquals(HttpStatusCode.Forbidden,client.get(path){bearerAuth(employee)}.status)
        val payload=json.encodeToString(PromotionEstimates(0,3500,listOf(RewardEstimate(f.reward,250,400))))
        suspend fun store(token:String)=client.put("/api/staff/promotion-estimates"){
            bearerAuth(token);contentType(ContentType.Application.Json);header("Idempotency-Key",id());setBody(payload)
        }
        assertEquals(HttpStatusCode.Forbidden,store(employee).status)
        assertEquals(HttpStatusCode.OK,store(f.token).status)
        val response=client.get(path+"?days=7"){bearerAuth(f.token)}
        assertEquals(HttpStatusCode.OK,response.status)
        assertEquals("no-store",response.headers[HttpHeaders.CacheControl])
        val data=json.parseToJsonElement(response.bodyAsText()).jsonObject
        assertEquals(3500,data["settings"]!!.jsonObject.num("marginBps"))
        assertEquals(7,data.num("days"));assertEquals(0,data.summary().num("tickets"))
        assertFalse(data.toString().contains("Cliente de prueba"))
    }
}
