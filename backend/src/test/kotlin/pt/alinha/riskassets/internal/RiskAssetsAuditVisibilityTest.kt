package pt.alinha.riskassets.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.support.StaticListableBeanFactory
import pt.alinha.core.access.Permissions
import pt.alinha.core.compliance.RoadmapActionRef
import pt.alinha.core.compliance.RoadmapActions
import java.util.UUID

/** Who may read the audit history of a risk, an asset or a critical service (alinha#319). */
class RiskAssetsAuditVisibilityTest {
    private val id = UUID.randomUUID().toString()

    private fun holding(vararg granted: String) = object : Permissions {
        override fun has(resource: String, action: String) = "$resource:$action" in granted
    }

    private fun roadmap(validated: Boolean) = object : RoadmapActions {
        override fun find(ids: Collection<UUID>): List<RoadmapActionRef> = emptyList()
        override fun isValidated() = validated
    }

    /** No roadmap bean at all: the plugin that owns it is absent, so nothing was validated. */
    private fun visibility(permissions: Permissions, roadmap: RoadmapActions? = null): RiskAssetsAuditVisibility {
        val beans = StaticListableBeanFactory()
        if (roadmap != null) beans.addBean("roadmap", roadmap)
        return RiskAssetsAuditVisibility(permissions, beans.getBeanProvider(RoadmapActions::class.java))
    }

    @Test
    fun `answers for its own three types only`() {
        assertThat(visibility(holding()).entityTypes).containsExactlyInAnyOrder("risk", "asset", "critical_service")
    }

    @Test
    fun `the client reads a risk's history once the register is released`() {
        assertThat(visibility(holding("risk:read"), roadmap(validated = true)).canReadHistory("risk", id)).isTrue()
    }

    @Test
    fun `the client does not read a risk's history before the roadmap is validated`() {
        assertThat(visibility(holding("risk:read"), roadmap(validated = false)).canReadHistory("risk", id)).isFalse()
    }

    @Test
    fun `without the roadmap plugin the register is never released to the client`() {
        assertThat(visibility(holding("risk:read")).canReadHistory("risk", id)).isFalse()
    }

    @Test
    fun `the drafting consultant reads a risk's history before release`() {
        assertThat(visibility(holding("risk:read", "risk:read-draft"), roadmap(validated = false)).canReadHistory("risk", id))
            .isTrue()
    }

    @Test
    fun `a released register still needs risk read`() {
        assertThat(visibility(holding("asset:read"), roadmap(validated = true)).canReadHistory("risk", id)).isFalse()
    }

    @Test
    fun `assets and critical services follow their own read permission`() {
        val assetsOnly = visibility(holding("asset:read"))
        assertThat(assetsOnly.canReadHistory("asset", id)).isTrue()
        assertThat(assetsOnly.canReadHistory("critical_service", id)).isFalse()

        val servicesOnly = visibility(holding("critical-service:read"))
        assertThat(servicesOnly.canReadHistory("critical_service", id)).isTrue()
        assertThat(servicesOnly.canReadHistory("asset", id)).isFalse()
    }

    @Test
    fun `a type it does not own is refused`() {
        assertThat(visibility(holding("risk:read", "asset:read")).canReadHistory("tenant", id)).isFalse()
    }
}
