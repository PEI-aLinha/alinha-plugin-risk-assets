package pt.alinha.riskassets.internal

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.access.Permissions
import pt.alinha.core.compliance.RoadmapActions
import pt.alinha.riskassets.api.LinkedRisk
import pt.alinha.riskassets.api.RiskAssetsApi
import pt.alinha.riskassets.api.RiskLevel
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.domain.RiskStatus
import pt.alinha.riskassets.internal.domain.RiskTreatment
import pt.alinha.riskassets.internal.persistence.RiskEntity
import pt.alinha.riskassets.internal.persistence.RiskRepository
import java.util.UUID
import pt.alinha.riskassets.internal.domain.RiskLevel as MatrixLevel

/**
 * [RiskAssetsApi] over the register. The repository's queries are filtered by the current tenant.
 *
 * Held back like the register's own endpoints (alinha#240): until the current tenant's roadmap is validated, only a
 * caller with `risk:read-draft` (the consultant) gets any level; anyone else, including server code with no user,
 * gets empty maps, so no page built on this API can show a draft risk to the client.
 */
@Service
class RiskAssetsApiService(
    private val risks: RiskRepository,
    private val matrix: RiskMatrix,
    private val permissions: Permissions,
    private val roadmap: ObjectProvider<RoadmapActions>,
) : RiskAssetsApi {

    @Transactional(readOnly = true)
    override fun risksByAction(): Map<UUID, List<LinkedRisk>> =
        if (!isReleased()) emptyMap() else mitigated()
            .flatMap { risk -> risk.actionIds.map { it to risk.toLinked() } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, linked) -> linked.sortedWith(compareByDescending<LinkedRisk> { it.level }.thenBy { it.riskId }) }

    @Transactional(readOnly = true)
    override fun levelsByControl(): Map<String, RiskLevel> =
        if (!isReleased()) emptyMap() else mitigated()
            .flatMap { risk -> risk.actions.mapNotNull { link -> link.controlId?.let { it to risk.level() } } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, levels) -> levels.max() }

    @Transactional(readOnly = true)
    override fun levelsByAsset(): Map<UUID, RiskLevel> =
        if (!isReleased()) emptyMap() else risks.findAllByOrderByIdAsc().filterNot { it.isArchived }
            .mapNotNull { risk -> risk.assetId?.let { it to risk.level() } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, levels) -> levels.max() }

    /** Same rule as [RiskService]: the drafting consultant always, anyone else once the roadmap is validated. */
    private fun isReleased(): Boolean =
        permissions.has("risk", "read-draft") || roadmap.getIfAvailable()?.isValidated() == true

    /** Only a risk being mitigated counts: links exist only then, and older rows may not have been cleared. */
    private fun mitigated() = risks.findAllByTreatmentOrderByIdAsc(RiskTreatment.MITIGATE).filterNot { it.isArchived }

    /** An archived risk is out of the register: no other plugin's page counts it (risk-assets#19). */
    private val RiskEntity.isArchived: Boolean get() = status == RiskStatus.ARCHIVED

    private fun RiskEntity.level(): RiskLevel = when (matrix.levelOf(score)) {
        MatrixLevel.LOW -> RiskLevel.LOW
        MatrixLevel.MEDIUM -> RiskLevel.MEDIUM
        MatrixLevel.HIGH -> RiskLevel.HIGH
    }

    private fun RiskEntity.toLinked() = LinkedRisk(id, level(), threat, plainLanguage)
}
