package pt.alinha.riskassets.internal.domain

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.util.UUID

class RiskValidatorTest {
    private val matrix = RiskMatrix()
    private val valid = RiskInput(threat = "  Ransomware cifra o servidor  ", vulnerability = "  ", likelihood = 3, impact = 2)

    private fun errorsOf(input: RiskInput) =
        (RiskValidator.validate(input, matrix) as Validation.Invalid).errors.map { it.field }

    @Test
    fun `trims text and drops a blank vulnerability`() {
        val risk = (RiskValidator.validate(valid, matrix) as Validation.Valid).value
        assertThat(risk.threat).isEqualTo("Ransomware cifra o servidor")
        assertThat(risk.vulnerability).isNull()
        assertThat(risk.score).isEqualTo(6)
    }

    @Test
    fun `reads the treatment in the contract's lowercase`() {
        val risk = (RiskValidator.validate(valid.copy(treatment = "transfer"), matrix) as Validation.Valid).value
        assertThat(risk.treatment).isEqualTo(RiskTreatment.TRANSFER)
    }

    @Test
    fun `keeps the asset and the owner`() {
        val asset = UUID.randomUUID()
        val owner = UUID.randomUUID()
        val risk = (RiskValidator.validate(valid.copy(assetId = asset, ownerId = owner), matrix) as Validation.Valid).value
        assertThat(risk.assetId).isEqualTo(asset)
        assertThat(risk.ownerId).isEqualTo(owner)
    }

    @Test
    fun `an accepted risk needs a justification`() {
        assertThat(errorsOf(valid.copy(treatment = "accept"))).containsExactly("acceptanceJustification")
        assertThat(errorsOf(valid.copy(treatment = "accept", acceptanceJustification = "   "))).containsExactly("acceptanceJustification")
        assertThat(errorsOf(valid.copy(treatment = "accept", acceptanceJustification = "x".repeat(1001))))
            .containsExactly("acceptanceJustification")
        val risk = (RiskValidator.validate(valid.copy(treatment = "accept", acceptanceJustification = "  Custo alto  "), matrix) as Validation.Valid).value
        assertThat(risk.acceptanceJustification).isEqualTo("Custo alto")
    }

    @Test
    fun `a justification is dropped with any other treatment`() {
        val mitigated = (RiskValidator.validate(valid.copy(treatment = "mitigate", acceptanceJustification = "Já não", actionIds = listOf(UUID.randomUUID())), matrix) as Validation.Valid).value
        assertThat(mitigated.acceptanceJustification).isNull()
        val undecided = (RiskValidator.validate(valid.copy(acceptanceJustification = "x".repeat(2000)), matrix) as Validation.Valid).value
        assertThat(undecided.acceptanceJustification).isNull()
    }

    @Test
    fun `keeps the plain-language sentence, trimmed, up to its limit`() {
        val risk = (RiskValidator.validate(valid.copy(plainLanguage = "  Um vírus pode parar a produção.  "), matrix) as Validation.Valid).value
        assertThat(risk.plainLanguage).isEqualTo("Um vírus pode parar a produção.")
        assertThat((RiskValidator.validate(valid.copy(plainLanguage = " "), matrix) as Validation.Valid).value.plainLanguage).isNull()
        assertThat(errorsOf(valid.copy(plainLanguage = "x".repeat(301)))).containsExactly("plainLanguage")
    }

    @Test
    fun `reports every missing field at once`() {
        assertThat(errorsOf(RiskInput())).containsExactly("threat", "likelihood", "impact")
    }

    @Test
    fun `refuses values off the scale`() {
        assertThat(errorsOf(valid.copy(likelihood = 4, impact = 0))).containsExactly("likelihood", "impact")
    }

    @Test
    fun `refuses an unknown treatment, and the enum name in uppercase`() {
        assertThat(errorsOf(valid.copy(treatment = "ignore"))).containsExactly("treatment")
        assertThat(errorsOf(valid.copy(treatment = "MITIGATE"))).containsExactly("treatment")
    }

    @Test
    fun `keeps stored values the current scale no longer has, but refuses new ones`() {
        val stored = RiskData(null, "Ransomware", null, likelihood = 5, impact = 4, treatment = null, ownerId = null)

        // The 3x3 default after a 5x5: the risk can still be edited with its old values...
        val kept = RiskValidator.validate(valid.copy(likelihood = 5, impact = 4, treatment = "accept", acceptanceJustification = "Custo maior do que o impacto"), matrix, stored = stored)
        assertThat((kept as Validation.Valid).value.treatment).isEqualTo(RiskTreatment.ACCEPT)
        // ...but moving to another value off the scale is refused.
        assertThat((RiskValidator.validate(valid.copy(likelihood = 4, impact = 4), matrix, stored = stored) as Validation.Invalid)
            .errors.map { it.field }).containsExactly("likelihood")
    }

    @Test
    fun `refuses text that is too long`() {
        assertThat(errorsOf(valid.copy(threat = "a".repeat(THREAT_MAX + 1), vulnerability = "b".repeat(VULNERABILITY_MAX + 1))))
            .containsExactly("threat", "vulnerability")
    }

    @Test
    fun `a mitigated risk needs at least one roadmap action`() {
        assertThat(errorsOf(valid.copy(treatment = "mitigate"))).containsExactly("actionIds")
        assertThat(errorsOf(valid.copy(treatment = "mitigate", actionIds = emptyList()))).containsExactly("actionIds")
    }

    @Test
    fun `only a mitigated risk links roadmap actions`() {
        val action = listOf(UUID.randomUUID())
        assertThat(errorsOf(valid.copy(treatment = "accept", acceptanceJustification = "Custo alto", actionIds = action)))
            .containsExactly("actionIds")
        assertThat(errorsOf(valid.copy(actionIds = action))).containsExactly("actionIds")
    }

    @Test
    fun `drops repeated actions and refuses more than the limit`() {
        val action = UUID.randomUUID()
        val risk = (RiskValidator.validate(valid.copy(treatment = "mitigate", actionIds = listOf(action, action)), matrix) as Validation.Valid).value
        assertThat(risk.actionIds).containsExactly(action)
        val many = List(LINKED_ACTIONS_MAX + 1) { UUID.randomUUID() }
        assertThat(errorsOf(valid.copy(treatment = "mitigate", actionIds = many))).containsExactly("actionIds")
    }
}
