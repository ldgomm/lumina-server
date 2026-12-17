package com.premierdarkcoffee.loyalty.wallet.customer

import com.premierdarkcoffee.loyalty.access.Member
import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.json.*
import java.security.SecureRandom
import java.sql.Connection
import java.sql.Timestamp
import java.time.Instant

/**
 * An enrollment or in-person restore authorizes one card. Neither a document,
 * a contact number nor the QR presented at checkout is a sign-in credential.
 * Only this service touches collection credentials. The browser receives its
 * opaque device secret in an HttpOnly cookie, never as part of a JSON payload.
 */
internal const val DEVICE_SECONDS = 180 * 86400
private const val GRANT_SECONDS = 180L
private const val ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
private val random = SecureRandom()
private val credential = Regex("[A-Za-z0-9_-]{43}")
internal data class Device(val wallet: String, val id: String, val expires: Instant) {
    fun due(now: Instant) = expires > now && expires <= now.plusSeconds(14L * 86400)
}
internal data class Saved(val response: JsonObject, val cookie: String? = null)

private fun expired(): Nothing = throw Problem(401, "DEVICE_EXPIRED",
    "Tu acceso a Lúmina Wallet terminó. Vincula el dispositivo o recupera la tarjeta en el negocio.")
private fun unavailable(): Nothing = throw Problem(410, "CODE_UNAVAILABLE",
    "El código venció, ya se usó o es incorrecto. Obtén uno nuevo.")
internal fun missingCard(): Nothing = throw Problem(404, "CARD_UNAVAILABLE",
    "Esta tarjeta ya no está en tu Wallet. Actualiza la lista.")

internal fun Connection.device(secret: String?, now: Instant, lock: Boolean = false): Device? {
    if (secret == null || !credential.matches(secret)) return null
    val hash = Security.hash(secret)
    val owner = one("SELECT wallet_id,id,expires_at FROM customer_wallet_devices WHERE token_hash=? AND expires_at>?",
        hash, Timestamp.from(now)) { Device(it.getString(1), it.getString(2), it.getTimestamp(3).toInstant()) } ?: return null
    // Serialize membership changes for one wallet. Re-check the device after waiting.
    if (lock) {
        one("SELECT id FROM customer_wallets WHERE id=? FOR UPDATE", owner.wallet) { true } ?: return null
        one("SELECT id FROM customer_wallet_devices WHERE wallet_id=? AND token_hash=? AND expires_at>?",
            owner.wallet, hash, Timestamp.from(now)) { true } ?: return null
    }
    return owner
}

internal fun Connection.requireDevice(secret: String?, now: Instant, lock: Boolean = false): Device =
    device(secret, now, lock) ?: expired()

private fun Connection.attachDevice(wallet: String, kind: String, now: Instant): String {
    val secret = Security.token()
    exec("""INSERT INTO customer_wallet_devices(id,wallet_id,token_hash,device_kind,created_at,expires_at)
        VALUES (?,?,?,?,?,?)""", id(), wallet, Security.hash(secret), kind, Timestamp.from(now),
        Timestamp.from(now.plusSeconds(DEVICE_SECONDS.toLong())))
    return secret
}

private fun Connection.memberForSession(hash: String, now: Instant): Member =
    one("""SELECT s.tenant_id,s.member_id FROM member_sessions s JOIN members m
        ON m.tenant_id=s.tenant_id AND m.id=s.member_id
        WHERE s.token_hash=? AND s.expires_at>? AND m.removed_at IS NULL""", hash, Timestamp.from(now)) {
        Member(it.getString(1), it.getString(2))
    } ?: throw Problem(401, "PROOF_EXPIRED", "Este registro ya no está abierto. Pide al negocio que recupere tu tarjeta.")

private fun LoyaltyService.verified(c: Connection, hash: String): Member {
    val member = c.memberForSession(hash, clock.instant())
    lockMember(c, member.tenant, member.id)
    // A concurrent restore, logout or removal must be resolved before accepting this proof.
    if (c.one("""SELECT token_hash FROM member_sessions WHERE token_hash=? AND tenant_id=?
            AND member_id=? AND expires_at>? FOR SHARE""", hash, member.tenant, member.id,
            Timestamp.from(clock.instant())) { true } != true) expired()
    return member
}

private fun Connection.requireFresh(hash: String) {
    need(one("SELECT 1 FROM customer_wallet_used_proofs WHERE session_hash=?", hash) { true } == null,
        "PROOF_USED", "Este registro ya se guardó. Vincula tu dispositivo o pide al negocio que recupere la tarjeta.", 409)
}

private fun Connection.cleanup(now: Instant) {
    val time = Timestamp.from(now)
    exec("DELETE FROM customer_wallet_codes WHERE expires_at<=?", time)
    exec("DELETE FROM customer_wallet_devices WHERE expires_at<=?", time)
    exec("""DELETE FROM customer_wallets w WHERE NOT EXISTS
        (SELECT 1 FROM customer_wallet_devices d WHERE d.wallet_id=w.id)""")
}

