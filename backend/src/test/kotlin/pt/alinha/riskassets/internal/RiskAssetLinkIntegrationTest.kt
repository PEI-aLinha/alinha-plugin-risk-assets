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
import org.springframework.test.web.servlet.delete
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import java.util.UUID

private const val RISKS = "/api/risk-assets/risks"

/** A risk points only at an asset of its own organization (alinha#238). */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskAssetLinkIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
    }

    private fun body(assetId: String?, version: Long? = null) = """
        {${version?.let { "\"version\": $it," } ?: ""}
         "assetId": ${assetId?.let { "\"$it\"" } ?: "null"},
         "threat": "Ransomware cifra o servidor de ficheiros", "vulnerability": null,
         "likelihood": 2, "impact": 3, "treatment": null}
    """.trimIndent()

    private fun consultant(tenant: UUID = this.tenant) = "Bearer ${bearer("consultant", tenant)}"

    private fun register(assetId: String?): ResultActionsDsl = mvc.post(RISKS) {
        header("Authorization", consultant())
        header("X-Alinha-Tenant", tenant)
        contentType = MediaType.APPLICATION_JSON
        content = body(assetId)
    }

    private fun update(id: String, assetId: String?, version: Long): ResultActionsDsl = mvc.put("$RISKS/$id") {
        header("Authorization", consultant())
        header("X-Alinha-Tenant", tenant)
        contentType = MediaType.APPLICATION_JSON
        content = body(assetId, version)
    }

    private fun risk(id: String): String = mvc.get("$RISKS/$id") {
        header("Authorization", consultant())
        header("X-Alinha-Tenant", tenant)
    }.andExpect { status { isOk() } }.andReturn().response.contentAsString

    private fun asset(tenant: UUID = this.tenant): String = mvc.createAsset(bearer("responsible", tenant))

    private fun ResultActionsDsl.isAssetError() = andExpect {
        status { isUnprocessableContent() }
        jsonPath("$.code") { value("VALIDATION_FAILED") }
        jsonPath("$.errors[0].field") { value("assetId") }
    }

    @Test
    fun `a risk can point at an asset of its organization`() {
        val assetId = asset()

        register(assetId).andExpect {
            status { isCreated() }
            jsonPath("$.assetId") { value(assetId) }
        }
    }

    @Test
    fun `another organization's asset is a validation error and nothing is stored`() {
        val foreign = asset(UUID.randomUUID())

        register(foreign).isAssetError()

        assertThat(jdbc.queryForObject("select count(*) from riskassets.risk where tenant_id = ?", Int::class.java, tenant))
            .isZero()
    }

    @Test
    fun `an unknown asset is a validation error, on create and on update`() {
        register(UUID.randomUUID().toString()).isAssetError()

        val created = register(null).andExpect { status { isCreated() } }.andReturn().response.contentAsString
        update(JsonPath.read(created, "$.id"), UUID.randomUUID().toString(), 0).isAssetError()
    }

    @Test
    fun `the database refuses a link to another organization's asset`() {
        val created = register(null).andExpect { status { isCreated() } }.andReturn().response.contentAsString
        val foreign = asset(UUID.randomUUID())

        val refused = runCatching {
            jdbc.update("update riskassets.risk set asset_id = ?::uuid where id = ?::uuid", foreign, JsonPath.read<String>(created, "$.id"))
        }

        assertThat(refused.exceptionOrNull()).hasMessageContaining("risk_asset_fk")
    }

    @Test
    fun `deleting an asset clears the link of its risks and audits it`() {
        val assetId = asset()
        val created = register(assetId).andExpect { status { isCreated() } }.andReturn().response.contentAsString
        val riskId = JsonPath.read<String>(created, "$.id")

        mvc.delete("$ASSETS/$assetId") { header("Authorization", "Bearer ${bearer("responsible", tenant)}") }
            .andExpect { status { isNoContent() } }

        val after = risk(riskId)
        assertThat(JsonPath.read<Any?>(after, "$.assetId")).isNull()
        assertThat(JsonPath.read<Int>(after, "$.version")).isEqualTo(1)
        val audited = jdbc.queryForList(
            "select entity_id, details::text as details from audit.audit_event where tenant_id = ? and action = 'risk.updated'",
            tenant,
        )
        assertThat(audited).singleElement().satisfies({ row ->
            assertThat(row["entity_id"]).isEqualTo(riskId)
            assertThat(row["details"] as String).contains("assetId").contains("asset.deleted")
        })
    }
}
