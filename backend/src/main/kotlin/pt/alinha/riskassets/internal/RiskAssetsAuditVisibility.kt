package pt.alinha.riskassets.internal

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import pt.alinha.core.access.Permissions
import pt.alinha.core.audit.AuditVisibility
import pt.alinha.core.compliance.RoadmapActions

/**
 * Which of this plugin's records a client may read the audit history of (alinha#319). The same rules as reading the
 * record itself: the permission of its endpoints, and for a risk the register released (alinha#240, as in
 * [RiskService]): the drafting consultant always, anyone else once the roadmap is validated.
 */
@Component
class RiskAssetsAuditVisibility(
    private val permissions: Permissions,
    private val roadmap: ObjectProvider<RoadmapActions>,
) : AuditVisibility {

    override val entityTypes = setOf(RISK_ENTITY_TYPE, ASSET_ENTITY_TYPE, SERVICE_ENTITY_TYPE)

    override fun canReadHistory(entityType: String, entityId: String): Boolean = when (entityType) {
        RISK_ENTITY_TYPE -> permissions.has("risk", "read") && isReleased()
        ASSET_ENTITY_TYPE -> permissions.has("asset", "read")
        SERVICE_ENTITY_TYPE -> permissions.has("critical-service", "read")
        else -> false
    }

    private fun isReleased(): Boolean =
        permissions.has("risk", "read-draft") || roadmap.getIfAvailable()?.isValidated() == true
}
