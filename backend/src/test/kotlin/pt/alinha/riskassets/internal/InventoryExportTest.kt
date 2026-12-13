package pt.alinha.riskassets.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc
import org.springframework.jdbc.core.JdbcTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.servlet.MockMvc
import org.springframework.test.web.servlet.get
import java.nio.charset.StandardCharsets
import java.util.UUID

private const val EXPORT = "/api/risk-assets/export"
private val BOM = byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte())

/** The CSV for the CNCS (risk-assets#7): its columns, the organization's records only, formula-safe cells, permissions. */
@SpringBootTest(classes = [RiskAssetsTestApplication::class])
@AutoConfigureMockMvc
class InventoryExportTest {
    companion object {
        @DynamicPropertySource
        @JvmStatic
        fun properties(registry: DynamicPropertyRegistry) = RiskAssetsDatabase.register(registry)
    }

    @Autowired private lateinit var mvc: MockMvc
    @Autowired private lateinit var jdbc: JdbcTemplate

    private fun exportAs(token: String, tenant: UUID? = null): ByteArray =
        mvc.get(EXPORT) {
            header("Authorization", "Bearer $token")
            if (tenant != null) header("X-Alinha-Tenant", tenant.toString())
        }.andExpect {
            status { isOk() }
            header { string("Content-Type", "text/csv;charset=UTF-8") }
            header { string("Content-Disposition", "attachment; filename=\"inventario-ativos.csv\"") }
        }.andReturn().response.contentAsByteArray

    /** The rows without the BOM, split on CRLF. */
    private fun rows(body: ByteArray): List<String> {
        assertThat(body.copyOfRange(0, 3)).isEqualTo(BOM)
        return String(body.copyOfRange(3, body.size), StandardCharsets.UTF_8).split("\r\n")
    }

    @Test
    fun `the header row, then the critical services and then the assets, by name, in Portuguese`() {
        val tenant = UUID.randomUUID()
        val token = bearer("responsible", tenant)
        val billing = mvc.createService(token, name = "Faturação")
        val shop = mvc.createService(token, name = "Loja online", criticality = "medium")
        mvc.createAsset(token, name = "Servidor ERP", type = "server", serviceIds = listOf(shop, billing))
        mvc.createAsset(token, name = "Base de dados de clientes", type = "database", criticality = "low")

        assertThat(rows(exportAs(token))).containsExactly(
            "\"Tipo de registo\";\"Nome\";\"Categoria\";\"Descrição\";\"Responsável\";\"Criticidade\";\"Serviços críticos suportados\"",
            "\"Serviço crítico\";\"Faturação\";\"\";\"\";\"Ana Costa\";\"Alta\";\"\"",
            "\"Serviço crítico\";\"Loja online\";\"\";\"\";\"Ana Costa\";\"Média\";\"\"",
            "\"Ativo\";\"Base de dados de clientes\";\"Base de dados\";\"\";\"Rui\";\"Baixa\";\"\"",
            "\"Ativo\";\"Servidor ERP\";\"Servidor\";\"\";\"Rui\";\"Alta\";\"Faturação, Loja online\"",
        )
    }

    @Test
    fun `a vendor is exported in the Fornecedor category`() {
        val token = bearer("responsible", UUID.randomUUID())
        mvc.createAsset(token, name = "Fornecedor de TI", type = "vendor", nextReviewOn = "2027-03-01")

        assertThat(rows(exportAs(token)).last()).isEqualTo("\"Ativo\";\"Fornecedor de TI\";\"Fornecedor\";\"\";\"Rui\";\"Alta\";\"\"")
    }

    @Test
    fun `only the current organization's services and assets are exported`() {
        val tenantA = UUID.randomUUID()
        val tenantB = UUID.randomUUID()
        mvc.createAsset(bearer("responsible", tenantA), name = "Portátil da Ana", serviceIds = listOf(mvc.createService(bearer("responsible", tenantA), name = "Contabilidade")))
        mvc.createAsset(bearer("responsible", tenantB), name = "Router da outra empresa")

        val a = rows(exportAs(bearer("responsible", tenantA))).joinToString("\n")
        val b = rows(exportAs(bearer("responsible", tenantB))).joinToString("\n")

        assertThat(a).contains("Portátil da Ana", "Contabilidade").doesNotContain("Router da outra empresa")
        assertThat(b).contains("Router da outra empresa").doesNotContain("Portátil da Ana", "Contabilidade")
    }

