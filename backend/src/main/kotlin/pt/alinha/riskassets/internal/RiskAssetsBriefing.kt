package pt.alinha.riskassets.internal

import org.springframework.beans.factory.ObjectProvider
import org.springframework.stereotype.Component
import org.springframework.transaction.annotation.Transactional
import pt.alinha.core.aigateway.AssistantBriefingProvider
import pt.alinha.core.aigateway.AssistantCaller
import pt.alinha.core.aigateway.BriefingAction
import pt.alinha.core.aigateway.BriefingItem
import pt.alinha.core.aigateway.BriefingSection
import pt.alinha.core.aigateway.BriefingStatus
import pt.alinha.core.compliance.RoadmapActions
import pt.alinha.core.tenant.TenantContext
import pt.alinha.riskassets.internal.domain.Criticality
import pt.alinha.riskassets.internal.domain.RiskLevel
import pt.alinha.riskassets.internal.domain.RiskMatrix
import pt.alinha.riskassets.internal.persistence.AssetRepository
import pt.alinha.riskassets.internal.persistence.CriticalServiceRepository
import pt.alinha.riskassets.internal.persistence.RiskRepository

/**
 * The inventory and the risk register's part of the consultant's briefing (ADR 0024): assets (total and critical),
 * critical services, risks by level, and whether the register is a draft or released. Each count behind the permission
 * of its own endpoint (`asset:read`, `critical-service:read`, `risk:read`); the register is read only when the caller
 * may (released, or `risk:read-draft` as the consultant has, RNF12). Counts only: no names, owners or threat text.
 */
@Component
class RiskAssetsBriefing(
    private val assets: AssetRepository,
    private val services: CriticalServiceRepository,
    private val risks: RiskRepository,
    private val matrix: RiskMatrix,
    private val tenants: TenantContext,
    private val roadmap: ObjectProvider<RoadmapActions>,
) : AssistantBriefingProvider {
    override val id = "risk-assets"
    override val order = 30

    @Transactional(readOnly = true)
    override fun briefingFor(caller: AssistantCaller): BriefingSection? {
        val readAssets = caller.can("asset", "read")
        val readRisks = caller.can("risk", "read")
        if (!readAssets && !readRisks) return null
        if (!isCurrentTenant(tenants, caller)) return null
        val items = mutableListOf<BriefingItem>()
        val actions = mutableListOf<BriefingAction>()
        var attention = false
        var empty = true
        if (readAssets) {
            val all = assets.findAllByOrderByNameAscIdAsc()
            empty = all.isEmpty()
            items += BriefingItem("Ativos", all.size.toString(), ASSETS_ROUTE)
            items += BriefingItem("Ativos críticos (criticidade alta)", all.count { it.criticality == Criticality.HIGH }.toString(), ASSETS_ROUTE)
            if (caller.can("critical-service", "read")) {
                items += BriefingItem("Serviços críticos", services.findAllByOrderByNameAscIdAsc().size.toString(), ASSETS_ROUTE)
            }
            if (all.isEmpty()) {
                attention = true
                actions += BriefingAction(
                    "Pedir ao cliente que registe os ativos", "Sem inventário não há base para os riscos.", ASSETS_ROUTE, PRIORITY_INVENTORY,
                )
            }
        }
        if (readRisks) {
            val register = registerFacts(caller)
            items += register.items
            actions += register.actions
            attention = attention || register.attention
            empty = empty && register.empty
        }
        val status = when {
            empty -> BriefingStatus.NONE
            attention -> BriefingStatus.ATTENTION
            else -> BriefingStatus.OK
        }
        return BriefingSection(id, TITLE, status, items, actions)
    }

    private data class Register(val items: List<BriefingItem>, val actions: List<BriefingAction>, val attention: Boolean, val empty: Boolean)

    private fun registerFacts(caller: AssistantCaller): Register {
        if (!isRegisterReleased(caller, roadmap)) {
            return Register(
                listOf(BriefingItem("Registo de riscos", "ainda não disponível: o plano de ação não foi validado", RISKS_ROUTE)),
                emptyList(), attention = false, empty = true,
            )
        }
        val all = risks.findAllByOrderByIdAsc().map { it to matrix.levelOf(it.score) }
        val validated = roadmap.getIfAvailable()?.isValidated() == true
        val byLevel = RiskLevel.entries.reversed()
            .joinToString(", ") { level -> "${LEVEL_LABEL.getValue(level)} ${all.count { it.second == level }}" }
        val untreated = all.count { it.second == RiskLevel.HIGH && it.first.treatment == null }
        val items = mutableListOf(
            BriefingItem("Riscos", all.size.toString(), RISKS_ROUTE),
            BriefingItem("Riscos por nível", byLevel, RISKS_ROUTE),
            BriefingItem(
                "Registo de riscos",
                if (validated) "validado" else "rascunho: ainda não visível para o cliente, a aguardar a validação do roteiro",
                RISKS_ROUTE,
            ),
        )
        val actions = mutableListOf<BriefingAction>()
        if (untreated > 0) {
            items += BriefingItem("Riscos altos sem tratamento definido", untreated.toString(), RISKS_ROUTE)
            actions += BriefingAction(
                "Definir o tratamento dos riscos altos", "$untreated risco(s) alto(s) sem tratamento definido.", RISKS_ROUTE, PRIORITY_UNTREATED,
            )
        }
        return Register(items, actions, attention = untreated > 0 || (!validated && all.isNotEmpty()), empty = all.isEmpty())
    }

    private companion object {
        const val TITLE = "Ativos e riscos"
        const val ASSETS_ROUTE = "assets"
        const val RISKS_ROUTE = "risks"
        const val PRIORITY_UNTREATED = 35
        const val PRIORITY_INVENTORY = 45
    }
}
