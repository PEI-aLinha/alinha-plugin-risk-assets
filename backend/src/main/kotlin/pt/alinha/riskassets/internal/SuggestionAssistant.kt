package pt.alinha.riskassets.internal

import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantActionKind
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantActionSpec
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantEntity
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantParamSpec
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantRequestSpec
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.AssistantToolSpec
import pt.alinha.core.tenant.TenantContext
import pt.alinha.riskassets.internal.domain.ProfileSuggestionPlanner
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.domain.SuggestionKind
import pt.alinha.riskassets.internal.domain.SuggestionStatus
import pt.alinha.riskassets.internal.domain.SuggestionPlanner
import pt.alinha.riskassets.internal.persistence.IntegrationSuggestionEntity
import pt.alinha.riskassets.internal.persistence.IntegrationSuggestionRepository

/** Entity types of the two kinds of proposal: each is accepted and dismissed through a different endpoint. */
internal const val ASSET_SUGGESTION_ENTITY_TYPE = "asset_suggestion"
internal const val RISK_SUGGESTION_ENTITY_TYPE = "risk_suggestion"

private const val REFERENCE_MAX = 200
private val ASSET_READ_PERMISSION = AssistantPermissionSpec("asset", "read")
private val ASSET_CREATE = AssistantPermissionSpec("asset", "create")
private val RISK_EDIT = AssistantPermissionSpec("risk", "edit")

private val PROVIDER_LABEL = mapOf(
    SuggestionPlanner.CODE_REPOSITORY to "repositório de código",
    SuggestionPlanner.EXTERNAL_SURFACE to "superfície externa",
    ProfileSuggestionPlanner.SOURCE to "perfil da organização",
)

private fun IntegrationSuggestionEntity.entityType() =
    if (kind == SuggestionKind.ASSET) ASSET_SUGGESTION_ENTITY_TYPE else RISK_SUGGESTION_ENTITY_TYPE

/**
 * The proposals from the integrations and from the organization's profile still waiting for a decision (ADR 0023, alinha#17), as the suggestions page shows
 * them: asset proposals to who reads assets, risk proposals only to who reads the draft register (`risk:read-draft`).
 * A risk's level is the matrix's reading of the proposal's own likelihood and impact (deterministic, from the planner),
 * never a number of the model.
 */
@Component
class ListIntegrationSuggestionsTool(
    private val suggestions: IntegrationSuggestionRepository,
    private val matrix: RiskMatrix,
    private val tenants: TenantContext,
) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_integration_suggestions",
        label = "Sugestões das integrações e do perfil",
        description = "Lists the assets and risks proposed from the connected tools (code repository, external surface) " +
            "or from the organization's profile (sector and size, marked as general suggestions) that " +
            "nobody has accepted or dismissed yet, with the reason, the proposed level and the id to accept or dismiss " +
            "each one. Risk proposals can only be accepted after the asset proposal they are about.",
        permission = ASSET_READ_PERMISSION,
        params = listOf(
            AssistantParamSpec(
                "kind", AssistantParamType.ENUM, description = "Only proposals of this kind.", values = listOf("asset", "risk"),
            ),
            AssistantParamSpec(
                "limit", AssistantParamType.INTEGER,
                description = "How many items to return; $ASSISTANT_TOOL_MAX_ITEMS when absent.",
                minimum = 1, maximum = ASSISTANT_TOOL_MAX_ITEMS,
            ),
        ),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can("asset", "read") || !isCurrentTenant(tenants, caller)) return null
        val seeRisks = caller.can("risk", "read-draft")
        val kind = (args["kind"] as String?)?.let { SuggestionKind.valueOf(it.uppercase()) }
        val pending = suggestions.findAllByStatusOrderByCreatedAtAscIdAsc(SuggestionStatus.PROPOSED)
            .filter { (it.kind == SuggestionKind.ASSET || seeRisks) && (kind == null || it.kind == kind) }
        if (pending.isEmpty()) return null
        val shown = pending.take(args["limit"] as Int? ?: ASSISTANT_TOOL_MAX_ITEMS)
        return AssistantToolResult(
            listOf(AssistantFact("Sugestões pendentes", pending.size.toString())) + shown.map(::fact),
            shown.map { AssistantEntity(it.entityType(), it.id.toString(), it.title) },
        )
    }

    private fun fact(entity: IntegrationSuggestionEntity): AssistantFact {
        val origin = PROVIDER_LABEL[entity.sourceProvider] ?: entity.sourceProvider
        if (entity.kind == SuggestionKind.ASSET) {
            return AssistantFact(entity.title, "id: ${entity.id}; tipo: ativo; origem: $origin")
        }
        val level = matrix.levelOf((entity.likelihood ?: 1) * (entity.impact ?: 1))
        val asset = entity.assetKey?.let(suggestions::findOneByDedupeKey)
        val order = if (asset?.status == SuggestionStatus.PROPOSED) {
            "; aceitar primeiro o ativo ${asset.id}"
        } else {
            ""
        }
        return AssistantFact(
            entity.title,
            "id: ${entity.id}; tipo: risco; nível proposto: ${LEVEL_LABEL.getValue(level)} " +
                "(probabilidade ${entity.likelihood}, impacto ${entity.impact}); motivo: ${entity.threat}; " +
                "o que falha: ${entity.vulnerability}; origem: $origin$order",
        )
    }
}

