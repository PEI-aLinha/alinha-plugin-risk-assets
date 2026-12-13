package pt.alinha.riskassets.internal.domain

import java.time.LocalDate
import java.util.UUID

/** ISO/IEC 27005 risk treatment options. */
enum class RiskTreatment { MITIGATE, ACCEPT, TRANSFER, AVOID }

/** A risk's data as the client sends it (`RiskInput` in the contract), before validation. */
data class RiskInput(
    val assetId: UUID? = null,
    val threat: String? = null,
    val vulnerability: String? = null,
    val likelihood: Int? = null,
    val impact: Int? = null,
    val treatment: String? = null,
    val ownerId: UUID? = null,
    val acceptanceJustification: String? = null,
    val plainLanguage: String? = null,
    /** Roadmap actions that mitigate the risk (US36); null is the same as none. */
    val actionIds: List<UUID>? = null,
    /** New actions to add to the roadmap and link, created in the risk's transaction (alinha#239). */
    val proposedActions: List<String>? = null,
    /** The framework whose current roadmap gets [proposedActions] (one roadmap per framework); null is the default. */
    val roadmapFramework: String? = null,
    /** What can happen and why, for the technical team (risk-assets#19). */
    val description: String? = null,
    /** How often the risk is reviewed, in months: 3, 6 or 12; null without a review date. */
    val reviewMonths: Int? = null,
    /** Likelihood expected after the treatment; sent together with [residualImpact] or not at all. */
    val residualLikelihood: Int? = null,
    /** Impact expected after the treatment. */
    val residualImpact: Int? = null,
    /** Own estimate of the financial exposure in whole euros (a range); sent together or not at all. */
    val exposureMinEur: Long? = null,
    val exposureMaxEur: Long? = null,
    /** What the mitigation is expected to cost, in whole euros, and by when; only kept for the mitigate treatment. */
    val mitigationCostEur: Long? = null,
    val mitigationDueOn: LocalDate? = null,
)

/** A valid risk: trimmed text, values of the matrix's scales. */
data class RiskData(
    val assetId: UUID?,
    val threat: String,
    val vulnerability: String?,
    val likelihood: Int,
    val impact: Int,
    val treatment: RiskTreatment?,
    val ownerId: UUID?,
    /** Why the risk is accepted; only with [RiskTreatment.ACCEPT], and then required. */
    val acceptanceJustification: String? = null,
    /** The risk in plain words, for the Designated Officer. */
    val plainLanguage: String? = null,
    /** Roadmap actions that mitigate the risk; only with [RiskTreatment.MITIGATE], and then at least one. */
    val actionIds: Set<UUID> = emptySet(),
    /** Titles of new roadmap actions to create and link when saving; never stored on the risk itself. */
    val proposedActions: List<String> = emptyList(),
    /** The framework whose roadmap gets [proposedActions]; null is the default roadmap. Never stored either. */
    val roadmapFramework: String? = null,
    /** Technical description of the risk, for the technical team. */
    val description: String? = null,
    /** Review period in months (one of [REVIEW_MONTHS]), or null. */
    val reviewMonths: Int? = null,
    /** The residual risk, expected after the treatment: both set or both null, never above [score]. */
    val residualLikelihood: Int? = null,
    val residualImpact: Int? = null,
    /** The person's own estimate of the financial exposure, in whole euros: both set or both null, min <= max. */
    val exposureMinEur: Int? = null,
    val exposureMaxEur: Int? = null,
    /** Expected cost of the mitigation in whole euros and its date; both null unless [treatment] is mitigate. */
    val mitigationCostEur: Int? = null,
    val mitigationDueOn: LocalDate? = null,
) {
    val score: Int get() = likelihood * impact
    val residualScore: Int? get() = residualLikelihood?.let { l -> residualImpact?.let { l * it } }
}

