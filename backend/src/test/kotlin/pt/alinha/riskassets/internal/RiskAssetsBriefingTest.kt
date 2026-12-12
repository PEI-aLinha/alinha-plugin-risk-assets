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
import org.springframework.transaction.support.TransactionTemplate
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantBriefingProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.BriefingSection
import pt.alinha.core.aigateway.BriefingStatus
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import java.util.UUID

private val CONSULTANT = arrayOf("asset:read", "critical-service:read", "risk:read", "risk:read-draft")
private val CLIENT = arrayOf("asset:read", "critical-service:read", "risk:read")

/** The inventory and register's section of the consultant's briefing (ADR 0024): counts behind each endpoint's permission. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskAssetsBriefingTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var providers: List<AssistantBriefingProvider>
    @Autowired private lateinit var roadmap: FakeRoadmap
    @Autowired private lateinit var tx: TransactionTemplate

    private lateinit var tenantA: UUID
    private lateinit var tenantB: UUID

    @BeforeEach
    fun twoOrganizations() {
        tenantA = UUID.randomUUID()
        tenantB = UUID.randomUUID()
    }

    private fun briefing(tenant: UUID, vararg granted: String, requestTenant: UUID = tenant): BriefingSection? {
        RequestContextHolder.resetRequestAttributes()
        val caller = AssistantCaller(TenantId(tenant), object : Permissions {
            override fun has(resource: String, action: String) = "$resource:$action" in granted
        })
        return tenants.runAs(TenantId(requestTenant)) { tx.execute { providers.single { it.id == "risk-assets" }.briefingFor(caller) } }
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

    private fun BriefingSection.value(label: String) = items.single { it.label == label }.value

    @Test
    fun `counts assets, critical assets, services and risks by level, with the pages as routes`() {
        val token = bearer("responsible", tenantA)
        mvc.createAsset(token, name = "Servidor ERP", criticality = "high")
        mvc.createAsset(token, name = "Portátil da receção", type = "equipment", criticality = "low")
        mvc.createService(token)
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3)
        registerRisk(tenantA, "Perda do portátil", 1, 1, "transfer")

        val section = briefing(tenantA, *CONSULTANT)!!

        assertThat(section.value("Ativos")).isEqualTo("2")
        assertThat(section.value("Ativos críticos (criticidade alta)")).isEqualTo("1")
        assertThat(section.value("Serviços críticos")).isEqualTo("1")
        assertThat(section.value("Riscos")).isEqualTo("2")
        assertThat(section.value("Riscos por nível")).isEqualTo("alto 1, médio 0, baixo 1")
        assertThat(section.items.single { it.label == "Ativos" }.route).isEqualTo("assets")
        assertThat(section.items.single { it.label == "Riscos" }.route).isEqualTo("risks")
        assertThat(section.value("Riscos altos sem tratamento definido")).isEqualTo("1")
        assertThat(section.status).isEqualTo(BriefingStatus.ATTENTION)
        assertThat(section.nextActions.single().label).isEqualTo("Definir o tratamento dos riscos altos")
    }

    @Test
    fun `tells a validated register from a draft one, which only who may read drafts sees`() {
        mvc.createAsset(bearer("responsible", tenantA))
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3, "transfer")

        assertThat(briefing(tenantA, *CONSULTANT)!!.value("Registo de riscos")).isEqualTo("validado")
        assertThat(briefing(tenantA, *CONSULTANT)!!.status).isEqualTo(BriefingStatus.OK)

        roadmap.unvalidate(tenantA)
        try {
            val draft = briefing(tenantA, *CONSULTANT)!!
            assertThat(draft.value("Registo de riscos")).startsWith("rascunho").contains("a aguardar a validação do roteiro")
            assertThat(draft.status).isEqualTo(BriefingStatus.ATTENTION)
            val client = briefing(tenantA, *CLIENT)!!
            assertThat(client.value("Registo de riscos")).startsWith("ainda não disponível")
            assertThat(client.items.map { it.label }).doesNotContain("Riscos", "Riscos por nível")
        } finally {
            roadmap.validate(tenantA)
        }
    }

    @Test
    fun `an empty inventory is a section with nothing and asks the client to register assets`() {
        val section = briefing(tenantA, *CONSULTANT)!!

        assertThat(section.status).isEqualTo(BriefingStatus.NONE)
        assertThat(section.value("Ativos")).isEqualTo("0")
        assertThat(section.nextActions.map { it.label }).contains("Pedir ao cliente que registe os ativos")
    }

    @Test
    fun `gives only what the permissions allow and nothing without any`() {
        mvc.createAsset(bearer("responsible", tenantA))
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3)

        val assetsOnly = briefing(tenantA, "asset:read")!!
        assertThat(assetsOnly.items.map { it.label }).containsExactly("Ativos", "Ativos críticos (criticidade alta)")
        val risksOnly = briefing(tenantA, "risk:read")!!
        assertThat(risksOnly.items.map { it.label }).doesNotContain("Ativos")
        assertThat(briefing(tenantA)).isNull()
    }

    @Test
    fun `never carries names, owners or threat text, nor another organization's data`() {
        mvc.createAsset(bearer("responsible", tenantA), name = "Servidor de A")
        registerRisk(tenantA, "Ransomware em A", 3, 3)
        mvc.createAsset(bearer("responsible", tenantB), name = "Servidor de B")
        mvc.createAsset(bearer("responsible", tenantB), name = "Outro de B")
        registerRisk(tenantB, "Ransomware em B", 3, 3)

        val section = briefing(tenantA, *CONSULTANT)!!

        assertThat(section.value("Ativos")).isEqualTo("1")
        assertThat(section.value("Riscos")).isEqualTo("1")
        val text = section.items.joinToString { it.label + it.value } + section.nextActions.joinToString { it.label + it.reason }
        assertThat(text).doesNotContain("Servidor de", "Ransomware", "Ana Costa", "Rui")
        assertThat(briefing(tenantB, *CONSULTANT, requestTenant = tenantA)).isNull()
    }
}
