package com.premierdarkcoffee.loyalty.marketing

import com.premierdarkcoffee.loyalty.application.body
import com.premierdarkcoffee.loyalty.application.io
import com.premierdarkcoffee.loyalty.application.key
import com.premierdarkcoffee.loyalty.businesses.identity
import com.premierdarkcoffee.loyalty.infrastructure.persistence.instant
import com.premierdarkcoffee.loyalty.shared.id
import com.premierdarkcoffee.loyalty.shared.json
import com.premierdarkcoffee.loyalty.shared.obj
import com.premierdarkcoffee.loyalty.wallet.WalletPass
import com.premierdarkcoffee.loyalty.wallet.appleJson
import com.premierdarkcoffee.loyalty.wallet.presentation.googleWalletTemplate
import com.premierdarkcoffee.loyalty.wallet.providers.ServiceAccountGoogleProvider
import com.premierdarkcoffee.loyalty.wallet.providers.WalletDeliveryFailure
import com.premierdarkcoffee.loyalty.wallet.providers.WalletHttp
import com.premierdarkcoffee.loyalty.wallet.providers.WalletHttpResponse
import com.premierdarkcoffee.loyalty.wallet.providers.walletLogo

import kotlinx.serialization.json.*
import org.junit.jupiter.api.Test
import java.io.ByteArrayInputStream
import java.net.URLDecoder
import java.nio.file.Files
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.Signature
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset
import java.util.Base64
import java.util.zip.ZipInputStream
import kotlin.test.*

class EngagementGoogleTest {
    companion object { val rsa = KeyPairGenerator.getInstance("RSA").apply { initialize(2048) }.generateKeyPair() }
    private val origin = "https://wallet.example.com"
    private val clock = Clock.fixed(Instant.parse("2026-11-03T15:00:00Z"), ZoneOffset.UTC)
    private fun account() = obj("type" to "service_account", "client_email" to "wallet@example.iam.gserviceaccount.com", "private_key_id" to "test-key-123",
        "private_key" to ("-----BEGIN " + "PRIVATE KEY-----\n" + Base64.getMimeEncoder().encodeToString(rsa.private.encoded) + "\n-----END " + "PRIVATE KEY-----\n"))
    private fun pass() = WalletPass("tenant", "member", "11111111-1111-1111-1111-111111111111", "pass-secret-different-from-card-code", obj("businessName" to "Café de prueba", "name" to "Cliente", "slug" to "test", "currency" to "USD", "cardCode" to "public-card-code", "canOperate" to true,
        "balances" to listOf(obj("name" to "Visitas", "kind" to "STAMPS", "available" to 4), obj("name" to "Devolución", "kind" to "CASHBACK", "available" to 125))), 5, clock.instant(), "pass.com.example.loyalty", "12345.loyalty_member", "12345.loyalty_tenant")
    private fun jwtPayload(jwt: String) = json.parseToJsonElement(Base64.getUrlDecoder().decode(jwt.split('.')[1]).toString(Charsets.UTF_8)).jsonObject
    private fun fakeGoogle(responses: MutableList<WalletHttpResponse>, calls: MutableList<Triple<String,String,String?>>): ServiceAccountGoogleProvider = ServiceAccountGoogleProvider("12345", account(), clock, WalletHttp { method,url,_,body -> calls += Triple(method,url,body); responses.removeAt(0) })
    @Test fun `Google brand updates class once and ignores an older design`() {
        val calls=mutableListOf<Triple<String,String,String?>>()
        val responses=mutableListOf(WalletHttpResponse(200,"{\"access_token\":\"test\",\"expires_in\":3600}"))
        repeat(4){responses+=WalletHttpResponse(200,"{}")}
        val provider=fakeGoogle(responses,calls)
        fun styled(version:Int,name:String)=pass().copy(snapshot=JsonObject(pass().snapshot+obj("designVersion" to version,"design" to json.parseToJsonElement(json.encodeToString(WalletDesign(displayName=name,logoPng=Base64.getEncoder().encodeToString(walletLogo(36))))))))
        provider.sync(styled(2,"Mi marca"),origin);provider.sync(styled(2,"Mi marca"),origin);provider.sync(styled(1,"Antes"),origin)
        val updates=calls.filter{it.first=="PATCH" && it.second.contains("loyaltyClass/")}
        assertEquals(1,updates.size);assertTrue(updates.single().third!!.contains("Mi marca"));assertTrue(updates.single().third!!.contains("/wallet/brand/test/logo.png?v="))
        assertEquals(googleWalletTemplate(),json.parseToJsonElement(updates.single().third!!).jsonObject["classTemplateInfo"])
        assertTrue(responses.isEmpty())
    }

