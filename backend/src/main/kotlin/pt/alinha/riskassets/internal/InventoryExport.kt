package pt.alinha.riskassets.internal

import org.springframework.stereotype.Service
import org.springframework.transaction.annotation.Transactional
import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.Criticality
import pt.alinha.riskassets.internal.persistence.AssetRepository
import pt.alinha.riskassets.internal.persistence.CriticalServiceRepository

/**
 * The current organization's critical services and assets as one CSV file, for the CNCS (risk-assets#7,
 * Regulamento 756/2026). The format is in the contract (`GET /api/risk-assets/export`): `;`, CRLF, every cell quoted,
 * values in Portuguese, critical services first. The repositories are tenant-filtered (Hibernate), so nothing of
 * another organization can appear. A read: not audited.
 */
@Service
class InventoryExport(
    private val services: CriticalServiceRepository,
    private val assets: AssetRepository,
) {
    @Transactional(readOnly = true)
    fun csv(): String {
        val serviceRows = services.findAllByOrderByNameAscIdAsc().map { s ->
            listOf(SERVICE, s.name, "", s.description.orEmpty(), s.owner, CRITICALITY.getValue(s.criticality), "")
        }
        val assetRows = assets.findAllByOrderByNameAscIdAsc().map { a ->
            val supported = a.services.sortedWith(compareBy({ it.name }, { it.id })).joinToString(", ") { it.name }
            listOf(ASSET, a.name, TYPE.getValue(a.type), a.description.orEmpty(), a.owner, CRITICALITY.getValue(a.criticality), supported)
        }
        return (listOf(HEADER) + serviceRows + assetRows).joinToString(ROW_SEPARATOR) { row -> row.joinToString(";", transform = ::csvCell) }
    }

    companion object {
        const val FILENAME = "inventario-ativos.csv"
        private const val ROW_SEPARATOR = "\r\n"
        private const val SERVICE = "Serviço crítico"
        private const val ASSET = "Ativo"

        val HEADER = listOf(
            "Tipo de registo", "Nome", "Categoria", "Descrição", "Responsável", "Criticidade", "Serviços críticos suportados",
        )

        private val CRITICALITY = mapOf(Criticality.LOW to "Baixa", Criticality.MEDIUM to "Média", Criticality.HIGH to "Alta")

        private val TYPE = mapOf(
            AssetType.SERVER to "Servidor",
            AssetType.NETWORK to "Rede",
            AssetType.APPLICATION to "Aplicação",
            AssetType.DATABASE to "Base de dados",
            AssetType.EQUIPMENT to "Equipamento",
            AssetType.CLOUD_SERVICE to "Serviço na nuvem",
            AssetType.STORAGE to "Armazenamento",
            AssetType.OT_SYSTEM to "Sistema industrial (OT)",
            AssetType.OTHER to "Outro",
        )

        /** Characters that make a spreadsheet read a cell as a formula (OWASP CSV injection). */
        private val FORMULA_START = setOf('=', '+', '-', '@', '\t', '\r')

        /** One quoted cell; a value that a spreadsheet would run as a formula gets a leading `'` first. */
        fun csvCell(value: String): String {
            val safe = if (value.firstOrNull() in FORMULA_START) "'$value" else value
            return "\"" + safe.replace("\"", "\"\"") + "\""
        }
    }
}
