package pt.alinha.riskassets.internal.persistence

import org.springframework.data.repository.Repository
import pt.alinha.riskassets.internal.domain.SuggestionStatus
import java.util.UUID

/** A plain Repository: every lookup is a derived query, so Hibernate's tenant restriction always applies. */
interface IntegrationSuggestionRepository : Repository<IntegrationSuggestionEntity, UUID> {
    fun saveAndFlush(entity: IntegrationSuggestionEntity): IntegrationSuggestionEntity

    fun findOneById(id: UUID): IntegrationSuggestionEntity?

    fun findOneByDedupeKey(dedupeKey: String): IntegrationSuggestionEntity?

    fun existsByDedupeKey(dedupeKey: String): Boolean

    fun findAllByStatusOrderByCreatedAtAscIdAsc(status: SuggestionStatus): List<IntegrationSuggestionEntity>
}
