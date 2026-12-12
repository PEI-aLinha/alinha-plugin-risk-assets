package pt.alinha.riskassets.internal.domain

import pt.alinha.pluginapi.OrganizationProfileDescription
import pt.alinha.pluginapi.OrganizationSizeBand

/** One generic asset a sector or size usually has, with the one risk that most often goes with it. */
private data class ProfileTemplate(
    val slug: String,
    val title: String,
    val type: AssetType,
    val detail: String,
    val threat: String,
    val vulnerability: String,
    val likelihood: Int,
    val impact: Int,
)

/**
 * Turns the organization's profile (sector, size) into generic proposals, in addition to the ones derived from
 * integrations. Deterministic and deliberately modest: a few typical assets and risks per sector, each clearly marked
 * as a general suggestion, never a finding about this organization. A person accepts or dismisses each one.
 * Likelihood and impact stay inside the default 3 by 3 matrix; the level is the matrix's reading of them.
 */
object ProfileSuggestionPlanner {
    /** `source.provider` of a proposal that comes from the profile. */
    const val SOURCE = "organization"
    private const val TITLE_MAX = 200
    private const val GENERIC = "Sugestão geral para a sua organização. "

    private val EMAIL = ProfileTemplate(
        "email", "Email e ferramentas de trabalho em equipa", AssetType.CLOUD_SERVICE,
        "O correio eletrónico e as ferramentas partilhadas que a equipa usa todos os dias.",
        "Uma mensagem falsa leva alguém a dar a palavra-passe ou a abrir um ficheiro perigoso.",
        "As contas de email dependem só da palavra-passe e a equipa tem pouca formação sobre mensagens falsas.", 3, 2,
    )
    private val BACKUPS = ProfileTemplate(
        "backups", "Cópias de segurança", AssetType.STORAGE,
        "As cópias dos ficheiros e dos dados de que a organização precisa para voltar a trabalhar.",
        "Um ataque de ransomware cifra os dados e as cópias, e a organização fica parada.",
        "As cópias estão ligadas à rede principal e nunca se testou recuperá-las.", 2, 3,
    )
    private val PRIVILEGED = ProfileTemplate(
        "privileged-accounts", "Contas de administração e acessos privilegiados", AssetType.OTHER,
        "As contas que gerem sistemas, utilizadores e configurações.",
        "Uma conta de administração é usada por quem não devia e muda ou apaga sistemas inteiros.",
        "Poucas pessoas concentram acessos de administração e ninguém os revê com regularidade.", 2, 3,
    )
    private val OT = ProfileTemplate(
        "ot-production", "Sistemas de produção e automação (OT)", AssetType.OT_SYSTEM,
        "As máquinas e os sistemas de controlo que mantêm a produção ou o serviço a funcionar.",
        "Um ataque ou um acesso indevido pára a produção ou o serviço.",
        "Os sistemas de produção partilham rede com os computadores de escritório e raramente são atualizados.", 2, 3,
    )
    private val ERP = ProfileTemplate(
        "erp", "Sistema de gestão (ERP) e faturação", AssetType.APPLICATION,
        "O programa onde estão encomendas, stocks, clientes e faturação.",
        "Ransomware ou uma falha pára a faturação e as encomendas durante dias.",
        "O sistema está acessível a muitos utilizadores e não tem plano de recuperação testado.", 2, 3,
    )
    private val CLINICAL = ProfileTemplate(
        "clinical-records", "Sistema de gestão clínica e processos dos utentes", AssetType.APPLICATION,
        "O programa com as fichas e o historial dos utentes.",
        "Alguém sem autorização vê ou divulga dados de saúde dos utentes.",
        "Os acessos às fichas não são limitados nem registados por função.", 2, 3,
    )
    private val MEDICAL_DEVICES = ProfileTemplate(
        "medical-devices", "Equipamentos de saúde ligados à rede", AssetType.EQUIPMENT,
        "Aparelhos de diagnóstico ou tratamento que comunicam pela rede.",
        "Um equipamento ligado à rede é atacado e deixa de funcionar quando é preciso.",
        "Os equipamentos usam versões antigas e estão na mesma rede que o resto.", 2, 3,
    )
    private val PAYMENTS = ProfileTemplate(
        "payments", "Plataforma de pagamentos e transações", AssetType.APPLICATION,
        "O sistema que processa pagamentos e movimentos dos clientes.",
        "Uma fraude ou uma falha impede os clientes de pagar ou altera transações.",
        "Falta uma segunda validação para operações sensíveis e há poucas verificações de comportamento estranho.", 2, 3,
    )
    private val CUSTOMER_PLATFORM = ProfileTemplate(
        "customer-platform", "Plataforma de serviço aos clientes", AssetType.CLOUD_SERVICE,
        "O serviço digital que a organização presta aos seus clientes.",
        "O serviço fica indisponível e os clientes de que depende ficam sem resposta.",
        "Há um único ponto de falha e falta um plano de resposta a incidentes.", 2, 3,
    )

    private val BY_SECTOR: Map<String, List<ProfileTemplate>> = mapOf(
        "industria" to listOf(OT, ERP),
        "alimentar" to listOf(OT, ERP),
        "quimicos" to listOf(OT, ERP),
        "energia" to listOf(OT),
        "agua" to listOf(OT),
        "aguas_residuais" to listOf(OT),
        "transportes" to listOf(OT),
        "saude" to listOf(CLINICAL, MEDICAL_DEVICES),
        "bancario" to listOf(PAYMENTS),
        "financeiro" to listOf(PAYMENTS),
        "tic" to listOf(CUSTOMER_PLATFORM),
        "digitais" to listOf(CUSTOMER_PLATFORM),
        "infra_digitais" to listOf(CUSTOMER_PLATFORM),
    )

    fun plan(profile: OrganizationProfileDescription): List<SuggestionDraft> {
        val templates = BY_SECTOR[profile.sector].orEmpty() + listOf(EMAIL, BACKUPS) +
            if (profile.size >= OrganizationSizeBand.MEDIUM) listOf(PRIVILEGED) else emptyList()
        return templates.flatMap(::drafts)
    }

    private fun drafts(template: ProfileTemplate): List<SuggestionDraft> {
        val assetKey = "asset:profile:${template.slug}"
        val asset = SuggestionDraft(
            SuggestionKind.ASSET, assetKey, null, template.title.take(TITLE_MAX), GENERIC + template.detail,
            template.type, null, null, null, null,
        )
        val risk = SuggestionDraft(
            SuggestionKind.RISK, "risk:profile:${template.slug}", assetKey, "${template.title}: risco habitual".take(TITLE_MAX), null, null,
            template.threat, template.vulnerability, template.likelihood, template.impact,
        )
        return listOf(asset, risk)
    }
}
