package com.premierdarkcoffee.loyalty.wallet.customer

import com.premierdarkcoffee.loyalty.application.bearer
import com.premierdarkcoffee.loyalty.application.body
import com.premierdarkcoffee.loyalty.application.io
import com.premierdarkcoffee.loyalty.application.qr
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.shared.need
import io.ktor.http.*
import io.ktor.server.application.*
import io.ktor.server.request.*
import io.ktor.server.response.*
import io.ktor.server.routing.*
import kotlinx.serialization.Serializable

private const val RESOURCES = "/com/premierdarkcoffee/loyalty/presentation/customer-wallet/"
private fun resource(file: String) = requireNotNull(LoyaltyService::class.java.getResource(RESOURCES + file))
@Serializable private data class Accept(val confirmed: Boolean)
@Serializable private data class Code(val code: String, val renew: Boolean = false)
@Serializable private data class Target(val id: String)
@Serializable private data class Viewed(val snapshots: List<String>)
@Serializable private data class Favorite(val favorite: Boolean)

private fun ApplicationCall.deviceKind(): String {
    val ua = request.header(HttpHeaders.UserAgent).orEmpty()
    return when {
        "iPhone" in ua -> "iPhone"
        "iPad" in ua -> "iPad"
        "Android" in ua -> "Android"
        "Macintosh" in ua -> "Mac"
        "Windows" in ua -> "Windows"
        "Linux" in ua -> "Linux"
        else -> "Navegador"
    }
}

private suspend fun ApplicationCall.confirm() =
    need(body<Accept>().confirmed, "CONFIRM_REQUIRED", "Confirma la acción para continuar.")

