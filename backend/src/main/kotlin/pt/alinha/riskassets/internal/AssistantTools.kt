package pt.alinha.riskassets.internal

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantEntity
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.aigateway.AssistantParamSpec
import pt.alinha.core.aigateway.AssistantParamType
import pt.alinha.core.aigateway.AssistantPermissionSpec
import pt.alinha.core.aigateway.AssistantTool
import pt.alinha.core.aigateway.AssistantToolResult
import pt.alinha.core.aigateway.AssistantToolSpec
import pt.alinha.core.compliance.RoadmapActions
import pt.alinha.core.tenant.TenantContext
import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.Criticality
import pt.alinha.riskassets.internal.domain.RiskLevel
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.domain.RiskStatus
import pt.alinha.riskassets.internal.domain.RiskTreatment
import pt.alinha.riskassets.internal.persistence.AssetEntity
import pt.alinha.riskassets.internal.persistence.AssetRepository
import pt.alinha.riskassets.internal.persistence.CriticalServiceEntity
import pt.alinha.riskassets.internal.persistence.CriticalServiceRepository
import pt.alinha.riskassets.internal.persistence.RiskEntity
import pt.alinha.riskassets.internal.persistence.RiskRepository
import java.text.NumberFormat
import java.time.LocalDate
import java.util.Locale
import java.util.UUID

/** Most items a list tool gives; with the total, within the core's facts per result. */
internal const val ASSISTANT_TOOL_MAX_ITEMS = 20
private const val ASSISTANT_DESCRIPTION_MAX = 300
private const val ASSET_REFERENCE_MAX = 200
private const val ARCHIVED_STATE = "archived"

private val STATUS_LABEL = mapOf(
    RiskStatus.OPEN to "aberto",
    RiskStatus.IN_TREATMENT to "em tratamento",
    RiskStatus.TREATED to "tratado",
    RiskStatus.ACCEPTED to "aceite",
    RiskStatus.ARCHIVED to "arquivado",
)

private val ASSET_READ = AssistantPermissionSpec("asset", "read")
private val SERVICE_READ = AssistantPermissionSpec("critical-service", "read")
private val RISK_READ = AssistantPermissionSpec("risk", "read")

private fun AssistantCaller.can(permission: AssistantPermissionSpec) = can(permission.resource, permission.action)

private fun enumParam(name: String, description: String, values: List<String>) =
    AssistantParamSpec(name, AssistantParamType.ENUM, description = description, values = values)

private val CRITICALITY_PARAM =
    enumParam("criticality", "Only items of this criticality.", Criticality.entries.map { it.json })

private val LIMIT_PARAM = AssistantParamSpec(
    "limit", AssistantParamType.INTEGER,
    description = "How many items to return; $ASSISTANT_TOOL_MAX_ITEMS when absent.",
    minimum = 1, maximum = ASSISTANT_TOOL_MAX_ITEMS,
)

private fun assetIdParam(description: String, required: Boolean = false) = AssistantParamSpec(
    "assetId", AssistantParamType.STRING, required = required, description = description, maxLength = ASSET_REFERENCE_MAX,
)

private fun Map<String, Any?>.criticality() = (this["criticality"] as String?)?.let(Criticality::fromJson)

private fun Map<String, Any?>.limit() = this["limit"] as Int? ?: ASSISTANT_TOOL_MAX_ITEMS

private fun uuidOrNull(value: Any?): UUID? =
    (value as? String)?.let { runCatching { UUID.fromString(it) }.getOrNull() }

/** The asset by id, or by its name when exactly one has it: models often pass the name the person wrote. */
private fun AssetRepository.referenced(value: Any?): AssetEntity? =
    uuidOrNull(value)?.let(::findOneById)
        ?: (value as? String)?.let { name -> findAllByOrderByNameAscIdAsc().singleOrNull { it.name.equals(name, ignoreCase = true) } }

/**
 * The total (so the model knows when there are more) and one fact per item; null when there are none. [entity] names the
 * record behind an item, for the actions that change one.
 */
private fun <T> listing(
    totalLabel: String,
    total: Long,
    items: List<T>,
    entity: ((T) -> AssistantEntity)? = null,
    fact: (T) -> AssistantFact,
): AssistantToolResult? =
    if (total == 0L) {
        null
    } else {
        AssistantToolResult(
            listOf(AssistantFact(totalLabel, total.toString())) + items.map(fact),
            entity?.let(items::map).orEmpty(),
        )
    }

private fun assetEntity(id: UUID, name: String) = AssistantEntity(ASSET_ENTITY_TYPE, id.toString(), name)

