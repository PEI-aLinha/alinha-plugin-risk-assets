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
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import java.time.LocalDate
import java.time.ZoneId
import java.util.UUID

private const val RISKS = "/api/risk-assets/risks"

/** Status, review date, residual risk and description (risk-assets#19). */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskStatusIntegrationTest {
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

    private fun token(role: String, tenant: UUID) = "Bearer $role.${UUID.randomUUID()}.$tenant"

    private fun body(
        treatment: String? = "accept",
        extra: String = "",
        version: Long? = null,
    ) = """
        {${version?.let { "\"version\": $it," } ?: ""}
         "threat": "Ransomware cifra o servidor de ficheiros", "likelihood": 2, "impact": 3,
         "treatment": ${treatment?.let { "\"$it\"" } ?: "null"},
         "acceptanceJustification": ${if (treatment == "accept") "\"O custo de tratar é maior\"" else "null"}
         $extra}
    """.trimIndent()

    private fun send(method: String, path: String, json: String, role: String = "consultant", tenant: UUID = this.tenant): ResultActionsDsl {
        val init: org.springframework.test.web.servlet.MockHttpServletRequestDsl.() -> Unit = {
            header("Authorization", token(role, tenant))
            if (role == "consultant") header("X-Alinha-Tenant", tenant)
            contentType = MediaType.APPLICATION_JSON
            content = json
        }
        return when (method) {
            "put" -> mvc.put(path, dsl = init)
            else -> mvc.post(path, dsl = init)
        }
    }

    private fun list(includeArchived: Boolean? = null): ResultActionsDsl = mvc.get(RISKS) {
        header("Authorization", token("consultant", tenant))
        header("X-Alinha-Tenant", tenant)
        includeArchived?.let { param("includeArchived", it.toString()) }
    }

    private fun registered(json: String = body()): String =
        JsonPath.read(send("post", RISKS, json).andExpect { status { isCreated() } }.andReturn().response.contentAsString, "$.id")

    private fun statusChanges(): List<String> = jdbc.queryForList(
        "select details::text from audit.audit_event where tenant_id = ? and action = 'risk.status-changed' order by occurred_at",
        String::class.java, tenant,
    ).filterNotNull()

    @Test
    fun `the status follows the treatment on save`() {
        send("post", RISKS, body(treatment = null)).andExpect { jsonPath("$.status") { value("open") } }
        send("post", RISKS, body(treatment = "accept")).andExpect { jsonPath("$.status") { value("accepted") } }
        val id = registered(body(treatment = null))
        send("put", "$RISKS/$id", body(treatment = "avoid", version = 0)).andExpect { jsonPath("$.status") { value("in_treatment") } }
    }

    @Test
    fun `a risk is marked treated, archived with a reason and reopened, each audited`() {
        val id = registered()

        send("post", "$RISKS/$id/treated", """{"version": 0}""").andExpect {
            status { isOk() }
            jsonPath("$.status") { value("treated") }
        }
        send("post", "$RISKS/$id/archive", """{"version": 1, "reason": "  Servidor desativado em novembro  "}""").andExpect {
            status { isOk() }
            jsonPath("$.status") { value("archived") }
            jsonPath("$.archivedReason") { value("Servidor desativado em novembro") }
        }
        send("post", "$RISKS/$id/reopen", """{"version": 2}""").andExpect {
            status { isOk() }
            jsonPath("$.status") { value("accepted") }
            jsonPath("$.archivedReason") { value(null) }
        }

        assertThat(statusChanges()).hasSize(3)
        assertThat(statusChanges()[0]).contains("\"from\": \"accepted\"", "\"to\": \"treated\"")
    }

    @Test
    fun `an invalid transition, a stale version and a short reason are refused`() {
        val id = registered(body(treatment = null))

        send("post", "$RISKS/$id/treated", """{"version": 0}""").andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("INVALID_RISK_STATUS") }
        }
        send("post", "$RISKS/$id/reopen", """{"version": 0}""").andExpect { status { isConflict() } }
        send("post", "$RISKS/$id/archive", """{"version": 5, "reason": "Servidor desativado"}""").andExpect {
            jsonPath("$.code") { value("VERSION_CONFLICT") }
        }
        send("post", "$RISKS/$id/archive", """{"version": 0, "reason": "curto"}""").andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("reason") }
        }
        send("post", "$RISKS/$id/archive", """{"reason": "Servidor desativado"}""").andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("version") }
        }
        assertThat(statusChanges()).isEmpty()
    }

    @Test
    fun `another organization's risk is not found and only the consultant changes the status`() {
        val id = registered()

        send("post", "$RISKS/$id/treated", """{"version": 0}""", tenant = UUID.randomUUID())
            .andExpect { status { isNotFound() } }
        send("post", "$RISKS/$id/treated", """{"version": 0}""", role = "responsible").andExpect { status { isForbidden() } }
    }

    @Test
    fun `archived risks are hidden from the register unless asked for`() {
        val id = registered()
        registered()
        send("post", "$RISKS/$id/archive", """{"version": 0, "reason": "Servidor desativado em novembro"}""")

        list().andExpect { jsonPath("$.total") { value(1) } }
        list(includeArchived = true).andExpect { jsonPath("$.total") { value(2) } }
    }

    @Test
    fun `the review date, the residual level and the description are saved and audited by name`() {
        val today = LocalDate.now(ZoneId.of("Europe/Lisbon"))
        val id = registered(
            body(extra = """, "description": "Cópias no mesmo disco", "reviewMonths": 6, "residualLikelihood": 1, "residualImpact": 2"""),
        )

        mvc.get("$RISKS/$id") {
            header("Authorization", token("consultant", tenant))
            header("X-Alinha-Tenant", tenant)
        }.andExpect {
            jsonPath("$.description") { value("Cópias no mesmo disco") }
            jsonPath("$.nextReviewAt") { value(today.plusMonths(6).toString()) }
            jsonPath("$.reviewOverdue") { value(false) }
            jsonPath("$.residualScore") { value(2) }
            jsonPath("$.residualLevel") { value("low") }
        }

        send("put", "$RISKS/$id", body(version = 0, extra = """, "reviewMonths": 3""")).andExpect {
            jsonPath("$.nextReviewAt") { value(today.plusMonths(3).toString()) }
            jsonPath("$.residualScore") { value(null) }
        }
        val details = jdbc.queryForObject(
            "select details::text from audit.audit_event where tenant_id = ? and action = 'risk.updated'", String::class.java, tenant,
        )
        assertThat(details).contains("description", "reviewMonths", "residual")
    }

    @Test
    fun `a past review date is overdue until the risk is archived`() {
        val id = registered(body(extra = """, "reviewMonths": 3"""))
        jdbc.update("update riskassets.risk set next_review_at = date '2020-01-01' where id = ?::uuid", id)

        list().andExpect { jsonPath("$.items[0].reviewOverdue") { value(true) } }
        send("post", "$RISKS/$id/archive", """{"version": 0, "reason": "Servidor desativado em novembro"}""")
            .andExpect { jsonPath("$.reviewOverdue") { value(false) } }
    }

    @Test
    fun `a residual risk above the current one is a field error`() {
        send("post", RISKS, body(extra = """, "residualLikelihood": 3, "residualImpact": 3""")).andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("residualLikelihood") }
        }
    }
}