internal fun Route.customerWalletRoutes(service: LoyaltyService, publicUrl: String, localOrigin: String?) {
    val secure = publicUrl.startsWith("https://")
    val cookieName = if (secure) "__Host-lumina-wallet" else "lumina-wallet-local"
    fun ApplicationCall.access(): String? {
        val origin = request.header(HttpHeaders.Origin)
        need(request.header("X-Lumina-Wallet") == "1" &&
            request.header("Sec-Fetch-Site") in setOf(null,"same-origin","none") &&
            (origin == null || origin == publicUrl || origin == localOrigin),
            "WALLET_ORIGIN", "Abre Lúmina Wallet para continuar.", 403)
        return request.cookies[cookieName]
    }
    suspend fun ApplicationCall.save(result: Saved) {
        result.cookie?.let { secret ->
            val age = if (secret.isEmpty()) 0 else DEVICE_SECONDS
            response.header(HttpHeaders.SetCookie,
                "$cookieName=$secret; Path=/; Max-Age=$age; HttpOnly; SameSite=Strict" + if (secure) "; Secure" else "")
        }
        respond(result.response)
    }

    // Every static route is explicit, including on the isolated public gateway.
    val published = System.getenv("LUMINA_PUBLIC_VERSION")?.takeIf { it.matches(Regex("""\d+\.\d+\.\d+""")) }
    fun versioned(file: String): String {
        val template = resource(file).readText()
        return if (published == null) template else template.replace("12.1.0", published)
    }
    for (path in listOf("/app", "/app/install", "/app/add")) {
        get(path) { call.respondText(versioned("app.html"), ContentType.Text.Html) }
    }
    get("/wallet-sw.js") { call.respondText(versioned("wallet-sw.js"), ContentType.Application.JavaScript) }
    get("/app/manifest.webmanifest") {
        call.respondText(resource("manifest.webmanifest").readText(), ContentType("application","manifest+json"))
    }
    get("/app/offline") { call.respondText(resource("offline.html").readText(), ContentType.Text.Html) }
    for (file in listOf("wallet.css","join.css","offline.css")) {
        get("/app/$file") { call.respondText(resource(file).readText(), ContentType.Text.CSS) }
    }
    for (file in listOf("wallet.js","join.js","install.js","offline.js")) {
        get("/app/$file") { call.respondText(resource(file).readText(), ContentType.Application.JavaScript) }
    }
    for (size in listOf(180,192,512)) {
        get("/app/icon-$size.png") { call.respondBytes(resource("icon-$size.png").readBytes(), ContentType.Image.PNG) }
    }

    get("/api/pocket") {
        val secret = call.access()
        call.respond(io { service.customerWallet(secret) })
    }
    post("/api/pocket/cards") {
        val secret = call.access()
        val proof = call.bearer()
        call.confirm()
        call.save(io { service.saveCard(secret, proof, call.deviceKind()) })
    }
    post("/api/pocket/card-code") {
        call.access()
        val proof = call.bearer()
        call.confirm()
        call.respond(io {
            service.rateLimit("wallet-card-code:"+proof, 6)
            service.cardCodeForApp(proof)
        })
    }
    post("/api/pocket/device-code") {
        val secret = call.access()
        call.confirm()
        call.respond(io {
            service.rateLimit("wallet-device-code:"+secret, 6)
            service.deviceCode(secret)
        })
    }
    post("/api/pocket/cancel-code") {
        val secret = call.access()
        call.confirm()
        call.respond(io { service.cancelDeviceCode(secret) })
    }
    post("/api/pocket/connect") {
        val secret = call.access()
        val input = call.body<Code>()
        call.save(io {
            service.rateLimit("wallet-connect:"+call.request.local.remoteHost, 60)
            service.acceptCode(secret, input.code, call.deviceKind(), input.renew)
        })
    }
    get("/api/pocket/alerts") {
        val secret = call.access()
        call.respond(io { service.customerAlerts(secret) })
    }
    post("/api/pocket/alerts") {
        val secret = call.access()
        val input = call.body<CustomerAlerts>()
        call.respond(io {
            if (input.enabled) service.rateLimit("wallet-alerts:"+secret,12)
            service.changeCustomerAlerts(secret,input)
        })
    }
    post("/api/pocket/alerts/read") {
        val secret = call.access()
        val input = call.body<Viewed>()
        call.respond(io { service.viewedCustomerNews(secret,input.snapshots) })
    }
    get("/api/pocket/devices") {
        val secret = call.access()
        call.respond(io { service.walletDevices(secret) })
    }
    post("/api/pocket/disconnect") {
        val secret = call.access()
        val input = call.body<Target>()
        call.save(io { service.disconnectDevice(secret, input.id) })
    }
    post("/api/pocket/forget") {
        val secret = call.access()
        val input = call.body<Target>()
        call.respond(io { service.forgetCard(secret, input.id) })
    }
    route("/api/pocket/cards/{card}") {
        get {
            val secret = call.access()
            call.respond(io { service.customerCard(secret, call.pathParameters["card"]!!) })
        }
        get("/qr") {
            val secret = call.access()
            call.respondBytes(io { qr(service.customerQr(secret, call.pathParameters["card"]!!)) }, ContentType.Image.PNG)
        }
        get("/activity") {
            val secret = call.access()
            val query = call.request.queryParameters
            call.respond(io { service.customerActivity(secret, call.pathParameters["card"]!!, query["kind"] ?: "ALL", query["before"]) })
        }
        post("/favorite") {
            val secret = call.access()
            val input = call.body<Favorite>()
            call.respond(io { service.favoriteCard(secret,call.pathParameters["card"]!!,input.favorite) })
        }
        post("/preferences") {
            val secret = call.access()
            val input = call.body<CustomerOptIn>()
            call.respond(io { service.customerOptIn(secret, call.pathParameters["card"]!!, input) })
        }
        post("/pass/{provider}") {
            val secret = call.access()
            call.confirm()
            call.respond(io { service.customerPass(secret, call.pathParameters["card"]!!, call.pathParameters["provider"]!!) })
        }
    }
}
