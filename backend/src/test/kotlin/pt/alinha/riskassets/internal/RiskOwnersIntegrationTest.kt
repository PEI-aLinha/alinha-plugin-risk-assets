package pt.alinha.riskassets.internal

import com.jayway.jsonpath.JsonPath
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.ResultActionsDsl
import org.springframework.test.web.servlet.get
import org.springframework.test.web.servlet.post
import org.springframework.test.web.servlet.put
import java.util.UUID

private const val RISKS = "/api/risk-assets/risks"
private const val OWNERS = "/api/risk-assets/risk-owners"

/** Who may own a risk (`GET /risk-owners`) and the `ownerId` check on writes (risk-assets#5). */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class RiskOwnersIntegrationTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var membership: FakeMembership
    @Autowired private lateinit var directory: FakeUserDirectory

    private lateinit var tenant: UUID
    private val rui = UUID.randomUUID()
    private val pedro = UUID.randomUUID()

    @BeforeEach
    fun newOrganization() {
        tenant = UUID.randomUUID()
        membership.add(tenant, rui.toString(), "Rui Silva", role = "responsible")
        membership.add(tenant, pedro.toString(), null, email = "pedro@empresa.pt")
        directory.name(rui.toString(), "Rui Silva")
        directory.name(pedro.toString(), "Utilizador sem nome")
    }

    @AfterEach
    fun providerBack() {
        membership.failing = false
        directory.reset()
    }

    private fun token(role: String, tenant: UUID) = "Bearer $role.${UUID.randomUUID()}.$tenant"

    private fun body(ownerId: UUID?, threat: String = "Ransomware no servidor", version: Long? = null) = """
        {${version?.let { "\"version\": $it," } ?: ""} "threat": "$threat", "likelihood": 2, "impact": 3,
         "ownerId": ${ownerId?.let { "\"$it\"" } ?: "null"}}
    """.trimIndent()

    private fun read(path: String, role: String = "consultant", tenant: UUID = this.tenant): ResultActionsDsl =
        mvc.get(path) {
            header("Authorization", token(role, tenant))
            if (role == "consultant") header("X-Alinha-Tenant", tenant)
        }

    private fun register(body: String): ResultActionsDsl = mvc.post(RISKS) {
        header("Authorization", token("consultant", tenant))
        header("X-Alinha-Tenant", tenant)
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun update(id: String, body: String): ResultActionsDsl = mvc.put("$RISKS/$id") {
        header("Authorization", token("consultant", tenant))
        header("X-Alinha-Tenant", tenant)
        contentType = MediaType.APPLICATION_JSON
        content = body
    }

    private fun registeredId(ownerId: UUID?): String =
        JsonPath.read(register(body(ownerId)).andExpect { status { isCreated() } }.andReturn().response.contentAsString, "$.id")

    @Test
    fun `the consultant lists the organization's people, with a name and no email`() {
        read(OWNERS).andExpect {
            status { isOk() }
            jsonPath("$.length()") { value(2) }
            jsonPath("$[0].id") { value(rui.toString()) }
            jsonPath("$[0].name") { value("Rui Silva") }
            // No name: the core's neutral label, never the email (least privilege: a consultant with only risk:read).
            jsonPath("$[1].name") { value("Utilizador sem nome") }
            jsonPath("$[1].email") { doesNotExist() }
            jsonPath("$[1].role") { doesNotExist() }
        }
    }

    @Test
    fun `names come from the core's user directory, as everywhere else in the app (alinha#204)`() {
        directory.name(rui.toString(), "Rui Silva Costa")

        read(OWNERS).andExpect {
            status { isOk() }
            jsonPath("$[0].name") { value("Rui Silva Costa") }
        }
    }

    @Test
    fun `an empty organization needs no names`() {
        read(OWNERS, tenant = UUID.randomUUID()).andExpect { status { isOk() } }
        assertThat(directory.calls).isZero()
    }

    @Test
    fun `when the names cannot be read the consultant is told to try again`() {
        directory.failing = true

        read(OWNERS).andExpect {
            status { isServiceUnavailable() }
            jsonPath("$.code") { value("IDENTITY_UNAVAILABLE") }
        }
    }

    @Test
    fun `the list holds only the current organization's people`() {
        read(OWNERS, tenant = UUID.randomUUID()).andExpect { status { isOk() }; jsonPath("$.length()") { value(0) } }
    }

    @Test
    fun `the Designated Officer reads the owners and an analyst does not`() {
        read(OWNERS, role = "responsible").andExpect { status { isOk() } }
        read(OWNERS, role = "analyst").andExpect { status { isForbidden() } }
    }

    @Test
    fun `a risk is given to a member of the organization`() {
        register(body(rui)).andExpect { status { isCreated() }; jsonPath("$.ownerId") { value(rui.toString()) } }
    }

    @Test
    fun `someone outside the organization cannot own a risk, and every error is reported at once`() {
        val response = register(body(UUID.randomUUID(), threat = " ")).andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.code") { value("VALIDATION_FAILED") }
        }.andReturn().response.contentAsString
        assertThat(JsonPath.read<List<String>>(response, "$.errors[*].field")).containsExactlyInAnyOrder("ownerId", "threat")
    }

    @Test
    fun `a new owner on update must be a member`() {
        val id = registeredId(rui)

        update(id, body(UUID.randomUUID(), version = 0)).andExpect {
            status { isUnprocessableContent() }
            jsonPath("$.errors[0].field") { value("ownerId") }
            jsonPath("$.errors[0].message") { value("Escolha uma pessoa da organização.") }
        }
    }

    @Test
    fun `an owner who left may be sent back unchanged`() {
        val gone = UUID.randomUUID()
        membership.add(tenant, gone.toString(), "Ana")
        val id = registeredId(gone)
        membership.reset(tenant) // Ana leaves; nobody else is left either

        update(id, body(gone, threat = "Ransomware no servidor de produção", version = 0)).andExpect {
            status { isOk() }
            jsonPath("$.ownerId") { value(gone.toString()) }
        }
    }

    @Test
    fun `a stale form is a conflict, with the register's own message, before the owner is checked`() {
        val id = registeredId(rui)
        update(id, body(rui, threat = "Primeira", version = 0)).andExpect { status { isOk() } }

        update(id, body(UUID.randomUUID(), version = 0)).andExpect {
            status { isConflict() }
            jsonPath("$.code") { value("VERSION_CONFLICT") }
            jsonPath("$.detail") { value("O risco foi alterado entretanto. Recarregue a página e volte a fazer as alterações.") }
        }
    }

    @Test
    fun `a risk id that is not a UUID is not found, with the register's own answer`() {
        read("$RISKS/not-a-uuid").andExpect {
            status { isNotFound() }
            jsonPath("$.code") { value("RISK_NOT_FOUND") }
        }
    }

    @Test
    fun `when the identity provider fails the consultant is told to try again`() {
        membership.failing = true

        read(OWNERS).andExpect {
            status { isServiceUnavailable() }
            jsonPath("$.code") { value("IDENTITY_UNAVAILABLE") }
            jsonPath("$.detail") { value("Não foi possível obter as pessoas da organização agora. Tente novamente dentro de alguns minutos.") }
        }
        // A risk with no owner needs no call to the identity provider.
        register(body(null)).andExpect { status { isCreated() } }
    }
}
