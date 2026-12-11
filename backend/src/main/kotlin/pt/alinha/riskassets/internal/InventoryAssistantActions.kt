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
import pt.alinha.riskassets.internal.domain.InventoryLimits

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
 * The edits the assistant may propose on the inventory (core ADR 0023, amendment): descriptive attributes only, through
 * the partial updates, with the endpoints' own permissions. Never a name, an owner or the links to services.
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
    )
}
