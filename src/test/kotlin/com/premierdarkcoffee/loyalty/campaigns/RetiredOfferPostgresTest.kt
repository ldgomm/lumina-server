package com.premierdarkcoffee.loyalty.campaigns

import com.premierdarkcoffee.loyalty.access.*
import com.premierdarkcoffee.loyalty.businesses.*
import com.premierdarkcoffee.loyalty.fidelity.*
import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.shared.*
import com.premierdarkcoffee.loyalty.wallet.*
import com.zaxxer.hikari.HikariConfig
import com.zaxxer.hikari.HikariDataSource
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Tag
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import java.sql.DriverManager
import java.time.*
import java.util.Base64
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

@Tag("postgres") @TestInstance(TestInstance.Lifecycle.PER_CLASS)
class RetiredOfferPostgresTest {
    private val url=requireNotNull(System.getenv("TEST_DATABASE_URL"))
    private val user=System.getenv("TEST_DATABASE_USER")?:"postgres"
    private val password=System.getenv("TEST_DATABASE_PASSWORD")?:""
    private val schema="archived_offer_"+id().replace("-","")
    private val pepper="retired-offer-pepper-long-enough"
    private val before=Instant.parse("2026-12-01T04:59:58Z")
    private lateinit var db:Database
    private fun service(at:Instant=before)=LoyaltyService(db,pepper,Clock.fixed(at,ZoneOffset.UTC))
    @BeforeAll fun setup(){
        DriverManager.getConnection(url,user,password).use{it.createStatement().use{s->s.execute("CREATE SCHEMA $schema")}}
        db=Database(HikariDataSource(HikariConfig().apply{jdbcUrl=url;username=user;this.password=this@RetiredOfferPostgresTest.password;maximumPoolSize=4;connectionInitSql="SET search_path TO ${this@RetiredOfferPostgresTest.schema}"}));db.migrate()
    }
    @AfterAll fun cleanup(){if(::db.isInitialized)db.close();DriverManager.getConnection(url,user,password).use{it.createStatement().use{s->s.execute("DROP SCHEMA $schema CASCADE")}}}
    private fun JsonObject.str(key:String)=getValue(key).jsonPrimitive.content
    private val regular=Program("Puntos",Kind.POINTS,unitMinor=1000)
    private val retired=regular.copy(blackFridayYear=2026,blackFridayMessage="Condiciones originales")
    private data class F(val owner:Staff,val member:Member,val branch:String,val program:String,val reward:String)
    private fun fixture():F {
        val s=service();val slug="tienda-"+id().take(12);val tenant=s.createTenant(NewTenant("Tienda de prueba",slug));val owner=s.staff(tenant.str("ownerToken"));val branch=s.newBranch(owner,NewBranch("Centro","C")).str("id")
        val member=s.member(s.enrollWithoutPassword(slug,WalletEnrollment("Cliente","DEMO10001",true, phone = "0991234567")).str("token"));val setup=s.createSimplePromotion(owner,SimplePromotionSetup(regular,"Premio de prueba",1),id())
        return F(owner,member,branch,setup.str("programId"),setup.str("rewardId"))
    }
    private fun count(f:F,table:String)=db.tx{c->c.one("SELECT count(*) FROM $table WHERE tenant_id=?",f.owner.tenant){it.getLong(1)}!!}
    private fun balance(f:F)=db.tx{c->c.one("SELECT available FROM balances WHERE tenant_id=? AND member_id=? AND program_id=?",f.owner.tenant,f.member.id,f.program){it.getLong(1)}?:0}
    private fun buy(f:F,s:LoyaltyService=service(),selected:Set<String>?=null)=s.purchase(f.owner,Purchase(f.member.id,f.branch,id(),1000,"USD",programIds=selected),id())

