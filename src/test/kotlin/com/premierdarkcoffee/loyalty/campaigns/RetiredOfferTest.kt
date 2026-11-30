package com.premierdarkcoffee.loyalty.campaigns

import com.premierdarkcoffee.loyalty.businesses.SimplePromotionSetup
import com.premierdarkcoffee.loyalty.shared.*
import com.premierdarkcoffee.loyalty.wallet.presentation.walletEarningRules
import kotlinx.serialization.encodeToString
import org.junit.jupiter.api.Test
import java.time.Instant
import java.time.ZoneId
import kotlin.test.*

class RetiredOfferTest {
    private val zone = ZoneId.of("America/Guayaquil")
    private val regular = Program("Normal", Kind.POINTS)
    private val archived = regular.copy(blackFridayYear=2026, blackFridayMessage="Condición histórica")

    @Test fun `old clients cannot publish the removed template in any year`() {
        for (year in listOf(2026,2027,2028)) {
            assertEquals("PROMOTION_RETIRED", assertFailsWith<Problem> { archived.copy(blackFridayYear=year).validate() }.code)
        }
    }
    @Test fun `old template conditions cannot be submitted without the marker`() {
        assertFailsWith<Problem> { regular.copy(blackFridayMessage="Condición histórica").validate() }
    }
    @Test fun `historical programs can be read without altering their stored fields`() {
        assertEquals(archived, json.decodeFromString<Program>(json.encodeToString(archived)))
        assertTrue(archived.retiredOffer)
    }
    @Test fun `regular program serialization and idempotency payloads are unchanged`() {
        val old="""{"name":"Normal","kind":"POINTS","active":true,"unitMinor":100,"pointsPerUnit":1,"cashbackBps":0,"stampsPerPurchase":1,"minimumSpendMinor":1,"branchIds":[],"window":{"startsAt":null,"endsAt":null,"weekdays":[1,2,3,4,5,6,7],"localStart":null,"localEnd":null},"bonuses":[],"productGroup":"","countUnits":false}"""
        assertEquals(old, json.encodeToString(regular))
        assertEquals("""{"program":$old,"rewardName":"Premio","rewardCost":3}""",json.encodeToString(SimplePromotionSetup(regular,"Premio",3)))
    }
    @Test fun `archived rules earn zero even on the former campaign date`() {
        assertEquals(0,archived.earn(1000,id(),Instant.parse("2026-11-27T17:00:00Z"),zone))
        assertEquals(0,archived.earn(1000,id(),Instant.parse("2027-11-26T17:00:00Z"),zone))
    }
    @Test fun `regular business rules keep earning and respect their own November dates`() {
        val scheduled=regular.copy(window=Window(startsAt="2026-11-01T05:00:00Z",endsAt="2026-12-01T05:00:00Z"))
        scheduled.validate()
        assertEquals(10,scheduled.earn(1000,id(),Instant.parse("2026-11-27T17:00:00Z"),zone))
        assertEquals(0,scheduled.earn(1000,id(),Instant.parse("2026-12-01T05:00:00Z"),zone))
    }
    @Test fun `simple promotion creation distinguishes regular offers from withdrawn templates`() {
        SimplePromotionSetup(regular,"Premio",3).validate()
        assertFailsWith<Problem>{SimplePromotionSetup(archived,"Premio",3).validate()}
    }
    @Test fun `pass earning rules do not advertise retired promotional copy`() {
        val rules=walletEarningRules(archived,"USD",zone)
        assertFalse(rules.contains("Viernes Negro"))
        assertFalse(rules.contains("Condición histórica"))
        assertContains(walletEarningRules(regular,"USD",zone),"por cada")
    }
}