/** An asset in one fact, with its id for `get_asset`. Never the owner, which may be a person's name. */
private fun assetFact(
    id: UUID,
    name: String,
    type: AssetType,
    criticality: Criticality,
    services: Int,
    nextReviewOn: LocalDate? = null,
) = AssistantFact(
    name,
    "id: $id; tipo: ${TYPE_LABEL.getValue(type)}; criticidade: ${CRITICALITY_LABEL.getValue(criticality)}; " +
        "serviços críticos: $services" + (nextReviewOn?.let { "; próxima revisão: $it" } ?: ""),
)

/** The inventory, filtered as `GET /api/risk-assets/assets` filters it (ADR 0023). */
@Component
class ListAssetsTool(private val inventory: AssetInventory, private val tenants: TenantContext) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_assets",
        label = "Ativos",
        description = "Lists the organization's assets by name, with id, type, criticality and number of critical " +
            "services. Use it to find assets or their ids.",
        permission = ASSET_READ,
        params = listOf(
            CRITICALITY_PARAM,
            enumParam("type", "Only assets of this type.", AssetType.entries.map { it.json }),
            LIMIT_PARAM,
        ),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(ASSET_READ) || !isCurrentTenant(tenants, caller)) return null
        val filter = AssetFilter(type = (args["type"] as String?)?.let(AssetType::fromJson), criticality = args.criticality())
        val page = inventory.list(0, args.limit(), filter)
        return listing("Ativos encontrados", page.total, page.items, { assetEntity(it.id, it.name) }) {
            assetFact(it.id, it.name, it.type, it.criticality, it.serviceIds.size, it.nextReviewOn)
        }
    }
}

/**
 * One asset (ADR 0023). The names of its services need `critical-service:read`, and its highest risk level follows the
 * register's permission and release rule; archived risks do not count.
 */
@Component
class GetAssetTool(
    private val assets: AssetRepository,
    private val risks: RiskRepository,
    private val matrix: RiskMatrix,
    private val tenants: TenantContext,
    private val roadmap: ObjectProvider<RoadmapActions>,
) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "get_asset",
        label = "Ativo",
        description = "Details of one asset: type, criticality, description, the critical services it supports and its " +
            "highest risk level. Take the id from list_assets, or give the asset's exact name.",
        permission = ASSET_READ,
        params = listOf(assetIdParam("The asset's id or exact name.", required = true)),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(ASSET_READ) || !isCurrentTenant(tenants, caller)) return null
        // Not AssetInventory.get: its exception would mark the tool's transaction as rollback-only.
        val asset = assets.referenced(args["assetId"]) ?: return null
        val description = asset.description?.let { AssistantFact("Descrição", it.take(ASSISTANT_DESCRIPTION_MAX)) }
        val services = if (caller.can(SERVICE_READ)) {
            val names = asset.services.map { it.name }.sorted().joinToString().ifEmpty { "nenhum" }
            AssistantFact("Serviços críticos que suporta", names)
        } else {
            null
        }
        val summary = assetFact(asset.id, asset.name, asset.type, asset.criticality, asset.services.size, asset.nextReviewOn)
        val facts = listOfNotNull(summary, description, services, highestRisk(caller, asset.id))
        return AssistantToolResult(facts, listOf(assetEntity(asset.id, asset.name)))
    }

    private fun highestRisk(caller: AssistantCaller, assetId: UUID): AssistantFact? {
        if (!caller.can(RISK_READ) || !isRegisterReleased(caller, roadmap)) return null
        val level = risks.findAllByAssetId(assetId)
            .filter { it.status != RiskStatus.ARCHIVED }
            .maxOfOrNull { matrix.levelOf(it.score) }
        return AssistantFact("Nível de risco mais alto", level?.let(LEVEL_LABEL::getValue) ?: "sem riscos registados")
    }
}

/** The critical services (ADR 0023), by name. */
@Component
class ListCriticalServicesTool(
    private val services: CriticalServiceRepository,
    private val tenants: TenantContext,
) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_critical_services",
        label = "Serviços críticos",
        description = "Lists the organization's critical services by name, with their criticality.",
        permission = SERVICE_READ,
        params = listOf(CRITICALITY_PARAM, LIMIT_PARAM),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(SERVICE_READ) || !isCurrentTenant(tenants, caller)) return null
        val criticality = args.criticality()
        val found = services.findAllByOrderByNameAscIdAsc().filter { criticality == null || it.criticality == criticality }
        val entity = { it: CriticalServiceEntity -> AssistantEntity(SERVICE_ENTITY_TYPE, it.id.toString(), it.name) }
        return listing("Serviços críticos encontrados", found.size.toLong(), found.take(args.limit()), entity) {
            AssistantFact(it.name, "id: ${it.id}; criticidade: ${CRITICALITY_LABEL.getValue(it.criticality)}")
        }
    }
}

