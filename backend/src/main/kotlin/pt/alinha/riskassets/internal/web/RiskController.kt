package pt.alinha.riskassets.internal.web

import org.springframework.http.HttpStatus
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PatchMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.PutMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.ResponseStatus
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.riskassets.internal.InvalidRiskException
import pt.alinha.riskassets.internal.RiskOwnerView
import pt.alinha.riskassets.internal.RiskOwners
import pt.alinha.riskassets.internal.RiskPageView
import pt.alinha.riskassets.internal.RiskScenarioDraftService
import pt.alinha.riskassets.internal.RiskScenarioDraftView
import pt.alinha.riskassets.internal.RiskService
import pt.alinha.riskassets.internal.RiskView
import pt.alinha.riskassets.internal.domain.FieldError
import pt.alinha.riskassets.internal.domain.RiskInput
import pt.alinha.riskassets.internal.domain.RiskPatch
import java.util.UUID

/** Body of `PUT /risks/{id}` (`RiskUpdate`): the risk's data plus the version the form was loaded with. */
data class RiskUpdate(
    val version: Long? = null,
    val assetId: UUID? = null,
    val threat: String? = null,
    val vulnerability: String? = null,
    val likelihood: Int? = null,
    val impact: Int? = null,
    val treatment: String? = null,
    val ownerId: UUID? = null,
    val acceptanceJustification: String? = null,
    val plainLanguage: String? = null,
    val actionIds: List<UUID>? = null,
    val proposedActions: List<String>? = null,
    val roadmapFramework: String? = null,
    val description: String? = null,
    val reviewMonths: Int? = null,
    val residualLikelihood: Int? = null,
    val residualImpact: Int? = null,
    val exposureMinEur: Long? = null,
    val exposureMaxEur: Long? = null,
    val mitigationCostEur: Long? = null,
    val mitigationDueOn: java.time.LocalDate? = null,
) {
    fun toInput() = RiskInput(
        assetId, threat, vulnerability, likelihood, impact, treatment, ownerId, acceptanceJustification, plainLanguage,
        actionIds, proposedActions, roadmapFramework, description, reviewMonths, residualLikelihood, residualImpact,
        exposureMinEur, exposureMaxEur, mitigationCostEur, mitigationDueOn,
    )
}

/**
 * Body of `/treated` and `/reopen` (`RiskStatusChange`): the version that was read. A `reason` belongs to `/archive`
 * only, so one sent here is a field error rather than silently dropped.
 */
data class RiskStatusChange(val version: Long? = null, val reason: String? = null) {
    fun checkedVersion(): Long? {
        if (reason != null) throw InvalidRiskException(listOf(FieldError("reason", REASON_ONLY_ON_ARCHIVE)))
        return version
    }
}

private const val REASON_ONLY_ON_ARCHIVE = "O motivo só se indica ao arquivar o risco."

/** Body of `/archive` (`RiskArchive`): the version that was read and why the risk no longer exists. */
data class RiskArchive(val version: Long? = null, val reason: String? = null)

@RestController
@RequestMapping("/api/risk-assets")
class RiskController(
    private val risks: RiskService,
    private val owners: RiskOwners,
    private val scenarioDrafts: RiskScenarioDraftService,
) {

    @RequiresPermission("risk", "read")
    @GetMapping("/risk-matrix")
    fun matrix() = risks.matrix()

    @RequiresPermission("risk", "read")
    @GetMapping("/risks")
    fun list(
        @RequestParam(defaultValue = "0") page: Int,
        @RequestParam(defaultValue = "20") pageSize: Int,
        @RequestParam(defaultValue = "false") includeArchived: Boolean,
    ): RiskPageView {
        if (page < 0 || pageSize !in 1..MAX_PAGE_SIZE) throw InvalidPageException()
        return risks.list(page, pageSize, includeArchived)
    }

    /** The total of the own estimates over the open risks (the register's summary line). */
    @RequiresPermission("risk", "read")
    @GetMapping("/risks/exposure-summary")
    fun exposureSummary() = risks.exposureSummary()

    /** Who may own a risk, to choose `ownerId` and to show the owner's name. */
    @RequiresPermission("risk", "read")
    @GetMapping("/risk-owners")
    fun owners(): List<RiskOwnerView> = owners.owners()

    // The owner is checked here, before the service's transaction: the core asks the identity provider for it.
    @RequiresPermission("risk", "edit")
    @PostMapping("/risks")
    @ResponseStatus(HttpStatus.CREATED)
    fun register(@RequestBody input: RiskInput): RiskView = risks.register(input, owners.errorsFor(input.ownerId))

    @RequiresPermission("risk", "read")
    @GetMapping("/risks/{riskId}")
    fun get(@PathVariable("riskId") riskId: UUID): RiskView = risks.get(riskId)

    @RequiresPermission("risk", "edit")
    @PutMapping("/risks/{riskId}")
    fun update(@PathVariable("riskId") riskId: UUID, @RequestBody body: RiskUpdate): RiskView {
        // The saved owner may be sent back unchanged; reading it first also makes an unknown id a 404 here.
        val ownerErrors = body.ownerId?.let { owners.errorsFor(it, stored = risks.get(riskId).ownerId) }.orEmpty()
        return risks.update(riskId, body.toInput(), body.version, ownerErrors)
    }

    /**
     * An AI proposal of a scenario, an impact range and a mitigation with its cost, for the form to offer (ADR 0011, an
     * ephemeral draft: nothing is stored). A POST because it calls the AI and costs; it changes no risk. The person saves
     * what they choose with `PUT /risks/{id}`.
     */
    @RequiresPermission("risk", "edit")
    @PostMapping("/risks/{riskId}/scenario-draft")
    fun scenarioDraft(@PathVariable riskId: UUID): RiskScenarioDraftView = scenarioDrafts.draft(riskId)

    /** Partial change of the descriptive attributes; the server reads the current version (see [RiskService.patch]). */
    @RequiresPermission("risk", "edit")
    @PatchMapping("/risks/{riskId}")
    fun patch(@PathVariable("riskId") riskId: UUID, @RequestBody body: RiskPatch): RiskView = risks.patch(riskId, body)

    // The body is optional on `/treated` and `/reopen`: without a version the current one is used.
    @RequiresPermission("risk", "edit")
    @PostMapping("/risks/{riskId}/treated")
    fun markTreated(@PathVariable("riskId") riskId: UUID, @RequestBody(required = false) body: RiskStatusChange?): RiskView =
        risks.markTreated(riskId, (body ?: RiskStatusChange()).checkedVersion())

    @RequiresPermission("risk", "edit")
    @PostMapping("/risks/{riskId}/archive")
    fun archive(@PathVariable("riskId") riskId: UUID, @RequestBody body: RiskArchive): RiskView =
        risks.archive(riskId, body.version, body.reason)

    @RequiresPermission("risk", "edit")
    @PostMapping("/risks/{riskId}/reopen")
    fun reopen(@PathVariable("riskId") riskId: UUID, @RequestBody(required = false) body: RiskStatusChange?): RiskView =
        risks.reopen(riskId, (body ?: RiskStatusChange()).checkedVersion())
}

internal const val MAX_PAGE_SIZE = 100

class InvalidPageException : RuntimeException("Invalid page parameters")
