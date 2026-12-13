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
        val serviceList = services.findAllByOrderByNameAscIdAsc()
        val serviceRows = serviceList.map { s ->
            listOf(SERVICE, s.name, "", s.description.orEmpty(), s.owner, criticalityLabel(s.criticality), "")
        }
        // The supported services follow the service rows' order (the database's collation), not Kotlin's String order,
        // so "Águas" comes before "Zona" in both places.
        val position = serviceList.withIndex().associate { (index, s) -> s.id to index }
        val assetRows = assets.findAllByOrderByNameAscIdAsc().map { a ->
            val supported = a.services.sortedBy { position[it.id] ?: Int.MAX_VALUE }.joinToString(", ") { it.name }
            listOf(ASSET, a.name, typeLabel(a.type), a.description.orEmpty(), a.owner, criticalityLabel(a.criticality), supported)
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

        /** Exhaustive on purpose: a new criticality without a Portuguese label does not compile. */
        internal fun criticalityLabel(criticality: Criticality): String = when (criticality) {
            Criticality.LOW -> "Baixa"
            Criticality.MEDIUM -> "Média"
            Criticality.HIGH -> "Alta"
        }

        /** Exhaustive on purpose: a new asset type without a Portuguese label does not compile. */
        internal fun typeLabel(type: AssetType): String = when (type) {
            AssetType.SERVER -> "Servidor"
            AssetType.NETWORK -> "Rede"
            AssetType.APPLICATION -> "Aplicação"
            AssetType.DATABASE -> "Base de dados"
            AssetType.EQUIPMENT -> "Equipamento"
            AssetType.CLOUD_SERVICE -> "Serviço na nuvem"
            AssetType.STORAGE -> "Armazenamento"
            AssetType.OT_SYSTEM -> "Sistema industrial (OT)"
            AssetType.VENDOR -> "Fornecedor"
            AssetType.OTHER -> "Outro"
        }

        /** Characters that make a spreadsheet read a cell as a formula (OWASP CSV injection). */
        private val FORMULA_START = setOf('=', '+', '-', '@', '\t', '\r')

        /** One quoted cell; a value that a spreadsheet would run as a formula gets a leading `'` first. */
        fun csvCell(value: String): String {
            val safe = if (value.firstOrNull() in FORMULA_START) "'$value" else value
            return "\"" + safe.replace("\"", "\"\"") + "\""
        }
    }
}
