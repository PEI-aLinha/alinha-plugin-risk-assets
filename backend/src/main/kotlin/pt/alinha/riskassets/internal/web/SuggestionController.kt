package pt.alinha.riskassets.internal.web

import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import pt.alinha.core.access.RequiresPermission
import pt.alinha.riskassets.internal.SuggestionService
import pt.alinha.riskassets.internal.SuggestionView
import pt.alinha.riskassets.internal.domain.SuggestionKind
import java.util.UUID

/** Body of `POST /suggestions/assets/{id}/accept` (`AssetSuggestionAccept`): who will own the new asset, optional. */
data class AssetSuggestionAccept(val owner: String? = null)

/**
 * Proposals from the integrations (alinha#17). Nothing is created until accepted. The permission of each decision is
 * the one of creating that thing by hand: `asset:create` for an asset, `risk:edit` for a risk.
 */
@RestController
@RequestMapping("/api/risk-assets/suggestions")
class SuggestionController(private val suggestions: SuggestionService) {

    /** Risk proposals are included only for who reads the draft register (`risk:read-draft`). */
    @RequiresPermission("asset", "read")
    @GetMapping
    fun pending(): List<SuggestionView> = suggestions.pending()

    @RequiresPermission("asset", "create")
    @PostMapping("/assets/{id}/accept")
    fun acceptAsset(@PathVariable("id") id: UUID, @RequestBody(required = false) body: AssetSuggestionAccept?): SuggestionView =
        suggestions.acceptAsset(id, body?.owner)

    @RequiresPermission("asset", "create")
    @PostMapping("/assets/{id}/dismiss")
    fun dismissAsset(@PathVariable("id") id: UUID): SuggestionView = suggestions.dismiss(id, SuggestionKind.ASSET)

    @RequiresPermission("risk", "edit")
    @PostMapping("/risks/{id}/accept")
    fun acceptRisk(@PathVariable("id") id: UUID): SuggestionView = suggestions.acceptRisk(id)

    @RequiresPermission("risk", "edit")
    @PostMapping("/risks/{id}/dismiss")
    fun dismissRisk(@PathVariable("id") id: UUID): SuggestionView = suggestions.dismiss(id, SuggestionKind.RISK)
}
