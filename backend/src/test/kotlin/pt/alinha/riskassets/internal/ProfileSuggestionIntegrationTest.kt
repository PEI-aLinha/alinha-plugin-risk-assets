package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.context.ApplicationEventPublisher
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import pt.alinha.organization.events.OrganizationRegistered
import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.pluginapi.OrganizationSizeBand
import pt.alinha.pluginapi.TenantId
import java.util.UUID
import java.util.concurrent.Executors

private const val SUGGESTIONS = "/api/risk-assets/suggestions"

/** Assets and risks proposed from the organization's profile when it registers: proposals only (AI drafts, humans decide). */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class ProfileSuggestionIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var events: ApplicationEventPublisher
    @Autowired private lateinit var profiles: FakeProfileDescriber

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
    }

    private fun industry() = OrganizationProfileDescription("industria", "automoveis", OrganizationSizeBand.MEDIUM)

    /** On its own thread, like the registration's listener: MockMvc leaves the request bound to the test thread. */
    private fun register(forTenant: UUID = tenant) {
        val pool = Executors.newSingleThreadExecutor()
        try {
            pool.submit {
                events.publishEvent(OrganizationRegistered(TenantId(forTenant), UUID.randomUUID(), UUID.randomUUID()))
            }.get()
        } finally {
            pool.shutdown()
        }
    }

    private fun consultant() = "Bearer ${bearer("consultant", tenant)}"
    private fun responsible() = "Bearer ${bearer("responsible", tenant)}"

    private fun list(auth: String): List<Map<String, Any?>> = JsonPath.read(
        mvc.get(SUGGESTIONS) { header("Authorization", auth); if ("consultant" in auth) header("X-Alinha-Tenant", tenant) }
            .andExpect { status { isOk() } }.andReturn().response.contentAsString,
        "$",
    )

    private fun count(table: String) =
        jdbc.queryForObject("select count(*) from riskassets.$table where tenant_id = ?", Int::class.java, tenant)

    private fun decide(kind: String, id: Any?, verb: String, auth: String) =
        mvc.post("$SUGGESTIONS/${kind}s/$id/$verb") { header("Authorization", auth); header("X-Alinha-Tenant", tenant) }

    @Test
    fun `registering proposes generic assets and risks from the profile without creating any`() {
        profiles.set(tenant, industry())

        register()

        assertThat(count("asset")).isZero()
        assertThat(count("risk")).isZero()
        val items = list(consultant())
        assertThat(items.map { it["title"] }).contains("Sistemas de produção e automação (OT)", "Sistema de gestão (ERP) e faturação")
        assertThat(items.map { it["kind"] }).contains("asset", "risk")
        items.forEach {
            val source = it["source"] as Map<*, *>
            assertThat(source["provider"]).isEqualTo("organization")
            assertThat(source["evidenceId"]).isNull()
        }
        assertThat(jdbc.queryForObject("select count(*) from audit.audit_event where tenant_id = ? and action = 'suggestion.proposed'", Int::class.java, tenant))
            .isEqualTo(items.size)
    }

    @Test
    fun `the client sees the asset proposals but not the risk proposals`() {
        profiles.set(tenant, industry())
        register()

        assertThat(list(responsible()).map { it["kind"] }.toSet()).containsExactly("asset")
    }

    @Test
    fun `registering again proposes nothing new, even after a dismissal`() {
        profiles.set(tenant, industry())
        register()
        val before = list(consultant())
        val risk = before.first { it["kind"] == "risk" }["id"]
        decide("risk", risk, "dismiss", consultant()).andExpect { status { isOk() } }

        register()

        assertThat(list(consultant())).hasSize(before.size - 1)
    }

    @Test
    fun `a profile suggestion is accepted like an integration one, the risk only after its asset`() {
        profiles.set(tenant, industry())
        register()
        val items = list(consultant())
        val asset = items.single { it["title"] == "Sistema de gestão (ERP) e faturação" }["id"]
        val risk = items.single { it["kind"] == "risk" && it["assetSuggestionId"] == asset }["id"]

        decide("risk", risk, "accept", consultant()).andExpect { status { isUnprocessableContent() } }
        decide("asset", asset, "accept", responsible()).andExpect { status { isOk() } }
        decide("risk", risk, "accept", consultant()).andExpect { status { isOk() } }

        assertThat(count("asset")).isEqualTo(1)
        assertThat(jdbc.queryForObject("select count(*) from riskassets.risk where tenant_id = ? and asset_id is not null", Int::class.java, tenant)).isEqualTo(1)
        decide("asset", asset, "accept", responsible()).andExpect { status { isConflict() } }
    }

    @Test
    fun `a profile asset can be dismissed`() {
        profiles.set(tenant, industry())
        register()
        val asset = list(consultant()).first { it["kind"] == "asset" }["id"]

        decide("asset", asset, "dismiss", responsible()).andExpect { status { isOk() } }

        assertThat(list(consultant()).map { it["id"] }).doesNotContain(asset)
        assertThat(count("asset")).isZero()
    }

    @Test
    fun `an organization without a profile gets nothing, and another organization sees nothing`() {
        register()
        assertThat(list(consultant())).isEmpty()

        profiles.set(tenant, industry())
        register()
        assertThat(list("Bearer ${bearer("responsible", UUID.randomUUID())}")).isEmpty()
    }
}
