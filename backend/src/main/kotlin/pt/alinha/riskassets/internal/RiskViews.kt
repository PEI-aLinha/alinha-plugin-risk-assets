package pt.alinha.riskassets.internal

import pt.alinha.riskassets.internal.domain.RiskBand
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.domain.ScaleStep
import pt.alinha.riskassets.internal.persistence.RiskEntity
import pt.alinha.riskassets.internal.domain.RiskStatus
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

/** `Risk` in the contract. Enum values go out in lowercase, as the contract lists them. */
data class RiskView(
    val id: UUID,
    val version: Long,
    val assetId: UUID?,
    val threat: String,
    val vulnerability: String?,
    val likelihood: Int,
    val impact: Int,
    val score: Int,
    val level: String,
    val treatment: String?,
    val ownerId: UUID?,
    val acceptanceJustification: String?,
    val plainLanguage: String?,
    val actionIds: List<UUID>,
    val description: String?,
    val reviewMonths: Int?,
    val nextReviewAt: LocalDate?,
    val reviewOverdue: Boolean,
    val residualLikelihood: Int?,
    val residualImpact: Int?,
    val residualScore: Int?,
    val residualLevel: String?,
    val exposureMinEur: Int?,
    val exposureMaxEur: Int?,
    val mitigationCostEur: Int?,
    val mitigationDueOn: LocalDate?,
    val status: String,
    val archivedReason: String?,
    val createdAt: Instant,
    val updatedAt: Instant,
)

/**
 * `RiskExposureSummary`: the sums of the own estimates of the open risks (not treated, not archived) and how many of
 * them have one. The totals are in whole euros and wider than a single estimate.
 */
data class RiskExposureSummaryView(
    val minTotalEur: Long,
    val maxTotalEur: Long,
    val withEstimate: Int,
    val openRisks: Int,
    /** The sum of the expected mitigation costs of the open risks that give one, and how many do. */
    val mitigationTotalEur: Long = 0,
    val withMitigationCost: Int = 0,
)

data class RiskPageView(val items: List<RiskView>, val page: Int, val pageSize: Int, val total: Long)

data class RiskBandView(val level: String, val minScore: Int, val maxScore: Int)

data class RiskMatrixView(val likelihood: List<ScaleStep>, val impact: List<ScaleStep>, val bands: List<RiskBandView>)

/** [today] comes from the service's clock; the review is overdue once its date has passed, unless archived. */
internal fun RiskEntity.toView(matrix: RiskMatrix, today: LocalDate): RiskView {
    val residualScore = residualLikelihood?.let { l -> residualImpact?.let { l * it } }
    return RiskView(
        id = id,
        version = checkNotNull(version) { "Risk $id was not saved yet" },
        assetId = assetId,
        threat = threat,
        vulnerability = vulnerability,
        likelihood = likelihood,
        impact = impact,
        score = score,
        level = matrix.levelOf(score).name.lowercase(),
        treatment = treatment?.name?.lowercase(),
        ownerId = ownerId,
        acceptanceJustification = acceptanceJustification,
        plainLanguage = plainLanguage,
        actionIds = actionIds.sorted(),
        description = description,
        reviewMonths = reviewMonths,
        nextReviewAt = nextReviewAt,
        reviewOverdue = nextReviewAt?.let { it < today && status != RiskStatus.ARCHIVED } ?: false,
        residualLikelihood = residualLikelihood,
        residualImpact = residualImpact,
        residualScore = residualScore,
        residualLevel = residualScore?.let { matrix.levelOf(it).name.lowercase() },
        exposureMinEur = exposureMinEur,
        exposureMaxEur = exposureMaxEur,
        mitigationCostEur = mitigationCostEur,
        mitigationDueOn = mitigationDueOn,
        status = status.name.lowercase(),
        archivedReason = archivedReason,
        createdAt = createdAt,
        updatedAt = updatedAt,
    )
}

internal fun RiskMatrix.toView() = RiskMatrixView(
    likelihood = likelihood,
    impact = impact,
    bands = bands.sortedBy(RiskBand::minScore).map { RiskBandView(it.level.name.lowercase(), it.minScore, it.maxScore) },
)
