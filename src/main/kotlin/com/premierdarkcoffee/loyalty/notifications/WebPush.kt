package com.premierdarkcoffee.loyalty.notifications

import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.infrastructure.persistence.Database
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.shared.*
import com.premierdarkcoffee.loyalty.wallet.WalletCipher
import kotlinx.serialization.Serializable
import java.net.URI
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.nio.ByteBuffer
import java.security.*
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.security.spec.X509EncodedKeySpec
import java.time.Clock
import java.time.Duration
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

private val encoder = Base64.getUrlEncoder().withoutPadding()
private val decoder = Base64.getUrlDecoder()
private fun ByteArray.encoded() = encoder.encodeToString(this)
private fun String.encoded() = toByteArray().encoded()
private fun String.bytes(size: Int) = decoder.decode(this).also {
    require(it.size == size && it.encoded() == this)
}
private val random = SecureRandom()
internal fun newKeyPair(): KeyPair = KeyPairGenerator.getInstance("EC").run {
    initialize(ECGenParameterSpec("secp256r1"), random)
    generateKeyPair()
}
internal fun KeyPair.publicBytes(): ByteArray {
    val point = (public as ECPublicKey).w
    fun fixed(value: java.math.BigInteger) = (ByteArray(32) + value.toByteArray()).takeLast(32).toByteArray()
    return byteArrayOf(4) + fixed(point.affineX) + fixed(point.affineY)
}

@Serializable internal data class BrowserKeys(val p256dh: String, val auth: String) {
    override fun toString() = "BrowserKeys(private)"
}
@Serializable internal data class BrowserSubscription(val endpoint: String, val keys: BrowserKeys) {
    fun validate() {
        val valid = runCatching {
            require(endpoint.length in 40..2048 && endpoint.all { it.code in 33..126 })
            val url = URI(endpoint)
            require(url.scheme == "https" && url.rawAuthority == url.host && url.port == -1)
            require(url.userInfo == null && url.rawFragment == null && url.normalize() == url)
            val token = "[A-Za-z0-9_:=.-]{20,1900}"
            // The browser supplies a capability URL. Never post to arbitrary hosts or follow redirects.
            when (url.host) {
                "fcm.googleapis.com" -> require(url.rawQuery == null && url.rawPath.matches(Regex("/(?:fcm|wp)/send/$token")))
                "web.push.apple.com" -> require(url.rawQuery == null && url.rawPath.matches(Regex("/$token")))
                "updates.push.services.mozilla.com" -> require(url.rawQuery == null && url.rawPath.matches(Regex("/wpush/v[12]/$token")))
                else -> {
                    require(url.host.matches(Regex("[a-z0-9-]{1,50}\\.notify\\.windows\\.com")))
                    require(url.rawPath == "/w/" && url.rawQuery.orEmpty().matches(Regex("token=[a-zA-Z0-9%+_./~=-]{20,1900}")))
                }
            }
            keys.auth.bytes(16)
            val peer = publicPoint(keys.p256dh.bytes(65))
            val params = peer.params
            val p = (params.curve.field as java.security.spec.ECFieldFp).p
            val x = peer.w.affineX
            val y = peer.w.affineY
            require(x < p && y < p && (y*y).mod(p) == (x*x*x + params.curve.a*x + params.curve.b).mod(p))
        }.isSuccess
        need(valid, "PUSH_UNSUPPORTED", "Este navegador no ofrece una suscripción compatible. Puedes ver las novedades en Avisos.")
    }

    fun fingerprint() = Security.hash(endpoint)
    override fun toString() = "BrowserSubscription(private)"
}

private val curve by lazy {
    AlgorithmParameters.getInstance("EC").run {
        init(ECGenParameterSpec("secp256r1"))
        getParameterSpec(java.security.spec.ECParameterSpec::class.java)
    }
}
private fun publicPoint(raw: ByteArray): ECPublicKey {
    require(raw.size == 65 && raw[0].toInt() == 4)
    val point = java.security.spec.ECPoint(java.math.BigInteger(1,raw.copyOfRange(1,33)),
        java.math.BigInteger(1,raw.copyOfRange(33,65)))
    return KeyFactory.getInstance("EC").generatePublic(java.security.spec.ECPublicKeySpec(point,curve)) as ECPublicKey
}

