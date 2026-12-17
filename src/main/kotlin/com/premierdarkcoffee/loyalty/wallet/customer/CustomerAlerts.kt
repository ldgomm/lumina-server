package com.premierdarkcoffee.loyalty.wallet.customer

import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.infrastructure.persistence.*
import com.premierdarkcoffee.loyalty.notifications.*
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.*
import java.sql.Timestamp
import java.time.ZoneId
import java.time.ZonedDateTime

@Serializable
internal data class CustomerAlerts(
    val enabled: Boolean, val rewards: Boolean = false, val messages: Boolean = false,
    val quiet: Boolean = true, val timezone: String = "America/Guayaquil",
    val subscription: BrowserSubscription? = null, val key: String? = null
)

internal fun LoyaltyService.customerAlerts(secret: String?): JsonObject {
    val info = db.tx { c ->
        val device = c.requireDevice(secret,clock.instant())
        c.one("""SELECT target_hash,rewards,messages,quiet,timezone FROM customer_wallet_alerts WHERE device_id=?""",
            device.id) {
            obj("enabled" to true,"target" to it.getString(1),"rewards" to it.getBoolean(2),
                "messages" to it.getBoolean(3),"quiet" to it.getBoolean(4),"timezone" to it.getString(5))
        } ?: obj("enabled" to false)
    }
    val key = webPush?.applicationKey(PushApplication.WALLET)
    return JsonObject(info + obj("publicKey" to key))
}

internal fun LoyaltyService.changeCustomerAlerts(secret: String?, input: CustomerAlerts): JsonObject {
    val transport = webPush
    // Resolve credentials before generating any subscription material.
    db.tx { it.requireDevice(secret,clock.instant()) }
    if (input.enabled) {
        need(transport != null && input.key == transport.applicationKey(PushApplication.WALLET),
            "PUSH_KEY_CHANGED","Actualiza la página para activar los avisos.",409)
        need(input.rewards || input.messages,"ALERT_CHOICE","Elige al menos un tipo de aviso.")
        need(input.timezone in ZoneId.getAvailableZoneIds(),"ALERT_TIMEZONE","Revisa la zona horaria de este dispositivo.")
        need(input.subscription != null,"SUBSCRIPTION_REQUIRED","Activa los avisos en este dispositivo.")
        input.subscription!!.validate()
    }
    return db.tx { c ->
        val now=clock.instant()
        val device=c.requireDevice(secret,now,true)
        c.exec("DELETE FROM customer_wallet_alerts WHERE device_id=?",device.id)
        if (input.enabled) {
            val sub = input.subscription!!
            val marks = alertMarks(c,device.wallet,now,input.rewards,input.messages)
            val encrypted = transport!!.cipher.encrypt(json.encodeToString(sub),"wallet-alerts:"+device.id)
            val saved = c.exec("""INSERT INTO customer_wallet_alerts
                (device_id,revision,target_hash,target_sealed,rewards,messages,quiet,timezone,seen,next_check)
                VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (target_hash) DO NOTHING""",device.id,id(),sub.fingerprint(),
                encrypted,input.rewards,input.messages,input.quiet,input.timezone,marks.joinToString(","),
                Timestamp.from(now.plusSeconds(60)))
            need(saved == 1,"SUBSCRIPTION_CONFLICT","La suscripción pertenece a otro acceso. Desactívala antes de continuar.",409)
        }
        obj("enabled" to input.enabled)
    }
}

private data class AlertTarget(
    val id:String,val revision:String,val wallet:String,val encrypted:String,val rewards:Boolean,
    val messages:Boolean,val quiet:Boolean,val timezone:String,val seen:Set<String>,val failures:Int
)

private fun ZonedDateTime.quietUntil(): ZonedDateTime? = when(hour) {
    in 8..20 -> null
    else -> toLocalDate().plusDays(if(hour>=21)1L else 0L).atTime(8,0).atZone(zone)
}

/** A short lease lets a previous instance finish draining without duplicate sends.
 * Recompute from authorized, current rewards instead of storing any customer payload. */
