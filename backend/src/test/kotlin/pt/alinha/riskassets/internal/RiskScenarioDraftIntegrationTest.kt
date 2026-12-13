package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.post
import pt.alinha.core.aigateway.AiServiceUnavailableException
import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.pluginapi.OrganizationSizeBand
import java.util.UUID

private const val RISKS = "/api/risk-assets/risks"

/** The AI proposal of a scenario for a risk: ephemeral, from the risk's own data, tenant-bound, audited by provenance only. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskScenarioDraftIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var gateway: FakeAiGateway
    @Autowired private lateinit var profiles: FakeProfileDescriber

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
        gateway.requests.clear()
        gateway.failure = null
    }

    private fun consultant(tenant: UUID = this.tenant) = "Bearer ${bearer("consultant", tenant)}"

    private fun register(assetId: String? = null, tenant: UUID = this.tenant): String {
        val response = mvc.post(RISKS) {
            header("Authorization", consultant(tenant))
            header("X-Alinha-Tenant", tenant)
            contentType = MediaType.APPLICATION_JSON
            content = """
                {"assetId": ${assetId?.let { "\"$it\"" }}, "threat": "Ransomware cifra o servidor de ficheiros",
                 "vulnerability": "Cópias no mesmo servidor", "description": "Contacto ana@exemplo.pt",
                 "likelihood": 3, "impact": 3, "treatment": null}
            """.trimIndent()
        }.andExpect { status { isCreated() } }.andReturn().response.contentAsString
        return JsonPath.read(response, "$.id")
    }

    private fun draft(id: String, auth: String = consultant(), tenant: UUID = this.tenant): ResultActionsDsl =
        mvc.post("$RISKS/$id/scenario-draft") {
            header("Authorization", auth)
            header("X-Alinha-Tenant", tenant)
        }

    private fun auditCount(action: String) = jdbc.queryForObject(
        "select count(*) from audit.audit_event where tenant_id = ? and action = ?", Int::class.java, tenant, action,
    )

    @Test
    fun `the draft is the proposal, labelled as AI, with its provenance and what it was made from`() {
        val id = register()

        draft(id).andExpect {
            status { isOk() }
            jsonPath("$.scenario") { value(gateway.scenario.scenario) }
            jsonPath("$.impactMinEur") { value(8000) }
            jsonPath("$.impactMaxEur") { value(40000) }
            jsonPath("$.mitigation") { value(gateway.scenario.mitigation) }
            jsonPath("$.mitigationCostEur") { value(1800) }
            jsonPath("$.aiGenerated") { value(true) }
            jsonPath("$.requiresHumanReview") { value(true) }
            jsonPath("$.model") { value("fake-model") }
            jsonPath("$.promptVersion") { value("risk-scenario.v1") }
            jsonPath("$.sources.length()") { value(0) }
            jsonPath("$.basedOn[0]") { value("o título, a vulnerabilidade e a descrição do risco") }
        }
    }

    @Test
    fun `the request carries the risk, its asset and the profile, and nothing from the body or the query`() {
        profiles.set(tenant, OrganizationProfileDescription("industria", "automoveis", OrganizationSizeBand.SMALL))
        val assetId = mvc.createAsset(bearer("responsible", tenant), name = "Servidor ERP")
        val id = register(assetId)

        draft(id).andExpect {
            status { isOk() }
            jsonPath("$.basedOn.length()") { value(3) }
        }

        val request = gateway.requests.single()
        assertThat(request.threat).isEqualTo("Ransomware cifra o servidor de ficheiros")
        assertThat(request.assetName).isEqualTo("Servidor ERP")
        assertThat(request.assetType).isEqualTo("server")
        assertThat(request.assetCriticality).isEqualTo("high")
        assertThat(request.likelihood).isEqualTo(3)
        assertThat(request.sector).isEqualTo("industria")
        assertThat(request.sizeClass).isEqualTo("small")
    }

    @Test
    fun `a risk with no asset and an organization with no profile is drafted from the risk alone`() {
        val id = register()

        draft(id).andExpect { status { isOk() }; jsonPath("$.basedOn.length()") { value(1) } }

        val request = gateway.requests.single()
        assertThat(request.assetName).isNull()
        assertThat(request.sector).isNull()
    }

    @Test
    fun `nothing is stored, no risk changes and the audit holds the provenance, never the text`() {
        val id = register()
        val before = jdbc.queryForMap("select version, description, exposure_min_eur from riskassets.risk where id = ?::uuid", id)

        draft(id).andExpect { status { isOk() } }

        assertThat(jdbc.queryForMap("select version, description, exposure_min_eur from riskassets.risk where id = ?::uuid", id))
            .isEqualTo(before)
        assertThat(auditCount("ai.draft.created")).isEqualTo(1)
        val details = jdbc.queryForObject(
            "select details::text from audit.audit_event where tenant_id = ? and action = 'ai.draft.created'", String::class.java, tenant,
        )
        assertThat(details).doesNotContain(gateway.scenario.scenario, gateway.scenario.mitigation)
    }

    @Test
    fun `an unknown risk, another organization's risk or a bad id is not found and the AI is not called`() {
        val foreign = register(tenant = UUID.randomUUID(), assetId = null)

        draft(UUID.randomUUID().toString()).andExpect { status { isNotFound() } }
        draft(foreign).andExpect { status { isNotFound() } }
        draft("não-é-um-id").andExpect { status { isNotFound() } }

        assertThat(gateway.requests).isEmpty()
        assertThat(auditCount("ai.draft.created")).isZero()
    }

    @Test
    fun `only who may edit risks can ask for it`() {
        val id = register()

        draft(id, auth = "Bearer ${bearer("responsible", tenant)}").andExpect { status { isForbidden() } }
        draft(id, auth = "Bearer ${bearer("analyst", tenant)}").andExpect { status { isForbidden() } }
        mvc.post("$RISKS/$id/scenario-draft").andExpect { status { isUnauthorized() } }

        assertThat(gateway.requests).isEmpty()
    }

    @Test
    fun `an AI that is unavailable is a 503 the page can show, and nothing is audited`() {
        val id = register()
        gateway.failure = AiServiceUnavailableException(503, "unreachable")

        draft(id).andExpect {
            status { isServiceUnavailable() }
            jsonPath("$.code") { value("AI_UNAVAILABLE") }
        }

        assertThat(auditCount("ai.draft.created")).isZero()
    }

    @Test
    fun `a request the gateway refuses is also reported as unavailable, not as a server error`() {
        val id = register()
        gateway.failure = IllegalArgumentException("over the limit")

        draft(id).andExpect { status { isServiceUnavailable() } }
    }
}
