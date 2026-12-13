package pt.alinha.riskassets.internal

import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Service
import org.springframework.transaction.support.TransactionOperations
import pt.alinha.core.aigateway.AiDraft
import pt.alinha.core.aigateway.AiGateway
import pt.alinha.core.aigateway.AiRiskScenarioRequest
import pt.alinha.core.aigateway.AiServiceUnavailableException
import pt.alinha.core.aigateway.AiTask
import pt.alinha.pluginapi.OrganizationProfileDescriber
import pt.alinha.riskassets.internal.persistence.AssetRepository
import java.time.Instant
import java.util.UUID

private val log = LoggerFactory.getLogger(RiskScenarioDraftService::class.java)

/** What the proposal was made from, in the words the person reads next to it. Only what was really sent. */
private const val BASIS_RISK = "o título, a vulnerabilidade e a descrição do risco"
private const val BASIS_ASSET = "o ativo associado"
private const val BASIS_PROFILE = "o setor e a dimensão da organização"

/**
 * `RiskScenarioDraft`: an AI proposal for one risk, shown to the person and stored nowhere (ADR 0011: ephemeral). The
 * amounts are the model's estimates in whole euros. [sources] is always empty: the proposal cites no legislation, and
 * [basedOn] says which of the risk's own data it was made from. Always labelled [aiGenerated] (AI Act).
 */
data class RiskScenarioDraftView(
    val scenario: String,
    val impactMinEur: Long,
    val impactMaxEur: Long,
    val mitigation: String,
    val mitigationCostEur: Long,
    val aiGenerated: Boolean,
    val requiresHumanReview: Boolean,
    val model: String,
    val promptVersion: String,
    val generatedAt: Instant,
    val sources: List<String>,
    val basedOn: List<String>,
)

/**
 * Asks the AI Gateway for a scenario, an impact range and a mitigation for a risk of the register, from the risk's own
 * data (title, vulnerability, description, the asset's name, type and criticality) and the organization's sector and size
 * when the organization plugin says them (through the plugin-api describer, absent means none).
 *
 * The draft is a proposal for a form: nothing is stored, the Compliance Engine never reads it (RNF05), and the person
 * saves what they choose with the ordinary risk update. Not transactional: the AI call must not hold a connection, so the
 * read and the provenance entry are two short transactions of their own (RNF04: the audit entry of provenance, RNF14,
 * never the text). The tenant comes from the risk read, which is filtered by it (RNF03).
 */
@Service
class RiskScenarioDraftService(
    private val risks: RiskService,
    private val assets: AssetRepository,
    private val gateway: AiGateway,
    private val profiles: ObjectProvider<OrganizationProfileDescriber>,
    private val tx: TransactionOperations,
) {
    fun draft(riskId: UUID): RiskScenarioDraftView {
        val (request, basis) = tx.execute { prepare(riskId) }!!
        val draft = try {
            gateway.draftRiskScenario(request)
        } catch (e: IllegalArgumentException) {
            // The gateway refuses a request that breaks the contract's limits: for the person, the same as an AI that did not answer.
            log.warn("Risk scenario not requested: {}", e.message)
            throw AiServiceUnavailableException(null, "invalid_request")
        }
        tx.executeWithoutResult { gateway.recordProvenance(draft, AiTask.RISK_SCENARIO, RISK_ENTITY_TYPE, riskId.toString()) }
        return viewOf(draft, basis)
    }

    private fun prepare(riskId: UUID): Pair<AiRiskScenarioRequest, List<String>> {
        val risk = risks.get(riskId)
        val asset = risk.assetId?.let { assets.findOneById(it) }
        val profile = profile()
        val request = AiRiskScenarioRequest(
            threat = risk.threat,
            vulnerability = risk.vulnerability,
            description = risk.description,
            assetName = asset?.name,
            assetType = asset?.type?.json,
            assetCriticality = asset?.criticality?.json,
            likelihood = risk.likelihood,
            impact = risk.impact,
            sector = profile?.sector,
            subsector = profile?.subsector,
            sizeClass = profile?.size?.name?.lowercase(),
        )
        val basis = listOfNotNull(BASIS_RISK, BASIS_ASSET.takeIf { asset != null }, BASIS_PROFILE.takeIf { profile != null })
        return request to basis
    }

    /** The organization's sector and size, or none: the proposal is made without them when the describer is absent or fails. */
    private fun profile() = try {
        profiles.ifAvailable?.describe()
    } catch (e: RuntimeException) {
        log.warn("The organization's profile could not be read for a risk scenario", e)
        null
    }

    private fun viewOf(draft: AiDraft, basis: List<String>): RiskScenarioDraftView {
        // The core's checks guarantee the proposal for this task; the draft of any other task is a bug here, not an AI outage.
        val proposal = checkNotNull(draft.riskScenario) { "the AI Gateway returned no risk scenario" }
        return RiskScenarioDraftView(
            scenario = proposal.scenario,
            impactMinEur = proposal.impactMinEur,
            impactMaxEur = proposal.impactMaxEur,
            mitigation = proposal.mitigation,
            mitigationCostEur = proposal.mitigationCostEur,
            aiGenerated = draft.aiGenerated,
            requiresHumanReview = draft.requiresHumanReview,
            model = draft.model,
            promptVersion = draft.promptVersion,
            generatedAt = draft.generatedAt,
            sources = draft.sources,
            basedOn = basis,
        )
    }
}