    // Rebuild the preceding schema inside one transaction, insert an immutable
    // historical version, then exercise the same extension used in production.
    private fun upgrade(f:F) = db.tx { c ->
        c.exec("ALTER TABLE program_versions DROP CONSTRAINT retired_offer_config")
        val original=requireNotNull(javaClass.getResource("/com/premierdarkcoffee/loyalty/infrastructure/persistence/migrations/V015.sql")).readText()
        c.createStatement().use { it.execute(original) }
        c.exec("INSERT INTO program_versions(tenant_id,program_id,version,config) VALUES(?,?,2,?::jsonb)",f.owner.tenant,f.program,json.encodeToString(retired))
        c.exec("UPDATE programs SET current_version=2 WHERE tenant_id=? AND id=?",f.owner.tenant,f.program)
        c.exec("DELETE FROM lumina_extensions WHERE name='retired-offers'")
        MembershipSchema.apply(c)
    }
    @Test fun `once applied the upgrade stays idempotent`() {
        val f=fixture()
        upgrade(f)
        val stamp=db.tx { c -> c.one("SELECT deleted_at FROM programs WHERE tenant_id=? AND id=?",f.owner.tenant,f.program){it.getTimestamp(1)} }
        db.migrate()
        assertTrue(stamp!=null)
        assertEquals(stamp,db.tx { c -> c.one("SELECT deleted_at FROM programs WHERE tenant_id=? AND id=?",f.owner.tenant,f.program){it.getTimestamp(1)} })
        assertEquals(1,db.tx { c -> c.one("SELECT count(*) FROM lumina_extensions WHERE name='retired-offers'"){it.getInt(1)} })
    }
    @Test fun `cached clients cannot publish an archived program through either creation endpoint`() {
        val f=fixture()
        assertEquals(409,assertFailsWith<Problem>{service().newProgram(f.owner,retired)}.status)
        assertEquals(409,assertFailsWith<Problem>{service().createSimplePromotion(f.owner,SimplePromotionSetup(retired,"Premio",1),id())}.status)
        assertEquals(1,count(f,"programs"))
    }
    @Test fun `archived rewards are ineligible during the original month with ledger intact`() {
        val f=fixture()
        buy(f)
        upgrade(f)
        assertFailsWith<Problem>{service().reserve(f.member,Reserve(f.reward),id())}
        assertFailsWith<Problem>{buy(f,selected=setOf(f.program))}
        assertEquals(1,balance(f))
        assertEquals(1,count(f,"purchases"))
    }
    @Test fun `an old reserved reward cannot be confirmed and its balance is released on cancel`() {
        val f=fixture()
        buy(f)
        val hold=service().reserve(f.member,Reserve(f.reward),id())
        upgrade(f)
        assertFailsWith<Problem>{service().confirm(f.owner,Confirm(hold.str("token"),f.branch),id())}
        service().cancel(f.member,hold.str("id"),id())
        assertEquals(1,balance(f))
    }
    @Test fun `retirement does not affect another business or ordinary purchases`() {
        val f=fixture()
        val other=fixture()
        upgrade(f)
        buy(f)
        buy(other)
        assertEquals(0,balance(f))
        assertEquals(1,balance(other))
        assertEquals(1,count(f,"purchases"))
        assertEquals(1,count(other,"purchases"))
    }
    @Test fun `old settings cannot be republished as normal by editing the archived id`() {
        val f=fixture()
        upgrade(f)
        assertEquals(404,assertFailsWith<Problem>{service().editProgram(f.owner,f.program,ProgramChange(2,regular))}.status)
        assertFailsWith<java.sql.SQLException> { db.tx { c ->
            c.exec("INSERT INTO program_versions(tenant_id,program_id,version,config) VALUES(?,?,3,?::jsonb)",f.owner.tenant,f.program,json.encodeToString(retired))
        } }
    }
    @Test fun `the same Apple and Google card refreshes without the archived benefit`() {
        val f=fixture()
        buy(f)
        val wallets=WalletService(service(),"https://example.test",WalletCipher(Base64.getEncoder().encodeToString(ByteArray(32){5})))
        val before=wallets.materialize(f.member)
        upgrade(f)
        assertTrue(db.tx { c -> c.one("SELECT next_scan_at <= now() FROM wallet_passes WHERE tenant_id=? AND member_id=?",f.owner.tenant,f.member.id){it.getBoolean(1)} }==true)
        val after=wallets.materialize(f.member)
        assertEquals(before.serial,after.serial)
        assertEquals(before.token,after.token)
        assertTrue(after.snapshot.getValue("balances").jsonArray.isEmpty())
        assertTrue(after.snapshot.getValue("rewardProgress").jsonArray.isEmpty())
        assertFalse(after.appleJson("pass.test","TEAM","https://example.test").toString().contains("Premio de prueba"))
        assertFalse(after.googleJson("object","class","https://example.test").toString().contains("Premio de prueba"))
    }
    @Test fun `normal promotion creation and access restrictions still apply`() {
        val f=fixture()
        val other=fixture()
        val cashier=service().staff(service().newStaff(f.owner,NewStaff("CASHIER",f.branch)).str("token"))
        assertEquals(403,assertFailsWith<Problem>{service().createSimplePromotion(cashier,SimplePromotionSetup(regular,"Premio",1),id())}.status)
        assertEquals(404,assertFailsWith<Problem>{service().editProgram(other.owner,f.program,ProgramChange(1,regular))}.status)
        val key=id()
        val setup=SimplePromotionSetup(regular,"Otro premio",2)
        val first=service().createSimplePromotion(f.owner,setup,key)
        assertEquals(first.str("rewardId"),service().createSimplePromotion(f.owner,setup,key).str("rewardId"))
        assertEquals(2,count(f,"rewards"))
    }
}
