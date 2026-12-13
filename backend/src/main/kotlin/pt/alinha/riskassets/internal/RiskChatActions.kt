package pt.alinha.riskassets.internal

import org.springframework.stereotype.Component
import pt.alinha.core.aigateway.AssistantActionKind
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantActionSpec
import pt.alinha.core.aigateway.AssistantParamSpec
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantRequestSpec
import pt.alinha.riskassets.internal.domain.ACCEPTANCE_JUSTIFICATION_MAX
import pt.alinha.riskassets.internal.domain.DESCRIPTION_MAX
import pt.alinha.riskassets.internal.domain.PLAIN_LANGUAGE_MAX
import pt.alinha.riskassets.internal.domain.RiskTreatment
import pt.alinha.riskassets.internal.domain.THREAT_MAX
import pt.alinha.riskassets.internal.domain.VULNERABILITY_MAX

private const val REFERENCE_MAX = 200
private const val ARCHIVE_REASON_MAX = 500
private const val SCALE_MAX = 5
private val RISK_EDIT = AssistantPermissionSpec("risk", "edit")

private fun riskIdParam(description: String) = AssistantParamSpec(
    "riskId", AssistantParamType.STRING, required = true, label = "Risco", maxLength = REFERENCE_MAX,
    entity = RISK_ENTITY_TYPE, description = description,
)

private fun text(name: String, label: String, max: Int, description: String) =
    AssistantParamSpec(name, AssistantParamType.STRING, label = label, maxLength = max, description = description)

private fun scale(name: String, label: String, description: String) = AssistantParamSpec(
    name, AssistantParamType.INTEGER, label = label, minimum = 1, maximum = SCALE_MAX, description = description,
)

private fun assetOrServiceIdParam(name: String, label: String, entity: String, description: String) = AssistantParamSpec(
    name, AssistantParamType.STRING, required = true, label = label, maxLength = REFERENCE_MAX, entity = entity,
    description = description,
)

/**
 * What the assistant may propose on existing risks, and the deletions of assets and services (core ADR 0019/0023):
 * the person confirms each on a card. Each uses the endpoint's own permission. A risk's level, status and owner are never
 * chosen here: the level is computed, and `PATCH /risks/{id}` changes descriptive attributes only.
 *
 * There is no action for a scenario draft: this plugin has no endpoint that drafts one, and an AI draft needs the
 * consultant's roadmap validation (RNF14), not a confirmation card.
 */
