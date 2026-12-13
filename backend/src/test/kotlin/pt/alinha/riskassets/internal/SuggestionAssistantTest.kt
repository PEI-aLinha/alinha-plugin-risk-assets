package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request
import org.springframework.test.web.servlet.result.MockMvcResultMatchers.status
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.internal.AssistantActions
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.pluginapi.OrganizationSizeBand
import pt.alinha.pluginapi.TenantId
import pt.alinha.riskassets.internal.domain.SourceFacts
import tools.jackson.databind.json.JsonMapper
import java.util.UUID

private const val SUGGESTIONS = "/api/risk-assets/suggestions"
private val ASSET_ONLY = arrayOf("asset:read")
private val WITH_RISKS = arrayOf("asset:read", "risk:read-draft")

/** The assistant lists the integrations' proposals and proposes accepting or dismissing them (alinha#17, ADR 0023). */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class SuggestionAssistantTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var service: SuggestionService
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tools: List<AssistantTool>
    @Autowired private lateinit var providers: List<AssistantActionProvider>

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
    }

    private val everything = object : Permissions {
        override fun has(resource: String, action: String) = true
    }

    private fun failedRepo() = SourceFacts(
        "code-repository", UUID.randomUUID(), "acme/web", false, "required_reviews", true,
        "Os pedidos podem ser aceites sem aprovação.", "Uma segunda pessoa apanha erros.",
    )

    /** On its own thread, like an event listener: MockMvc leaves the request bound to the test thread. */
    private fun propose(facts: SourceFacts, forTenant: UUID = tenant) =
        java.util.concurrent.Executors.newSingleThreadExecutor().let { pool ->
            try {
                pool.submit<Int> { tenants.runAs(TenantId(forTenant)) { service.propose(facts) } }.get()
            } finally {
                pool.shutdown()
            }
        }

    private fun proposeFromProfile(profile: OrganizationProfileDescription) =
        java.util.concurrent.Executors.newSingleThreadExecutor().let { pool ->
            try {
                pool.submit<Int> { tenants.runAs(TenantId(tenant)) { service.proposeFromProfile(profile) } }.get()
            } finally {
                pool.shutdown()
            }
        }

    private fun list(forTenant: UUID = tenant, granted: Array<out String> = WITH_RISKS, args: Map<String, Any?> = emptyMap()): AssistantToolResult? {
        RequestContextHolder.resetRequestAttributes()
        val caller = AssistantCaller(TenantId(forTenant), object : Permissions {
            override fun has(resource: String, action: String) = "$resource:$action" in granted
        })
        return tenants.runAs(TenantId(forTenant)) { tools.single { it.spec.name == "list_integration_suggestions" }.call(caller, args) }
    }

    private fun consultant() = "Bearer ${bearer("consultant", tenant)}"
    private fun responsible() = "Bearer ${bearer("responsible", tenant)}"

    private fun cardFor(actionId: String, id: String, permissions: Permissions = everything) =
        AssistantActions(providers, permissions).validate(
            listOf(mapOf("actionId" to actionId, "params" to mapOf("suggestionId" to id))),
            listOf(actionId), list()!!.entities,
        ).single()

    private fun confirm(card: pt.alinha.core.aigateway.ProposedAction, auth: String) =
        mvc.perform(
            request(HttpMethod.POST, "/api" + card.request!!.path)
                .header("Authorization", auth).header("X-Alinha-Tenant", tenant)
                .contentType(MediaType.APPLICATION_JSON)
                .content(JsonMapper.builder().build().writeValueAsString(card.request!!.body ?: emptyMap<String, Any>())),
        )

    @Test
    fun `the tool lists the pending proposals with ids, the proposed level and the reason`() {
        propose(failedRepo())

        val result = list()!!

        assertThat(result.facts.first().value).isEqualTo("2")
        assertThat(result.entities.map { it.type }).containsExactly(ASSET_SUGGESTION_ENTITY_TYPE, RISK_SUGGESTION_ENTITY_TYPE)
        val asset = result.facts.single { it.label == "Repositório acme/web" }
        assertThat(asset.value).isEqualTo("id: ${result.entities[0].id}; tipo: ativo; origem: repositório de código")
        val risk = result.facts.single { it.label.endsWith("sem aprovação.") }.value
        assertThat(risk).contains("id: ${result.entities[1].id}", "tipo: risco", "nível proposto: alto (probabilidade 3, impacto 3)")
            .contains("motivo: Uma segunda pessoa apanha erros.", "aceitar primeiro o ativo ${result.entities[0].id}")
    }

    @Test
    fun `a proposal from the profile is listed with the profile as its origin`() {
        proposeFromProfile(OrganizationProfileDescription("outro", null, OrganizationSizeBand.SMALL))

        val result = list()!!

        val asset = result.facts.single { it.label == "Cópias de segurança" }
        assertThat(asset.value).isEqualTo("id: ${result.entities.first { it.label == "Cópias de segurança" }.id}; tipo: ativo; origem: perfil da organização")
        val risk = result.facts.single { it.label == "Cópias de segurança: risco habitual" }.value
        assertThat(risk).contains("origem: perfil da organização", "nível proposto: alto (probabilidade 2, impacto 3)")
    }

    @Test
    fun `without risk-read-draft the risk proposals are left out, and without asset-read nothing is told`() {
        propose(failedRepo())

        assertThat(list(granted = ASSET_ONLY)!!.entities.map { it.type }).containsExactly(ASSET_SUGGESTION_ENTITY_TYPE)
        assertThat(list(granted = arrayOf("risk:read-draft"))).isNull()
    }

    @Test
    fun `another organization sees nothing, and a decided proposal is no longer listed`() {
        propose(failedRepo())
        assertThat(list(forTenant = UUID.randomUUID())).isNull()

        val risk = list()!!.entities.single { it.type == RISK_SUGGESTION_ENTITY_TYPE }.id
        confirm(cardFor("dismiss-risk-suggestion", risk), consultant()).andExpect(status().isOk)

        assertThat(list()!!.entities.map { it.type }).containsExactly(ASSET_SUGGESTION_ENTITY_TYPE)
        assertThat(list(args = mapOf("kind" to "risk"))).isNull()
    }

    @Test
    fun `the four actions use the suggestions' own endpoints and permissions`() {
        val specs = AssistantActions(providers, everything).all().associateBy { it.id }

        fun check(id: String, path: String, resource: String, action: String, entity: String) {
            val spec = specs.getValue(id)
            assertThat(spec.request!!.method to spec.request!!.path).isEqualTo("POST" to "/risk-assets/suggestions/$path")
            assertThat(spec.permission!!.resource to spec.permission!!.action).isEqualTo(resource to action)
            assertThat(spec.params.single().entity).isEqualTo(entity)
        }
        check("accept-asset-suggestion", "assets/{suggestionId}/accept", "asset", "create", "asset_suggestion")
        check("dismiss-asset-suggestion", "assets/{suggestionId}/dismiss", "asset", "create", "asset_suggestion")
        check("accept-risk-suggestion", "risks/{suggestionId}/accept", "risk", "edit", "risk_suggestion")
        check("dismiss-risk-suggestion", "risks/{suggestionId}/dismiss", "risk", "edit", "risk_suggestion")
    }

    @Test
    fun `confirming the cards accepts the asset and then the risk, with the proposal's own level`() {
        propose(failedRepo())
        val entities = list()!!.entities
        val assetCard = cardFor("accept-asset-suggestion", entities[0].id)
        val riskCard = cardFor("accept-risk-suggestion", entities[1].id)

        assertThat(assetCard.summary).isEqualTo("Aceitar a sugestão do ativo «Repositório acme/web».")
        confirm(riskCard, consultant()).andExpect(status().isUnprocessableContent)
        confirm(assetCard, responsible()).andExpect(status().isOk)
        val body = confirm(riskCard, consultant()).andExpect(status().isOk).andReturn().response.contentAsString

        assertThat(JsonPath.read<String>(body, "$.status")).isEqualTo("accepted")
        assertThat(list()).isNull()
    }

    @Test
    fun `a client may not confirm a risk card, and the model cannot name a proposal the tool did not show`() {
        propose(failedRepo())
        val risk = list()!!.entities[1].id

        confirm(cardFor("accept-risk-suggestion", risk), responsible()).andExpect(status().isForbidden)
        val unknown = AssistantActions(providers, everything).validate(
            listOf(mapOf("actionId" to "accept-risk-suggestion", "params" to mapOf("suggestionId" to UUID.randomUUID().toString()))),
            listOf("accept-risk-suggestion"), list()!!.entities,
        )
        assertThat(unknown).isEmpty()
    }
}
