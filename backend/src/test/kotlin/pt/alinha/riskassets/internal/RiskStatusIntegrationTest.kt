package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.context.TestConfiguration
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Import
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.patch
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.UUID

private const val RISKS = "/api/risk-assets/risks"

/** Status, review date, residual risk and description (risk-assets#19). */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
@Import(RiskStatusIntegrationTest.Clocks::class)
class RiskStatusIntegrationTest {
    /** The service's clock, moved by the tests: "today" never depends on when the suite runs. */
    @TestConfiguration
    class Clocks {
        @Bean
        fun clock() = MovableClock(START)
    }

    companion object {
        private val START: Instant = Instant.parse("2026-06-15T10:00:00Z")

        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var clock: MovableClock

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
        clock.now = START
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
            "patch" -> mvc.patch(path, dsl = init)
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
    fun `a new treatment on a treated risk audits the status move`() {
        val id = registered(body(treatment = "avoid"))
        send("post", "$RISKS/$id/treated", """{"version": 0}""").andExpect { jsonPath("$.status") { value("treated") } }

        send("put", "$RISKS/$id", body(treatment = "accept", version = 1)).andExpect {
            status { isOk() }
            jsonPath("$.status") { value("accepted") }
        }

        val details = jdbc.queryForObject(
            "select details::text from audit.audit_event where tenant_id = ? and action = 'risk.updated'", String::class.java, tenant,
        )
        assertThat(details).contains("treatment", "\"from\": \"treated\"", "\"to\": \"accepted\"")
    }

    @Test
    fun `an edit that keeps the status does not audit a status move`() {
        val id = registered(body(treatment = "avoid"))

        send("put", "$RISKS/$id", body(treatment = "avoid", version = 0, extra = """, "description": "Cópias no mesmo disco"""")).andExpect { jsonPath("$.status") { value("in_treatment") } }

        val details = jdbc.queryForObject(
            "select details::text from audit.audit_event where tenant_id = ? and action = 'risk.updated'", String::class.java, tenant,
        )
        assertThat(details).doesNotContain("\"from\"", "\"to\"")
    }

    @Test
    fun `a reason is refused on treated and reopen`() {
        val id = registered()

        send("post", "$RISKS/$id/treated", """{"version": 0, "reason": "Servidor desativado"}""").andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("reason") }
        }
        send("post", "$RISKS/$id/reopen", """{"version": 0, "reason": "Servidor desativado"}""").andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("reason") }
        }
        assertThat(statusChanges()).isEmpty()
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
        assertThat(statusChanges()).isEmpty()
    }

    @Test
    fun `without a version the transitions use the current one, and a stale version is still a conflict`() {
        val id = registered()

        send("post", "$RISKS/$id/treated", "").andExpect { status { isOk() }; jsonPath("$.status") { value("treated") } }
        send("post", "$RISKS/$id/archive", """{"reason": "curto"}""").andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("reason") }
        }
        send("post", "$RISKS/$id/archive", """{"reason": "Servidor desativado em novembro"}""").andExpect {
            status { isOk() }
            jsonPath("$.status") { value("archived") }
        }
        send("post", "$RISKS/$id/reopen", """{"version": 1}""").andExpect { status { isConflict() } }
        send("post", "$RISKS/$id/reopen", "{}").andExpect { status { isOk() }; jsonPath("$.status") { value("accepted") } }
        assertThat(statusChanges()).hasSize(3)
    }

    @Test
    fun `patch changes only the attributes sent, keeps the rest and audits the update`() {
        val id = registered()
        send("post", "$RISKS/$id/treated", "").andExpect { status { isOk() } }

        val patched = send("patch", "$RISKS/$id", """{"likelihood": 3, "plainLanguage": "  Perder os ficheiros  "}""").andExpect {
            status { isOk() }
            jsonPath("$.likelihood") { value(3) }
            jsonPath("$.impact") { value(3) }
            jsonPath("$.threat") { value("Ransomware cifra o servidor de ficheiros") }
            jsonPath("$.plainLanguage") { value("Perder os ficheiros") }
            jsonPath("$.treatment") { value("accept") }
            jsonPath("$.status") { value("treated") }
            jsonPath("$.version") { value(2) }
        }
        assertThat(patched).isNotNull
        val updates = jdbc.queryForList(
            "select details::text from audit.audit_event where tenant_id = ? and action = 'risk.updated'",
            String::class.java, tenant,
        )
        assertThat(updates).hasSize(1)
        assertThat(updates.single()).contains("likelihood", "plainLanguage").doesNotContain("threat")
    }

    @Test
    fun `patch refuses an empty change, a value off the scale and an archived risk, and ignores status fields`() {
        val id = registered()

        send("patch", "$RISKS/$id", "{}").andExpect { status { isUnprocessableEntity() } }
        send("patch", "$RISKS/$id", """{"likelihood": 9}""").andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("likelihood") }
        }
        send("patch", "$RISKS/$id", """{"status": "archived"}""").andExpect { status { isUnprocessableEntity() } }
        send("post", "$RISKS/$id/archive", """{"reason": "Servidor desativado em novembro"}""").andExpect { status { isOk() } }
        send("patch", "$RISKS/$id", """{"threat": "Outra ameaça qualquer"}""").andExpect { status { isConflict() } }
    }

    @Test
    fun `patch is the consultant's and another organization's risk is not found`() {
        val id = registered()
        val other = UUID.randomUUID()

        send("patch", "$RISKS/$id", """{"impact": 2}""", role = "responsible").andExpect { status { isForbidden() } }
        send("patch", "$RISKS/$id", """{"impact": 2}""", tenant = other).andExpect { status { isNotFound() } }
        send("post", "$RISKS/$id/treated", "", tenant = other).andExpect { status { isNotFound() } }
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
        val today = LocalDate.of(2026, 6, 15)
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

        clock.now = START.plus(Duration.ofDays(92)) // 2026-09-15: the review date itself is not overdue yet
        list().andExpect { jsonPath("$.items[0].reviewOverdue") { value(false) } }
        clock.now = START.plus(Duration.ofDays(93))
        list().andExpect { jsonPath("$.items[0].reviewOverdue") { value(true) } }
        send("post", "$RISKS/$id/archive", """{"version": 0, "reason": "Servidor desativado em novembro"}""")
            .andExpect { jsonPath("$.reviewOverdue") { value(false) } }
    }

    @Test
    fun `an archived risk is not edited until it is reopened`() {
        val id = registered()
        send("post", "$RISKS/$id/archive", """{"version": 0, "reason": "Servidor desativado em novembro"}""")

        send("put", "$RISKS/$id", body(version = 1, extra = """, "proposedActions": ["Desligar o servidor"]""")).andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("INVALID_RISK_STATUS") }
            jsonPath("$.detail") { value("Este risco está arquivado. Reabra-o antes de o alterar.") }
        }
        val updates = jdbc.queryForObject(
            "select count(*) from audit.audit_event where tenant_id = ? and action <> 'risk.registered' and action <> 'risk.status-changed'",
            Long::class.java, tenant,
        )
        assertThat(updates).isZero()

        send("post", "$RISKS/$id/reopen", """{"version": 1}""")
        send("put", "$RISKS/$id", body(version = 2, extra = """, "description": "Cópias no mesmo disco"""")).andExpect {
            status { isOk() }
        }
    }

    @Test
    fun `treating or reopening a risk starts its review period again`() {
        val id = registered(body(extra = """, "reviewMonths": 3"""))
        clock.now = START.plus(Duration.ofDays(120)) // 2026-10-13: overdue

        send("post", "$RISKS/$id/treated", """{"version": 0}""").andExpect {
            jsonPath("$.nextReviewAt") { value("2027-01-13") }
            jsonPath("$.reviewOverdue") { value(false) }
        }
        clock.now = START.plus(Duration.ofDays(240)) // 2027-02-10
        send("post", "$RISKS/$id/reopen", """{"version": 1}""").andExpect {
            jsonPath("$.nextReviewAt") { value("2027-05-10") }
        }
    }

    @Test
    fun `a residual risk above the current one is a field error`() {
        send("post", RISKS, body(extra = """, "residualLikelihood": 3, "residualImpact": 3""")).andExpect {
            status { isUnprocessableEntity() }
            jsonPath("$.errors[0].field") { value("residualLikelihood") }
        }
    }
}
