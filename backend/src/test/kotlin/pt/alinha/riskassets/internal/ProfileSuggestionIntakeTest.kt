package pt.alinha.riskassets.internal

import org.junit.jupiter.api.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.support.StaticListableBeanFactory
import org.springframework.transaction.support.TransactionOperations
import pt.alinha.core.tenant.TenantContext
import pt.alinha.organization.events.OrganizationRegistered
import pt.alinha.pluginapi.OrganizationProfileDescriber
import pt.alinha.pluginapi.TenantId
import java.util.UUID

class ProfileSuggestionIntakeTest {
    @Test
    fun `without the organization plugin's describer nothing is proposed and nothing fails`() {
        val suggestions = mock(SuggestionService::class.java)
        val tenants = mock(TenantContext::class.java)
        val absent = StaticListableBeanFactory().getBeanProvider(OrganizationProfileDescriber::class.java)
        val intake = ProfileSuggestionIntake(suggestions, tenants, TransactionOperations.withoutTransaction(), absent)

        intake.on(OrganizationRegistered(TenantId(UUID.randomUUID()), UUID.randomUUID(), UUID.randomUUID()))

        verifyNoInteractions(suggestions)
        verifyNoInteractions(tenants)
    }
}
