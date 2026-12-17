package com.premierdarkcoffee.loyalty.notifications

import com.premierdarkcoffee.loyalty.access.Security
import com.premierdarkcoffee.loyalty.application.bearer
import com.premierdarkcoffee.loyalty.application.body
import com.premierdarkcoffee.loyalty.application.io
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.shared.need
import com.premierdarkcoffee.loyalty.shared.obj
import io.ktor.server.application.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import kotlinx.serialization.Serializable

@Serializable
private data class Delivery(val key: String, val subscription: BrowserSubscription, val ref: String, val validateOnly: Boolean)

/** Private platform channel. The browser may set preferences, never request a delivery or a destination. */
internal fun Route.portalPushRoutes(service: LoyaltyService, token: String, delivery: Boolean) {
    fun ApplicationCall.authorize() = need(Security.equal(Security.hash(bearer()),Security.hash(token)),
        "UNAUTHORIZED","Acceso no autorizado.",401)

    get("/api/platform/lumina/browser-push") {
        call.authorize()
        call.respond(io { obj("publicKey" to service.webPush?.applicationKey(PushApplication.PORTAL)) })
    }
    post("/api/platform/lumina/browser-push") {
        call.authorize()
        val input=call.body<Delivery>()
        call.respond(io {
            val transport=service.webPush
            need(transport!=null && input.key==transport.applicationKey(PushApplication.PORTAL),
                "PUSH_KEY_CHANGED","Actualiza la página para activar los avisos.",409)
            need(input.ref.matches(Regex("[a-f0-9]{64}")),"INVALID_ALERT","Referencia incorrecta.")
            input.subscription.validate()
            val result=when {
                input.validateOnly -> "VALID"
                !delivery -> "RETRY"
                else -> transport!!.notify(PushApplication.PORTAL,input.subscription,input.ref).name
            }
            obj("status" to result)
        })
    }
}
