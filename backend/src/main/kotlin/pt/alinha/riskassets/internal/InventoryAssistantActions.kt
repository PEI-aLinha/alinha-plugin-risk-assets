package pt.alinha.riskassets.internal

import org.springframework.stereotype.Component
import pt.alinha.core.aigateway.AssistantActionKind
import pt.alinha.core.aigateway.AssistantActionProvider
import pt.alinha.core.aigateway.AssistantActionSpec
import pt.alinha.core.aigateway.AssistantParamSpec
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantRequestSpec
import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.Criticality
import pt.alinha.riskassets.internal.domain.DESCRIPTION_MAX
import pt.alinha.riskassets.internal.domain.InventoryLimits
import pt.alinha.riskassets.internal.domain.THREAT_MAX

private const val REFERENCE_MAX = 200

private fun String.capitalised() = replaceFirstChar(Char::uppercase)

private val CRITICALITY = AssistantParamSpec(
    "criticality", AssistantParamType.ENUM, label = "Criticidade", description = "The new criticality.",
    values = Criticality.entries.map { it.json },
    valueLabels = Criticality.entries.associate { it.json to CRITICALITY_LABEL.getValue(it).capitalised() },
)

private val DESCRIPTION = AssistantParamSpec(
    "description", AssistantParamType.STRING, label = "Descrição", description = "The new description.",
    maxLength = InventoryLimits.DESCRIPTION,
)

/**
 * What the assistant may propose on the inventory (core ADR 0023, amendment): edits of descriptive attributes only,
 * through the partial updates, and a new risk on an asset through the register's own endpoint, each with that endpoint's
 * permission. Never a name, an owner or the links to services; a risk's level is computed, never chosen.
 */
@Component
class InventoryAssistantActions : AssistantActionProvider {
    override fun actions() = listOf(
        AssistantActionSpec(
            id = "update-asset",
            kind = AssistantActionKind.WRITE,
            label = "Alterar um ativo",
            description = "Changes the criticality, type or description of an asset that already exists.",
            permission = AssistantPermissionSpec("asset", "edit"),
            request = AssistantRequestSpec("PATCH", "/risk-assets/assets/{assetId}"),
            params = listOf(
                AssistantParamSpec(
                    "assetId", AssistantParamType.STRING, required = true, label = "Ativo", maxLength = REFERENCE_MAX,
                    entity = ASSET_ENTITY_TYPE,
                    description = "Id of the asset to change. Look it up with list_assets or get_asset first.",
                ),
                CRITICALITY,
                AssistantParamSpec(
                    "type", AssistantParamType.ENUM, label = "Tipo", description = "The new kind of asset.",
                    values = AssetType.entries.map { it.json },
                    valueLabels = AssetType.entries.associate { it.json to TYPE_LABEL.getValue(it).capitalised() },
                ),
                DESCRIPTION,
            ),
            summary = "Alterar o ativo «{assetId}».",
        ),
        AssistantActionSpec(
            id = "update-service",
            kind = AssistantActionKind.WRITE,
            label = "Alterar um serviço crítico",
            description = "Changes the criticality or description of a critical service that already exists.",
            permission = AssistantPermissionSpec("critical-service", "edit"),
            request = AssistantRequestSpec("PATCH", "/risk-assets/services/{serviceId}"),
            params = listOf(
                AssistantParamSpec(
                    "serviceId", AssistantParamType.STRING, required = true, label = "Serviço", maxLength = REFERENCE_MAX,
                    entity = SERVICE_ENTITY_TYPE,
                    description = "Exact name of the service to change. Look it up with list_critical_services first.",
                ),
                CRITICALITY,
                DESCRIPTION,
            ),
            summary = "Alterar o serviço crítico «{serviceId}».",
        ),
        AssistantActionSpec(
            id = "create-asset-risk",
            kind = AssistantActionKind.WRITE,
            label = "Registar um risco num ativo",
            description = "Records a new risk about an asset that already exists, in the risk register (consultant only). " +
                "The level is computed by the platform, never chosen.",
            // The register's endpoint (POST /risks) takes the asset in its body, so no new endpoint is needed. The scale is
            // the organization's (3 steps by default, 5 for some frameworks): the endpoint refuses a step it does not have.
            permission = AssistantPermissionSpec("risk", "edit"),
            request = AssistantRequestSpec("POST", "/risk-assets/risks"),
            params = listOf(
                AssistantParamSpec(
                    "assetId", AssistantParamType.STRING, required = true, label = "Ativo", maxLength = REFERENCE_MAX,
                    entity = ASSET_ENTITY_TYPE,
                    description = "Id of the asset the risk is about. Look it up with list_assets or get_asset first.",
                ),
                AssistantParamSpec(
                    "threat", AssistantParamType.STRING, required = true, label = "Ameaça", maxLength = THREAT_MAX,
                    description = "The threat, in a short sentence (5 to $THREAT_MAX characters).",
                ),
                AssistantParamSpec(
                    "description", AssistantParamType.STRING, label = "Descrição", maxLength = DESCRIPTION_MAX,
                    description = "Optional: what can happen and why.",
                ),
                AssistantParamSpec(
                    "likelihood", AssistantParamType.INTEGER, required = true, label = "Probabilidade (1 a 5)",
                    minimum = 1, maximum = 5, description = "Likelihood, 1 (rare) to 5 (almost certain).",
                ),
                AssistantParamSpec(
                    "impact", AssistantParamType.INTEGER, required = true, label = "Impacto (1 a 5)",
                    minimum = 1, maximum = 5, description = "Impact, 1 (minor) to 5 (severe).",
                ),
            ),
            summary = "Registar o risco «{threat}» no ativo «{assetId}» (probabilidade {likelihood}, impacto {impact}).",
        ),
    )
}
