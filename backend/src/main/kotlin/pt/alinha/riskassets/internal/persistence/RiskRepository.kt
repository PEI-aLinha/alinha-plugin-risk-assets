package pt.alinha.riskassets.internal.persistence

import org.springframework.data.domain.Page
import org.springframework.data.domain.Pageable
import org.springframework.data.repository.Repository
import pt.alinha.riskassets.internal.domain.RiskStatus
import pt.alinha.riskassets.internal.domain.RiskTreatment
import java.util.UUID

/**
 * A plain Repository, not JpaRepository, so findById/getReferenceById do not exist: every lookup is a derived
 * query, which always carries Hibernate's tenant restriction. All queries see only the current tenant.
 */
interface RiskRepository : Repository<RiskEntity, UUID> {
    fun saveAndFlush(entity: RiskEntity): RiskEntity

    fun findOneById(id: UUID): RiskEntity?

    fun findAllBy(pageable: Pageable): Page<RiskEntity>

    /** The register without the risks in [status] (archived ones are hidden by default). */
    fun findAllByStatusNot(status: RiskStatus, pageable: Pageable): Page<RiskEntity>

    /** The risks in none of [statuses], for the exposure total (the open ones). */
    fun findAllByStatusNotIn(statuses: Collection<RiskStatus>): List<RiskEntity>

    /** The risks that point at an asset, to clear the link before the asset is deleted. */
    fun findAllByAssetId(assetId: UUID): List<RiskEntity>

    /** The whole register of the current tenant, for the public API (a few dozen risks per organization). */
    fun findAllByOrderByIdAsc(): List<RiskEntity>

    /** The current tenant's risks with [treatment], for the public API. */
    fun findAllByTreatmentOrderByIdAsc(treatment: RiskTreatment): List<RiskEntity>
}
