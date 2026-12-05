package pt.alinha.riskassets.internal.persistence

import jakarta.persistence.LockModeType
import org.springframework.data.jpa.repository.JpaSpecificationExecutor
import org.springframework.data.jpa.repository.Lock
import org.springframework.data.repository.Repository
import java.util.UUID

/**
 * A plain Repository, not JpaRepository, so findById/getReferenceById/existsById/deleteById do not exist: every
 * lookup is a derived query or a criteria query (JpaSpecificationExecutor), which always carry Hibernate's tenant
 * restriction.
 */
interface AssetRepository : Repository<AssetEntity, UUID>, JpaSpecificationExecutor<AssetEntity> {
    fun saveAndFlush(entity: AssetEntity): AssetEntity

    fun delete(entity: AssetEntity)

    fun findOneById(id: UUID): AssetEntity?

    /**
     * The asset a risk is about to point at, `FOR SHARE`: a concurrent delete waits until the link is committed, and a
     * write that comes after the delete no longer finds the asset.
     */
    @Lock(LockModeType.PESSIMISTIC_READ)
    fun findSharedById(id: UUID): AssetEntity?

    /** The asset locked for deletion, so the delete sees every risk linked to it before it. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    fun findLockedById(id: UUID): AssetEntity?

    /** The whole inventory of the current organization, by name then id, for the CSV export (risk-assets#7). */
    fun findAllByOrderByNameAscIdAsc(): List<AssetEntity>

    /** Assets linked to a service (derived query, so the tenant restriction applies). */
    fun findAllByServicesId(serviceId: UUID): List<AssetEntity>
}
