package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.MvcResult
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.access.Permissions
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantEntity
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.ProposedAction
import pt.alinha.core.aigateway.internal.AssistantActions
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import tools.jackson.databind.json.JsonMapper
import java.util.UUID

/** The risk operations and deletions the assistant may propose: the card's request is accepted by the real endpoint. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskChatActionsTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var tenants: TenantContext
    @Autowired private lateinit var tools: List<AssistantTool>
    @Autowired private lateinit var providers: List<AssistantActionProvider>

    private val tenant = UUID.randomUUID()
    private val responsible = bearer("responsible", tenant)
    private val consultant = bearer("consultant", tenant)
    private val everything = object : Permissions {
        override fun has(resource: String, action: String) = true
    }

    private fun register(token: String = consultant, t: UUID = tenant, threat: String = "Ransomware cifra o servidor", assetId: String? = null): String {
        val asset = assetId?.let { ""","assetId":"$it"""" }.orEmpty()
        val body = mvc.perform(
            request(HttpMethod.POST, "/api/risk-assets/risks").header("Authorization", "Bearer $token").header("X-Alinha-Tenant", t)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""{"threat":"$threat","likelihood":2,"impact":3,"treatment":"accept","acceptanceJustification":"O custo é maior"$asset}"""),
        ).andReturn().response.contentAsString
        return JsonPath.read(body, "$.id")
    }

    private fun entities(tool: String, args: Map<String, Any?> = emptyMap(), forTenant: UUID = tenant): List<AssistantEntity> {
        RequestContextHolder.resetRequestAttributes()
        val caller = AssistantCaller(TenantId(forTenant), everything)
        return tenants.runAs(TenantId(forTenant)) { tools.single { it.spec.name == tool }.call(caller, args)?.entities.orEmpty() }
    }

    private fun card(actionId: String, params: Map<String, Any?>, tool: String, args: Map<String, Any?> = emptyMap()): ProposedAction =
        AssistantActions(providers, everything)
            .validate(listOf(mapOf("actionId" to actionId, "params" to params)), listOf(actionId), entities(tool, args)).single()

    private fun confirm(card: ProposedAction, token: String = consultant, forTenant: UUID = tenant): MvcResult {
        val req = card.request!!
        val builder = request(HttpMethod.valueOf(req.method), "/api" + req.path)
            .header("Authorization", "Bearer $token").contentType(MediaType.APPLICATION_JSON)
        if (token.startsWith("consultant")) builder.header("X-Alinha-Tenant", forTenant)
        req.body?.let { builder.content(JsonMapper.builder().build().writeValueAsString(it)) }
        return mvc.perform(builder).andReturn()
    }

    private fun audits(action: String) = jdbc.queryForList(
        "select details::text from audit.audit_event where tenant_id = ? and action = ?", String::class.java, tenant, action,
    )

    @Test
    fun `list_risks names each risk with its id, status and version`() {
        val id = register()

        val named = entities("list_risks").single()

        assertThat(named.type).isEqualTo("risk")
        assertThat(named.id).isEqualTo(id)
        assertThat(named.label).isEqualTo("Ransomware cifra o servidor")
    }

    @Test
    fun `update-risk card changes only the attributes it names, audited, and the endpoint accepts it`() {
        val id = register()
        val card = card("update-risk", mapOf("riskId" to id, "impact" to 2, "plainLanguage" to "Perder os ficheiros"), "list_risks")

        assertThat(card.summary).isEqualTo("Alterar o risco «Ransomware cifra o servidor».")
        val result = confirm(card)

        assertThat(result.response.status).isEqualTo(200)
        val body = result.response.contentAsString
        assertThat(JsonPath.read<Int>(body, "$.impact")).isEqualTo(2)
        assertThat(JsonPath.read<Int>(body, "$.likelihood")).isEqualTo(2)
        assertThat(JsonPath.read<String>(body, "$.threat")).isEqualTo("Ransomware cifra o servidor")
        assertThat(JsonPath.read<String>(body, "$.status")).isEqualTo("accepted")
        assertThat(audits("risk.updated")).hasSize(1)
    }

    @Test
    fun `a client may not confirm a risk change`() {
        val card = card("update-risk", mapOf("riskId" to register(), "impact" to 4), "list_risks")

        assertThat(confirm(card, token = responsible).response.status).isEqualTo(403)
    }

    @Test
    fun `a card is built only from the caller's own records, and another organization's id is not found`() {
        val other = UUID.randomUUID()
        val foreign = register(bearer("consultant", other), other, "Phishing contra a contabilidade")
        val mine = register()
        val proposal = mapOf("actionId" to "update-risk", "params" to mapOf("riskId" to foreign, "impact" to 4))

        val built = AssistantActions(providers, everything).validate(listOf(proposal), listOf("update-risk"), entities("list_risks"))
        assertThat(built).isEmpty()

        // Even a card with a foreign id sent straight to the endpoint finds nothing.
        val forged = card("update-risk", mapOf("riskId" to mine, "impact" to 4), "list_risks")
            .let { it.copy(request = it.request!!.copy(path = "/risk-assets/risks/$foreign")) }
        assertThat(confirm(forged).response.status).isEqualTo(404)
    }

    @Test
    fun `treated, archive and reopen cards work without a version`() {
        val id = register()

        assertThat(confirm(card("mark-risk-treated", mapOf("riskId" to id), "list_risks")).response.status).isEqualTo(200)
        val archive = card("archive-risk", mapOf("riskId" to id, "reason" to "Servidor desativado em novembro"), "list_risks")
        assertThat(archive.summary).contains("pode ser reaberto")
        assertThat(confirm(archive).response.status).isEqualTo(200)
        val reopened = confirm(card("reopen-risk", mapOf("riskId" to id), "list_risks", mapOf("state" to "archived")))
        assertThat(reopened.response.status).isEqualTo(200)
        assertThat(JsonPath.read<String>(reopened.response.contentAsString, "$.status")).isEqualTo("accepted")
        assertThat(audits("risk.status-changed")).hasSize(3)
    }

    @Test
    fun `an archive card with a short reason is refused by the endpoint`() {
        val archive = card("archive-risk", mapOf("riskId" to register(), "reason" to "curto"), "list_risks")

        assertThat(confirm(archive).response.status).isEqualTo(422)
    }

    @Test
    fun `delete-asset card says what happens to the risks and deleting it unlinks them`() {
        val asset = mvc.createAsset(responsible, "SRV01")
        val risk = register(assetId = asset)
        val card = card("delete-asset", mapOf("assetId" to "SRV01"), "list_assets")

        assertThat(card.summary).contains("riscos ligados", "Não é possível desfazer")
        assertThat(card.request!!.method).isEqualTo("DELETE")
        assertThat(confirm(card, token = responsible).response.status).isEqualTo(204)
        val after = mvc.perform(request(HttpMethod.GET, "/api/risk-assets/risks/$risk").header("Authorization", "Bearer $consultant").header("X-Alinha-Tenant", tenant))
            .andReturn().response.contentAsString
        assertThat(JsonPath.read<Any?>(after, "$.assetId")).isNull()
        assertThat(audits("asset.deleted")).hasSize(1)
    }

    @Test
    fun `delete-service card warns and deletes only that service, and needs the delete permission`() {
        val service = mvc.createService(responsible, "Faturação")
        val keep = mvc.createService(responsible, "Folha de salários")
        val card = card("delete-service", mapOf("serviceId" to "Faturação"), "list_critical_services")

        assertThat(card.summary).contains("Não é possível desfazer")
        assertThat(confirm(card, token = bearer("analyst", tenant)).response.status).isEqualTo(403)
        assertThat(confirm(card, token = responsible).response.status).isEqualTo(204)
        assertThat(jdbc.queryForObject("select count(*) from riskassets.critical_service where id = ?::uuid", Int::class.java, service)).isZero()
        assertThat(jdbc.queryForObject("select count(*) from riskassets.critical_service where id = ?::uuid", Int::class.java, keep)).isEqualTo(1)
    }
}
