package pt.alinha.riskassets.internal.persistence

import jakarta.persistence.Column
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.Id
import jakarta.persistence.Table
import jakarta.persistence.Version
import pt.alinha.core.tenant.TenantOwnedEntity
import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.SuggestionDraft
import pt.alinha.riskassets.internal.domain.SuggestionKind
import pt.alinha.riskassets.internal.domain.SuggestionStatus
import java.time.Instant
import java.util.UUID

/**
 * An asset or risk proposed from provider evidence (alinha#17) or from the organization's profile (no evidence, so
 * [sourceEvidenceId] is null). Nothing exists in the inventory until accepted.
 */
@Entity
@Table(schema = "riskassets", name = "integration_suggestion")
class IntegrationSuggestionEntity(
    @Id val id: UUID,
    @Column(name = "created_at", nullable = false, updatable = false) val createdAt: Instant,
    draft: SuggestionDraft,
    @Column(name = "source_provider", nullable = false, updatable = false) val sourceProvider: String,
    @Column(name = "source_evidence_id", updatable = false) val sourceEvidenceId: UUID?,
) : TenantOwnedEntity() {

    @Version
    var version: Long = 0
        protected set

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, updatable = false)
    val kind: SuggestionKind = draft.kind

    @Enumerated(EnumType.STRING)
    var status: SuggestionStatus = SuggestionStatus.PROPOSED
        protected set

    @Column(name = "dedupe_key", nullable = false, updatable = false)
    val dedupeKey: String = draft.dedupeKey

    @Column(name = "asset_key", updatable = false)
    val assetKey: String? = draft.assetKey

    val title: String = draft.title
    val detail: String? = draft.detail

    @Enumerated(EnumType.STRING)
    @Column(name = "asset_type")
    val assetType: AssetType? = draft.assetType
    val threat: String? = draft.threat
    val vulnerability: String? = draft.vulnerability
    val likelihood: Int? = draft.likelihood
    val impact: Int? = draft.impact

    @Column(name = "result_id")
    var resultId: UUID? = null
        protected set

    @Column(name = "decided_at")
    var decidedAt: Instant? = null
        protected set

    fun accept(resultId: UUID, at: Instant) {
        status = SuggestionStatus.ACCEPTED
        this.resultId = resultId
        decidedAt = at
    }

    fun dismiss(at: Instant) {
        status = SuggestionStatus.DISMISSED
        decidedAt = at
    }
}