    @Test
    fun `a value a spreadsheet would run as a formula is escaped, and quotes are doubled`() {
        val token = bearer("responsible", UUID.randomUUID())
        mvc.createService(token, name = "=HYPERLINK(\\\"http://x\\\")")
        mvc.createAsset(token, name = "+351 Central", criticality = "low")
        mvc.createAsset(token, name = "-Router")
        mvc.createAsset(token, name = "@Portal")

        val cells = rows(exportAs(token)).drop(1).map { it.split(";")[1] }

        assertThat(cells).containsExactlyInAnyOrder(
            "\"'=HYPERLINK(\"\"http://x\"\")\"",
            "\"'+351 Central\"",
            "\"'-Router\"",
            "\"'@Portal\"",
        )
    }

    @Test
    fun `the supported services follow the order of the service rows`() {
        val token = bearer("responsible", UUID.randomUUID())
        val zona = mvc.createService(token, name = "Zona industrial")
        val aguas = mvc.createService(token, name = "Águas")
        mvc.createAsset(token, name = "Servidor ERP", serviceIds = listOf(zona, aguas))

        val rows = rows(exportAs(token))
        val serviceOrder = rows.filter { it.startsWith("\"Serviço crítico\"") }.map { it.split(";")[1].trim('"') }
        val supported = rows.single { it.startsWith("\"Ativo\"") }.split(";")[6].trim('"')

        assertThat(supported).isEqualTo(serviceOrder.joinToString(", "))
    }

    @Test
    fun `a description with a separator, a line break, quotes or a formula stays in its own cell`() {
        val token = bearer("responsible", UUID.randomUUID())
        mvc.createAsset(token, name = "Portátil", description = "Linha 1\nLinha 2; com \"aspas\"")
        mvc.createAsset(token, name = "Router", description = "=SOMA(A1:A9)")

        val assets = rows(exportAs(token)).drop(1)

        assertThat(assets).containsExactly(
            "\"Ativo\";\"Portátil\";\"Servidor\";\"Linha 1\nLinha 2; com \"\"aspas\"\"\";\"Rui\";\"Alta\";\"\"",
            "\"Ativo\";\"Router\";\"Servidor\";\"'=SOMA(A1:A9)\";\"Rui\";\"Alta\";\"\"",
        )
    }

    @Test
    fun `an empty inventory is the header row only`() {
        assertThat(rows(exportAs(bearer("responsible", UUID.randomUUID())))).hasSize(1)
    }

    @Test
    fun `exporting is a read and writes no audit entry`() {
        val tenant = UUID.randomUUID()
        val token = bearer("responsible", tenant)
        mvc.createService(token)
        val before = jdbc.queryForObject("select count(*) from audit.audit_event where tenant_id = ?", Long::class.java, tenant)

        exportAs(token)

        assertThat(jdbc.queryForObject("select count(*) from audit.audit_event where tenant_id = ?", Long::class.java, tenant))
            .isEqualTo(before)
    }

    @ParameterizedTest(name = "{0} -> {1}")
    @CsvSource("responsible,200", "analyst,200", "consultant,200", "registrant,403")
    fun `the same permission as the inventory list`(role: String, expected: Int) {
        val tenant = UUID.randomUUID()
        // A real registrant has no organization yet, so its token carries no tenant at all.
        val token = if (role == "registrant") "registrant.${UUID.randomUUID()}" else bearer(role, tenant)
        mvc.get(EXPORT) {
            header("Authorization", "Bearer $token")
            if (role == "consultant") header("X-Alinha-Tenant", tenant.toString())
        }.andExpect { status { isEqualTo(expected) } }
    }
}
