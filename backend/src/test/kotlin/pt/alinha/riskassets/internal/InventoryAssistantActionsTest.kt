package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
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
import pt.alinha.core.aigateway.AssistantEntity
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.internal.AssistantActions
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import tools.jackson.databind.json.JsonMapper
import java.util.UUID

/** The edits the assistant may propose (core ADR 0023): the records its tools show, and the cards the core builds. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class InventoryAssistantActionsTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tools: List<AssistantTool>
    @Autowired private lateinit var provider: AssistantActionProvider

    private val tenant = UUID.randomUUID()
    private val responsible = bearer("responsible", tenant)

    private val everything = object : Permissions {
        override fun has(resource: String, action: String) = true
    }

    private fun entities(name: String, args: Map<String, Any?> = emptyMap()): List<AssistantEntity> {
        // The test context binds a mock request to this thread, and runAs refuses to run inside a request.
        RequestContextHolder.resetRequestAttributes()
        val caller = AssistantCaller(TenantId(tenant), everything)
        return tenants.runAs(TenantId(tenant)) { tools.single { it.spec.name == name }.call(caller, args)!!.entities }
    }

    @Test
    fun `the tools name the records they show`() {
        val asset = mvc.createAsset(responsible, "SRV01")
        val service = mvc.createService(responsible, "Faturação")
        val named = AssistantEntity("asset", asset, "SRV01")

        assertThat(entities("list_assets")).containsExactly(named)
        assertThat(entities("get_asset", mapOf("assetId" to asset))).containsExactly(named)
        assertThat(entities("list_critical_services")).containsExactly(AssistantEntity(SERVICE_ENTITY_TYPE, service, "Faturação"))
    }

    @Test
    fun `the core accepts both edits, which change only descriptive attributes with the endpoint's permission`() {
        val specs = AssistantActions(listOf(provider), everything).all().associateBy { it.id }

        val asset = specs.getValue("update-asset")
        assertThat(asset.params.map { it.name }).containsExactly("assetId", "criticality", "type", "description")
        assertThat(asset.permission!!.resource to asset.permission!!.action).isEqualTo("asset" to "edit")
        assertThat(asset.request!!.method).isEqualTo("PATCH")
        val service = specs.getValue("update-service")
        assertThat(service.params.map { it.name }).containsExactly("serviceId", "criticality", "description")
        assertThat(service.permission!!.resource to service.permission!!.action).isEqualTo("critical-service" to "edit")
    }

    @Test
    fun `a proposal about a listed asset becomes a card that names it, and its request changes only that`() {
        val id = mvc.createAsset(responsible, "SRV01", description = "Ficheiros")
        val proposal = mapOf("actionId" to "update-asset", "params" to mapOf("assetId" to "SRV01", "criticality" to "low"))

        val card = AssistantActions(listOf(provider), everything)
            .validate(listOf(proposal), listOf("update-asset"), entities("list_assets")).single()

        assertThat(card.summary).isEqualTo("Alterar o ativo «SRV01».")
        assertThat(card.details.map { it.value }).containsExactly("SRV01", "Baixa")
        val body = mvc.perform(
            request(HttpMethod.PATCH, "/api" + card.request!!.path)
                .header("Authorization", "Bearer $responsible")
                .contentType(MediaType.APPLICATION_JSON)
                .content(JsonMapper.builder().build().writeValueAsString(card.request!!.body)),
        ).andExpect(status().isOk).andReturn().response.contentAsString
        assertThat(JsonPath.read<String>(body, "$.id")).isEqualTo(id)
        assertThat(JsonPath.read<String>(body, "$.criticality")).isEqualTo("low")
        assertThat(JsonPath.read<String>(body, "$.description")).isEqualTo("Ficheiros")
    }
}
