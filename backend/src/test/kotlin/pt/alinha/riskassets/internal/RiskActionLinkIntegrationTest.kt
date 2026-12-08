package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.HttpMethod
import org.springframework.http.MediaType
import org.springframework.security.authentication.TestingAuthenticationToken
import org.springframework.security.core.context.SecurityContextHolder
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.request
import org.springframework.web.context.request.RequestContextHolder
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import pt.alinha.riskassets.api.RiskAssetsApi
import pt.alinha.riskassets.api.RiskLevel
import java.util.UUID

private const val RISKS = "/api/risk-assets/risks"

/** Linking a risk's mitigation to roadmap actions (risk-assets#6, US36), and the public API the assessment reads. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskActionLinkIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var roadmap: FakeRoadmap
    @Autowired private lateinit var api: RiskAssetsApi
    @Autowired private lateinit var tenants: TenantContext

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
    }

    private fun body(
        treatment: String? = "mitigate",
        actionIds: List<UUID> = emptyList(),
        likelihood: Int = 3,
        impact: Int = 3,
        version: Long? = null,
        threat: String = "Ransomware cifra o servidor",
        assetId: UUID? = null,
    ) = """
        {${version?.let { "\"version\": $it," } ?: ""}
         "threat": "$threat", "likelihood": $likelihood, "impact": $impact,
         "assetId": ${assetId?.let { "\"$it\"" } ?: "null"},
         "treatment": ${treatment?.let { "\"$it\"" } ?: "null"},
         "acceptanceJustification": ${if (treatment == "accept") "\"Custo alto\"" else "null"},
         "actionIds": [${actionIds.joinToString { "\"$it\"" }}]}
    """.trimIndent()

    private fun call(
        method: HttpMethod, path: String, body: String? = null, role: String = "consultant", tenant: UUID = this.tenant,
    ): ResultActionsDsl = mvc.request(method, path) {
        header("Authorization", if (role == "registrant") "Bearer registrant.${UUID.randomUUID()}" else "Bearer $role.${UUID.randomUUID()}.$tenant")
        if (role == "consultant") header("X-Alinha-Tenant", tenant)
        if (body != null) {
            contentType = MediaType.APPLICATION_JSON
            content = body
        }
    }

    private fun register(body: String, tenant: UUID = this.tenant): String = JsonPath.read(
        call(HttpMethod.POST, RISKS, body, tenant = tenant).andExpect { status { isCreated() } }.andReturn().response.contentAsString,
        "$.id",
    )

    private fun auditCount(tenant: UUID = this.tenant) =
        jdbc.queryForObject("select count(*) from audit.audit_event where tenant_id = ?", Long::class.java, tenant)

    private fun auditDetails(action: String): List<String> = jdbc.queryForList(
        "select details::text from audit.audit_event where tenant_id = ? and action = ? order by occurred_at",
        String::class.java, tenant, action,
    ).requireNoNulls()

    private fun links(riskId: String): List<UUID> =
        jdbc.queryForList("select action_id from riskassets.risk_action where risk_id = ?::uuid", UUID::class.java, riskId)
            .requireNoNulls()

    private fun <T> asTenant(tenant: UUID = this.tenant, block: () -> T): T {
        // The test context binds a mock request to this thread, and runAs refuses to run inside a request.
        RequestContextHolder.resetRequestAttributes()
        return tenants.runAs(TenantId(tenant)) { block() }
    }

    @Test
    fun `a mitigated risk is linked to roadmap actions, and the audit holds their ids only`() {
        val mfa = roadmap.add(tenant, "PR.AA-01")
        val backups = roadmap.add(tenant, "PR.DS-11")
        val id = register(body(actionIds = listOf(mfa, backups)))
        call(HttpMethod.GET, "$RISKS/$id", role = "responsible").andExpect {
            status { isOk() }
            jsonPath("$.actionIds.length()") { value(2) }
        }
        assertThat(links(id)).containsExactlyInAnyOrder(mfa, backups)
        assertThat(auditDetails("risk.registered").single()).contains(mfa.toString(), backups.toString())
            .doesNotContain("Ransomware")
    }

    @Test
    fun `changing the links audits what was added and removed`() {
        val mfa = roadmap.add(tenant)
        val backups = roadmap.add(tenant)
        val id = register(body(actionIds = listOf(mfa)))
        call(HttpMethod.PUT, "$RISKS/$id", body(actionIds = listOf(backups), version = 0)).andExpect {
            status { isOk() }
            jsonPath("$.version") { value(1) }
        }
        assertThat(links(id)).containsExactly(backups)
        val details = auditDetails("risk.updated").single()
        assertThat(details).contains("\"actions\"", "actionsAdded", backups.toString(), "actionsRemoved", mfa.toString())
            .doesNotContain("Ransomware")
    }

    @Test
    fun `mitigating needs an action, and only a mitigated risk links any`() {
        call(HttpMethod.POST, RISKS, body(actionIds = emptyList())).andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.errors[0].field") { value("actionIds") }
        }
        call(HttpMethod.POST, RISKS, body(treatment = "accept", actionIds = listOf(roadmap.add(tenant)))).andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.errors[0].field") { value("actionIds") }
        }
        assertThat(auditCount()).isZero()
    }

    @Test
    fun `an action of another organization is refused, and nothing is written or audited`() {
        val other = UUID.randomUUID()
        val theirs = roadmap.add(other)
        call(HttpMethod.POST, RISKS, body(actionIds = listOf(theirs))).andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.errors[0].field") { value("actionIds") }
        }
        val id = register(body(actionIds = listOf(roadmap.add(tenant))))
        val before = auditCount()
        call(HttpMethod.PUT, "$RISKS/$id", body(actionIds = listOf(theirs), version = 0)).andExpect {
            status { isUnprocessableContent() }
        }
        assertThat(links(id)).doesNotContain(theirs)
        assertThat(auditCount()).isEqualTo(before)
        assertThat(jdbc.queryForObject("select count(*) from riskassets.risk where tenant_id = ?", Long::class.java, tenant))
            .isEqualTo(1)
    }

    @Test
    fun `another organization's risk is not found, and its links do not change`() {
        val other = UUID.randomUUID()
        val id = register(body(actionIds = listOf(roadmap.add(other))), tenant = other)
        val before = auditCount(other)
        call(HttpMethod.PUT, "$RISKS/$id", body(actionIds = listOf(roadmap.add(tenant)), version = 0)).andExpect {
            status { isNotFound() }
        }
        assertThat(links(id)).hasSize(1)
        assertThat(auditCount(other)).isEqualTo(before)
        assertThat(auditCount()).isZero()
    }

    @Test
    fun `an action of an older roadmap stays linked when the risk is saved again`() {
        val old = roadmap.add(tenant)
        val id = register(body(actionIds = listOf(old)))
        roadmap.reset(tenant) // a new assessment planned a new roadmap
        call(HttpMethod.PUT, "$RISKS/$id", body(actionIds = listOf(old), threat = "Ransomware cifra tudo", version = 0))
            .andExpect { status { isOk() } }
        assertThat(links(id)).containsExactly(old)
    }

    @Test
    fun `changing the treatment away from mitigate removes the links`() {
        val id = register(body(actionIds = listOf(roadmap.add(tenant))))
        call(HttpMethod.PUT, "$RISKS/$id", body(treatment = "accept", version = 0)).andExpect { status { isOk() } }
        assertThat(links(id)).isEmpty()
    }

    @ParameterizedTest(name = "{0} {1} -> {2}")
    @CsvSource(
        "consultant,POST,201", "consultant,PUT,200",
        "responsible,POST,403", "responsible,PUT,403",
        "analyst,POST,403", "analyst,PUT,403",
        "registrant,POST,403", "registrant,PUT,403",
    )
    fun `only a consultant links actions`(role: String, method: String, expected: Int) {
        val action = roadmap.add(tenant)
        val id = register(body(actionIds = listOf(action)))
        val other = roadmap.add(tenant)
        val before = auditCount()
        val result = if (method == "POST") {
            call(HttpMethod.POST, RISKS, body(actionIds = listOf(other)), role)
        } else {
            call(HttpMethod.PUT, "$RISKS/$id", body(actionIds = listOf(other), version = 0), role)
        }
        result.andExpect { status { isEqualTo(expected) } }
        if (expected == 403) {
            assertThat(auditCount()).isEqualTo(before)
            assertThat(links(id)).containsExactly(action)
        }
    }

    @Test
    fun `the public API gives the levels of the current organization only`() {
        val asset = UUID.fromString(mvc.createAsset(bearer("responsible", tenant)))
        val mfa = roadmap.add(tenant, "PR.AA-01")
        val high = register(body(actionIds = listOf(mfa), likelihood = 3, impact = 3, assetId = asset))
        val low = register(body(actionIds = listOf(mfa), likelihood = 1, impact = 1, threat = "Falha de energia"))
        register(body(treatment = null, likelihood = 1, impact = 2, assetId = asset, threat = "Disco cheio"))
        // Another organization, with its own high risk on the same control.
        val other = UUID.randomUUID()
        register(body(actionIds = listOf(roadmap.add(other, "PR.DS-11")), likelihood = 3, impact = 3), tenant = other)

        val byAction = asTenant { api.risksByAction() }
        assertThat(byAction.keys).containsExactly(mfa)
        assertThat(byAction.getValue(mfa).map { it.riskId.toString() }).containsExactly(high, low)
        assertThat(byAction.getValue(mfa).map { it.level }).containsExactly(RiskLevel.HIGH, RiskLevel.LOW)
        assertThat(asTenant { api.levelsByControl() }).isEqualTo(mapOf("PR.AA-01" to RiskLevel.HIGH))
        assertThat(asTenant { api.levelsByAsset() }).isEqualTo(mapOf(asset to RiskLevel.HIGH))
        assertThat(asTenant(other) { api.levelsByControl() }).isEqualTo(mapOf("PR.DS-11" to RiskLevel.HIGH))
    }

    @Test
    fun `an archived risk no longer counts in the public API`() {
        val asset = UUID.fromString(mvc.createAsset(bearer("responsible", tenant)))
        val mfa = roadmap.add(tenant, "PR.AA-01")
        val high = register(body(actionIds = listOf(mfa), likelihood = 3, impact = 3, assetId = asset))
        register(body(treatment = null, likelihood = 1, impact = 2, assetId = asset, threat = "Disco cheio"))

        val version: Int = JsonPath.read(
            call(HttpMethod.GET, "$RISKS/$high").andReturn().response.contentAsString, "$.version",
        )
        call(HttpMethod.POST, "$RISKS/$high/archive", """{"version": $version, "reason": "Servidor desativado em novembro"}""")
            .andExpect { status { isOk() } }

        assertThat(asTenant { api.risksByAction() }).isEmpty()
        assertThat(asTenant { api.levelsByControl() }).isEmpty()
        assertThat(asTenant { api.levelsByAsset() }).isEqualTo(mapOf(asset to RiskLevel.LOW))
    }

    @Test
    fun `before validation the public API shows no level to anyone but the consultant, asset pages included`() {
        val asset = UUID.fromString(mvc.createAsset(bearer("responsible", tenant)))
        val mfa = roadmap.add(tenant, "PR.AA-01")
        register(body(actionIds = listOf(mfa), assetId = asset))
        roadmap.unvalidate(tenant)

        // A Designated Officer's request, or server code with no user: nothing leaks before validation (alinha#240).
        listOf("responsible", null).forEach { role ->
            asRole(role) {
                assertThat(asTenant { api.levelsByAsset() }).isEmpty()
                assertThat(asTenant { api.levelsByControl() }).isEmpty()
                assertThat(asTenant { api.risksByAction() }).isEmpty()
            }
        }
        // The consultant drafting the roadmap ranks it with the draft register.
        asRole("consultant") {
            assertThat(asTenant { api.levelsByAsset() }).isEqualTo(mapOf(asset to RiskLevel.HIGH))
            assertThat(asTenant { api.risksByAction() }.keys).containsExactly(mfa)
        }

        roadmap.validate(tenant)

        asRole("responsible") {
            assertThat(asTenant { api.levelsByAsset() }).isEqualTo(mapOf(asset to RiskLevel.HIGH))
            assertThat(asTenant { api.levelsByControl() }).isEqualTo(mapOf("PR.AA-01" to RiskLevel.HIGH))
        }
    }

    /** Runs [block] as a user with [role] (no user when null), as the core's permission check reads it. */
    private fun asRole(role: String?, block: () -> Unit) {
        val auth = role?.let { TestingAuthenticationToken("user", "", "ROLE_$it") }
        SecurityContextHolder.getContext().authentication = auth
        try {
            block()
        } finally {
            SecurityContextHolder.clearContext()
        }
    }

    @Test
    fun `removing the link takes the risk off the action`() {
        val mfa = roadmap.add(tenant)
        val backups = roadmap.add(tenant)
        val id = register(body(actionIds = listOf(mfa)))
        call(HttpMethod.PUT, "$RISKS/$id", body(actionIds = listOf(backups), version = 0)).andExpect { status { isOk() } }
        assertThat(asTenant { api.risksByAction() }.keys).containsExactly(backups)
    }
}
