package pt.alinha.riskassets.internal.domain

enum class SuggestionKind { ASSET, RISK }

enum class SuggestionStatus { PROPOSED, ACCEPTED, DISMISSED }

/** One proposal derived from provider evidence, before it is stored. [dedupeKey] is stable across collections. */
data class SuggestionDraft(
    val kind: SuggestionKind,
    val dedupeKey: String,
    val assetKey: String?,
    val title: String,
    val detail: String?,
    val assetType: AssetType?,
    val threat: String?,
    val vulnerability: String?,
    val likelihood: Int?,
    val impact: Int?,
)

/** What a provider evidence says, read through the provider's `api` (never its tables). */
data class SourceFacts(
    val provider: String,
    val evidenceId: java.util.UUID,
    /** Repository (`org/name`) for a code repository; host or domain for the external surface. */
    val subject: String,
    /** True for a domain-level (email, DNS) subject of the external surface, false for a web host or repository. */
    val isDomain: Boolean,
    val check: String,
    val failed: Boolean,
    /** What is wrong and why, from the provider's remediation guide; only set when [failed]. */
    val what: String?,
    val why: String?,
)

/** Turns [SourceFacts] into proposals. Deterministic: the same facts always give the same drafts. */
object SuggestionPlanner {
    const val CODE_REPOSITORY = "code-repository"
    const val EXTERNAL_SURFACE = "external-surface"
    private const val DEFAULT_LIKELIHOOD = 3
    private const val DEFAULT_IMPACT = 3
    private const val TITLE_MAX = 200
    private const val TEXT_MAX = 500

    fun plan(facts: SourceFacts): List<SuggestionDraft> {
        val asset = assetDraft(facts) ?: return emptyList()
        val risk = riskDraft(facts, asset)
        return listOfNotNull(asset, risk)
    }

    private fun assetDraft(facts: SourceFacts): SuggestionDraft? {
        val subject = facts.subject.trim().takeIf { it.isNotEmpty() } ?: return null
        return when (facts.provider) {
            CODE_REPOSITORY -> asset(
                "asset:code-repository:$subject", "Repositório $subject", AssetType.APPLICATION,
                "Repositório de código ligado à plataforma.",
            )
            EXTERNAL_SURFACE ->
                if (facts.isDomain) {
                    asset("asset:external-surface:domain:$subject", "Domínio e email $subject", AssetType.OTHER,
                        "Domínio da organização, com o seu email e DNS.")
                } else {
                    asset("asset:external-surface:site:$subject", "Site $subject", AssetType.APPLICATION,
                        "Site da organização visível na internet.")
                }
            else -> null
        }
    }

    private fun asset(key: String, title: String, type: AssetType, detail: String) = SuggestionDraft(
        SuggestionKind.ASSET, key, null, title.take(TITLE_MAX), detail, type, null, null, null, null,
    )

    private fun riskDraft(facts: SourceFacts, asset: SuggestionDraft): SuggestionDraft? {
        if (!facts.failed) return null
        val what = facts.what?.takeIf { it.isNotBlank() } ?: return null
        val why = facts.why?.takeIf { it.isNotBlank() } ?: return null
        return SuggestionDraft(
            kind = SuggestionKind.RISK,
            dedupeKey = "risk:${facts.provider}:${facts.subject.trim()}:${facts.check}",
            assetKey = asset.dedupeKey,
            title = "${asset.title}: ${what}".take(TITLE_MAX),
            detail = null,
            assetType = null,
            threat = why.take(TEXT_MAX),
            vulnerability = what.take(TEXT_MAX),
            likelihood = DEFAULT_LIKELIHOOD,
            impact = DEFAULT_IMPACT,
        )
    }
}
