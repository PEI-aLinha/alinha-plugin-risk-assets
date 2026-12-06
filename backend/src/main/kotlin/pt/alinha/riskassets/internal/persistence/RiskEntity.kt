package pt.alinha.riskassets.internal.persistence

import jakarta.persistence.CollectionTable
import jakarta.persistence.Column
import jakarta.persistence.ElementCollection
import jakarta.persistence.Entity
import jakarta.persistence.EnumType
import jakarta.persistence.Enumerated
import jakarta.persistence.FetchType
import jakarta.persistence.Id
import jakarta.persistence.JoinColumn
import jakarta.persistence.Table
import jakarta.persistence.Version
import org.hibernate.annotations.BatchSize
import pt.alinha.core.tenant.TenantOwnedEntity
import pt.alinha.riskassets.internal.domain.RiskData
import pt.alinha.riskassets.internal.domain.RiskTreatment
import java.time.Instant
import java.util.UUID

/** Risks whose linked actions are loaded in one select when a page of risks is read (no select per risk). */
private const val LINKS_BATCH = 50

@Entity
@Table(schema = "riskassets", name = "risk")
class RiskEntity(
    @Id val id: UUID,
    @Column(name = "created_at", nullable = false, updatable = false) val createdAt: Instant,
    risk: RiskData,
) : TenantOwnedEntity() {

    /** Null until the first insert, so Spring Data persists a new risk instead of merging it (no extra SELECT). */
    @Version
    var version: Long? = null
        protected set

    @Column(name = "asset_id")
    var assetId: UUID? = risk.assetId
        protected set
    var threat: String = risk.threat
        protected set
    var vulnerability: String? = risk.vulnerability
        protected set
    var likelihood: Int = risk.likelihood
        protected set
    var impact: Int = risk.impact
        protected set
    /** Always `likelihood × impact` (checked by the table); stored so the register can be sorted by it. */
    var score: Int = risk.score
        protected set
    @Enumerated(EnumType.STRING)
    var treatment: RiskTreatment? = risk.treatment
        protected set
    @Column(name = "owner_id")
    var ownerId: UUID? = risk.ownerId
        protected set
    @Column(name = "acceptance_justification")
    var acceptanceJustification: String? = risk.acceptanceJustification
        protected set
    @Column(name = "plain_language")
    var plainLanguage: String? = risk.plainLanguage
        protected set
    @Column(name = "updated_at", nullable = false)
    var updatedAt: Instant = createdAt
        protected set

    /** Roadmap actions linked to the mitigation. Rows go with the risk, so the tenant filter of the risk covers them. */
    @ElementCollection(fetch = FetchType.EAGER)
    @BatchSize(size = LINKS_BATCH)
    @CollectionTable(schema = "riskassets", name = "risk_action", joinColumns = [JoinColumn(name = "risk_id")])
    protected var actionLinks: MutableSet<RiskActionLink> = mutableSetOf()

    /** The linked asset is being deleted: the risk stays, without the link. */
    fun unlinkAsset(at: Instant) {
        assetId = null
        updatedAt = at
    }

    val actions: Set<RiskActionLink> get() = actionLinks.toSet()

    val actionIds: Set<UUID> get() = actionLinks.mapTo(mutableSetOf()) { it.actionId }

    fun toData() = RiskData(
        assetId, threat, vulnerability, likelihood, impact, treatment, ownerId, acceptanceJustification, plainLanguage,
        actionIds,
    )

    /**
     * Applies [risk] and returns the names of the fields that changed (for the audit trail, no values). [links] are the
     * resolved [RiskData.actionIds] plus any actions proposed with this save, with their controls.
     */
    fun update(risk: RiskData, at: Instant, links: Set<RiskActionLink> = emptySet()): List<String> {
        val before = toData()
        val linkedIds = links.mapTo(mutableSetOf()) { it.actionId }
        val changed = listOfNotNull(
            "assetId".takeIf { before.assetId != risk.assetId },
            "threat".takeIf { before.threat != risk.threat },
            "vulnerability".takeIf { before.vulnerability != risk.vulnerability },
            "likelihood".takeIf { before.likelihood != risk.likelihood },
            "impact".takeIf { before.impact != risk.impact },
            "treatment".takeIf { before.treatment != risk.treatment },
            "ownerId".takeIf { before.ownerId != risk.ownerId },
            "acceptanceJustification".takeIf { before.acceptanceJustification != risk.acceptanceJustification },
            "plainLanguage".takeIf { before.plainLanguage != risk.plainLanguage },
            "actions".takeIf { before.actionIds != linkedIds },
        )
        if (changed.isEmpty()) return changed
        assetId = risk.assetId
        threat = risk.threat
        vulnerability = risk.vulnerability
        likelihood = risk.likelihood
        impact = risk.impact
        score = risk.score
        treatment = risk.treatment
        ownerId = risk.ownerId
        acceptanceJustification = risk.acceptanceJustification
        plainLanguage = risk.plainLanguage
        if (before.actionIds != linkedIds) linkActions(links)
        updatedAt = at
        return changed
    }

    /** Replaces the linked actions; [links] must be the resolved [RiskData.actionIds] plus new proposals. */
    fun linkActions(links: Set<RiskActionLink>) {
        actionLinks.retainAll(links)
        actionLinks.addAll(links)
    }
}
