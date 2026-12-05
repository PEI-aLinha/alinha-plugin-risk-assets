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
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import java.util.UUID

private const val RISK_URL = "/api/risk-assets/risks"
private const val ASSET_URL = "/api/risk-assets/assets"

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
    private lateinit var other: UUID

    @BeforeEach
    fun organizations() {
        tenant = UUID.randomUUID()
        other = UUID.randomUUID()
    }

    private fun token(tenant: UUID, role: String = "consultant") = "Bearer $role.${UUID.randomUUID()}.$tenant"

    private fun risk(assetId: String?, tenant: UUID = this.tenant): ResultActionsDsl = mvc.post(RISK_URL) {
        header("Authorization", token(tenant))
        header("X-Alinha-Tenant", tenant)
        contentType = MediaType.APPLICATION_JSON
        content = riskJson(assetId)
    }

    private fun riskJson(assetId: String?, version: Long? = null) = """
        {${version?.let { "\"version\": $it," } ?: ""} "assetId": ${assetId?.let { "\"$it\"" } ?: "null"},
         "threat": "Ransomware cifra o servidor", "likelihood": 2, "impact": 3, "treatment": null}
    """.trimIndent()

    private fun asset(tenant: UUID = this.tenant): String {
        val response = mvc.post(ASSET_URL) {
            header("Authorization", token(tenant, "analyst"))
            contentType = MediaType.APPLICATION_JSON
            content = """{"name": "Servidor de ficheiros", "type": "server", "owner": "Rui", "criticality": "high"}"""
        }.andExpect { status { isCreated() } }.andReturn().response.contentAsString
        return JsonPath.read(response, "$.id")
    }

    @Test
    fun `a risk can point at an asset of the organization`() {
        val asset = asset()

        risk(asset).andExpect { status { isCreated() }; jsonPath("$.assetId") { value(asset) } }
    }

    @Test
    fun `another organization's asset is a 422 on assetId`() {
        val foreign = asset(other)

        risk(foreign).andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("assetId") }
        }
        assertThat(jdbc.queryForObject("select count(*) from riskassets.risk where tenant_id = ?", Long::class.java, tenant)).isZero()
    }

    @Test
    fun `an asset that does not exist is a 422 on assetId`() {
        risk(UUID.randomUUID().toString()).andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("assetId") }
        }
    }

    @Test
    fun `changing a risk to another organization's asset is refused`() {
        val id: String = JsonPath.read(risk(null).andReturn().response.contentAsString, "$.id")
        val foreign = asset(other)

        mvc.put("$RISK_URL/$id") {
            header("Authorization", token(tenant))
            header("X-Alinha-Tenant", tenant)
            contentType = MediaType.APPLICATION_JSON
            content = riskJson(foreign, version = 0)
        }.andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("assetId") }
        }
    }

    @Test
    fun `an asset a risk points at cannot be deleted`() {
        val asset = asset()
        risk(asset).andExpect { status { isCreated() } }

        mvc.delete("$ASSET_URL/$asset") {
            header("Authorization", token(tenant, "responsible"))
        }.andExpect { status { isConflict() }; jsonPath("$.code") { value("ASSET_IN_USE") } }
        assertThat(jdbc.queryForObject("select count(*) from riskassets.asset where id = ?::uuid", Long::class.java, asset)).isOne()
    }

    @Test
    fun `an asset without risks can be deleted`() {
        val asset = asset()

        mvc.delete("$ASSET_URL/$asset") {
            header("Authorization", token(tenant, "responsible"))
        }.andExpect { status { isNoContent() } }
    }

    @Test
    fun `the database refuses a link to another organization's asset`() {
        val foreign = asset(other)

        org.junit.jupiter.api.assertThrows<org.springframework.dao.DataIntegrityViolationException> {
            jdbc.update(
                "insert into riskassets.risk (id, tenant_id, version, asset_id, threat, likelihood, impact, score, created_at, updated_at) " +
                    "values (?, ?, 0, ?::uuid, 't', 1, 1, 1, now(), now())",
                UUID.randomUUID(), tenant, foreign,
            )
        }
    }
}
