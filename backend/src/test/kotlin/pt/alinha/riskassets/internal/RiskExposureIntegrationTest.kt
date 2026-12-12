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
import java.util.UUID

private const val RISKS = "/api/risk-assets/risks"
private const val SUMMARY = "$RISKS/exposure-summary"

/** The optional, manual estimate of a risk's financial exposure in euros (a range), and its total. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskExposureIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate
    @Autowired private lateinit var roadmap: FakeRoadmap

    private lateinit var tenant: UUID

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
    }

    private fun token(role: String, tenant: UUID) = "Bearer $role.${UUID.randomUUID()}.$tenant"

    private fun body(min: Any? = null, max: Any? = null, treatment: String = "accept", version: Long? = null) = """
        {${version?.let { "\"version\": $it," } ?: ""}
         "threat": "Ransomware cifra o servidor de ficheiros", "likelihood": 2, "impact": 3,
         "treatment": "$treatment", "acceptanceJustification": "O custo de tratar é maior",
         "exposureMinEur": $min, "exposureMaxEur": $max}
    """.trimIndent()

    private fun send(method: String, path: String, json: String, tenant: UUID = this.tenant): ResultActionsDsl {
        val init: org.springframework.test.web.servlet.MockHttpServletRequestDsl.() -> Unit = {
            header("Authorization", token("consultant", tenant))
            header("X-Alinha-Tenant", tenant)
            contentType = MediaType.APPLICATION_JSON
            content = json
        }
        return if (method == "put") mvc.put(path, dsl = init) else mvc.post(path, dsl = init)
    }

    private fun read(path: String, role: String = "consultant", tenant: UUID = this.tenant): ResultActionsDsl = mvc.get(path) {
        header("Authorization", token(role, tenant))
        if (role == "consultant") header("X-Alinha-Tenant", tenant)
    }

    private fun registered(json: String): String =
        JsonPath.read(send("post", RISKS, json).andExpect { status { isCreated() } }.andReturn().response.contentAsString, "$.id")

    private fun rejected(json: String, field: String, tenant: UUID = this.tenant) = send("post", RISKS, json, tenant).andExpect {
        status { isUnprocessableContent() }
        jsonPath("$.errors[0].field") { value(field) }
    }

    @Test
    fun `a risk keeps its estimate and every read gives it back`() {
        val id = registered(body(1000, 5000))

        read("$RISKS/$id").andExpect {
            jsonPath("$.exposureMinEur") { value(1000) }
            jsonPath("$.exposureMaxEur") { value(5000) }
        }
        read(RISKS, role = "responsible").andExpect { jsonPath("$.items[0].exposureMaxEur") { value(5000) } }
    }

    @Test
    fun `a risk without an estimate has none, and an estimate can be given, changed and removed again`() {
        val id = registered(body())
        read("$RISKS/$id").andExpect { jsonPath("$.exposureMinEur") { value(null) } }

        send("put", "$RISKS/$id", body(0, 0, version = 0)).andExpect {
            status { isOk() }
            jsonPath("$.exposureMinEur") { value(0) }
            jsonPath("$.exposureMaxEur") { value(0) }
        }
        send("put", "$RISKS/$id", body(2000, 9000, version = 1)).andExpect { jsonPath("$.exposureMaxEur") { value(9000) } }
        send("put", "$RISKS/$id", body(version = 2)).andExpect {
            jsonPath("$.exposureMinEur") { value(null) }
            jsonPath("$.exposureMaxEur") { value(null) }
        }
    }

    @Test
    fun `the audit says the estimate changed but never the amounts`() {
        val id = registered(body())
        send("put", "$RISKS/$id", body(123457, 987659, version = 0)).andExpect { status { isOk() } }

        val details = jdbc.queryForList(
            "select details::text from audit.audit_event where tenant_id = ? and action = 'risk.updated'",
            String::class.java, tenant,
        ).single()
        assertThat(details).contains("exposure").doesNotContain("123457", "987659")
    }

    @Test
    fun `the estimate is both values, whole euros, from 0 to a thousand million, minimum not above maximum`() {
        rejected(body(min = 1000), "exposureMaxEur")
        rejected(body(max = 1000), "exposureMinEur")
        rejected(body(5000, 1000), "exposureMaxEur")
        rejected(body(-1, 10), "exposureMinEur")
        rejected(body(0, 1_000_000_001), "exposureMaxEur")
        registered(body(0, 1_000_000_000))
    }

    @Test
    fun `an edit that sends an invalid estimate is refused and the risk keeps the saved one`() {
        val id = registered(body(1000, 5000))

        send("put", "$RISKS/$id", body(9000, 100, version = 0)).andExpect { status { isUnprocessableContent() } }

        read("$RISKS/$id").andExpect { jsonPath("$.exposureMinEur") { value(1000) } }
    }

    private fun mitigated(cost: Any?, due: String?, version: Long? = null) = """
        {${version?.let { "\"version\": $it," } ?: ""}
         "threat": "Ransomware cifra o servidor de ficheiros", "likelihood": 2, "impact": 3,
         "treatment": "mitigate", "actionIds": ["${roadmap.add(tenant)}"],
         "mitigationCostEur": $cost, "mitigationDueOn": ${due?.let { "\"$it\"" }}}
    """.trimIndent()

    @Test
    fun `a mitigated risk keeps what its mitigation costs and by when, and the summary adds the open ones`() {
        val id = registered(mitigated(4500, "2027-03-31"))
        registered(mitigated(1500, null))
        registered(body(treatment = "accept"))

        read("$RISKS/$id").andExpect {
            jsonPath("$.mitigationCostEur") { value(4500) }
            jsonPath("$.mitigationDueOn") { value("2027-03-31") }
        }
        read(SUMMARY, role = "responsible").andExpect {
            jsonPath("$.mitigationTotalEur") { value(6000) }
            jsonPath("$.withMitigationCost") { value(2) }
        }
    }

    @Test
    fun `changing the treatment away from mitigate clears the cost and date, and the audit never holds the amount`() {
        val id = registered(mitigated(987_654, "2027-03-31"))

        send("put", "$RISKS/$id", body(treatment = "accept", version = 0)).andExpect {
            status { isOk() }
            jsonPath("$.mitigationCostEur") { value(null) }
            jsonPath("$.mitigationDueOn") { value(null) }
        }
        val details = jdbc.queryForList(
            "select details::text from audit.audit_event where tenant_id = ? and action = 'risk.updated'", String::class.java, tenant,
        ).single()
        assertThat(details).contains("mitigation").doesNotContain("987654")
    }

    @Test
    fun `a cost below zero or above a thousand million is refused`() {
        rejected(mitigated(-5, null), "mitigationCostEur")
        rejected(mitigated(1_000_000_001, null), "mitigationCostEur")
    }

    @Test
    fun `the summary adds the estimates of the open risks only and counts those with and without one`() {
        registered(body(1000, 5000))
        registered(body(2000, 3000, treatment = "avoid"))
        registered(body())
        val archived = registered(body(100000, 200000))
        send("post", "$RISKS/$archived/archive", """{"version": 0, "reason": "O servidor já não existe."}""")
            .andExpect { status { isOk() } }
        val treated = registered(body(700000, 800000, treatment = "avoid"))
        send("post", "$RISKS/$treated/treated", """{"version": 0}""").andExpect { status { isOk() } }

        read(SUMMARY).andExpect {
            status { isOk() }
            jsonPath("$.minTotalEur") { value(3000) }
            jsonPath("$.maxTotalEur") { value(8000) }
            jsonPath("$.withEstimate") { value(2) }
            jsonPath("$.openRisks") { value(3) }
        }
    }

    @Test
    fun `the summary of an organization without estimates has no totals`() {
        registered(body())

        read(SUMMARY).andExpect {
            jsonPath("$.minTotalEur") { value(0) }
            jsonPath("$.maxTotalEur") { value(0) }
            jsonPath("$.withEstimate") { value(0) }
            jsonPath("$.openRisks") { value(1) }
        }
    }

    @Test
    fun `the summary never counts another organization's risks`() {
        val other = UUID.randomUUID()
        registered(body(1000, 5000))
        send("post", RISKS, body(40000, 90000), other).andExpect { status { isCreated() } }

        read(SUMMARY).andExpect { jsonPath("$.maxTotalEur") { value(5000) } }
        read(SUMMARY, tenant = other).andExpect { jsonPath("$.maxTotalEur") { value(90000) } }
    }

    @Test
    fun `the Designated Officer reads the summary only once the roadmap is validated`() {
        registered(body(1000, 5000))
        roadmap.unvalidate(tenant)
        try {
            read(SUMMARY, role = "responsible").andExpect {
                status { isConflict() }
                jsonPath("$.code") { value("ROADMAP_NOT_VALIDATED") }
            }
            read(SUMMARY).andExpect { status { isOk() } }
        } finally {
            roadmap.validate(tenant)
        }
        read(SUMMARY, role = "responsible").andExpect { status { isOk() }; jsonPath("$.maxTotalEur") { value(5000) } }
    }

    @Test
    fun `a caller without risk read gets 403 on the summary`() {
        read(SUMMARY, role = "analyst").andExpect { status { isForbidden() } }
    }
}