private fun LoyaltyService.attach(c: Connection, secret: String?, kind: String, member: Member, proof: String): Saved {
    val now = clock.instant()
    val current = c.device(secret, now, true)
    val wallet = current?.wallet ?: id()
    val linked = c.one("SELECT wallet_id,id FROM customer_wallet_cards WHERE tenant_id=? AND member_id=?",
        member.tenant, member.id) { it.getString(1) to it.getString(2) }
    if (linked != null) {
        need(linked.first == wallet, "CARD_ALREADY_SAVED",
            "Ya guardaste esta tarjeta. Abre tu Wallet y vincula el dispositivo desde Ajustes.", 409)
        return Saved(obj("card" to linked.second))
    }
    c.requireFresh(proof)
    need(c.one("SELECT 1 FROM customer_wallet_cards WHERE wallet_id=? AND tenant_id=?", wallet, member.tenant) { true } == null,
        "BUSINESS_ALREADY_SAVED", "Esta Wallet ya tiene una tarjeta del negocio. Usa tu propia Wallet para guardar otra.", 409)
    if (current == null) c.exec("INSERT INTO customer_wallets VALUES (?,?)", wallet, Timestamp.from(now))
    val card = id()
    c.exec("INSERT INTO customer_wallet_cards(id,wallet_id,tenant_id,member_id,added_at) VALUES (?,?,?,?,?)",
        card, wallet, member.tenant, member.id, Timestamp.from(now))
    c.exec("""INSERT INTO customer_wallet_used_proofs(session_hash)
        SELECT token_hash FROM member_sessions WHERE tenant_id=? AND member_id=? ON CONFLICT DO NOTHING""",
        member.tenant, member.id)
    val cookie = if (current == null) c.attachDevice(wallet, kind, now) else null
    c.exec("""DELETE FROM customer_wallet_codes WHERE session_hash IN
        (SELECT token_hash FROM member_sessions WHERE tenant_id=? AND member_id=?)""", member.tenant, member.id)
    return Saved(obj("card" to card), cookie)
}

internal fun LoyaltyService.saveCard(secret: String?, token: String, kind: String): Saved = db.tx { c ->
    val proof = Security.hash(token)
    val member = verified(c, proof)
    c.cleanup(clock.instant())
    attach(c, secret, kind, member, proof)
}

private fun Connection.grant(device: String?, session: String?, now: Instant): JsonObject {
    val code = CharArray(12) { ALPHABET[random.nextInt(ALPHABET.length)] }.concatToString()
    val until = now.plusSeconds(GRANT_SECONDS)
    exec("DELETE FROM customer_wallet_codes WHERE device_id=? OR session_hash=? OR expires_at<=?",
        device, session, Timestamp.from(now))
    exec("INSERT INTO customer_wallet_codes(code_hash,device_id,session_hash,expires_at) VALUES (?,?,?,?)",
        Security.hash(code), device, session, Timestamp.from(until))
    return obj("code" to code, "expiresIn" to GRANT_SECONDS)
}

// The external camera may open a registration in a different cookie store from the installed app.
internal fun LoyaltyService.cardCodeForApp(token: String): JsonObject = db.tx { c ->
    val hash = Security.hash(token)
    val member = verified(c, hash)
    need(c.one("SELECT 1 FROM customer_wallet_cards WHERE tenant_id=? AND member_id=?",
        member.tenant, member.id) { true } == null, "CARD_ALREADY_SAVED",
        "Ya guardaste esta tarjeta. Vincula el dispositivo desde Ajustes en tu Wallet.", 409)
    c.requireFresh(hash)
    c.grant(null, hash, clock.instant())
}

internal fun LoyaltyService.deviceCode(secret: String?): JsonObject = db.tx { c ->
    val device = c.requireDevice(secret, clock.instant(), true)
    c.grant(device.id, null, clock.instant())
}

internal fun LoyaltyService.cancelDeviceCode(secret: String?) = db.tx { c ->
    val device = c.requireDevice(secret, clock.instant(), true)
    c.exec("DELETE FROM customer_wallet_codes WHERE device_id=?", device.id)
    obj("ok" to true)
}

