package pt.alinha.riskassets.internal

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource
import pt.alinha.riskassets.internal.InventoryExport.Companion.criticalityLabel
import pt.alinha.riskassets.internal.InventoryExport.Companion.csvCell
import pt.alinha.riskassets.internal.InventoryExport.Companion.typeLabel
import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.Criticality

class InventoryExportCellTest {
    @ParameterizedTest(name = "[{0}] -> [{1}]")
    @CsvSource(
        delimiter = '|',
        value = [
            "Servidor ERP|\"Servidor ERP\"",
            "=1+1|\"'=1+1\"",
            "+351|\"'+351\"",
            "-5|\"'-5\"",
            "@SUM(A1)|\"'@SUM(A1)\"",
            "Diz \"olá\"|\"Diz \"\"olá\"\"\"",
            "a;b|\"a;b\"",
        ],
    )
    fun `quotes every cell and neutralises formulas`(value: String, expected: String) {
        assertEquals(expected, csvCell(value))
    }

    @org.junit.jupiter.api.Test
    fun `a tab or carriage return at the start is a formula trigger too`() {
        assertEquals("\"'\tx\"", csvCell("\tx"))
        assertEquals("\"'\rx\"", csvCell("\rx"))
        assertEquals("\"\"", csvCell(""))
    }

    @org.junit.jupiter.api.Test
    fun `every asset type and criticality has its own Portuguese label`() {
        val types = AssetType.entries.map(::typeLabel)
        val criticalities = Criticality.entries.map(::criticalityLabel)
        org.assertj.core.api.Assertions.assertThat(types).doesNotHaveDuplicates().allSatisfy { assertEquals(it.trim(), it) }
        org.assertj.core.api.Assertions.assertThat(criticalities).containsExactly("Baixa", "Média", "Alta")
    }
}
