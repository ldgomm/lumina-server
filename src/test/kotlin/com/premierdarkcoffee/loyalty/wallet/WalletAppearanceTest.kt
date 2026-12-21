package com.premierdarkcoffee.loyalty.wallet

import com.premierdarkcoffee.loyalty.marketing.*
import com.premierdarkcoffee.loyalty.shared.Problem
import com.premierdarkcoffee.loyalty.shared.json
import com.premierdarkcoffee.loyalty.shared.obj
import com.premierdarkcoffee.loyalty.wallet.artwork.artwork
import com.premierdarkcoffee.loyalty.wallet.presentation.rewardFocus
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.*
import org.junit.jupiter.api.Test
import java.time.Instant
import kotlin.test.*

class WalletAppearanceTest {
    private val origin = "https://wallet.example"
    private val visits = "00000000-0000-0000-0000-000000000001"
    private val purchases = "00000000-0000-0000-0000-000000000002"
    private val base = WalletDesign(displayName = "Café Brisa", composition = "PANORAMA")
    private val stamps = WalletAppearance("TICKET", "#4c1832", "#ffffff", "#ffd8e4", "♥", "SOLID", "#ffc269")
    private val points = WalletAppearance("PRECISION", "#d6f4ff", "#101820", "#254761", "★", "AURORA")
    private val both = base.copy(stampDesign = stamps, pointDesign = points, featuredProgramId = visits)

    private fun card(s: Long, p: Long, design: WalletDesign = both, goal: Long = 8,
                     mode: String = "AUTOMATIC", active: Boolean = true): WalletPass {
        fun balance(id: String, kind: String, n: Long) =
            obj("programId" to id, "kind" to kind, "available" to n, "name" to kind)
        fun reward(id: String, kind: String, name: String, cost: Long) =
            obj("programId" to id, "id" to id, "kind" to kind, "name" to name, "goal" to cost, "walletProgressMode" to mode)
        val snapshot = obj("businessName" to "Café", "slug" to "brisa", "name" to "Eva", "currency" to "USD",
            "canOperate" to active, "cardCode" to "same-qr", "design" to json.encodeToJsonElement(design),
            "balances" to listOf(balance(visits,"STAMPS",s), balance(purchases,"POINTS",p)),
            "rewardProgress" to listOf(reward(purchases,"POINTS","Postre",100), reward(visits,"STAMPS","Café",goal)))
        return WalletPass("tenant","person","serial","token",snapshot,1,Instant.EPOCH,"pass.test","123.eva","123.shop")
    }

    @Test fun `old designs preserve their snapshot and automatic booklet until explicitly overridden`() {
        val old = json.encodeToJsonElement(base).jsonObject
        assertFalse("stampDesign" in old || "pointDesign" in old)
        assertEquals(base, json.decodeFromJsonElement<WalletDesign>(old))
        assertEquals("STAMPBOOK",card(7,40,base).artwork().composition)
        assertEquals("PANORAMA",card(7,90,base).artwork().composition)
        assertEquals(card(7,40,base).artwork(),card(7,40,base.copy(pointDesign=points)).artwork())
        assertEquals(card(7,90,base).artwork(),card(7,90,base.copy(stampDesign=stamps)).artwork())
        assertEquals(base.appearance(null),both.appearance("CASHBACK"))
    }

    @Test fun `only the leading reward changes Apple colors and personal artwork with a stable Google class`() {
        val brand = card(0,0,base).googleBrand(origin)
        for ((pass,look) in listOf(card(7,40) to stamps,card(7,90) to points,card(7,100) to points,
            card(7,0) to stamps,card(4,50) to stamps,card(8,110) to stamps,
            card(8,110,both.copy(featuredProgramId=purchases)) to points)) {
            val isStamp = look == stamps
            assertEquals(if (isStamp) visits else purchases,pass.rewardFocus().target?.id)
            val apple = pass.appleJson("pass.test","team",origin)
            val google = pass.googleJson("123.eva","123.shop",origin)
            assertEquals(walletRgb(look.background), apple.getValue("backgroundColor").jsonPrimitive.content)
            assertEquals(walletRgb(look.foreground), apple.getValue("foregroundColor").jsonPrimitive.content)
            assertEquals(walletRgb(look.label), apple.getValue("labelColor").jsonPrimitive.content)
            assertEquals("serial",apple.getValue("serialNumber").jsonPrimitive.content)
            assertEquals("123.eva",google.getValue("id").jsonPrimitive.content)
            assertEquals(brand,pass.googleBrand(origin))
            assertFalse("hexBackgroundColor" in google)
            for (data in listOf(apple,google)) {
                assertContains(data.toString(),"same-qr")
                assertContains(data.toString(),"♥") // stamp detail, even while points lead
                assertFalse(data.toString().contains("★"))
            }
            val art = pass.artwork()
            assertEquals(look.composition,art.composition)
            assertEquals(if (isStamp) 2 else 1,art.symbol)
            assertEquals(look.background.drop(1),art.background)
            assertEquals(look.artworkAccent?.drop(1),art.accent)
            assertEquals(look.artworkStyle,art.style)
            assertEquals(if (isStamp) 8 else 100,art.total)
            assertContains(google.getValue("heroImage").toString(),art.path())
        }
    }

    @Test fun `custom stamps use the chosen composition for individual and continuous progress and pause restores base`() {
        for ((p,filled) in listOf(card(4,0,mode="BAR") to 50,card(20,0,goal=21) to 95)) {
            val art = p.artwork()
            assertEquals("TICKET",art.composition)
            assertEquals(100,art.total)
            assertEquals(filled,art.filled)
        }
        val paused = card(4,90,active=false)
        assertEquals(0,paused.artwork().total)
        assertEquals(base.composition,paused.artwork().composition)
        assertEquals(base.background.drop(1),paused.artwork().background)
    }

    @Test fun `both appearances are validated even if inactive and cannot contain another brand or promotion`() {
        both.validate()
        assertEquals(both,json.decodeFromString<WalletDesign>(json.encodeToString(both)))
        for (bad in listOf(stamps.copy(artworkAccent="red"),stamps.copy(background="#000"),
            stamps.copy(label=stamps.background),stamps.copy(foreground=stamps.background),
            stamps.copy(stampSymbol="invalid"),stamps.copy(artworkStyle="CSS"),stamps.copy(composition="../"))) {
            assertFailsWith<Problem>{ both.copy(stampDesign=bad).validate() }
            assertFailsWith<Problem>{ both.copy(pointDesign=bad).validate() }
        }
        val extra = JsonObject(json.encodeToJsonElement(points).jsonObject + obj("logoPng" to "other"))
        assertFailsWith<SerializationException>{ json.decodeFromJsonElement<WalletAppearance>(extra) }
    }
}
