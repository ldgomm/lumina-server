package com.premierdarkcoffee.loyalty.wallet.presentation

import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long

import java.math.BigDecimal

/** Presentation only: a forecast for one reward, never a reservation or a canje. */
internal fun WalletReward.walletRewardGuidance(currency: String, paused: Boolean): String {
    fun amount(value: Long) = when (kind) {
        "CASHBACK" -> BigDecimal.valueOf(value, 2).toPlainString() + " " + currency
        "STAMPS" -> "$value " + if (value == 1L) "sello" else "sellos"
        else -> "$value " + if (value == 1L) "punto" else "puntos"
    }
    if (paused) return "Canjes pausados. Tu saldo se conserva."
    val protected = protection?.let {
        val uses = it.getValue("uses").jsonPrimitive.long
        val label = if (uses == 1L) "1 canje" else "$uses canjes"
        "Meta protegida de ${amount(goal)} para $label. Meta general de ${amount(it.getValue("standardCost").jsonPrimitive.long)}.\n"
    }.orEmpty()
    if (available < goal) {
        val remaining = goal - available
        return protected + "Te falta${if (remaining == 1L && kind != "CASHBACK") "" else "n"} ${amount(remaining)}."
    }
    val journey = journey(currency)
    return protected + "Saldo suficiente. Pide el canje en caja.\n${journey.redemptionLabel} de este premio.\n" +
        "Si canjeas este premio, te queda${if (available - goal == 1L && kind != "CASHBACK") "" else "n"} ${amount(available - goal)}.\nCaja confirma el saldo vigente antes del canje."
}
