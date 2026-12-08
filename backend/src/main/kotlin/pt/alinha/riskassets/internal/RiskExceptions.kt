package pt.alinha.riskassets.internal

import pt.alinha.riskassets.internal.domain.FieldError

class InvalidRiskException(val errors: List<FieldError>) : RuntimeException("Invalid risk data")
class RiskNotFoundException : RuntimeException("Risk not found")

/** The client reads the register only after the consultant validates the roadmap (alinha#240). */
class RegisterNotReleasedException : RuntimeException("Risk register not released before the roadmap is validated")
/** An archived risk is out of the register: it is reopened before it is edited. */
class ArchivedRiskException : RuntimeException("Archived risk cannot be edited")
class StaleRiskVersionException : RuntimeException("Stale risk version")
