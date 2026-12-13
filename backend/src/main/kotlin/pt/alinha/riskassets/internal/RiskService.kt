package pt.alinha.riskassets.internal

import org.springframework.beans.factory.ObjectProvider
import org.springframework.boot.context.properties.EnableConfigurationProperties
import org.springframework.context.ApplicationEventPublisher
import org.springframework.data.domain.PageRequest
import org.springframework.data.domain.Sort
import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.access.Permissions
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.compliance.RoadmapActions
import pt.alinha.core.tenant.CorrelationContext
import pt.alinha.core.tenant.TenantContext
import pt.alinha.riskassets.events.RiskRegistered
import pt.alinha.riskassets.internal.domain.FieldError
import pt.alinha.riskassets.internal.domain.REVIEW_ZONE
import pt.alinha.riskassets.internal.domain.RiskData
import pt.alinha.riskassets.internal.domain.RiskInput
import pt.alinha.riskassets.internal.domain.RiskLifecycle
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.domain.RiskPatch
import pt.alinha.riskassets.internal.domain.RiskStatus
import pt.alinha.riskassets.internal.domain.RiskValidator
import pt.alinha.riskassets.internal.domain.Validation
import pt.alinha.riskassets.internal.persistence.AssetRepository
import pt.alinha.riskassets.internal.persistence.RiskActionLink
import pt.alinha.riskassets.internal.persistence.RiskEntity
import pt.alinha.riskassets.internal.persistence.RiskRepository
import java.time.Clock
import java.time.LocalDate
import java.util.UUID

internal const val RISK_ENTITY_TYPE = "risk"
private const val NOTHING_TO_CHANGE = "Indique o que quer mudar no risco."
private const val RELOAD = "Recarregue a página e volte a fazer as alterações."

/** Statuses that leave the exposure total: the risk is dealt with or gone. */
private val CLOSED = setOf(RiskStatus.TREATED, RiskStatus.ARCHIVED)

/** Highest score first; among equal scores, the one changed most recently. `id` keeps pages stable. */
private val REGISTER_ORDER = Sort.by(Sort.Order.desc("score"), Sort.Order.desc("updatedAt"), Sort.Order.asc("id"))