/** Minimums as in the prototype; a text saved before them stays valid while it is not changed. */
const val THREAT_MIN = 5
const val THREAT_MAX = 200
const val ACCEPTANCE_JUSTIFICATION_MIN = 10
const val VULNERABILITY_MAX = 500
const val ACCEPTANCE_JUSTIFICATION_MAX = 1000
const val PLAIN_LANGUAGE_MAX = 300
const val LINKED_ACTIONS_MAX = 20
/** Same bounds as a proposal made in the roadmap (assessment plugin). */
const val PROPOSED_ACTION_MIN = 5
const val PROPOSED_ACTION_MAX = 1000
/** A catalogue id such as `nis2-qnrcs` or `soc-cmm` (the folder name under `frameworks/`). */
private val FRAMEWORK_ID = Regex("^[a-z0-9]+(-[a-z0-9]+)*$")
private const val FRAMEWORK_ID_MAX = 100
const val DESCRIPTION_MAX = 2000
/** The review periods offered by the form ("Próxima revisão"). */
val REVIEW_MONTHS = setOf(3, 6, 12)
/** The most a manual exposure estimate may be, in euros. */
const val EXPOSURE_MAX_EUR = 1_000_000_000L

object RiskValidator {
    /**
     * [stored] is the risk being updated, if any. Its likelihood and impact are accepted as they are even when the
     * current scale no longer has them (the matrix was made smaller), so the risk's other fields can still be changed;
     * a new value must be on the current scale.
     */
    fun validate(
        input: RiskInput,
        matrix: RiskMatrix,
        extraErrors: List<FieldError> = emptyList(),
        stored: RiskData? = null,
    ): Validation<RiskData> {
        val errors = extraErrors.toMutableList()

        val threat = input.threat?.trim().orEmpty()
        when {
            threat.isEmpty() -> errors += FieldError("threat", "Descreva o que pode acontecer.")
            threat.length < THREAT_MIN && threat != stored?.threat ->
                errors += FieldError("threat", "Descreva a ameaça com pelo menos $THREAT_MIN caracteres.")
            threat.length > THREAT_MAX -> errors += FieldError("threat", "Use no máximo $THREAT_MAX caracteres.")
        }

        val vulnerability = input.vulnerability?.trim()?.ifEmpty { null }
        if (vulnerability != null && vulnerability.length > VULNERABILITY_MAX) {
            errors += FieldError("vulnerability", "Use no máximo $VULNERABILITY_MAX caracteres.")
        }

        when {
            input.likelihood == null -> errors += FieldError("likelihood", "Escolha a probabilidade.")
            !matrix.isLikelihood(input.likelihood) && input.likelihood != stored?.likelihood ->
                errors += FieldError("likelihood", NOT_ON_SCALE)
        }
        when {
            input.impact == null -> errors += FieldError("impact", "Escolha o impacto.")
            !matrix.isImpact(input.impact) && input.impact != stored?.impact -> errors += FieldError("impact", NOT_ON_SCALE)
        }

        val treatment = input.treatment?.let { wire ->
            RiskTreatment.entries.firstOrNull { it.name.lowercase() == wire }
                ?: null.also { errors += FieldError("treatment", "Escolha uma das opções de tratamento.") }
        }

        // Only an accepted risk keeps a justification: with another treatment it is dropped, not refused, so changing
        // the treatment in the form never fails on a field the form no longer shows.
        val justification = input.acceptanceJustification?.trim()?.ifEmpty { null }
            ?.takeIf { treatment == RiskTreatment.ACCEPT }
        when {
            treatment == RiskTreatment.ACCEPT && justification == null ->
                errors += FieldError("acceptanceJustification", "Explique porque é que a empresa aceita este risco.")
            justification != null && justification.length < ACCEPTANCE_JUSTIFICATION_MIN &&
                justification != stored?.acceptanceJustification ->
                errors += FieldError(
                    "acceptanceJustification",
                    "Explique com pelo menos $ACCEPTANCE_JUSTIFICATION_MIN caracteres porque é que a empresa aceita este risco.",
                )
            justification != null && justification.length > ACCEPTANCE_JUSTIFICATION_MAX ->
                errors += FieldError("acceptanceJustification", "Use no máximo $ACCEPTANCE_JUSTIFICATION_MAX caracteres.")
        }

        val plainLanguage = input.plainLanguage?.trim()?.ifEmpty { null }
        if (plainLanguage != null && plainLanguage.length > PLAIN_LANGUAGE_MAX) {
            errors += FieldError("plainLanguage", "Use no máximo $PLAIN_LANGUAGE_MAX caracteres.")
        }

        val actionIds = input.actionIds.orEmpty().toSet()
        // The same title in another case is the same action: the roadmap would otherwise get it twice.
        val proposed = input.proposedActions.orEmpty().map { it.trim() }.filter { it.isNotEmpty() }.distinctBy { it.lowercase() }
        if (proposed.any { it.length !in PROPOSED_ACTION_MIN..PROPOSED_ACTION_MAX }) {
            errors += FieldError(
                "proposedActions",
                "Descreva cada nova ação com $PROPOSED_ACTION_MIN a $PROPOSED_ACTION_MAX caracteres.",
            )
        }
        val roadmapFramework = input.roadmapFramework?.trim()?.ifEmpty { null }
        if (roadmapFramework != null &&
            (roadmapFramework.length > FRAMEWORK_ID_MAX || !FRAMEWORK_ID.matches(roadmapFramework))
        ) {
            errors += FieldError("roadmapFramework", "Escolha um dos roadmaps da organização.")
        }
        val linkCount = actionIds.size + proposed.size
        // A risk mitigated before links were required (alinha#239) keeps its treatment until someone links an action;
        // dropping the last link of a linked risk, or choosing "mitigar" now, still needs one.
        val unlinkedLegacy = stored?.treatment == RiskTreatment.MITIGATE && stored.actionIds.isEmpty()
        when {
            treatment == RiskTreatment.MITIGATE && linkCount == 0 && !unlinkedLegacy ->
                errors += FieldError("actionIds", "Para mitigar, ligue pelo menos uma ação do roadmap (ou proponha uma nova).")
            treatment != RiskTreatment.MITIGATE && linkCount > 0 ->
                errors += FieldError("actionIds", "Só se ligam ações do roadmap a riscos a mitigar.")
            linkCount > LINKED_ACTIONS_MAX ->
                errors += FieldError("actionIds", "Ligue no máximo $LINKED_ACTIONS_MAX ações.")
        }

        val description = input.description?.trim()?.ifEmpty { null }
        if (description != null && description.length > DESCRIPTION_MAX) {
            errors += FieldError("description", "Use no máximo $DESCRIPTION_MAX caracteres.")
        }
        if (input.reviewMonths != null && input.reviewMonths !in REVIEW_MONTHS) {
            errors += FieldError("reviewMonths", "Escolha rever daqui a 3, 6 ou 12 meses.")
        }
        errors += residualErrors(input, matrix, stored)
        errors += exposureErrors(input)
        errors += mitigationErrors(input, treatment)

        if (errors.isNotEmpty()) return Validation.Invalid(errors)
        return Validation.Valid(
            RiskData(
                input.assetId, threat, vulnerability, input.likelihood!!, input.impact!!, treatment, input.ownerId,
                justification, plainLanguage, actionIds, proposed, roadmapFramework,
                description, input.reviewMonths, input.residualLikelihood, input.residualImpact,
                input.exposureMinEur?.toInt(), input.exposureMaxEur?.toInt(),
                // As the justification: only a mitigated risk keeps them, so changing the treatment never fails here.
                input.mitigationCostEur?.toInt()?.takeIf { treatment == RiskTreatment.MITIGATE },
                input.mitigationDueOn?.takeIf { treatment == RiskTreatment.MITIGATE },
            ),
        )
    }

