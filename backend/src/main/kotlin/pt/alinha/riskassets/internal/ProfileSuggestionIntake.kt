package pt.alinha.riskassets.internal

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.scheduling.annotation.Async
import org.springframework.stereotype.Component
import org.springframework.transaction.event.TransactionalEventListener
import org.springframework.transaction.support.TransactionOperations
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.events.OrganizationRegistered
import pt.alinha.pluginapi.OrganizationProfileDescriber

private val log = LoggerFactory.getLogger(ProfileSuggestionIntake::class.java)

/**
 * Proposes generic assets and risks that fit a new organization's sector and size, once it registers (events only,
 * ADR 0012; the profile is read through the plugin-api [OrganizationProfileDescriber], so the organization plugin may
 * be absent). They are only proposals: a person accepts or dismisses each one. Idempotent, like the integrations'.
 */
@Component
class ProfileSuggestionIntake(
    private val suggestions: SuggestionService,
    private val tenants: TenantContext,
    private val tx: TransactionOperations,
    private val describers: ObjectProvider<OrganizationProfileDescriber>,
) {
    @Async
    @TransactionalEventListener(fallbackExecution = true)
    fun on(event: OrganizationRegistered) {
        val describer = describers.ifAvailable ?: return
        try {
            tenants.runAs(event) {
                val profile = describer.describe() ?: return@runAs
                tx.executeWithoutResult { suggestions.proposeFromProfile(profile) }
            }
        } catch (e: RuntimeException) {
            log.error("could not propose assets or risks from the profile of organization {}", event.organizationId, e)
        }
    }
}
