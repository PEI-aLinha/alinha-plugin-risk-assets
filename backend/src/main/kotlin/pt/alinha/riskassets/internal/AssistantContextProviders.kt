package pt.alinha.riskassets.internal

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.AssistantContextProvider
import pt.alinha.core.aigateway.AssistantContextSection
import pt.alinha.core.aigateway.AssistantFact
import pt.alinha.core.compliance.RoadmapActions
import pt.alinha.core.tenant.TenantContext
import pt.alinha.riskassets.internal.domain.AssetType
import pt.alinha.riskassets.internal.domain.Criticality
import pt.alinha.riskassets.internal.domain.RiskLevel
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.domain.RiskTreatment
import pt.alinha.riskassets.internal.persistence.AssetRepository
import pt.alinha.riskassets.internal.persistence.RiskEntity
import pt.alinha.riskassets.internal.persistence.RiskRepository

/** Assets or risks listed one per fact: with the totals, well within [AssistantContextSection.MAX_FACTS]. */
internal const val ASSISTANT_MAX_ITEMS = 10

internal val CRITICALITY_LABEL = mapOf(Criticality.HIGH to "alta", Criticality.MEDIUM to "média", Criticality.LOW to "baixa")
internal val LEVEL_LABEL = mapOf(RiskLevel.HIGH to "alto", RiskLevel.MEDIUM to "médio", RiskLevel.LOW to "baixo")
internal val TREATMENT_LABEL = mapOf(
    RiskTreatment.MITIGATE to "mitigar",
    RiskTreatment.ACCEPT to "aceitar",
    RiskTreatment.TRANSFER to "transferir",
    RiskTreatment.AVOID to "evitar",
)
internal val TYPE_LABEL = mapOf(
    AssetType.SERVER to "servidor",
    AssetType.NETWORK to "rede",
    AssetType.APPLICATION to "aplicação",
    AssetType.DATABASE to "base de dados",
    AssetType.EQUIPMENT to "equipamento",
    AssetType.CLOUD_SERVICE to "serviço na nuvem",
    AssetType.STORAGE to "armazenamento",
    AssetType.OT_SYSTEM to "sistema industrial",
    AssetType.VENDOR to "fornecedor",
    AssetType.OTHER to "outro",
)

/** All a client is told before the register is released: that it exists but waits for the consultant, nothing in it. */
internal val UNRELEASED_REGISTER = AssistantFact(
    "Registo de riscos",
    "ainda não disponível: a equipa de consultoria tem de validar o plano de ação",
)

/** Label of a risk with neither a plain-language description nor a threat (a blank fact label tells the model nothing). */
internal const val UNNAMED_RISK = "Risco sem descrição"

/** The risk's plain-language description, else its threat, else [UNNAMED_RISK]: blank counts as missing. */
internal fun riskLabel(plainLanguage: String?, threat: String?): String =
    plainLanguage.takeUnless { it.isNullOrBlank() } ?: threat.takeUnless { it.isNullOrBlank() } ?: UNNAMED_RISK

/**
 * The repositories see the request's tenant (Hibernate's tenant filter). A caller for another tenant gets nothing,
 * so the section can never mix organizations.
 */
internal fun isCurrentTenant(tenants: TenantContext, caller: AssistantCaller) =
    runCatching { tenants.current() }.getOrNull() == caller.tenant

/** The register's release rule (alinha#240) for the assistant: a client sees it once the roadmap is validated. */
internal fun isRegisterReleased(caller: AssistantCaller, roadmap: ObjectProvider<RoadmapActions>): Boolean =
    caller.can("risk", "read-draft") || roadmap.getIfAvailable()?.isValidated() == true

/** The inventory for the assistant (ADR 0017): counts by criticality and the most critical assets. No owners. */
@Component
class AssetAssistantContext(
    private val assets: AssetRepository,
    private val tenants: TenantContext,
) : AssistantContextProvider {
    override val id = "assets"
    override val label = "Ativos"

    @Transactional(readOnly = true)
    override fun contextFor(caller: AssistantCaller): AssistantContextSection? {
        // Same permission as GET /api/risk-assets/assets.
        if (!caller.can("asset", "read") || !isCurrentTenant(tenants, caller)) return null
        val all = assets.findAllByOrderByNameAscIdAsc()
        val byCriticality = Criticality.entries.reversed().map { c ->
            AssistantFact("Ativos de criticidade ${CRITICALITY_LABEL.getValue(c)}", all.count { it.criticality == c }.toString())
        }
        val top = all.sortedByDescending { it.criticality }.take(ASSISTANT_MAX_ITEMS).map {
            AssistantFact(
                it.name,
                "tipo: ${TYPE_LABEL.getValue(it.type)}; criticidade: ${CRITICALITY_LABEL.getValue(it.criticality)}",
            )
        }
        return AssistantContextSection(listOf(AssistantFact("Total de ativos", all.size.toString())) + byCriticality + top)
    }
}

/**
 * The risk register for the assistant (ADR 0017): counts by level and the high risks. Like the register itself, the
 * client sees it only after the roadmap is validated (`risk:read-draft` reads it before). No owners.
 */
@Component
class RiskAssistantContext(
    private val risks: RiskRepository,
    private val matrix: RiskMatrix,
    private val tenants: TenantContext,
    private val roadmap: ObjectProvider<RoadmapActions>,
) : AssistantContextProvider {
    override val id = "risks"
    override val label = "Riscos"

    @Transactional(readOnly = true)
    override fun contextFor(caller: AssistantCaller): AssistantContextSection? {
        // Same permission and release rule as GET /api/risk-assets/risks.
        if (!caller.can("risk", "read") || !isCurrentTenant(tenants, caller)) return null
        if (!isRegisterReleased(caller, roadmap)) {
            return AssistantContextSection(listOf(UNRELEASED_REGISTER))
        }
        val all = risks.findAllByOrderByIdAsc().map { it to matrix.levelOf(it.score) }
        val byLevel = RiskLevel.entries.reversed().map { level ->
            AssistantFact("Riscos de nível ${LEVEL_LABEL.getValue(level)}", all.count { it.second == level }.toString())
        }
        val high = all.filter { it.second == RiskLevel.HIGH }
            .sortedWith(compareByDescending<Pair<RiskEntity, RiskLevel>> { it.first.score }.thenByDescending { it.first.updatedAt })
            .take(ASSISTANT_MAX_ITEMS)
            .map { (risk, level) ->
                val state = risk.treatment?.let(TREATMENT_LABEL::getValue) ?: "sem tratamento definido"
                AssistantFact(riskLabel(risk.plainLanguage, risk.threat), "nível: ${LEVEL_LABEL.getValue(level)}; estado: $state")
            }
        return AssistantContextSection(listOf(AssistantFact("Total de riscos", all.size.toString())) + byLevel + high)
    }
}