/** The organization's ISO/IEC 27005 risk register (risk-assets#4, FR36). */
@Service
@EnableConfigurationProperties(RiskMatrix::class)
class RiskService(
    private val risks: RiskRepository,
    private val assets: AssetRepository,
    private val matrix: RiskMatrix,
    private val audit: AuditTrail,
    private val events: ApplicationEventPublisher,
    private val tenants: TenantContext,
    private val correlation: CorrelationContext,
    /** The assessment plugin's roadmap, through the core; absent when no plugin implements it (then nothing links). */
    private val roadmap: ObjectProvider<RoadmapActions>,
    private val permissions: Permissions,
    /** For the dates the risk keeps and the overdue review; tests replace it. */
    private val clock: Clock = Clock.system(REVIEW_ZONE),
) {
    fun matrix(): RiskMatrixView = matrix.toView()

    private fun today(): LocalDate = LocalDate.now(clock.withZone(REVIEW_ZONE))

    @Transactional(readOnly = true)
    fun list(page: Int, pageSize: Int, includeArchived: Boolean = false): RiskPageView {
        requireReleased()
        val request = PageRequest.of(page, pageSize, REGISTER_ORDER)
        val result = if (includeArchived) risks.findAllBy(request) else risks.findAllByStatusNot(RiskStatus.ARCHIVED, request)
        return RiskPageView(result.content.map { it.toView(matrix, today()) }, page, pageSize, result.totalElements)
    }

    /** Sums the estimates of the open risks, those neither treated nor archived; same release rule as the register. */
    @Transactional(readOnly = true)
    fun exposureSummary(): RiskExposureSummaryView {
        requireReleased()
        val open = risks.findAllByStatusNotIn(CLOSED)
        val estimated = open.filter { it.exposureMinEur != null && it.exposureMaxEur != null }
        return RiskExposureSummaryView(
            minTotalEur = estimated.sumOf { it.exposureMinEur!!.toLong() },
            maxTotalEur = estimated.sumOf { it.exposureMaxEur!!.toLong() },
            withEstimate = estimated.size,
            openRisks = open.size,
            mitigationTotalEur = open.sumOf { (it.mitigationCostEur ?: 0).toLong() },
            withMitigationCost = open.count { it.mitigationCostEur != null },
        )
    }

    @Transactional(readOnly = true)
    fun get(id: UUID): RiskView {
        requireReleased()
        return (risks.findOneById(id) ?: throw RiskNotFoundException()).toView(matrix, today())
    }

    /**
     * PRODUCT.md: the client sees the risks once the consultant validates the roadmap (alinha#240, decision D3). Only
     * `risk:read-draft` (the consultant) reads it before that. A permission of its own, so granting a client role
     * `risk:edit` later does not also open the draft.
     */
    private fun requireReleased() {
        if (permissions.has("risk", "read-draft")) return
        if (roadmap.getIfAvailable()?.isValidated() != true) throw RegisterNotReleasedException()
    }

    /**
     * Adds a risk, audits it and publishes [RiskRegistered], all in one transaction. [extraErrors] are checks made
     * before the transaction (the owner, see [RiskOwners]), reported together with the data's own errors.
     */
    @Transactional
    fun register(input: RiskInput, extraErrors: List<FieldError> = emptyList()): RiskView {
        val risk = validated(input, extraErrors)
        val links = resolveLinks(risk.actionIds, stored = emptySet()) + proposeActions(risk)
        val now = clock.instant()
        val entity = risks.saveAndFlush(RiskEntity(UUID.randomUUID(), now, risk).apply { linkActions(links) })
        val level = matrix.levelOf(entity.score)
        audit.record(
            "risk.registered", RISK_ENTITY_TYPE, entity.id.toString(),
            mapOf(
                "assetId" to entity.assetId?.toString(),
                "level" to level.name.lowercase(),
                "actionIds" to entity.actionIds.map(UUID::toString).sorted(),
            ),
        )
        events.publishEvent(RiskRegistered(tenants.current(), correlation.current(), entity.id, now))
        return entity.toView(matrix, today())
    }

    /**
     * Replaces a risk's data. [version] must match, so a stale form cannot overwrite changes. Sending the saved data
     * again changes nothing and writes no audit entry. [extraErrors] as in [register], reported after the version check.
     */
    @Transactional
    fun update(id: UUID, input: RiskInput, version: Long?, extraErrors: List<FieldError> = emptyList()): RiskView {
        // Looked up first: another organization's id is a 404 whatever the data.
        val entity = risks.findOneById(id) ?: throw RiskNotFoundException()
        // Then the version: a stale form is a 409 even if it also has invalid fields, since its data is outdated anyway.
        if (version != null && version != entity.version) throw StaleRiskVersionException()
        // Out of the register: no edits and no roadmap proposals until it is reopened.
        if (entity.status == RiskStatus.ARCHIVED) throw ArchivedRiskException()
        val missingVersion = if (version == null) {
            listOf(FieldError("version", RELOAD))
        } else {
            emptyList()
        } + extraErrors
        // A value saved under an older, larger scale may be kept as it is; only a new value must be on the scale.
        val risk = validated(input, missingVersion, stored = entity.toData())
        val links = resolveLinks(risk.actionIds, stored = entity.actions) + proposeActions(risk)
        val levelBefore = matrix.levelOf(entity.score)
        val actionsBefore = entity.actionIds
        val statusBefore = entity.status
        val changed = entity.update(risk, clock.instant(), links)
        if (changed.isEmpty()) return entity.toView(matrix, today())
        val saved = risks.saveAndFlush(entity)
        val levelAfter = matrix.levelOf(saved.score)
        val details = buildMap {
            put("changed", changed)
            if (levelAfter != levelBefore) {
                put("levelBefore", levelBefore.name.lowercase())
                put("level", levelAfter.name.lowercase())
            }
            if ("actions" in changed) {
                put("actionsAdded", (saved.actionIds - actionsBefore).map(UUID::toString).sorted())
                put("actionsRemoved", (actionsBefore - saved.actionIds).map(UUID::toString).sorted())
            }
            // A new treatment can move the status (RiskLifecycle.onSave): the entry says so, as a status change does.
            if (saved.status != statusBefore) {
                put("from", statusBefore.name.lowercase())
                put("to", saved.status.name.lowercase())
            }
        }
        audit.record("risk.updated", RISK_ENTITY_TYPE, saved.id.toString(), details)
        return saved.toView(matrix, today())
    }

    /**
     * Changes only the descriptive attributes [patch] names and keeps the rest (status, owner, links, review and
     * residual risk included). The version is the one read here, so a concurrent write still fails the save (409 through
     * the entity's `@Version`), and the same validation and audit entry as [update] apply.
     */
    @Transactional
    fun patch(id: UUID, patch: RiskPatch): RiskView {
        val entity = risks.findOneById(id) ?: throw RiskNotFoundException()
        if (patch.isEmpty()) throw InvalidRiskException(listOf(FieldError("threat", NOTHING_TO_CHANGE)))
        return update(id, patch.applyTo(entity.toData()), entity.version)
    }

    /** Marks the risk as treated (its actions are done). Needs a treatment; 409 if closed already. */
    @Transactional
    fun markTreated(id: UUID, version: Long?) = changeStatus(id, version) { RiskLifecycle.markTreated(it.status, it.treatment) to null }

    /** Archives the risk (it no longer exists) with a reason of 10 to 500 characters (422 field `reason`). */
    @Transactional
    fun archive(id: UUID, version: Long?, reason: String?) = changeStatus(id, version) {
        val trimmed = when (val result = RiskLifecycle.archivedReason(reason)) {
            is Validation.Valid -> result.value
            is Validation.Invalid -> throw InvalidRiskException(result.errors)
        }
        RiskLifecycle.archive(it.status) to trimmed
    }

    /** Reopens a treated or archived risk: its status follows the treatment again. */
    @Transactional
    fun reopen(id: UUID, version: Long?) = changeStatus(id, version) { RiskLifecycle.reopen(it.status, it.treatment) to null }

    /**
     * 404 for an unknown id, 409 on a stale version (without one, the current is used), then [next] gives the new status and reason
     * (it may refuse with 422 or 409). Audited in this transaction.
     */
    private fun changeStatus(id: UUID, version: Long?, next: (RiskEntity) -> Pair<RiskStatus, String?>): RiskView {
        val entity = risks.findOneById(id) ?: throw RiskNotFoundException()
        if (version != null && version != entity.version) throw StaleRiskVersionException()
        val (to, reason) = next(entity)
        val from = entity.changeStatus(to, clock.instant(), reason)
        val saved = risks.saveAndFlush(entity)
        audit.record(
            "risk.status-changed", RISK_ENTITY_TYPE, saved.id.toString(),
            mapOf("from" to from.name.lowercase(), "to" to to.name.lowercase()),
        )
        return saved.toView(matrix, today())
    }

    /**
     * The links for [ids]. An action already linked to this risk is kept as it is, even when it belongs to an older
     * roadmap, so the risk's other fields can still be changed; a new id must be an action of the organization's
     * current roadmap. Another organization's action, or any unknown id, refuses the whole write (nothing is saved).
     */
    private fun resolveLinks(ids: Set<UUID>, stored: Set<RiskActionLink>): Set<RiskActionLink> {
        val kept = stored.filterTo(mutableSetOf()) { it.actionId in ids }
        val newIds = ids - kept.mapTo(mutableSetOf()) { it.actionId }
        if (newIds.isEmpty()) return kept
        val found = roadmap.getIfAvailable()?.find(newIds).orEmpty().associateBy { it.id }
        if (!found.keys.containsAll(newIds)) {
            throw InvalidRiskException(listOf(FieldError("actionIds", "Ação do roadmap desconhecida.")))
        }
        return kept + newIds.map { RiskActionLink(it, found.getValue(it).controlId) }
    }

    /**
     * Creates the actions proposed in the risk form at the end of the current roadmap of the risk's
     * [RiskData.roadmapFramework] (the default roadmap without one), in this transaction: they exist only if the risk
     * is saved (alinha#239). A framework without a roadmap is answered as no roadmap (`422` field `proposedActions`).
     * Called after every check, so a refused risk proposes nothing. Writing to the
     * roadmap needs `roadmap:edit` as well as the endpoint's `risk:edit` (403 otherwise), as on the roadmap's own
     * endpoint, so `risk:edit` alone never adds roadmap actions.
     */
    private fun proposeActions(risk: RiskData): Set<RiskActionLink> {
        val titles = risk.proposedActions
        if (titles.isEmpty()) return emptySet()
        permissions.require("roadmap", "edit")
        val roadmapActions = roadmap.getIfAvailable() ?: throw noRoadmap()
        return titles.mapTo(mutableSetOf()) { title ->
            val ref = roadmapActions.addProposed(title, risk.roadmapFramework) ?: throw noRoadmap()
            RiskActionLink(ref.id, ref.controlId)
        }
    }

    private fun noRoadmap() = InvalidRiskException(
        listOf(FieldError("proposedActions", "Ainda não há roadmap para esta organização: não é possível propor ações.")),
    )

    private fun validated(input: RiskInput, extraErrors: List<FieldError> = emptyList(), stored: RiskData? = null): RiskData =
        when (val result = RiskValidator.validate(input, matrix, extraErrors + assetErrors(input.assetId), stored)) {
            is Validation.Valid -> result.value
            is Validation.Invalid -> throw InvalidRiskException(result.errors)
        }

    /**
     * The tenant-filtered load is the check: another organization's asset is as unknown as a deleted one (alinha#238).
     * The asset stays locked until the write commits, so it cannot be deleted between this check and the insert; the
     * table's key (tenant_id, asset_id) is the safety net.
     */
    private fun assetErrors(assetId: UUID?): List<FieldError> =
        if (assetId == null || assets.findSharedById(assetId) != null) {
            emptyList()
        } else {
            listOf(FieldError("assetId", "Este ativo não existe ou foi apagado. Escolha outro ativo."))
        }
}