    /** Both residual values or neither, on the scale (or kept as stored), and never above the current score. */
    private fun residualErrors(input: RiskInput, matrix: RiskMatrix, stored: RiskData?): List<FieldError> {
        val likelihood = input.residualLikelihood
        val impact = input.residualImpact
        if (likelihood == null && impact == null) return emptyList()
        if (likelihood == null || impact == null) {
            return listOf(FieldError("residualLikelihood", "Indique a probabilidade e o impacto previstos depois do tratamento."))
        }
        val offScale = (!matrix.isLikelihood(likelihood) && likelihood != stored?.residualLikelihood) ||
            (!matrix.isImpact(impact) && impact != stored?.residualImpact)
        if (offScale) return listOf(FieldError("residualLikelihood", NOT_ON_SCALE))
        val current = input.likelihood?.let { l -> input.impact?.let { l * it } } ?: return emptyList()
        return if (likelihood * impact > current) {
            listOf(FieldError("residualLikelihood", RESIDUAL_ABOVE_CURRENT))
        } else {
            emptyList()
        }
    }

    /** Both values or neither, from 0 to [EXPOSURE_MAX_EUR], and the minimum never above the maximum. */
    private fun exposureErrors(input: RiskInput): List<FieldError> {
        val min = input.exposureMinEur
        val max = input.exposureMaxEur
        if (min == null && max == null) return emptyList()
        if (min == null) return listOf(FieldError("exposureMinEur", "Indique também o valor mínimo da exposição."))
        if (max == null) return listOf(FieldError("exposureMaxEur", "Indique também o valor máximo da exposição."))
        return when {
            min !in 0..EXPOSURE_MAX_EUR -> listOf(FieldError("exposureMinEur", EXPOSURE_RANGE))
            max !in 0..EXPOSURE_MAX_EUR -> listOf(FieldError("exposureMaxEur", EXPOSURE_RANGE))
            min > max -> listOf(FieldError("exposureMaxEur", "O valor máximo não pode ser menor do que o mínimo."))
            else -> emptyList()
        }
    }