// RFC 8291, section 3.4 and RFC 8188. One small record and a new ephemeral key per message.
// This key pair is always independent of the persistent VAPID signing identity.
internal fun pushRecord(keys: BrowserKeys, payload: ByteArray, ephemeral: KeyPair = newKeyPair(),
                        salt: ByteArray = ByteArray(16).also(random::nextBytes)): ByteArray {
    require(payload.size in 1..512 && salt.size == 16)
    val user = keys.p256dh.bytes(65)
    val sender = ephemeral.publicBytes()
    val shared = KeyAgreement.getInstance("ECDH").run {
        init(ephemeral.private)
        doPhase(publicPoint(user),true)
        generateSecret()
    }
    fun hmac(key: ByteArray, data: ByteArray) = Mac.getInstance("HmacSHA256").run {
        init(SecretKeySpec(key, "HmacSHA256"))
        doFinal(data)
    }
    val key = hmac(keys.auth.bytes(16),shared)
    val ikm = hmac(key,"WebPush: info\u0000".toByteArray() + user + sender + byteArrayOf(1))
    val prk = hmac(salt,ikm)
    val cek = hmac(prk,"Content-Encoding: aes128gcm\u0000\u0001".toByteArray()).copyOf(16)
    val nonce = hmac(prk,"Content-Encoding: nonce\u0000\u0001".toByteArray()).copyOf(12)
    val encrypted = Cipher.getInstance("AES/GCM/NoPadding").run {
        init(Cipher.ENCRYPT_MODE,SecretKeySpec(cek,"AES"),GCMParameterSpec(128,nonce))
        doFinal(payload + byteArrayOf(2))
    }
    return ByteBuffer.allocate(86 + encrypted.size).put(salt).putInt(4096).put(65).put(sender).put(encrypted).array()
}

internal enum class PushApplication(val site: String) {
    WALLET("https://wallet.premierdarkcoffee.com/app"),
    PORTAL("https://lumina.premierdarkcoffee.com")
}

internal enum class PushResult { SENT, GONE, RETRY }
private val http by lazy {
    HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4))
        .followRedirects(HttpClient.Redirect.NEVER).build()
}
private fun deliver(request: HttpRequest) =
    http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()

/** Browser push signing identities are generated locally on demand, sealed and backed up.
 * The application never imports pass signing keys or exposes a subscription in its responses. */
internal class WebPush(
    private val db: Database,
    val cipher: WalletCipher,
    private val clock: Clock,
    private val send: (HttpRequest) -> Int = ::deliver
) {
    private val signers = java.util.concurrent.ConcurrentHashMap<PushApplication,KeyPair>()

    private fun signer(app: PushApplication) = signers.computeIfAbsent(app) {
        val context = "web-push-signer-v1:${app.name}"
        db.tx { c ->
            fun read() = c.one("SELECT public_key,sealed_key FROM browser_push_keys WHERE app=?",app.name) {
                val factory = KeyFactory.getInstance("EC")
                val pub = factory.generatePublic(X509EncodedKeySpec(decoder.decode(it.getString(1))))
                val key = factory.generatePrivate(PKCS8EncodedKeySpec(decoder.decode(cipher.decrypt(it.getString(2),context))))
                KeyPair(pub,key)
            }
            read() ?: run {
                val pair = newKeyPair()
                c.exec("INSERT INTO browser_push_keys(app,public_key,sealed_key) VALUES(?,?,?) ON CONFLICT DO NOTHING",
                    app.name,pair.public.encoded.encoded(),cipher.encrypt(pair.private.encoded.encoded(),context))
                requireNotNull(read())
            }
        }
    }
    fun applicationKey(app: PushApplication): String = signer(app).publicBytes().encoded()

    fun notify(app: PushApplication, sub: BrowserSubscription, ref: String): PushResult {
        sub.validate()
        require(ref.matches(Regex("[a-f0-9]{64}")))
        val endpoint = URI(sub.endpoint)
        val audience = "https://"+endpoint.host
        val pair = signer(app)
        val expiry = clock.instant().epochSecond + 3600L
        val claims = obj("aud" to audience, "sub" to app.site, "exp" to expiry)
        val content = """{"typ":"JWT","alg":"ES256"}""".encoded() + "." + claims.toString().encoded()
        val signature = Signature.getInstance("SHA256withECDSAinP1363Format").run {
            initSign(pair.private)
            update(content.toByteArray())
            sign().encoded()
        }
        // No customer information, merchant names, amounts, links or access tokens are transmitted.
        val payload = obj("ref" to ref).toString().toByteArray()
        val request = HttpRequest.newBuilder(endpoint).timeout(Duration.ofSeconds(7))
            .header("Authorization","vapid t=$content.$signature, k=${pair.publicBytes().encoded()}")
            .header("Content-Type","application/octet-stream").header("Content-Encoding","aes128gcm")
            .header("TTL","600").header("Urgency","normal").header("Topic","lumina-"+app.name.lowercase())
            .POST(HttpRequest.BodyPublishers.ofByteArray(pushRecord(sub.keys,payload))).build()
        return when (try { send(request) } catch (_: java.io.IOException) { 0 }) {
            200,201,202,204 -> PushResult.SENT
            404,410 -> PushResult.GONE
            else -> PushResult.RETRY
        }
    }
}
