package pt.alinha.riskassets.internal

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test

class RiskLabelTest {
    @Test
    fun `uses the plain-language description when there is one`() {
        assertThat(riskLabel("Perder os dados dos clientes", "Ransomware")).isEqualTo("Perder os dados dos clientes")
    }

    @Test
    fun `falls back to the threat when the description is null`() {
        assertThat(riskLabel(null, "Ransomware")).isEqualTo("Ransomware")
    }

    @Test
    fun `falls back to the threat when the description is empty or blank`() {
        assertThat(riskLabel("", "Ransomware")).isEqualTo("Ransomware")
        assertThat(riskLabel("   \n", "Ransomware")).isEqualTo("Ransomware")
    }

    @Test
    fun `uses a placeholder when both are blank`() {
        assertThat(riskLabel(" ", "")).isEqualTo(UNNAMED_RISK)
        assertThat(riskLabel(null, null)).isEqualTo(UNNAMED_RISK)
    }
}
