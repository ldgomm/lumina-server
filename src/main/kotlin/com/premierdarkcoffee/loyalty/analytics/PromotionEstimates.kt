package com.premierdarkcoffee.loyalty.analytics

import com.premierdarkcoffee.loyalty.access.Staff
import com.premierdarkcoffee.loyalty.access.authorizeStaff
import com.premierdarkcoffee.loyalty.fidelity.LoyaltyService
import com.premierdarkcoffee.loyalty.infrastructure.persistence.exec
import com.premierdarkcoffee.loyalty.infrastructure.persistence.one
import com.premierdarkcoffee.loyalty.shared.*
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import java.sql.Timestamp

@Serializable
data class RewardEstimate(val rewardId: String, val unitCostMinor: Long?, val retailMinor: Long?)

@Serializable
data class PromotionEstimates(val expectedRevision: Int, val marginBps: Int?, val rewards: List<RewardEstimate>)

/** A patch changes only the supplied rewards. Null means unknown, while zero is a real estimate. */
fun LoyaltyService.savePromotionEstimates(staff: Staff, input: PromotionEstimates, key: String): JsonObject {
    staff.owner()
    need(staff.id != "platform","FORBIDDEN","Solo el dueño puede editar los costos.",403)
    need(input.expectedRevision >= 0 && (input.marginBps == null || input.marginBps in 0..10000),
        "INVALID_MARGIN","El margen debe estar entre 0 y 100 %.")
    need(input.rewards.size <= 250 && input.rewards.distinctBy { uuid(it.rewardId) }.size == input.rewards.size,
        "INVALID_ESTIMATES","Revisa las filas de los premios. Puedes modificar hasta 250 por vez.")
    for (item in input.rewards) {
        need(listOfNotNull(item.unitCostMinor,item.retailMinor).all { it in 0..1_000_000_000 },
            "INVALID_ESTIMATE","Los valores deben estar entre cero y diez millones.")
    }
    return db.tx { c ->
        authorizeStaff(c,staff)
        once(c,staff.tenant,"promotion-estimates:${staff.id}",key,json.encodeToString(input)) {
            commercial.requireActive(c,staff.tenant)
            c.exec("INSERT INTO promotion_cost_settings(tenant_id) VALUES(?) ON CONFLICT DO NOTHING",staff.tenant)
            val edited = clock.instant()
            val count = c.exec("""
                UPDATE promotion_cost_settings SET margin_bps=?,revision=revision+1,edited_at=?
                WHERE tenant_id=? AND revision=?
            """,input.marginBps,Timestamp.from(edited),staff.tenant,input.expectedRevision)
            need(count == 1,"ESTIMATES_CHANGED","Los costos se actualizaron en otra sesión. Recarga antes de guardar.",409)
            for (item in input.rewards) {
                val reward = uuid(item.rewardId)
                need(c.one("SELECT benefit IS NULL FROM rewards WHERE tenant_id=? AND id=?",staff.tenant,reward) {
                    it.getBoolean(1)
                } == true,"UNKNOWN_REWARD","Elige un premio de este negocio que se entregue por separado.",404)
                if (item.unitCostMinor == null && item.retailMinor == null) {
                    c.exec("DELETE FROM promotion_reward_estimates WHERE tenant_id=? AND reward_id=?",staff.tenant,reward)
                } else {
                    c.exec("""
                        INSERT INTO promotion_reward_estimates(tenant_id,reward_id,unit_cost_minor,retail_minor)
                        VALUES(?,?,?,?) ON CONFLICT (tenant_id,reward_id) DO UPDATE SET
                            unit_cost_minor=excluded.unit_cost_minor,retail_minor=excluded.retail_minor
                    """,staff.tenant,reward,item.unitCostMinor,item.retailMinor)
                }
            }
            audit(c,staff.tenant,staff.id,"UPDATE_PROMOTION_ESTIMATES",staff.tenant)
            obj("revision" to input.expectedRevision+1,"editedAt" to edited)
        }
    }
}
