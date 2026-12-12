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

    private fun stored(input: RiskInput) = (RiskValidator.validate(input, matrix) as Validation.Valid).value

    private fun errorsOf(input: RiskInput, stored: RiskData?) =
        (RiskValidator.validate(input, matrix, stored = stored) as? Validation.Invalid)?.errors?.map { it.field }.orEmpty()

    @Test
    fun `a risk mitigated before actions were required keeps its treatment without links (alinha#239)`() {
        val legacy = stored(valid).copy(treatment = RiskTreatment.MITIGATE, actionIds = emptySet())

        assertThat(errorsOf(valid.copy(treatment = "mitigate", plainLanguage = "Outra frase"), legacy)).isEmpty()
    }

    @Test
    fun `a mitigated risk cannot drop its last link`() {
        val linked = stored(valid).copy(treatment = RiskTreatment.MITIGATE, actionIds = setOf(UUID.randomUUID()))

        assertThat(errorsOf(valid.copy(treatment = "mitigate"), linked)).containsExactly("actionIds")
    }

    @Test
    fun `changing the treatment to mitigate needs a link, even on an old risk`() {
        assertThat(errorsOf(valid.copy(treatment = "mitigate"), stored(valid))).containsExactly("actionIds")
    }

    @Test
    fun `the threat needs 5 characters and an acceptance justification 10, as in the prototype`() {
        assertThat(errorsOf(valid.copy(threat = " Fogo ", treatment = "accept", acceptanceJustification = "Caro dema"), null))
            .containsExactly("threat", "acceptanceJustification")
        assertThat(errorsOf(valid.copy(threat = "Fogos", treatment = "accept", acceptanceJustification = "Caro demais"), null)).isEmpty()
    }

    @Test
    fun `shorter texts saved before the minimum stay valid while unchanged`() {
        val old = stored(valid).copy(threat = "Fogo", treatment = RiskTreatment.ACCEPT, acceptanceJustification = "Caro")
        val unchanged = valid.copy(threat = "Fogo", treatment = "accept", acceptanceJustification = "Caro", impact = 3)

        assertThat(errorsOf(unchanged, old)).isEmpty()
        assertThat(errorsOf(unchanged.copy(threat = "Gelo"), old)).containsExactly("threat")
    }

    @Test
    fun `a proposed action counts as the link a mitigated risk needs`() {
        val risk = stored(valid.copy(treatment = "mitigate", proposedActions = listOf("  Separar cópias  ", "Separar cópias", " ")))

        assertThat(risk.proposedActions).containsExactly("Separar cópias")
        assertThat(risk.actionIds).isEmpty()
    }

    @Test
    fun `proposals need 5 characters, a mitigated risk, and count towards the limit`() {
        assertThat(errorsOf(valid.copy(treatment = "mitigate", proposedActions = listOf("Fogo")), null))
            .containsExactly("proposedActions")
        assertThat(errorsOf(valid.copy(proposedActions = listOf("Separar cópias")), null)).containsExactly("actionIds")
        val full = List(LINKED_ACTIONS_MAX) { UUID.randomUUID() }
        assertThat(errorsOf(valid.copy(treatment = "mitigate", actionIds = full, proposedActions = listOf("Separar cópias")), null))
            .containsExactly("actionIds")
    }

    @Test
    fun `the same proposal in another case is proposed once`() {
        val risk = stored(valid.copy(treatment = "mitigate", proposedActions = listOf("Ativar MFA", "ativar mfa ")))

        assertThat(risk.proposedActions).containsExactly("Ativar MFA")
    }

    @Test
    fun `keeps the description, the review period and the residual risk`() {
        val risk = (RiskValidator.validate(
            valid.copy(description = "  Cópias no mesmo disco  ", reviewMonths = 6, residualLikelihood = 1, residualImpact = 2),
            matrix,
        ) as Validation.Valid).value
        assertThat(risk.description).isEqualTo("Cópias no mesmo disco")
        assertThat(risk.reviewMonths).isEqualTo(6)
        assertThat(risk.residualScore).isEqualTo(2)
    }

    @Test
    fun `refuses a long description and a review period not offered`() {
        assertThat(errorsOf(valid.copy(description = "x".repeat(2001)))).containsExactly("description")
        assertThat(errorsOf(valid.copy(reviewMonths = 4))).containsExactly("reviewMonths")
    }

    @Test
    fun `the residual risk needs both values, on the scale, and never above the current risk`() {
        assertThat(errorsOf(valid.copy(residualLikelihood = 1))).containsExactly("residualLikelihood")
        assertThat(errorsOf(valid.copy(residualImpact = 1))).containsExactly("residualLikelihood")
        assertThat(errorsOf(valid.copy(residualLikelihood = 9, residualImpact = 1))).containsExactly("residualLikelihood")
        val above = RiskValidator.validate(valid.copy(residualLikelihood = 3, residualImpact = 3), matrix) as Validation.Invalid
        assertThat(above.errors.single().message).startsWith("O risco residual não pode ser maior")
        assertThat(RiskValidator.validate(valid.copy(residualLikelihood = 3, residualImpact = 2), matrix))
            .isInstanceOf(Validation.Valid::class.java)
    }

    @Test
    fun `a residual value saved under an older scale may be sent back unchanged`() {
        val stored = RiskData(null, "Ransomware", null, 9, 4, null, null, residualLikelihood = 9, residualImpact = 1)
        val input = valid.copy(likelihood = 9, impact = 4, residualLikelihood = 9, residualImpact = 1)
        assertThat(RiskValidator.validate(input, matrix, stored = stored)).isInstanceOf(Validation.Valid::class.java)
    }

    @Test
    fun `the exposure estimate needs both values, whole euros up to a thousand million, minimum not above maximum`() {
        assertThat(errorsOf(valid.copy(exposureMinEur = 5))).containsExactly("exposureMaxEur")
        assertThat(errorsOf(valid.copy(exposureMaxEur = 5))).containsExactly("exposureMinEur")
        assertThat(errorsOf(valid.copy(exposureMinEur = 9, exposureMaxEur = 5))).containsExactly("exposureMaxEur")
        assertThat(errorsOf(valid.copy(exposureMinEur = -1, exposureMaxEur = 5))).containsExactly("exposureMinEur")
        assertThat(errorsOf(valid.copy(exposureMinEur = 0, exposureMaxEur = 1_000_000_001))).containsExactly("exposureMaxEur")
        val risk = (RiskValidator.validate(valid.copy(exposureMinEur = 0, exposureMaxEur = 1_000_000_000), matrix) as Validation.Valid).value
        assertThat(risk.exposureMaxEur).isEqualTo(1_000_000_000)
    }

    @Test
    fun `the cost and date of a mitigation are kept for a mitigated risk only, the cost in whole euros up to a thousand million`() {
        val mitigated = valid.copy(treatment = "mitigate", actionIds = listOf(UUID.randomUUID()))
        val day = java.time.LocalDate.parse("2027-03-31")

        val kept = (RiskValidator.validate(mitigated.copy(mitigationCostEur = 4500, mitigationDueOn = day), matrix) as Validation.Valid).value
        assertThat(kept.mitigationCostEur).isEqualTo(4500)
        assertThat(kept.mitigationDueOn).isEqualTo(day)

        // Another treatment drops them, as the justification is dropped, instead of failing a field the form no longer shows.
        val accepted = (RiskValidator.validate(valid.copy(treatment = "accept", acceptanceJustification = "O custo é maior", mitigationCostEur = 4500, mitigationDueOn = day), matrix) as Validation.Valid).value
        assertThat(accepted.mitigationCostEur).isNull()
        assertThat(accepted.mitigationDueOn).isNull()

        assertThat(errorsOf(mitigated.copy(mitigationCostEur = -1))).containsExactly("mitigationCostEur")
        assertThat(errorsOf(mitigated.copy(mitigationCostEur = 1_000_000_001))).containsExactly("mitigationCostEur")
        assertThat(RiskValidator.validate(mitigated.copy(mitigationCostEur = 0), matrix)).isInstanceOf(Validation.Valid::class.java)
    }
}