internal fun LoyaltyService.acceptCode(secret: String?, input: String, kind: String, renew: Boolean = false): Saved {
    val code = input.replace("-", "").replace(" ", "").uppercase()
    if (code.length != 12 || !code.all { it in ALPHABET }) unavailable()
    val hash = Security.hash(code)
    return db.tx { c ->
        val grant = c.one("""SELECT session_hash,device_id FROM customer_wallet_codes
            WHERE code_hash=? AND expires_at>?""", hash, Timestamp.from(clock.instant())) {
            it.getString(1) to it.getString(2)
        } ?: unavailable()
        fun consume() {
            if (c.exec("DELETE FROM customer_wallet_codes WHERE code_hash=? AND expires_at>?",
                    hash, Timestamp.from(clock.instant())) != 1) unavailable()
        }
        val session = grant.first
        if (session != null) {
            if (renew) unavailable()
            val member = verified(c, session)
            consume()
            return@tx attach(c, secret, kind, member, session)
        }
        val now = clock.instant()
        val source = c.one("""SELECT w.id FROM customer_wallet_devices d JOIN customer_wallets w ON d.wallet_id=w.id
            WHERE d.id=? AND d.expires_at>? FOR UPDATE OF w""", grant.second, Timestamp.from(now)) { it.getString(1) }
            ?: unavailable()
        // A renewal is explicitly authorized by another active device of this wallet.
        // Recheck the issuer after the collection lock and keep all membership changes atomic.
        val checked = clock.instant()
        if (c.one("SELECT 1 FROM customer_wallet_devices WHERE id=? AND wallet_id=? AND expires_at>?",
                grant.second, source, Timestamp.from(checked)) { true } != true) unavailable()
        val target = c.device(secret, checked)
        if (renew) {
            if (target == null) expired()
            need(target.wallet == source && target.id != grant.second, "RENEWAL_DEVICE",
                "Usa un código de otro dispositivo vinculado a esta misma Wallet.", 409)
            need(target.due(checked), "RENEWAL_EARLY",
                "Podrás renovar este acceso durante los últimos 14 días de vigencia.", 409)
            consume()
            val rotated = Security.token()
            if (c.exec("""UPDATE customer_wallet_devices SET token_hash=?,expires_at=?
                    WHERE id=? AND wallet_id=? AND expires_at>?""",
                    Security.hash(rotated), Timestamp.from(checked.plusSeconds(DEVICE_SECONDS.toLong())),
                    target.id, source, Timestamp.from(checked)) != 1) expired()
            c.exec("DELETE FROM customer_wallet_codes WHERE device_id=?", target.id)
            return@tx Saved(obj("connected" to true, "renewed" to true), rotated)
        }
        need(target == null, "ALREADY_CONNECTED",
            if (target?.wallet == source) "Este dispositivo ya está vinculado."
            else "Ya tienes una Wallet abierta. No se combinarán dos cuentas. Revisa tus dispositivos en Ajustes.", 409)
        consume()
        Saved(obj("connected" to true), c.attachDevice(source, kind, checked))
    }
}

internal fun LoyaltyService.walletDevices(secret: String?) = db.tx { c ->
    val now = clock.instant()
    val device = c.requireDevice(secret, now)
    obj("devices" to c.rows("""SELECT id,device_kind,created_at,expires_at FROM customer_wallet_devices
        WHERE wallet_id=? AND expires_at>? ORDER BY created_at DESC,id""", device.wallet, Timestamp.from(now)) {
        obj("id" to it.getString(1), "kind" to it.getString(2), "added" to it.instant("created_at"),
            "expires" to it.instant("expires_at"), "current" to (it.getString(1) == device.id))
    })
}

internal fun LoyaltyService.disconnectDevice(secret: String?, target: String): Saved = db.tx { c ->
    val now = clock.instant()
    val device = c.requireDevice(secret, now, true)
    val current = target == device.id
    need(c.exec("DELETE FROM customer_wallet_devices WHERE id=? AND wallet_id=?", uuid(target), device.wallet) == 1,
        "DEVICE_UNAVAILABLE", "Este dispositivo ya no está vinculado.", 404)
    c.exec("""DELETE FROM customer_wallets WHERE id=? AND NOT EXISTS
        (SELECT 1 FROM customer_wallet_devices WHERE wallet_id=? AND expires_at>?)""",
        device.wallet, device.wallet, Timestamp.from(now))
    Saved(obj("ok" to true), if (current) "" else null)
}

// Ordering belongs to the private collection. It never updates the member, ledger or native pass.
internal fun LoyaltyService.favoriteCard(secret: String?, card: String, favorite: Boolean) = db.tx { c ->
    val device = c.requireDevice(secret, clock.instant(), true)
    if (c.exec("UPDATE customer_wallet_cards SET favorite=? WHERE id=? AND wallet_id=?",
            favorite, uuid(card), device.wallet) != 1) missingCard()
    obj("favorite" to favorite)
}

internal fun LoyaltyService.forgetCard(secret: String?, card: String) = db.tx { c ->
    val device = c.requireDevice(secret, clock.instant(), true)
    if (c.exec("DELETE FROM customer_wallet_cards WHERE id=? AND wallet_id=?", uuid(card), device.wallet) != 1) missingCard()
    obj("ok" to true)
}
