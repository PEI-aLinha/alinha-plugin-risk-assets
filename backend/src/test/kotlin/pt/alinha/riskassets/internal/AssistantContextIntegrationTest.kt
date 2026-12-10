package pt.alinha.riskassets.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.post
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantContextProvider
import pt.alinha.core.aigateway.AssistantContextSection
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import org.springframework.web.context.request.RequestContextHolder
import java.util.UUID

/** The assistant's sections about assets and risks (ADR 0017): the current tenant's facts, behind the same permissions. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class AssistantContextIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var assetContext: AssetAssistantContext
    @Autowired private lateinit var riskContext: RiskAssistantContext
    @Autowired private lateinit var roadmap: FakeRoadmap

    private lateinit var tenantA: UUID
    private lateinit var tenantB: UUID

    @BeforeEach
    fun twoOrganizations() {
        tenantA = UUID.randomUUID()
        tenantB = UUID.randomUUID()
    }

    private fun caller(tenant: UUID, vararg granted: String) =
        AssistantCaller(TenantId(tenant), object : Permissions {
            override fun has(resource: String, action: String) = "$resource:$action" in granted
        })

    private fun ask(provider: AssistantContextProvider, tenant: UUID, vararg granted: String): AssistantContextSection? =
        asTenant(tenant) { provider.contextFor(caller(tenant, *granted)) }

    private fun <T> asTenant(tenant: UUID, block: () -> T): T {
        // The test context binds a mock request to this thread, and runAs refuses to run inside a request.
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(TenantId(tenant)) { block() }
    }

    private fun registerRisk(tenant: UUID, threat: String, likelihood: Int, impact: Int, treatment: String? = null) {
        mvc.post("/api/risk-assets/risks") {
            header("Authorization", "Bearer ${bearer("consultant", tenant)}")
            header("X-Alinha-Tenant", tenant)
            contentType = MediaType.APPLICATION_JSON
            content = """{"threat":"$threat","vulnerability":null,"likelihood":$likelihood,"impact":$impact,
                "treatment":${treatment?.let { "\"$it\"" } ?: "null"},"actionIds":[],"proposedActions":[]}"""
        }.andExpect { status { isCreated() } }
    }

    private fun AssistantContextSection.value(label: String) = facts.single { it.label == label }.value

    @Test
    fun `assets give totals, counts by criticality and the most critical assets, without owners`() {
        val token = bearer("responsible", tenantA)
        mvc.createAsset(token, name = "Servidor ERP", type = "server", criticality = "high")
        mvc.createAsset(token, name = "Portátil da receção", type = "equipment", criticality = "low")

        val section = ask(assetContext, tenantA, "asset:read")!!

        assertThat(section.value("Total de ativos")).isEqualTo("2")
        assertThat(section.value("Ativos de criticidade alta")).isEqualTo("1")
        assertThat(section.value("Ativos de criticidade média")).isEqualTo("0")
        assertThat(section.value("Ativos de criticidade baixa")).isEqualTo("1")
        assertThat(section.facts.takeLast(2)).containsExactly(
            AssistantFact("Servidor ERP", "tipo: servidor; criticidade: alta"),
            AssistantFact("Portátil da receção", "tipo: equipamento; criticidade: baixa"),
        )
        assertThat(section.facts.joinToString { it.label + it.value }).doesNotContain("Ana Costa")
    }

    @Test
    fun `risks give totals, counts by level and the high risks with their treatment`() {
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3)
        registerRisk(tenantA, "Perda do portátil da receção", 1, 1, "transfer")

        val section = ask(riskContext, tenantA, "risk:read")!!

        assertThat(section.value("Total de riscos")).isEqualTo("2")
        assertThat(section.value("Riscos de nível alto")).isEqualTo("1")
        assertThat(section.value("Riscos de nível baixo")).isEqualTo("1")
        assertThat(section.facts.last())
            .isEqualTo(AssistantFact("Ransomware cifra o servidor", "nível: alto; estado: sem tratamento definido"))
        assertThat(section.facts.map { it.label }).doesNotContain("Perda do portátil da receção")
    }

    @Test
    fun `another organization's assets and risks never appear`() {
        mvc.createAsset(bearer("responsible", tenantA), name = "Servidor de A")
        registerRisk(tenantA, "Ransomware em A", 3, 3)
        mvc.createAsset(bearer("responsible", tenantB), name = "Servidor de B")
        registerRisk(tenantB, "Ransomware em B", 3, 3)

        val assets = ask(assetContext, tenantA, "asset:read")!!
        val risks = ask(riskContext, tenantA, "risk:read")!!

        assertThat(assets.value("Total de ativos")).isEqualTo("1")
        assertThat(risks.value("Total de riscos")).isEqualTo("1")
        val text = (assets.facts + risks.facts).joinToString { it.label + it.value }
        assertThat(text).doesNotContain("de B").doesNotContain("em B")
        // A caller for B, while the session is A's, gets nothing.
        assertThat(asTenant(tenantA) { assetContext.contextFor(caller(tenantB, "asset:read")) }).isNull()
    }

    @Test
    fun `an empty inventory and register are told as zero, not left out`() {
        assertThat(ask(assetContext, tenantA, "asset:read")!!.value("Total de ativos")).isEqualTo("0")
        assertThat(ask(riskContext, tenantA, "risk:read")!!.value("Total de riscos")).isEqualTo("0")
    }

    @Test
    fun `a caller of another organization than the session's gets nothing, released or not`() {
        mvc.createAsset(bearer("responsible", tenantA))
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3)
        fun assetsForB() = asTenant(tenantA) { assetContext.contextFor(caller(tenantB, "asset:read")) }
        fun risksForB() = asTenant(tenantA) { riskContext.contextFor(caller(tenantB, "risk:read")) }

        assertThat(assetsForB()).isNull()
        assertThat(risksForB()).isNull()

        roadmap.unvalidate(tenantA)
        try {
            assertThat(risksForB()).isNull()
        } finally {
            roadmap.validate(tenantA)
        }
    }

    @Test
    fun `null without permission or before the register is released`() {
        mvc.createAsset(bearer("responsible", tenantA))
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3)

        assertThat(ask(assetContext, tenantA)).isNull()
        assertThat(ask(riskContext, tenantA, "asset:read")).isNull()

        roadmap.unvalidate(tenantA)
        try {
            assertThat(ask(riskContext, tenantA, "risk:read")!!.facts).containsExactly(UNRELEASED_REGISTER)
            assertThat(ask(riskContext, tenantA, "risk:read", "risk:read-draft")).isNotNull()
        } finally {
            roadmap.validate(tenantA)
        }
    }

    @Test
    fun `lists at most ten assets and ten risks`() {
        val token = bearer("responsible", tenantA)
        repeat(12) { mvc.createAsset(token, name = "Ativo $it") }
        repeat(12) { registerRisk(tenantA, "Ameaça número $it", 3, 3) }

        val assets = ask(assetContext, tenantA, "asset:read")!!
        val risks = ask(riskContext, tenantA, "risk:read")!!

        assertThat(assets.value("Total de ativos")).isEqualTo("12")
        assertThat(assets.facts.count { it.label.startsWith("Ativo ") }).isEqualTo(ASSISTANT_MAX_ITEMS)
        assertThat(risks.value("Total de riscos")).isEqualTo("12")
        assertThat(risks.facts.count { it.label.startsWith("Ameaça") }).isEqualTo(ASSISTANT_MAX_ITEMS)
        assertThat(assets.facts.size).isLessThanOrEqualTo(AssistantContextSection.MAX_FACTS)
        assertThat(risks.facts.size).isLessThanOrEqualTo(AssistantContextSection.MAX_FACTS)
    }
}
