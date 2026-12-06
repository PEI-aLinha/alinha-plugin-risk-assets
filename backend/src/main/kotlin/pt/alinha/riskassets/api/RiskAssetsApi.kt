package pt.alinha.riskassets.api

import java.util.UUID

/**
 * This plugin's «api» contract: the ONLY synchronous way for other plugins
 * to ask it for data. Everything under pt.alinha.riskassets.internal is private.
 *
 * Every method reads the current tenant's register ([pt.alinha.core.tenant.TenantContext]; use `runAs` outside a
 * request), so no caller can read another organization's risks (RNF03). Levels come from the configured risk matrix
 * (ISO/IEC 27005, deterministic, never an LLM).
 *
 * Held back like the register itself (alinha#240): until the tenant's roadmap is validated
 * ([pt.alinha.core.compliance.RoadmapActions.isValidated]), every method returns an empty map unless the caller holds
 * `risk:read-draft` (the consultant drafting it). Server code with no user also gets empty maps before validation.
 *
 * No method checks a permission: it is for server code only, and a caller that returns any of it to a user must
 * require its own permission first.
 */
interface RiskAssetsApi {

    /**
     * Roadmap action id -> the risks whose mitigation is linked to it (US36), highest level first. The assessment
     * plugin ranks its roadmap with it. Actions with no risk are absent.
     */
    fun risksByAction(): Map<UUID, List<LinkedRisk>>

    /**
     * Catalogue control id -> the highest level among the risks linked to an action of that control. Lets a newer
     * roadmap, whose actions have new ids, still rank a control's action by the risks linked to an older one.
     */
    fun levelsByControl(): Map<String, RiskLevel>

    /**
     * Asset id -> the highest level among all the risks registered on that asset, whatever their treatment: it says how
     * exposed the asset is, unlike [risksByAction] and [levelsByControl], which count only risks being mitigated.
     */
    fun levelsByAsset(): Map<UUID, RiskLevel>
}

/** Lowest first, so `maxOrNull()` is the highest level. */
enum class RiskLevel { LOW, MEDIUM, HIGH }

/**
 * A risk linked to a roadmap action. [title] is the risk's technical name (`threat`); [plainLanguage] its plain
 * sentence for the Designated Officer, when set. Not for events or the audit trail: they hold ids only.
 */
data class LinkedRisk(
    val riskId: UUID,
    val level: RiskLevel,
    val title: String,
    val plainLanguage: String?,
)
