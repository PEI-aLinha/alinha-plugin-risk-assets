package pt.alinha.riskassets.internal.domain

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import java.util.UUID

class SuggestionPlannerTest {
    private fun facts(
        provider: String = SuggestionPlanner.CODE_REPOSITORY, subject: String = "acme/web", isDomain: Boolean = false,
        check: String = "branch_protection", failed: Boolean = false,
        what: String? = null, why: String? = null,
    ) = SourceFacts(provider, UUID.randomUUID(), subject, isDomain, check, failed, what, why)

    @Test
    fun `a passing repository check only proposes the asset`() {
        val drafts = SuggestionPlanner.plan(facts())

        assertThat(drafts).hasSize(1)
        assertThat(drafts.single().kind).isEqualTo(SuggestionKind.ASSET)
        assertThat(drafts.single().title).isEqualTo("Repositório acme/web")
        assertThat(drafts.single().dedupeKey).isEqualTo("asset:code-repository:acme/web")
    }

    @Test
    fun `a failed check proposes the asset and a risk linked to it`() {
        val drafts = SuggestionPlanner.plan(facts(failed = true, what = "Sem revisão obrigatória.", why = "Erros chegam ao produto."))

        val risk = drafts.single { it.kind == SuggestionKind.RISK }
        assertThat(risk.assetKey).isEqualTo(drafts.single { it.kind == SuggestionKind.ASSET }.dedupeKey)
        assertThat(risk.dedupeKey).isEqualTo("risk:code-repository:acme/web:branch_protection")
        assertThat(risk.threat).isEqualTo("Erros chegam ao produto.")
        assertThat(risk.vulnerability).isEqualTo("Sem revisão obrigatória.")
    }

    @Test
    fun `the same facts always give the same keys, so a daily collection proposes nothing twice`() {
        val first = SuggestionPlanner.plan(facts(failed = true, what = "a", why = "b")).map { it.dedupeKey }
        val second = SuggestionPlanner.plan(facts(failed = true, what = "a", why = "b")).map { it.dedupeKey }

        assertThat(first).isEqualTo(second)
    }

    @Test
    fun `external surface distinguishes the domain from a site`() {
        val domain = SuggestionPlanner.plan(facts("external-surface", "acme.pt", isDomain = true, check = "dmarc")).single()
        val site = SuggestionPlanner.plan(facts("external-surface", "www.acme.pt", check = "hsts")).single()

        assertThat(domain.title).isEqualTo("Domínio e email acme.pt")
        assertThat(site.title).isEqualTo("Site www.acme.pt")
        assertThat(site.assetType).isEqualTo(AssetType.APPLICATION)
    }

    @Test
    fun `a failure without a guide proposes no risk, and an unknown provider proposes nothing`() {
        assertThat(SuggestionPlanner.plan(facts(failed = true)).map { it.kind }).containsExactly(SuggestionKind.ASSET)
        assertThat(SuggestionPlanner.plan(facts(provider = "siem"))).isEmpty()
        assertThat(SuggestionPlanner.plan(facts(subject = "  "))).isEmpty()
    }
}
