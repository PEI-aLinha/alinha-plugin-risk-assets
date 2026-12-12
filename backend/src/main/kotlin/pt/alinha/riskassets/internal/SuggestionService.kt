package pt.alinha.riskassets.internal

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.access.Permissions
import pt.alinha.core.audit.AuditTrail
import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.riskassets.internal.domain.AssetInput
import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.Criticality
import pt.alinha.riskassets.internal.domain.RiskInput
import pt.alinha.riskassets.internal.domain.ProfileSuggestionPlanner
import pt.alinha.riskassets.internal.domain.SourceFacts
import pt.alinha.riskassets.internal.domain.SuggestionDraft
import pt.alinha.riskassets.internal.domain.SuggestionKind
import pt.alinha.riskassets.internal.domain.SuggestionPlanner
import pt.alinha.riskassets.internal.domain.SuggestionStatus
import pt.alinha.riskassets.internal.persistence.IntegrationSuggestionEntity
import pt.alinha.riskassets.internal.persistence.IntegrationSuggestionRepository
import java.time.Clock
import java.time.Instant
import java.util.UUID

internal const val SUGGESTION_ENTITY_TYPE = "integration_suggestion"
private const val DEFAULT_OWNER = "A definir"

class SuggestionNotFoundException : RuntimeException("Suggestion not found")
class SuggestionAlreadyDecidedException : RuntimeException("Suggestion already decided")

/** A risk is accepted only after the asset it is about: the asset suggestion is still pending, or was dismissed. */
class SuggestionAssetNotAcceptedException : RuntimeException("Asset suggestion not accepted")

/**
 * Assets and risks proposed from provider evidence (alinha#17) and from the organization's profile. A proposal is only stored: the inventory and the risk
 * register change when a person accepts it, through the same services as a manual entry. A dismissed proposal stays
 * stored, so the daily collection does not propose it again.
 */
@Service
class SuggestionService(
    private val suggestions: IntegrationSuggestionRepository,
    private val inventory: AssetInventory,
    private val risks: RiskService,
    private val audit: AuditTrail,
    private val permissions: Permissions,
    private val clock: Clock = Clock.systemUTC(),
) {
    /** Stores what [facts] suggests and has not been proposed before (any status). Returns how many are new. */
    @Transactional
    fun propose(facts: SourceFacts): Int = store(SuggestionPlanner.plan(facts), facts.provider, facts.evidenceId)

    /**
     * Stores what the organization's [profile] suggests and has not been proposed before (any status), with no
     * evidence behind it. Returns how many are new.
     */
    @Transactional
    fun proposeFromProfile(profile: OrganizationProfileDescription): Int =
        store(ProfileSuggestionPlanner.plan(profile), ProfileSuggestionPlanner.SOURCE, null)

    private fun store(drafts: List<SuggestionDraft>, provider: String, evidenceId: UUID?): Int {
        var created = 0
        for (draft in drafts) {
            if (suggestions.existsByDedupeKey(draft.dedupeKey)) continue
            val entity = suggestions.saveAndFlush(
                IntegrationSuggestionEntity(UUID.randomUUID(), clock.instant(), draft, provider, evidenceId),
            )
            audit.record(
                "suggestion.proposed", SUGGESTION_ENTITY_TYPE, entity.id.toString(),
                mapOf("kind" to draft.kind.name.lowercase(), "provider" to provider),
            )
            created++
        }
        return created
    }

    /** The pending proposals the caller may see: risks only for who reads the draft register (the consultant). */
    @Transactional(readOnly = true)
    fun pending(): List<SuggestionView> {
        val seeRisks = permissions.has("risk", "read-draft")
        val all = suggestions.findAllByStatusOrderByCreatedAtAscIdAsc(SuggestionStatus.PROPOSED)
        return all.filter { it.kind == SuggestionKind.ASSET || seeRisks }.map { entity ->
            val assetId = entity.assetKey?.let { key -> suggestions.findOneByDedupeKey(key)?.id }
            entity.toView(assetId)
        }
    }

    @Transactional
    fun acceptAsset(id: UUID, owner: String?): SuggestionView {
        val entity = proposed(id, SuggestionKind.ASSET)
        val asset = inventory.create(
            AssetInput(
                name = entity.title, description = entity.detail, owner = owner?.trim()?.ifEmpty { null } ?: DEFAULT_OWNER,
                criticality = Criticality.MEDIUM, type = entity.assetType ?: AssetType.OTHER, serviceIds = emptyList(),
            ),
        )
        return decide(entity) { it.accept(asset.id, clock.instant()) }
    }

    @Transactional
    fun acceptRisk(id: UUID): SuggestionView {
        val entity = proposed(id, SuggestionKind.RISK)
        val asset = entity.assetKey?.let { suggestions.findOneByDedupeKey(it) }
        val assetId = asset?.takeIf { it.status == SuggestionStatus.ACCEPTED }?.resultId
            ?: throw SuggestionAssetNotAcceptedException()
        val risk = risks.register(
            RiskInput(
                assetId = assetId, threat = entity.threat, vulnerability = entity.vulnerability,
                likelihood = entity.likelihood, impact = entity.impact,
            ),
        )
        return decide(entity) { it.accept(risk.id, clock.instant()) }
    }

    @Transactional
    fun dismiss(id: UUID, kind: SuggestionKind): SuggestionView {
        val entity = proposed(id, kind)
        return decide(entity) { it.dismiss(clock.instant()) }
    }

    private fun proposed(id: UUID, kind: SuggestionKind): IntegrationSuggestionEntity {
        val entity = suggestions.findOneById(id)?.takeIf { it.kind == kind } ?: throw SuggestionNotFoundException()
        if (entity.status != SuggestionStatus.PROPOSED) throw SuggestionAlreadyDecidedException()
        return entity
    }

    private fun decide(entity: IntegrationSuggestionEntity, change: (IntegrationSuggestionEntity) -> Unit): SuggestionView {
        change(entity)
        val saved = suggestions.saveAndFlush(entity)
        audit.record(
            "suggestion.${saved.status.name.lowercase()}", SUGGESTION_ENTITY_TYPE, saved.id.toString(),
            mapOf("kind" to saved.kind.name.lowercase(), "resultId" to saved.resultId?.toString()),
        )
        return saved.toView(null)
    }
}

/** `source` of `IntegrationSuggestion`: [evidenceId] is null for a proposal from the organization's profile. */
data class SuggestionSourceView(val provider: String, val evidenceId: UUID?)

/** `IntegrationSuggestion` in the contract. [assetSuggestionId] is set on a risk: the proposal of the asset it is about. */
data class SuggestionView(
    val id: UUID,
    val kind: String,
    val status: String,
    val title: String,
    val detail: String?,
    val assetType: String?,
    val threat: String?,
    val vulnerability: String?,
    val likelihood: Int?,
    val impact: Int?,
    val assetSuggestionId: UUID?,
    val source: SuggestionSourceView,
    val createdAt: Instant,
)

internal fun IntegrationSuggestionEntity.toView(assetSuggestionId: UUID?) = SuggestionView(
    id = id, kind = kind.name.lowercase(), status = status.name.lowercase(), title = title, detail = detail,
    assetType = assetType?.json, threat = threat, vulnerability = vulnerability, likelihood = likelihood, impact = impact,
    assetSuggestionId = assetSuggestionId, source = SuggestionSourceView(sourceProvider, sourceEvidenceId), createdAt = createdAt,
)