/**
 * The risk register (ADR 0023), in its own order and without archived risks, as the register's page opens. Before the
 * release, a caller without `risk:read-draft` is only told that it is not available.
 */
@Component
class ListRisksTool(
    private val risks: RiskRepository,
    private val assets: AssetRepository,
    private val matrix: RiskMatrix,
    private val tenants: TenantContext,
    private val roadmap: ObjectProvider<RoadmapActions>,
) : AssistantTool {
    override val spec = AssistantToolSpec(
        name = "list_risks",
        label = "Riscos",
        description = "Lists the organization's risks, highest first, with id, level, treatment, state and version. Archived risks " +
            "are left out unless state is archived.",
        permission = RISK_READ,
        params = listOf(
            enumParam("level", "Only risks of this level.", RiskLevel.entries.map { it.name.lowercase() }),
            enumParam("treatment", "Only risks with this treatment.", RiskTreatment.entries.map { it.name.lowercase() }),
            assetIdParam("Only risks of this asset; the id from list_assets or the exact name."),
            enumParam("state", "Give archived to list only the archived risks, e.g. to reopen one; they are left out otherwise.", listOf(ARCHIVED_STATE)),
            LIMIT_PARAM,
        ),
    )

    @Transactional(readOnly = true)
    override fun call(caller: AssistantCaller, args: Map<String, Any?>): AssistantToolResult? {
        if (!caller.can(RISK_READ) || !isCurrentTenant(tenants, caller)) return null
        if (!isRegisterReleased(caller, roadmap)) return AssistantToolResult(listOf(UNRELEASED_REGISTER))
        // An unknown asset finds nothing: dropping the filter would answer another question.
        val candidates = if (args["assetId"] == null) {
            risks.findAllByOrderByIdAsc()
        } else {
            assets.referenced(args["assetId"])?.let { risks.findAllByAssetId(it.id) } ?: return null
        }
        val found = candidates.filter { matches(it, args) }
            .sortedWith(compareByDescending<RiskEntity> { it.score }.thenByDescending { it.updatedAt })
        val entity = { it: RiskEntity -> AssistantEntity(RISK_ENTITY_TYPE, it.id.toString(), riskLabel(it.plainLanguage, it.threat)) }
        return listing("Riscos encontrados", found.size.toLong(), found.take(args.limit()), entity, ::riskFact)
    }

    private fun matches(risk: RiskEntity, args: Map<String, Any?>): Boolean =
        (risk.status == RiskStatus.ARCHIVED) == (args["state"] == ARCHIVED_STATE) &&
            (args["level"] == null || matrix.levelOf(risk.score).name.lowercase() == args["level"]) &&
            (args["treatment"] == null || risk.treatment?.name?.lowercase() == args["treatment"])

    private fun riskFact(risk: RiskEntity): AssistantFact {
        val level = LEVEL_LABEL.getValue(matrix.levelOf(risk.score))
        val treatment = risk.treatment?.let(TREATMENT_LABEL::getValue) ?: "sem tratamento definido"
        return AssistantFact(
            riskLabel(risk.plainLanguage, risk.threat),
            "id: ${risk.id}; versão: ${risk.version}; nível: $level; tratamento: $treatment; estado: ${STATUS_LABEL.getValue(risk.status)}" +
                exposureOf(risk) + mitigationOf(risk),
        )
    }

    /** What the person expects the mitigation to cost and by when, as they gave it. */
    private fun mitigationOf(risk: RiskEntity): String {
        val euros = NumberFormat.getIntegerInstance(Locale.of("pt", "PT"))
        val cost = risk.mitigationCostEur?.let { "custo previsto da mitigação: ${euros.format(it)} €" }
        val due = risk.mitigationDueOn?.let { "mitigação até $it" }
        return listOfNotNull(cost, due).joinToString("; ").let { if (it.isEmpty()) "" else "; $it" }
    }

    /** The person's own estimate, as they gave it (never calculated), so the assistant can quote it. */
    private fun exposureOf(risk: RiskEntity): String {
        val min = risk.exposureMinEur ?: return ""
        val max = risk.exposureMaxEur ?: return ""
        val euros = NumberFormat.getIntegerInstance(Locale.of("pt", "PT"))
        return "; exposição estimada pela empresa: entre ${euros.format(min)} € e ${euros.format(max)} €"
    }
}
