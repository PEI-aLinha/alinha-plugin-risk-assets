package pt.alinha.riskassets.internal.domain

import java.time.ZoneId

/** Where a risk is in its life (risk-assets#19). Set from the treatment on save; closed and reopened by hand. */
enum class RiskStatus { OPEN, IN_TREATMENT, TREATED, ACCEPTED, ARCHIVED }

/** A status change the risk's current status does not allow (409). */
class InvalidRiskTransitionException(message: String) : RuntimeException(message)

/** Review dates are calendar days in Portugal. */
val REVIEW_ZONE: ZoneId = ZoneId.of("Europe/Lisbon")

const val ARCHIVED_REASON_MIN = 10
const val ARCHIVED_REASON_MAX = 500

/**
 * The status rules, kept apart from persistence. The treatment decides the status while the risk is open, so
 * "aceite" never disagrees with `treatment = accept`; "tratado" and "arquivado" are set only by the consultant.
 */
object RiskLifecycle {

    /** The status the treatment implies: none yet → open, accept → accepted, any other → in treatment. */
    fun fromTreatment(treatment: RiskTreatment?): RiskStatus = when (treatment) {
        null -> RiskStatus.OPEN
        RiskTreatment.ACCEPT -> RiskStatus.ACCEPTED
        else -> RiskStatus.IN_TREATMENT
    }

    /**
     * The status after a save. An archived risk stays archived; a treated one stays treated while its treatment does
     * not change (a new treatment means the risk is being handled again).
     */
    fun onSave(current: RiskStatus, treatmentBefore: RiskTreatment?, treatmentAfter: RiskTreatment?): RiskStatus = when {
        current == RiskStatus.ARCHIVED -> RiskStatus.ARCHIVED
        current == RiskStatus.TREATED && treatmentBefore == treatmentAfter -> RiskStatus.TREATED
        else -> fromTreatment(treatmentAfter)
    }

    /** Marks the risk as treated: it needs a treatment and must not be archived or treated already. */
    fun markTreated(current: RiskStatus, treatment: RiskTreatment?): RiskStatus {
        if (current == RiskStatus.ARCHIVED || current == RiskStatus.TREATED) {
            throw InvalidRiskTransitionException("Risk is already closed")
        }
        if (treatment == null) throw InvalidRiskTransitionException("Risk has no treatment")
        return RiskStatus.TREATED
    }

    /** Archives a risk that is not archived yet. */
    fun archive(current: RiskStatus): RiskStatus {
        if (current == RiskStatus.ARCHIVED) throw InvalidRiskTransitionException("Risk is already archived")
        return RiskStatus.ARCHIVED
    }

    /** Reopens a treated or archived risk: its status follows the treatment again. */
    fun reopen(current: RiskStatus, treatment: RiskTreatment?): RiskStatus {
        if (current != RiskStatus.TREATED && current != RiskStatus.ARCHIVED) {
            throw InvalidRiskTransitionException("Only a treated or archived risk can be reopened")
        }
        return fromTreatment(treatment)
    }

    /** The reason given to archive, trimmed; errors on field `reason` otherwise. */
    fun archivedReason(reason: String?): Validation<String> {
        val trimmed = reason?.trim().orEmpty()
        return if (trimmed.length in ARCHIVED_REASON_MIN..ARCHIVED_REASON_MAX) {
            Validation.Valid(trimmed)
        } else {
            Validation.Invalid(
                listOf(
                    FieldError(
                        "reason",
                        "Explique porque arquiva este risco, com $ARCHIVED_REASON_MIN a $ARCHIVED_REASON_MAX caracteres.",
                    ),
                ),
            )
        }
    }
}
