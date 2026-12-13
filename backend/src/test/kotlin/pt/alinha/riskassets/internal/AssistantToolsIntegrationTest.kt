package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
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
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.internal.AssistantToolRegistry
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import java.util.UUID

private val ALL = arrayOf("asset:read", "critical-service:read", "risk:read")

/** The assistant's read tools (ADR 0023): the current tenant's data, the endpoints' permissions, no people. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class AssistantToolsIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tools: List<AssistantTool>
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

    private fun <T> asTenant(tenant: UUID, block: () -> T): T {
        // The test context binds a mock request to this thread, and runAs refuses to run inside a request.
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(TenantId(tenant)) { block() }
    }

    private fun call(
        name: String,
        args: Map<String, Any?> = emptyMap(),
        tenant: UUID = tenantA,
        granted: Array<out String> = ALL,
    ): List<AssistantFact>? =
        asTenant(tenant) { tools.single { it.spec.name == name }.call(caller(tenant, *granted), args)?.facts }

    private fun registerRisk(
        tenant: UUID,
        threat: String,
        likelihood: Int = 3,
        impact: Int = 3,
        treatment: String? = null,
        assetId: String? = null,
        exposure: Pair<Int, Int>? = null,
    ): String {
        val body = mvc.post("/api/risk-assets/risks") {
            header("Authorization", "Bearer ${bearer("consultant", tenant)}")
            header("X-Alinha-Tenant", tenant)
            contentType = MediaType.APPLICATION_JSON
            content = """{"threat":"$threat","vulnerability":null,"likelihood":$likelihood,"impact":$impact,
                "assetId":${assetId?.let { "\"$it\"" } ?: "null"},
                "treatment":${treatment?.let { "\"$it\"" } ?: "null"},"actionIds":[],"proposedActions":[],
                "exposureMinEur":${exposure?.first},"exposureMaxEur":${exposure?.second}}"""
        }.andExpect { status { isCreated() } }.andReturn().response.contentAsString
        return JsonPath.read(body, "$.id")
    }

    private fun archiveRisk(tenant: UUID, id: String) {
        mvc.post("/api/risk-assets/risks/$id/archive") {
            header("Authorization", "Bearer ${bearer("consultant", tenant)}")
            header("X-Alinha-Tenant", tenant)
            contentType = MediaType.APPLICATION_JSON
            content = """{"version":0,"reason":"Já não existe este risco."}"""
        }.andExpect { status { isOk() } }
    }

    private fun List<AssistantFact>.value(label: String) = single { it.label == label }.value

    private fun List<AssistantFact>?.text() = orEmpty().joinToString("\n") { "${it.label}: ${it.value}" }

    @Test
    fun `the core accepts the five tools and offers each only with its permission`() {
        val registry = AssistantToolRegistry(tools)
        fun offered(vararg granted: String) = registry.offered(caller(tenantA, *granted)).map { it.spec.name }

        assertThat(offered(*ALL)).containsExactly("get_asset", "list_assets", "list_critical_services", "list_integration_suggestions", "list_risks")
        assertThat(offered("asset:read")).containsExactly("get_asset", "list_assets", "list_integration_suggestions")
        assertThat(offered("critical-service:read")).containsExactly("list_critical_services")
        assertThat(offered("risk:read")).containsExactly("list_risks")
        assertThat(offered()).isEmpty()
    }

    @Test
    fun `a tool called without its permission returns nothing`() {
        val asset = mvc.createAsset(bearer("responsible", tenantA))
        mvc.createService(bearer("responsible", tenantA))
        registerRisk(tenantA, "Ransomware cifra o servidor")

        assertThat(call("list_assets", granted = arrayOf("risk:read"))).isNull()
        assertThat(call("get_asset", mapOf("assetId" to asset), granted = arrayOf("risk:read"))).isNull()
        assertThat(call("list_critical_services", granted = arrayOf("asset:read"))).isNull()
        assertThat(call("list_risks", granted = arrayOf("asset:read"))).isNull()
    }

    @Test
    fun `list_assets gives each asset's id, type, criticality and number of services`() {
        val token = bearer("responsible", tenantA)
        val service = mvc.createService(token)
        val asset = mvc.createAsset(token, name = "Servidor ERP", serviceIds = listOf(service))

        assertThat(call("list_assets")).containsExactly(
            AssistantFact("Ativos encontrados", "1"),
            AssistantFact("Servidor ERP", "id: $asset; tipo: servidor; criticidade: alta; serviços críticos: 1"),
        )
    }

    @Test
    fun `list_assets gives a vendor's next review date`() {
        val token = bearer("responsible", tenantA)
        val vendor = mvc.createAsset(token, name = "Fornecedor de TI", type = "vendor", nextReviewOn = "2027-03-01")

        assertThat(call("list_assets")!!.value("Fornecedor de TI")).isEqualTo(
            "id: $vendor; tipo: fornecedor; criticidade: alta; serviços críticos: 0; próxima revisão: 2027-03-01",
        )
    }

    @Test
    fun `list_assets filters by criticality and type and keeps to the limit`() {
        val token = bearer("responsible", tenantA)
        mvc.createAsset(token, name = "A servidor", type = "server", criticality = "high")
        mvc.createAsset(token, name = "B portátil", type = "equipment", criticality = "low")
        mvc.createAsset(token, name = "C portátil", type = "equipment", criticality = "high")

        fun names(args: Map<String, Any?>) = call("list_assets", args)!!.drop(1).map { it.label }

        assertThat(names(mapOf("criticality" to "high"))).containsExactly("A servidor", "C portátil")
        assertThat(names(mapOf("type" to "equipment"))).containsExactly("B portátil", "C portátil")
        assertThat(names(mapOf("type" to "equipment", "criticality" to "low"))).containsExactly("B portátil")
        assertThat(names(mapOf("limit" to 2))).containsExactly("A servidor", "B portátil")
        // The total says there is more than what is listed.
        assertThat(call("list_assets", mapOf("limit" to 2))!!.value("Ativos encontrados")).isEqualTo("3")
        assertThat(call("list_assets", mapOf("type" to "database"))).isNull()
    }

    @Test
    fun `lists give at most twenty items`() {
        val token = bearer("responsible", tenantA)
        repeat(22) { mvc.createAsset(token, name = "Ativo $it") }
        repeat(22) { mvc.createService(token, name = "Serviço $it") }
        repeat(22) { registerRisk(tenantA, "Ameaça número $it") }

        for (name in listOf("list_assets", "list_critical_services", "list_risks")) {
            val facts = call(name)!!
            assertThat(facts.first().value).isEqualTo("22")
            assertThat(facts.drop(1)).hasSize(ASSISTANT_TOOL_MAX_ITEMS)
            assertThat(call(name, mapOf("limit" to 1))!!.drop(1)).hasSize(1)
        }
    }

    @Test
    fun `get_asset adds the description and the names of the linked services`() {
        val token = bearer("responsible", tenantA)
        val billing = mvc.createService(token, name = "Faturação")
        val shipping = mvc.createService(token, name = "Expedição")
        val asset = mvc.createAsset(token, serviceIds = listOf(billing, shipping), description = "x".repeat(400))

        val facts = call("get_asset", mapOf("assetId" to asset))!!

        assertThat(facts.value("Servidor ERP"))
            .isEqualTo("id: $asset; tipo: servidor; criticidade: alta; serviços críticos: 2")
        assertThat(facts.value("Descrição")).isEqualTo("x".repeat(300))
        assertThat(facts.value("Serviços críticos que suporta")).isEqualTo("Expedição, Faturação")
        // Without the permission to read services, their names are not told.
        assertThat(call("get_asset", mapOf("assetId" to asset), granted = arrayOf("asset:read"))!!.map { it.label })
            .doesNotContain("Serviços críticos que suporta")
    }

    @Test
    fun `get_asset tells the highest risk level only when the caller may see the register`() {
        val asset = mvc.createAsset(bearer("responsible", tenantA))
        val label = "Nível de risco mais alto"
        fun level(vararg granted: String) =
            call("get_asset", mapOf("assetId" to asset), granted = granted)!!.singleOrNull { it.label == label }?.value

        assertThat(level("asset:read", "risk:read")).isEqualTo("sem riscos registados")

        registerRisk(tenantA, "Perda do servidor", 1, 1, assetId = asset)
        registerRisk(tenantA, "Falha de energia", 2, 2, assetId = asset)
        archiveRisk(tenantA, registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3, assetId = asset))

        assertThat(level("asset:read", "risk:read")).isEqualTo("médio")
        assertThat(level("asset:read")).isNull()

        roadmap.unvalidate(tenantA)
        try {
            assertThat(level("asset:read", "risk:read")).isNull()
            assertThat(level("asset:read", "risk:read", "risk:read-draft")).isEqualTo("médio")
        } finally {
            roadmap.validate(tenantA)
        }
    }

    @Test
    fun `get_asset gives nothing for a malformed or unknown id`() {
        mvc.createAsset(bearer("responsible", tenantA))

        assertThat(call("get_asset", mapOf("assetId" to "servidor"))).isNull()
        assertThat(call("get_asset", mapOf("assetId" to UUID.randomUUID().toString()))).isNull()
        assertThat(call("get_asset")).isNull()
    }

    @Test
    fun `an asset can be named instead of its id, when only one has that name`() {
        val asset = mvc.createAsset(bearer("responsible", tenantA))
        registerRisk(tenantA, "Falha de energia", 2, 2, assetId = asset)

        assertThat(call("get_asset", mapOf("assetId" to "servidor erp"))!!.value("Servidor ERP")).startsWith("id: $asset")
        assertThat(call("list_risks", mapOf("assetId" to "Servidor ERP"), granted = arrayOf("risk:read"))).isNotNull()

        mvc.createAsset(bearer("responsible", tenantA))
        assertThat(call("get_asset", mapOf("assetId" to "Servidor ERP"))).isNull()
    }

    @Test
    fun `list_critical_services filters by criticality`() {
        val token = bearer("responsible", tenantA)
        mvc.createService(token, name = "Faturação", criticality = "high")
        mvc.createService(token, name = "Arquivo", criticality = "low")

        val listed = call("list_critical_services")!!
        assertThat(listed.map { it.label to it.value.replace(Regex("id: [0-9a-f-]{36}; "), "") }).containsExactly(
            "Serviços críticos encontrados" to "2",
            "Arquivo" to "criticidade: baixa",
            "Faturação" to "criticidade: alta",
        )
        assertThat(listed.drop(1).map { it.value }).allSatisfy { assertThat(it).matches("id: [0-9a-f-]{36}; criticidade: .*") }
        assertThat(call("list_critical_services", mapOf("criticality" to "high"))!!.drop(1).map { it.label })
            .containsExactly("Faturação")
        assertThat(call("list_critical_services", mapOf("criticality" to "medium"))).isNull()
    }

    @Test
    fun `list_risks gives level, treatment and state, highest first, without archived risks`() {
        registerRisk(tenantA, "Perda do portátil", 1, 1, "transfer")
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3)
        archiveRisk(tenantA, registerRisk(tenantA, "Risco antigo", 3, 3))

        val facts = call("list_risks")!!.map { it.copy(value = it.value.replace(Regex("^id: [0-9a-f-]{36}; versão: \\d+; "), "")) }
        assertThat(facts).containsExactly(
            AssistantFact("Riscos encontrados", "2"),
            AssistantFact("Ransomware cifra o servidor", "nível: alto; tratamento: sem tratamento definido; estado: aberto"),
            AssistantFact("Perda do portátil", "nível: baixo; tratamento: transferir; estado: em tratamento"),
        )
    }

    @Test
    fun `list_risks adds the person's own exposure estimate when the risk has one`() {
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3, exposure = 1_000 to 25_000)
        registerRisk(tenantA, "Perda do portátil", 1, 1)

        val facts = call("list_risks")!!.drop(1)

        // The JDK's group separator is a no-break space; compare with plain spaces.
        assertThat(facts.first { it.label.startsWith("Ransomware") }.value.replace(Regex("[\u00a0\u202f]"), " "))
            .endsWith("; exposição estimada pela empresa: entre 1 000 € e 25 000 €")
        assertThat(facts.first { it.label.startsWith("Perda") }.value).doesNotContain("exposição")
    }

    @Test
    fun `list_risks filters by level, treatment and asset`() {
        val asset = mvc.createAsset(bearer("responsible", tenantA))
        registerRisk(tenantA, "Perda do portátil", 1, 1, "transfer")
        registerRisk(tenantA, "Ransomware cifra o servidor", 3, 3, assetId = asset)

        fun names(args: Map<String, Any?>) = call("list_risks", args)?.drop(1)?.map { it.label }

        assertThat(names(mapOf("level" to "high"))).containsExactly("Ransomware cifra o servidor")
        assertThat(names(mapOf("treatment" to "transfer"))).containsExactly("Perda do portátil")
        assertThat(names(mapOf("assetId" to asset))).containsExactly("Ransomware cifra o servidor")
        assertThat(names(mapOf("assetId" to asset, "level" to "low"))).isNull()
        // A filter that cannot be applied is never dropped: that would answer another question.
        assertThat(names(mapOf("assetId" to "servidor"))).isNull()
    }

    @Test
    fun `list_risks only says the register is not released before the roadmap is validated`() {
        val asset = mvc.createAsset(bearer("responsible", tenantA))
        registerRisk(tenantA, "Ransomware cifra o servidor", assetId = asset)

        roadmap.unvalidate(tenantA)
        try {
            assertThat(call("list_risks")).containsExactly(UNRELEASED_REGISTER)
            assertThat(call("list_risks", mapOf("assetId" to asset))).containsExactly(UNRELEASED_REGISTER)
            assertThat(call("list_risks", granted = arrayOf("risk:read", "risk:read-draft")).text())
                .contains("Ransomware")
        } finally {
            roadmap.validate(tenantA)
        }
    }

    @Test
    fun `another organization's ids and data give nothing`() {
        val assetOfB = mvc.createAsset(bearer("responsible", tenantB), name = "Servidor de B")
        mvc.createService(bearer("responsible", tenantB), name = "Serviço de B")
        registerRisk(tenantB, "Ransomware em B", assetId = assetOfB)

        assertThat(call("get_asset", mapOf("assetId" to assetOfB))).isNull()
        assertThat(call("list_risks", mapOf("assetId" to assetOfB))).isNull()
        assertThat(call("list_assets")).isNull()
        assertThat(call("list_critical_services")).isNull()
        assertThat(call("list_risks")).isNull()
    }

    @Test
    fun `a caller of another organization than the session's gets nothing`() {
        val asset = mvc.createAsset(bearer("responsible", tenantA))
        mvc.createService(bearer("responsible", tenantA))
        registerRisk(tenantA, "Ransomware cifra o servidor")

        for (tool in tools) {
            val result = asTenant(tenantA) { tool.call(caller(tenantB, *ALL), mapOf("assetId" to asset)) }
            assertThat(result).describedAs(tool.spec.name).isNull()
        }
    }

    @Test
    fun `no tool tells who owns an asset or a service`() {
        val token = bearer("responsible", tenantA)
        val service = mvc.createService(token)
        val asset = mvc.createAsset(token, serviceIds = listOf(service))
        registerRisk(tenantA, "Ransomware cifra o servidor", assetId = asset)

        val output = listOf("list_assets", "list_critical_services", "list_risks")
            .flatMap { call(it)!! }
            .plus(call("get_asset", mapOf("assetId" to asset))!!)

        // The helpers register "Rui" as the asset's owner and "Ana Costa" as the service's.
        assertThat(output.text()).doesNotContain("Rui").doesNotContain("Ana Costa")
    }
}
