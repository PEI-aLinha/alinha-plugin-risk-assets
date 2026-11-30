package pt.alinha.riskassets.internal

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.riskassets.api.LinkedRisk
import pt.alinha.riskassets.api.RiskAssetsApi
import pt.alinha.riskassets.api.RiskLevel
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.domain.RiskTreatment
import pt.alinha.riskassets.internal.persistence.RiskEntity
import pt.alinha.riskassets.internal.persistence.RiskRepository
import java.util.UUID
import pt.alinha.riskassets.internal.domain.RiskLevel as MatrixLevel

/** [RiskAssetsApi] over the register. The repository's queries are filtered by the current tenant. */
@Service
class RiskAssetsApiService(
    private val risks: RiskRepository,
    private val matrix: RiskMatrix,
) : RiskAssetsApi {

    @Transactional(readOnly = true)
    override fun risksByAction(): Map<UUID, List<LinkedRisk>> =
        mitigated()
            .flatMap { risk -> risk.actionIds.map { it to risk.toLinked() } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, linked) -> linked.sortedWith(compareByDescending<LinkedRisk> { it.level }.thenBy { it.riskId }) }

    @Transactional(readOnly = true)
    override fun levelsByControl(): Map<String, RiskLevel> =
        mitigated()
            .flatMap { risk -> risk.actions.mapNotNull { link -> link.controlId?.let { it to risk.level() } } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, levels) -> levels.max() }

    @Transactional(readOnly = true)
    override fun levelsByAsset(): Map<UUID, RiskLevel> =
        risks.findAllByOrderByIdAsc()
            .mapNotNull { risk -> risk.assetId?.let { it to risk.level() } }
            .groupBy({ it.first }, { it.second })
            .mapValues { (_, levels) -> levels.max() }

    /** Only a risk being mitigated counts: links exist only then, and older rows may not have been cleared. */
    private fun mitigated() = risks.findAllByOrderByIdAsc().filter { it.treatment == RiskTreatment.MITIGATE }

    private fun RiskEntity.level(): RiskLevel = when (matrix.levelOf(score)) {
        MatrixLevel.LOW -> RiskLevel.LOW
        MatrixLevel.MEDIUM -> RiskLevel.MEDIUM
        MatrixLevel.HIGH -> RiskLevel.HIGH
    }

    private fun RiskEntity.toLinked() = LinkedRisk(id, level(), threat, plainLanguage)
}
