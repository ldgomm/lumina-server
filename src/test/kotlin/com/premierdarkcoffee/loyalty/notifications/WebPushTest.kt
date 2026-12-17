package com.premierdarkcoffee.loyalty.notifications

import com.premierdarkcoffee.loyalty.shared.Problem
import java.math.BigInteger
import java.security.*
import java.security.spec.*
import java.util.Base64
import kotlin.test.*

class WebPushTest {
    // Public, non-production Appendix A test vector from https://www.rfc-editor.org/rfc/rfc8291.html
    private fun raw(value: String) = Base64.getUrlDecoder().decode(value)
    private val keys = BrowserKeys(
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcx"+"aOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        "BTBZMqHH6r4Tts7J_aSIgg"
    )
    @Test fun webPushEncryptionMatchesRfc8291() {
        val bytes = raw("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIg"+"Dll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8")
        val parameters = AlgorithmParameters.getInstance("EC").apply { initializeCurve() }
            .getParameterSpec(ECParameterSpec::class.java)
        val point = ECPoint(BigInteger(1,bytes.copyOfRange(1,33)),BigInteger(1,bytes.copyOfRange(33,65)))
        val factory = KeyFactory.getInstance("EC")
        val pair = KeyPair(factory.generatePublic(ECPublicKeySpec(point,parameters)),
            factory.generatePrivate(ECPrivateKeySpec(BigInteger(1,raw("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw")),parameters)))
        val plaintext = raw("V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24")
        val encrypted = pushRecord(keys,plaintext,pair,raw("DGv6ra1nlYgDCS1FRnbzlw"))
        assertContentEquals(raw("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27ml"+
            "mlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPT"+
            "pK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"),encrypted)
        val next=pushRecord(keys,plaintext)
        assertFalse(encrypted.contentEquals(next))
        assertFalse(next.contentEquals(pushRecord(keys,plaintext)))
    }
    private fun AlgorithmParameters.initializeCurve() = init(ECGenParameterSpec("secp256r1"))

    @Test fun onlyDedicatedSecureProvidersCanReceiveAPush() {
        val token="a".repeat(128)
        for (host in listOf("web.push.apple.com/","fcm.googleapis.com/fcm/send/","updates.push.services.mozilla.com/wpush/v2/",
            "wns2-bl2p.notify.windows.com/w/?token=")) {
            val sub = BrowserSubscription("https://$host$token",keys)
            sub.validate()
            assertFalse(sub.toString().contains(token))
        }
        for (host in listOf("http://web.push.apple.com/","https://localhost/","https://web.push.apple.com.example.org/",
            "https://example.org@web.push.apple.com/","https://fcm.googleapis.com/other/","https://web.push.apple.com:9090/",
            "https://example.org/#web.push.apple.com/","https://web.push.apple.com/?url=")){
            assertFailsWith<Problem> { BrowserSubscription(host+token,keys).validate() }
        }
    }

    @Test fun malformedBrowserKeysAreRejectedBeforeSavingTheEndpoint() {
        val endpoint="https://web.push.apple.com/"+"z".repeat(180)
        for (bad in listOf(keys.copy(auth=""),keys.copy(auth=keys.auth+"="),keys.copy(p256dh="broken"),
            keys.copy(p256dh=Base64.getUrlEncoder().withoutPadding().encodeToString(byteArrayOf(4)+ByteArray(64))))) {
            assertFailsWith<Problem> { BrowserSubscription(endpoint,bad).validate() }
        }
    }
}
