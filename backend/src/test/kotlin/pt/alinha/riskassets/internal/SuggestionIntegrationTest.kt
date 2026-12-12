package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import pt.alinha.core.tenant.TenantContext
import pt.alinha.pluginapi.TenantId
import pt.alinha.riskassets.internal.domain.SourceFacts
import java.util.UUID

private const val SUGGESTIONS = "/api/risk-assets/suggestions"

/** Assets and risks proposed from provider evidence: proposed once, never created until accepted (alinha#17). */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class SuggestionIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var service: SuggestionService
    @Autowired private lateinit var tenants: TenantContext

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
    }

    private fun failedRepo(check: String = "required_reviews") = SourceFacts(
        "code-repository", UUID.randomUUID(), "acme/web", false, check, true,
        "Os pedidos podem ser aceites sem aprovação.", "Uma segunda pessoa apanha erros.",
    )

    /** On its own thread, like an event listener: MockMvc leaves the request bound to the test thread. */
    private fun propose(facts: SourceFacts): Int = java.util.concurrent.Executors.newSingleThreadExecutor().let { pool ->
        try {
            pool.submit<Int> { tenants.runAs(TenantId(tenant)) { service.propose(facts) } }.get()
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

    @Test
    fun `evidence proposes an asset and a risk without creating either`() {
        assertThat(propose(failedRepo())).isEqualTo(2)

        assertThat(count("asset")).isZero()
        assertThat(count("risk")).isZero()
        assertThat(list(consultant()).map { it["kind"] }).containsExactlyInAnyOrder("asset", "risk")
    }

    @Test
    fun `the client sees the asset proposals but not the risk proposals`() {
        propose(failedRepo())

        assertThat(list(responsible()).map { it["kind"] }).containsExactly("asset")
    }

    @Test
    fun `the same evidence collected again proposes nothing, even after a dismissal`() {
        propose(failedRepo())
        val risk = list(consultant()).single { it["kind"] == "risk" }["id"]
        mvc.post("$SUGGESTIONS/risks/$risk/dismiss") { header("Authorization", consultant()); header("X-Alinha-Tenant", tenant) }
            .andExpect { status { isOk() } }

        assertThat(propose(failedRepo())).isZero()
        assertThat(list(consultant()).map { it["kind"] }).containsExactly("asset")
    }

    @Test
    fun `accepting creates the real asset, then the risk linked to it`() {
        propose(failedRepo())
        val items = list(consultant())
        val assetSuggestion = items.single { it["kind"] == "asset" }["id"]
        val riskSuggestion = items.single { it["kind"] == "risk" }["id"]

        mvc.post("$SUGGESTIONS/risks/$riskSuggestion/accept") { header("Authorization", consultant()); header("X-Alinha-Tenant", tenant) }
            .andExpect { status { isUnprocessableContent() } }
        mvc.post("$SUGGESTIONS/assets/$assetSuggestion/accept") { header("Authorization", responsible()) }
            .andExpect { status { isOk() } }
        mvc.post("$SUGGESTIONS/risks/$riskSuggestion/accept") { header("Authorization", consultant()); header("X-Alinha-Tenant", tenant) }
            .andExpect { status { isOk() } }

        assertThat(count("asset")).isEqualTo(1)
        assertThat(jdbc.queryForObject("select count(*) from riskassets.risk where tenant_id = ? and asset_id is not null", Int::class.java, tenant)).isEqualTo(1)
        assertThat(list(consultant())).isEmpty()
        mvc.post("$SUGGESTIONS/assets/$assetSuggestion/accept") { header("Authorization", responsible()) }
            .andExpect { status { isConflict() } }
    }

    @Test
    fun `the client cannot decide on a risk proposal, and another organization sees nothing`() {
        propose(failedRepo())
        val risk = list(consultant()).single { it["kind"] == "risk" }["id"]

        mvc.post("$SUGGESTIONS/risks/$risk/accept") { header("Authorization", responsible()) }.andExpect { status { isForbidden() } }
        assertThat(list("Bearer ${bearer("responsible", UUID.randomUUID())}")).isEmpty()
    }
}