private fun suggestionParam(entityType: String, description: String) = AssistantParamSpec(
    "suggestionId", AssistantParamType.STRING, required = true, label = "Sugestão", maxLength = REFERENCE_MAX,
    entity = entityType, description = description,
)

/**
 * Deciding on a proposal from the integrations, through the suggestions' own endpoints and permissions (the same as
 * creating the thing by hand). The assistant only proposes the card: nothing is created until the person confirms.
 * Two kinds, so four actions: an asset and a risk proposal are decided by different endpoints with different permissions.
 */
@Component
class SuggestionAssistantActions : AssistantActionProvider {
    override fun actions() = listOf(
        decision("accept-asset-suggestion", "assets", "accept", ASSET_SUGGESTION_ENTITY_TYPE, ASSET_CREATE,
            "Aceitar um ativo sugerido", "Adds an asset proposed by an integration to the inventory.",
            "Aceitar a sugestão do ativo «{suggestionId}»."),
        decision("dismiss-asset-suggestion", "assets", "dismiss", ASSET_SUGGESTION_ENTITY_TYPE, ASSET_CREATE,
            "Descartar um ativo sugerido", "Dismisses an asset proposed by an integration; it is not proposed again.",
            "Descartar a sugestão do ativo «{suggestionId}»."),
        decision("accept-risk-suggestion", "risks", "accept", RISK_SUGGESTION_ENTITY_TYPE, RISK_EDIT,
            "Aceitar um risco sugerido",
            "Registers a risk proposed by an integration, with the level the proposal carries. Only after the asset " +
                "proposal it is about was accepted.",
            "Aceitar a sugestão do risco «{suggestionId}»."),
        decision("dismiss-risk-suggestion", "risks", "dismiss", RISK_SUGGESTION_ENTITY_TYPE, RISK_EDIT,
            "Descartar um risco sugerido", "Dismisses a risk proposed by an integration; it is not proposed again.",
            "Descartar a sugestão do risco «{suggestionId}»."),
    )

    private fun decision(
        id: String, path: String, verb: String, entityType: String, permission: AssistantPermissionSpec,
        label: String, description: String, summary: String,
    ) = AssistantActionSpec(
        id = id,
        kind = AssistantActionKind.WRITE,
        label = label,
        description = "$description Take the id from list_integration_suggestions.",
        permission = permission,
        request = AssistantRequestSpec("POST", "/risk-assets/suggestions/$path/{suggestionId}/$verb"),
        params = listOf(suggestionParam(entityType, "Id of the proposal. Look it up with list_integration_suggestions first.")),
        summary = summary,
    )
}