@Component
class RiskChatActions : AssistantActionProvider {
    override fun actions() = listOf(
        AssistantActionSpec(
            id = "update-risk",
            kind = AssistantActionKind.WRITE,
            label = "Alterar um risco",
            description = "Changes descriptive attributes of a risk that already exists: threat, vulnerability, likelihood, " +
                "impact, treatment, plain-language text, description or acceptance justification. Only what is given changes.",
            permission = RISK_EDIT,
            request = AssistantRequestSpec("PATCH", "/risk-assets/risks/{riskId}"),
            params = listOf(
                riskIdParam("Id of the risk to change. Look it up with list_risks first."),
                text("threat", "Ameaça", THREAT_MAX, "The new threat, in a short sentence (5 to $THREAT_MAX characters)."),
                text("vulnerability", "Vulnerabilidade", VULNERABILITY_MAX, "The new vulnerability."),
                scale("likelihood", "Probabilidade (1 a 5)", "New likelihood, 1 (rare) to 5 (almost certain)."),
                scale("impact", "Impacto (1 a 5)", "New impact, 1 (minor) to 5 (severe)."),
                AssistantParamSpec(
                    "treatment", AssistantParamType.ENUM, label = "Tratamento", description = "The new treatment option.",
                    values = RiskTreatment.entries.map { it.name.lowercase() },
                    valueLabels = RiskTreatment.entries.associate { it.name.lowercase() to TREATMENT_LABEL.getValue(it).replaceFirstChar(Char::uppercase) },
                ),
                text("plainLanguage", "Em palavras simples", PLAIN_LANGUAGE_MAX, "The risk in plain words, for the person responsible."),
                text("description", "Descrição", DESCRIPTION_MAX, "What can happen and why, for the technical team."),
                text(
                    "acceptanceJustification", "Justificação da aceitação", ACCEPTANCE_JUSTIFICATION_MAX,
                    "Why the risk is accepted; only with the treatment accept.",
                ),
            ),
            summary = "Alterar o risco «{riskId}».",
        ),
        AssistantActionSpec(
            id = "mark-risk-treated",
            kind = AssistantActionKind.WRITE,
            label = "Marcar um risco como tratado",
            description = "Marks a risk as treated, once its actions are done. The risk needs a treatment.",
            permission = RISK_EDIT,
            request = AssistantRequestSpec("POST", "/risk-assets/risks/{riskId}/treated"),
            params = listOf(riskIdParam("Id of the risk to mark as treated. Look it up with list_risks first.")),
            summary = "Marcar o risco «{riskId}» como tratado.",
        ),
        AssistantActionSpec(
            id = "archive-risk",
            kind = AssistantActionKind.WRITE,
            label = "Arquivar um risco",
            description = "Destructive (can be reopened): archives a risk that no longer exists or applies, with the reason (10 to $ARCHIVE_REASON_MAX characters).",
            permission = RISK_EDIT,
            request = AssistantRequestSpec("POST", "/risk-assets/risks/{riskId}/archive"),
            params = listOf(
                riskIdParam("Id of the risk to archive. Look it up with list_risks first."),
                AssistantParamSpec(
                    "reason", AssistantParamType.STRING, required = true, label = "Motivo", maxLength = ARCHIVE_REASON_MAX,
                    description = "Why the risk is archived, 10 to $ARCHIVE_REASON_MAX characters.",
                ),
            ),
            summary = "Arquivar o risco «{riskId}»: deixa de aparecer no registo, mas pode ser reaberto.",
        ),
        AssistantActionSpec(
            id = "reopen-risk",
            kind = AssistantActionKind.WRITE,
            label = "Reabrir um risco",
            description = "Reopens a treated or archived risk, so its status follows its treatment again.",
            permission = RISK_EDIT,
            request = AssistantRequestSpec("POST", "/risk-assets/risks/{riskId}/reopen"),
            params = listOf(riskIdParam("Id of the risk to reopen. Look it up with list_risks first.")),
            summary = "Reabrir o risco «{riskId}».",
        ),
        AssistantActionSpec(
            id = "delete-asset",
            kind = AssistantActionKind.WRITE,
            label = "Apagar um ativo",
            description = "Deletes an asset. Only when the person clearly asks for it: it cannot be undone.",
            permission = AssistantPermissionSpec("asset", "delete"),
            request = AssistantRequestSpec("DELETE", "/risk-assets/assets/{assetId}"),
            params = listOf(
                assetOrServiceIdParam("assetId", "Ativo", ASSET_ENTITY_TYPE, "Id of the asset to delete. Look it up with list_assets first."),
            ),
            summary = "Apagar o ativo «{assetId}». Os riscos ligados a este ativo ficam sem ativo. Não é possível desfazer.",
        ),
        AssistantActionSpec(
            id = "delete-service",
            kind = AssistantActionKind.WRITE,
            label = "Apagar um serviço crítico",
            description = "Deletes a critical service. Only when the person clearly asks for it: it cannot be undone.",
            permission = AssistantPermissionSpec("critical-service", "delete"),
            request = AssistantRequestSpec("DELETE", "/risk-assets/services/{serviceId}"),
            params = listOf(
                assetOrServiceIdParam(
                    "serviceId", "Serviço", SERVICE_ENTITY_TYPE,
                    "Id of the service to delete, copied from the id in the fact. Look it up with list_critical_services first.",
                ),
            ),
            summary = "Apagar o serviço crítico «{serviceId}». Os ativos ligados a este serviço ficam sem essa ligação. " +
                "Não é possível desfazer.",
        ),
    )
}