    /** A cost, if given, is a whole number of euros from 0 to [EXPOSURE_MAX_EUR]; only checked for a mitigated risk. */
    private fun mitigationErrors(input: RiskInput, treatment: RiskTreatment?): List<FieldError> {
        val cost = input.mitigationCostEur
        if (treatment != RiskTreatment.MITIGATE || cost == null) return emptyList()
        return if (cost in 0..EXPOSURE_MAX_EUR) emptyList() else listOf(FieldError("mitigationCostEur", EXPOSURE_RANGE))
    }

    private const val EXPOSURE_RANGE = "Indique um valor inteiro em euros, entre 0 e 1 000 000 000."
    private const val NOT_ON_SCALE = "Escolha um dos valores da escala."
    private const val RESIDUAL_ABOVE_CURRENT =
        "O risco residual não pode ser maior do que o risco atual: o tratamento só o mantém ou reduz."
}

/**
 * A partial change of a risk's descriptive attributes (`PATCH /risks/{id}`): what is absent or blank stays as it is.
 * Never the status, the level, the owner, the links, the review or the residual risk.
 */
data class RiskPatch(
    val threat: String? = null,
    val vulnerability: String? = null,
    val likelihood: Int? = null,
    val impact: Int? = null,
    val treatment: String? = null,
    val plainLanguage: String? = null,
    val description: String? = null,
    val acceptanceJustification: String? = null,
) {
    private val texts get() = listOf(threat, vulnerability, treatment, plainLanguage, description, acceptanceJustification)

    fun isEmpty() = likelihood == null && impact == null && texts.all { it.isNullOrBlank() }

    fun applyTo(current: RiskData) = RiskInput(
        assetId = current.assetId,
        threat = threat.orKeep(current.threat),
        vulnerability = vulnerability.orKeep(current.vulnerability),
        likelihood = likelihood ?: current.likelihood,
        impact = impact ?: current.impact,
        treatment = treatment?.trim()?.lowercase()?.takeIf { it.isNotEmpty() } ?: current.treatment?.name?.lowercase(),
        ownerId = current.ownerId,
        acceptanceJustification = acceptanceJustification.orKeep(current.acceptanceJustification),
        plainLanguage = plainLanguage.orKeep(current.plainLanguage),
        actionIds = current.actionIds.toList(),
        description = description.orKeep(current.description),
        reviewMonths = current.reviewMonths,
        residualLikelihood = current.residualLikelihood,
        residualImpact = current.residualImpact,
    )

    private fun String?.orKeep(current: String?) = this?.takeIf { it.isNotBlank() } ?: current
}
