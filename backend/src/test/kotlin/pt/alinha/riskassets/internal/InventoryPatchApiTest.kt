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
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import java.util.UUID

/** The partial updates the assistant's cards call (core ADR 0023): descriptive attributes only. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class InventoryPatchApiTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate

    private lateinit var tenant: UUID
    private lateinit var responsible: String
    private lateinit var analyst: String

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
        responsible = bearer("responsible", tenant)
        analyst = bearer("analyst", tenant)
    }

    private fun patch(url: String, json: String, token: String = responsible): ResultActionsDsl = mvc.patch(url) {
        header("Authorization", "Bearer $token")
        contentType = MediaType.APPLICATION_JSON
        content = json
    }

    private fun read(url: String): String = mvc.get(url) { header("Authorization", "Bearer $responsible") }
        .andExpect { status { isOk() } }.andReturn().response.contentAsString

    private fun updates(action: String) = jdbc.queryForList(
        "select details::text as details from audit.audit_event where tenant_id = ? and action = ?", tenant, action,
    ).map { it["details"].toString() }

    @Test
    fun `a patch changes only what it carries and is audited`() {
        val service = mvc.createService(responsible)
        val id = mvc.createAsset(responsible, "SRV01", serviceIds = listOf(service), description = "Ficheiros")

        patch("$ASSETS/$id", """{"criticality":"low"}""", analyst).andExpect {
            status { isOk() }
            jsonPath("$.criticality") { value("low") }
            jsonPath("$.name") { value("SRV01") }
            jsonPath("$.type") { value("server") }
            jsonPath("$.owner") { value("Rui") }
            jsonPath("$.description") { value("Ficheiros") }
            jsonPath("$.serviceIds[0]") { value(service) }
            jsonPath("$.version") { value(1) }
        }

        assertThat(updates("asset.updated")).singleElement().satisfies({
            assertThat(it).contains("criticality").doesNotContain("description", "serviceIds", "Ficheiros")
        })
    }

    @Test
    fun `an absent, null or blank value never blanks a field`() {
        val id = mvc.createAsset(responsible, "SRV01", description = "Ficheiros")

        patch("$ASSETS/$id", """{"type":"database","description":"  ","criticality":null}""").andExpect {
            status { isOk() }
            jsonPath("$.type") { value("database") }
            jsonPath("$.description") { value("Ficheiros") }
            jsonPath("$.criticality") { value("high") }
        }
    }

    @Test
    fun `other attributes are not the patch's to change`() {
        val id = mvc.createAsset(responsible, "SRV01")

        patch("$ASSETS/$id", """{"criticality":"low","name":"Outro","owner":"Eva","serviceIds":[],"version":9}""")
            .andExpect {
                status { isOk() }
                jsonPath("$.name") { value("SRV01") }
                jsonPath("$.owner") { value("Rui") }
            }
    }

    @Test
    fun `a patch with nothing to change, or an invalid value, is a 422 and changes nothing`() {
        val id = mvc.createAsset(responsible, "SRV01")

        for (nothing in listOf("{}", """{"name":"Outro"}""", """{"description":""}""")) {
            patch("$ASSETS/$id", nothing).andExpect {
                status { isUnprocessableContent() }
                jsonPath("$.code") { value("VALIDATION_FAILED") }
            }
        }
        patch("$ASSETS/$id", """{"criticality":"urgent"}""").andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.errors[0].field") { value("criticality") }
        }
        patch("$ASSETS/$id", """{"description":"${"x".repeat(2001)}"}""").andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.errors[0].field") { value("description") }
        }
        assertThat(JsonPath.read<Int>(read("$ASSETS/$id"), "$.version")).isZero()
        assertThat(updates("asset.updated")).isEmpty()
    }

    @Test
    fun `another organization's asset is not found, and editing needs asset edit`() {
        val id = mvc.createAsset(responsible, "SRV01")
        val stranger = bearer("responsible", UUID.randomUUID())

        patch("$ASSETS/$id", """{"criticality":"low"}""", stranger).andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("ASSET_NOT_FOUND") }
        }
        patch("$ASSETS/$id", """{"criticality":"low"}""", bearer("consultant", tenant)).andExpect { status { isForbidden() } }
        assertThat(JsonPath.read<String>(read("$ASSETS/$id"), "$.criticality")).isEqualTo("high")
    }

    @Test
    fun `a critical service's criticality and description can be patched by the responsible person`() {
        val id = mvc.createService(responsible, "Faturação")

        patch("$SERVICES/$id", """{"criticality":"low"}""").andExpect {
            status { isOk() }
            jsonPath("$.criticality") { value("low") }
            jsonPath("$.name") { value("Faturação") }
            jsonPath("$.owner") { value("Ana Costa") }
        }
        patch("$SERVICES/$id", """{"description":"Emite faturas"}""").andExpect {
            jsonPath("$.criticality") { value("low") }
            jsonPath("$.description") { value("Emite faturas") }
        }
        patch("$SERVICES/$id", "{}").andExpect { status { isUnprocessableContent() } }
        patch("$SERVICES/$id", """{"criticality":"high"}""", analyst).andExpect { status { isForbidden() } }
        patch("$SERVICES/$id", """{"criticality":"high"}""", bearer("responsible", UUID.randomUUID())).andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("SERVICE_NOT_FOUND") }
        }
        assertThat(updates("critical_service.updated")).hasSize(2)
    }
}
