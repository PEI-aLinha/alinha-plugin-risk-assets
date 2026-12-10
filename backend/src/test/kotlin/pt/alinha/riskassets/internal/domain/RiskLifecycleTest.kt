package pt.alinha.riskassets.internal.domain

import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import pt.alinha.riskassets.internal.domain.RiskStatus.ACCEPTED
import pt.alinha.riskassets.internal.domain.RiskStatus.ARCHIVED
import pt.alinha.riskassets.internal.domain.RiskStatus.IN_TREATMENT
import pt.alinha.riskassets.internal.domain.RiskStatus.OPEN
import pt.alinha.riskassets.internal.domain.RiskStatus.TREATED

class RiskLifecycleTest {

    @Test
    fun `the treatment sets the status of an open risk`() {
        assertThat(RiskLifecycle.fromTreatment(null)).isEqualTo(OPEN)
        assertThat(RiskLifecycle.fromTreatment(RiskTreatment.ACCEPT)).isEqualTo(ACCEPTED)
        assertThat(RiskLifecycle.fromTreatment(RiskTreatment.MITIGATE)).isEqualTo(IN_TREATMENT)
        assertThat(RiskLifecycle.fromTreatment(RiskTreatment.TRANSFER)).isEqualTo(IN_TREATMENT)
    }

    @Test
    fun `saving follows the treatment, keeps an archived risk and a treated one with the same treatment`() {
        assertThat(RiskLifecycle.onSave(OPEN, null, RiskTreatment.ACCEPT)).isEqualTo(ACCEPTED)
        assertThat(RiskLifecycle.onSave(ACCEPTED, RiskTreatment.ACCEPT, RiskTreatment.AVOID)).isEqualTo(IN_TREATMENT)
        assertThat(RiskLifecycle.onSave(ARCHIVED, null, RiskTreatment.ACCEPT)).isEqualTo(ARCHIVED)
        assertThat(RiskLifecycle.onSave(TREATED, RiskTreatment.AVOID, RiskTreatment.AVOID)).isEqualTo(TREATED)
        assertThat(RiskLifecycle.onSave(TREATED, RiskTreatment.AVOID, RiskTreatment.ACCEPT)).isEqualTo(ACCEPTED)
    }

    @Test
    fun `only an open risk with a treatment can be marked as treated`() {
        assertThat(RiskLifecycle.markTreated(IN_TREATMENT, RiskTreatment.MITIGATE)).isEqualTo(TREATED)
        assertThat(RiskLifecycle.markTreated(ACCEPTED, RiskTreatment.ACCEPT)).isEqualTo(TREATED)
        assertThatThrownBy { RiskLifecycle.markTreated(OPEN, null) }.isInstanceOf(InvalidRiskTransitionException::class.java)
        assertThatThrownBy { RiskLifecycle.markTreated(TREATED, RiskTreatment.AVOID) }
            .isInstanceOf(InvalidRiskTransitionException::class.java)
        assertThatThrownBy { RiskLifecycle.markTreated(ARCHIVED, RiskTreatment.AVOID) }
            .isInstanceOf(InvalidRiskTransitionException::class.java)
    }

    @Test
    fun `an archived risk cannot be archived again`() {
        assertThat(RiskLifecycle.archive(TREATED)).isEqualTo(ARCHIVED)
        assertThatThrownBy { RiskLifecycle.archive(ARCHIVED) }.isInstanceOf(InvalidRiskTransitionException::class.java)
    }

    @Test
    fun `reopening a closed risk follows the treatment again`() {
        assertThat(RiskLifecycle.reopen(ARCHIVED, null)).isEqualTo(OPEN)
        assertThat(RiskLifecycle.reopen(TREATED, RiskTreatment.MITIGATE)).isEqualTo(IN_TREATMENT)
        assertThatThrownBy { RiskLifecycle.reopen(OPEN, null) }.isInstanceOf(InvalidRiskTransitionException::class.java)
    }

    @Test
    fun `an archive reason has 10 to 500 characters, trimmed`() {
        assertThat(RiskLifecycle.archivedReason("  Servidor desativado  ")).isEqualTo(Validation.Valid("Servidor desativado"))
        assertThat(RiskLifecycle.archivedReason("curto")).isInstanceOf(Validation.Invalid::class.java)
        assertThat(RiskLifecycle.archivedReason(null)).isInstanceOf(Validation.Invalid::class.java)
        assertThat(RiskLifecycle.archivedReason("x".repeat(501))).isInstanceOf(Validation.Invalid::class.java)
    }
}