    @Test fun `provider replaces removed promotion slots and modules on the same object`() {
        val calls = mutableListOf<Triple<String, String, String?>>()
        val provider = fakeGoogle(mutableListOf(WalletHttpResponse(200,"{\"access_token\":\"test\",\"expires_in\":3600}"), WalletHttpResponse(200,"{}"), WalletHttpResponse(200,"{}")), calls)
        val current = pass().copy(snapshot = JsonObject(pass().snapshot + obj(
            "balances" to listOf(obj("programId" to "a", "name" to "Visitas", "kind" to "STAMPS", "available" to 7)),
            "rewardProgress" to listOf(obj("id" to "r", "programId" to "a", "kind" to "STAMPS", "goal" to 7, "name" to "Premio retirado")))))
        provider.sync(current, origin)
        val removed = current.copy(snapshot = JsonObject(current.snapshot + obj("balances" to emptyList<JsonObject>(), "rewardProgress" to emptyList<JsonObject>())))
        provider.sync(removed, origin)
        val requests = calls.filter { it.first == "PATCH" && it.second.contains("loyaltyObject/") }
        assertEquals(2, requests.size); assertEquals(requests.first().second, requests.last().second)
        assertTrue(requests.first().third!!.contains("Premio retirado"))
        val latest = json.parseToJsonElement(requests.last().third!!).jsonObject
        assertFalse(latest.toString().contains("Premio retirado"))
        assertEquals("Activa", latest.getValue("secondaryLoyaltyPoints").jsonObject.getValue("balance").jsonObject.getValue("string").jsonPrimitive.content)
        assertEquals(current.googleId, latest.getValue("id").jsonPrimitive.content)
        assertEquals("public-card-code", latest.getValue("barcode").jsonObject.getValue("value").jsonPrimitive.content)
        assertTrue(latest.containsKey("textModulesData"))
    }

    @Test fun `approved class design updates resubmit review without replacing either Wallet identity`() {
        val requests = mutableListOf<Triple<String, String, String?>>()
        val provider = ServiceAccountGoogleProvider("12345", account(), clock, WalletHttp { method, url, _, body ->
            requests += Triple(method, url, body)
            when {
                url.contains("oauth2.googleapis.com") -> WalletHttpResponse(200, "{\"access_token\":\"test-token\",\"expires_in\":3600}")
                url.contains("loyaltyClass/") -> {
                    val patch = json.parseToJsonElement(requireNotNull(body)).jsonObject
                    if (patch["reviewStatus"]?.jsonPrimitive?.content == "UNDER_REVIEW") WalletHttpResponse(200, "{\"reviewStatus\":\"approved\"}")
                    else WalletHttpResponse(400, "{\"error\":{\"message\":\"reviewStatus must be underReview\"}}")
                }
                else -> WalletHttpResponse(200, "{}")
            }
        })
        fun styled(version: Int, name: String) = pass().copy(snapshot = JsonObject(pass().snapshot + obj(
            "designVersion" to version, "design" to json.parseToJsonElement(json.encodeToString(WalletDesign(displayName = name))))))
        val current = styled(2, "Mi marca")
        val appleBefore = current.appleJson(current.appleType!!, "ABCDEFGHIJ", origin)
        provider.sync(current, origin)
        provider.sync(current, origin)
        provider.sync(styled(3, "Marca actualizada"), origin)
        val branded = styled(5, "Marca actualizada")
        val custom = branded.design().copy(pointDesign = WalletDesign().appearance(null).copy(composition = "PRECISION"))
        provider.sync(branded.copy(snapshot=JsonObject(branded.snapshot+obj("design" to json.encodeToJsonElement(custom)))), origin)
        provider.sync(styled(4, "Marca anterior"), origin)
        val classRequests = requests.filter { it.second.contains("loyaltyClass/") }
        assertEquals(2, classRequests.size)
        assertTrue(classRequests.all { it.first == "PATCH" && it.second.endsWith(current.googleClass!!) })
        assertTrue(classRequests.all { json.parseToJsonElement(it.third!!).jsonObject["reviewStatus"] == JsonPrimitive("UNDER_REVIEW") })
        assertTrue(requests.filter { it.second.contains("loyaltyObject/") }.all { it.second.endsWith(current.googleId!!) })
        assertEquals(appleBefore, current.appleJson(current.appleType!!, "ABCDEFGHIJ", origin))
        assertEquals(current.serial, appleBefore["serialNumber"]?.jsonPrimitive?.content)
    }

    @Test fun `failed class update remains retryable and is cached only after success`() {
        var designCalls = 0
        val provider = ServiceAccountGoogleProvider("12345", account(), clock, WalletHttp { _, url, _, _ ->
            when {
                url.contains("oauth2.googleapis.com") -> WalletHttpResponse(200, "{\"access_token\":\"test-token\",\"expires_in\":3600}")
                url.contains("loyaltyClass/") -> WalletHttpResponse(if (++designCalls == 1) 503 else 200, "{}")
                else -> WalletHttpResponse(200, "{}")
            }
        })
        val design = json.parseToJsonElement(json.encodeToString(WalletDesign()))
        val current = pass().copy(snapshot = JsonObject(pass().snapshot + obj("designVersion" to 1, "design" to design)))
        assertEquals("GOOGLE_DESIGN_503", assertFailsWith<WalletDeliveryFailure> { provider.sync(current, origin) }.reason)
        provider.sync(current, origin)
        provider.sync(current, origin)
        assertEquals(2, designCalls)
    }

}
