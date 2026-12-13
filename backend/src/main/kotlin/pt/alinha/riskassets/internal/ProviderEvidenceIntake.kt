package pt.alinha.riskassets.internal

import org.slf4j.LoggerFactory
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionalEventListener
import org.springframework.transaction.support.TransactionOperations
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.EvidenceCollected
import pt.alinha.pluginapi.EvidenceDescriber
import pt.alinha.riskassets.internal.domain.SourceFacts
import pt.alinha.riskassets.internal.domain.SuggestionPlanner

private val log = LoggerFactory.getLogger(ProviderEvidenceIntake::class.java)

/** Check ids of the external surface that are about the domain (email, DNS), not a web host. */
/**
 * Reads each piece of provider evidence announced by [EvidenceCollected] (events only, ADR 0012; what it is about
 * through the provider's plugin-api [EvidenceDescriber], so there is no plugin-to-plugin dependency) and stores the
 * assets and risks it suggests (alinha#17). A provider that is absent or fails is skipped. Idempotent.
 */
@Component
class ProviderEvidenceIntake(
    private val suggestions: SuggestionService,
    private val tenants: TenantContext,
    private val tx: TransactionOperations,
    private val describers: List<EvidenceDescriber>,
) {
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: EvidenceCollected) {
        val describer = describers.firstOrNull { it.provider == event.provider } ?: return
        try {
            tenants.runAs(event) {
                val described = describer.describe(event.evidenceId) ?: return@runAs
                val facts = SourceFacts(
                    event.provider, event.evidenceId, described.subject, described.isDomain, described.check,
                    described.failed, described.what, described.why,
                )
                tx.executeWithoutResult { suggestions.propose(facts) }
            }
        } catch (e: RuntimeException) {
            log.error("could not propose assets or risks from evidence {} of {}", event.evidenceId, event.provider, e)
        }
    }
}
