package pt.alinha.riskassets.internal

import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.verifyNoInteractions
import org.springframework.beans.factory.ObjectProvider
import org.springframework.context.ApplicationEventPublisher
import pt.alinha.core.access.Permissions
import pt.alinha.core.audit.AuditTrail
import pt.alinha.core.compliance.RoadmapActions
import pt.alinha.core.tenant.CorrelationContext
import pt.alinha.core.tenant.TenantContext
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.persistence.AssetRepository
import pt.alinha.riskassets.internal.persistence.RiskRepository
import java.util.UUID

/** With no plugin implementing the roadmap nothing was validated, so the register stays closed to readers (alinha#240). */
class RiskRegisterReleaseTest {
    private val risks = mock(RiskRepository::class.java)

    @Suppress("UNCHECKED_CAST")
    private val noRoadmap = mock(ObjectProvider::class.java) as ObjectProvider<RoadmapActions>

    private val readOnly = object : Permissions {
        override fun has(resource: String, action: String) = action != "read-draft"
    }

    private val service = RiskService(
        risks, mock(AssetRepository::class.java), mock(RiskMatrix::class.java), mock(AuditTrail::class.java),
        mock(ApplicationEventPublisher::class.java), mock(TenantContext::class.java), mock(CorrelationContext::class.java),
        noRoadmap, readOnly,
    )

    @Test
    fun `without a roadmap implementation a caller with every permission but read-draft gets neither the register nor one risk`() {
        assertThatThrownBy { service.list(0, 20) }.isInstanceOf(RegisterNotReleasedException::class.java)
        assertThatThrownBy { service.get(UUID.randomUUID()) }.isInstanceOf(RegisterNotReleasedException::class.java)
        verifyNoInteractions(risks)
    }
}
