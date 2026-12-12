package pt.alinha.riskassets.internal.domain

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.pluginapi.OrganizationSizeBand

class ProfileSuggestionPlannerTest {
    private fun profile(sector: String, size: OrganizationSizeBand = OrganizationSizeBand.SMALL, subsector: String? = null) =
        OrganizationProfileDescription(sector, subsector, size)

    private fun plan(sector: String, size: OrganizationSizeBand = OrganizationSizeBand.SMALL) =
        ProfileSuggestionPlanner.plan(profile(sector, size))

    @Test
    fun `industry gets production systems, an ERP and a ransomware risk on top of the common ones`() {
        val keys = plan("industria").map { it.dedupeKey }

        assertThat(keys).contains(
            "asset:profile:ot-production", "risk:profile:ot-production", "asset:profile:erp", "risk:profile:erp",
            "asset:profile:email", "asset:profile:backups",
        )
        val ot = plan("industria").single { it.dedupeKey == "asset:profile:ot-production" }
        assertThat(ot.assetType).isEqualTo(AssetType.OT_SYSTEM)
    }

    @Test
    fun `an unknown sector only gets the common suggestions`() {
        val keys = plan("outro").map { it.dedupeKey }

        assertThat(keys).containsExactlyInAnyOrder(
            "asset:profile:email", "risk:profile:email", "asset:profile:backups", "risk:profile:backups",
        )
        assertThat(plan("does-not-exist").map { it.dedupeKey }).isEqualTo(keys)
    }

    @Test
    fun `medium and large organizations also get privileged accounts`() {
        assertThat(plan("outro", OrganizationSizeBand.SMALL).map { it.dedupeKey }).doesNotContain("asset:profile:privileged-accounts")
        assertThat(plan("outro", OrganizationSizeBand.MEDIUM).map { it.dedupeKey }).contains("asset:profile:privileged-accounts")
        assertThat(plan("outro", OrganizationSizeBand.LARGE).map { it.dedupeKey }).contains("asset:profile:privileged-accounts")
    }

    @Test
    fun `every risk points at an asset of the same plan and comes before nothing it depends on`() {
        for (sector in listOf("industria", "saude", "bancario", "tic", "energia", "outro")) {
            val drafts = plan(sector, OrganizationSizeBand.LARGE)
            val assets = drafts.filter { it.kind == SuggestionKind.ASSET }.map { it.dedupeKey }
            drafts.filter { it.kind == SuggestionKind.RISK }.forEach { risk ->
                assertThat(assets).contains(risk.assetKey)
                assertThat(risk.dedupeKey).isEqualTo(risk.assetKey!!.replaceFirst("asset:", "risk:"))
            }
            assertThat(drafts.map { it.dedupeKey }).doesNotHaveDuplicates()
        }
    }

    @Test
    fun `scores fit the default 3 by 3 matrix and risks carry a reason and a weakness`() {
        val matrix = RiskMatrix()
        for (sector in Sectors) {
            plan(sector, OrganizationSizeBand.LARGE).filter { it.kind == SuggestionKind.RISK }.forEach {
                assertThat(matrix.isLikelihood(it.likelihood!!)).isTrue
                assertThat(matrix.isImpact(it.impact!!)).isTrue
                assertThat(it.threat).isNotBlank
                assertThat(it.vulnerability).isNotBlank
                assertThat(it.title.length).isLessThanOrEqualTo(200)
            }
        }
    }

    @Test
    fun `the same profile always gives the same drafts, and the texts are clearly generic`() {
        assertThat(plan("saude")).isEqualTo(plan("saude"))
        assertThat(plan("saude").filter { it.kind == SuggestionKind.ASSET }.all { it.detail!!.startsWith("Sugestão geral") }).isTrue
    }

    private companion object {
        val Sectors = listOf(
            "energia", "transportes", "bancario", "financeiro", "saude", "agua", "aguas_residuais", "infra_digitais", "tic",
            "espaco", "postais", "residuos", "quimicos", "alimentar", "industria", "digitais", "investigacao", "outro",
        )
    }
}