internal fun LoyaltyService.sendCustomerAlerts(limit: Int=24): Int {
    val transport = webPush ?: return 0
    val start=clock.instant()
    val tasks=db.tx { c ->
        c.exec("""DELETE FROM customer_wallet_alerts a USING customer_wallet_devices d
            WHERE a.device_id=d.id AND d.expires_at<=?""",Timestamp.from(start))
        c.rows("""WITH due AS (
            SELECT a.device_id,d.wallet_id FROM customer_wallet_alerts a
            JOIN customer_wallet_devices d ON a.device_id=d.id
            WHERE a.next_check<=? AND d.expires_at>?
            ORDER BY a.next_check,a.device_id LIMIT ? FOR UPDATE OF a SKIP LOCKED
        ) UPDATE customer_wallet_alerts a SET next_check=? FROM due
            WHERE a.device_id=due.device_id RETURNING a.*,due.wallet_id""",
            Timestamp.from(start),Timestamp.from(start),limit.coerceIn(1,30),Timestamp.from(start.plusSeconds(300))) {
            AlertTarget(it.getString("device_id"),it.getString("revision"),it.getString("wallet_id"),
                it.getString("target_sealed"),it.getBoolean("rewards"),it.getBoolean("messages"),
                it.getBoolean("quiet"),it.getString("timezone"),it.getString("seen").split(',').toSet(),it.getInt("failures"))
        }
    }
    var sent=0
    for (task in tasks) {
        if (Thread.currentThread().isInterrupted) break
        try {
            val now=clock.instant()
            val sunrise=if(task.quiet) now.atZone(ZoneId.of(task.timezone)).quietUntil() else null
            if (sunrise!=null) {
                db.tx { it.exec("UPDATE customer_wallet_alerts SET next_check=? WHERE device_id=? AND revision=?",
                    Timestamp.from(sunrise.toInstant()),task.id,task.revision) }
                continue
            }
            val marks=db.tx { c ->
                c.exec("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
                alertMarks(c,task.wallet,now,task.rewards,task.messages)
            }
            val fresh=marks-task.seen
            val result=if(fresh.isEmpty())null else {
                val sub=json.decodeFromString<BrowserSubscription>(transport.cipher.decrypt(task.encrypted,"wallet-alerts:"+task.id))
                val live=db.tx { c -> c.one("""SELECT 1 FROM customer_wallet_alerts a
                    JOIN customer_wallet_devices d ON d.id=a.device_id
                    WHERE a.device_id=? AND a.revision=? AND d.expires_at>?""",task.id,task.revision,
                    Timestamp.from(clock.instant())) { true } == true }
                if(!live)continue
                transport.notify(PushApplication.WALLET,sub,Security.hash(fresh.sorted().joinToString(",")))
            }
            if(result==PushResult.SENT)sent++
            db.tx { c ->
                when(result){
                    PushResult.GONE -> c.exec("DELETE FROM customer_wallet_alerts WHERE device_id=? AND revision=?",task.id,task.revision)
                    PushResult.RETRY -> {
                        val wait=60L shl minOf(task.failures,6)
                        c.exec("""UPDATE customer_wallet_alerts SET failures=least(failures+1,7),next_check=?
                            WHERE device_id=? AND revision=?""",Timestamp.from(clock.instant().plusSeconds(wait)),task.id,task.revision)
                    }
                    else -> c.exec("""UPDATE customer_wallet_alerts SET failures=0,seen=?,next_check=?
                        WHERE device_id=? AND revision=?""",marks.joinToString(","),
                        Timestamp.from(clock.instant().plusSeconds(90)),task.id,task.revision)
                }
            }
        }catch(interrupted: InterruptedException){
            Thread.currentThread().interrupt()
            break
        }catch(_: Exception){
            // A transient failure retains the lease for a bounded retry. No capability URLs in logs.
            org.slf4j.LoggerFactory.getLogger("Lúmina.Wallet").warn("CUSTOMER_ALERT_RETRY")
        }
    }
    return sent
}
