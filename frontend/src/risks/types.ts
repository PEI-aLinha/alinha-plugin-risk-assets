import type { components } from '@alinha/api-client'

export type Risk = components['schemas']['Risk']
export type RiskPage = components['schemas']['RiskPage']
export type RiskInput = components['schemas']['RiskInput']
export type RiskUpdate = components['schemas']['RiskUpdate']
export type RiskMatrixConfig = components['schemas']['RiskMatrix']
export type RiskTreatment = components['schemas']['RiskTreatment']
export type RiskStatus = components['schemas']['RiskStatus']
export type RiskExposureSummary = components['schemas']['RiskExposureSummary']
export type RiskScenarioDraft = components['schemas']['RiskScenarioDraft']
export type RiskReviewMonths = components['schemas']['RiskReviewMonths']
export type RiskOwner = components['schemas']['RiskOwner']
export type Asset = components['schemas']['Asset']
export type AssetPage = components['schemas']['AssetPage']
export type AssetType = components['schemas']['AssetType']
export type Roadmap = components['schemas']['Roadmap']
export type RoadmapAction = components['schemas']['RoadmapAction']
export type RoadmapSummary = components['schemas']['RoadmapSummary']

/** Query keys of the risk register; every one starts with the plugin id, so invalidating `risks` reaches them all. */
export const KEYS = {
  risks: ['risk-assets', 'risks'] as const,
  matrix: ['risk-assets', 'risk-matrix'] as const,
  owners: ['risk-assets', 'risk-owners'] as const,
  assets: ['risk-assets', 'assets'] as const,
  /** The assessment plugin's roadmap, read over HTTP (plugins never import each other). */
  roadmap: ['risk-assets', 'roadmap'] as const,
  /** Which frameworks have a roadmap; under `roadmap`, so saving a risk refreshes it too. */
  roadmaps: ['risk-assets', 'roadmap', 'list'] as const,
}

/** ISO/IEC 27005 treatment options, in the order the form shows them (wording from the prototype). */
export const TREATMENTS: { value: RiskTreatment; label: string; hint: string }[] = [
  { value: 'mitigate', label: 'Mitigar', hint: 'Reduzir o risco com ações do roadmap, que sobem de prioridade (ISO/IEC 27005: modificar).' },
  { value: 'accept', label: 'Aceitar', hint: 'Manter o risco como está, de forma consciente (reter).' },
  { value: 'avoid', label: 'Evitar', hint: 'Deixar de fazer a atividade que cria o risco.' },
  { value: 'transfer', label: 'Partilhar', hint: 'Transferir parte do risco, por exemplo para um seguro ou fornecedor.' },
]

export const TREATMENT_LABEL: Record<RiskTreatment, string> = Object.fromEntries(
  TREATMENTS.map((t) => [t.value, t.label]),
) as Record<RiskTreatment, string>

export const ASSET_TYPE_LABEL: Record<AssetType, string> = {
  server: 'Servidor',
  network: 'Rede',
  application: 'Aplicação',
  database: 'Base de dados',
  equipment: 'Equipamento',
  'cloud-service': 'Serviço na nuvem',
  storage: 'Armazenamento',
  'ot-system': 'Sistema industrial',
  vendor: 'Fornecedor',
  other: 'Outro',
}

/** Where a risk is in its life (risk-assets#19), in the prototype's words. */
export const STATUS_LABEL: Record<RiskStatus, string> = {
  open: 'Por tratar',
  in_treatment: 'Em tratamento',
  treated: 'Tratado',
  accepted: 'Aceite',
  archived: 'Arquivado',
}

/** "Próxima revisão": how often the risk is reviewed. */
export const REVIEW_OPTIONS: { value: RiskReviewMonths; label: string }[] = [
  { value: 3, label: 'Daqui a 3 meses' },
  { value: 6, label: 'Daqui a 6 meses' },
  { value: 12, label: 'Daqui a 1 ano' },
]

const EUROS = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0 })

/** `25000` as `25 000 €` (pt-PT). */
export const euros = (n: number) => `${EUROS.format(n)} €`

/** The expected cost of treating the risk and its date, as `4 500 € até 31/03/2027`; null with neither. */
export const mitigationPlan = (risk: Pick<Risk, 'mitigationCostEur' | 'mitigationDueOn'>) => {
  const parts = [
    risk.mitigationCostEur == null ? null : euros(risk.mitigationCostEur),
    risk.mitigationDueOn ? `até ${shortDate(risk.mitigationDueOn)}` : null,
  ].filter((part): part is string => part !== null)
  return parts.length === 0 ? null : parts.join(' ')
}

/** The risk's own exposure estimate as `entre 1 000 € e 25 000 €`; null without one. */
export const exposureRange = (risk: Pick<Risk, 'exposureMinEur' | 'exposureMaxEur'>) =>
  risk.exposureMinEur == null || risk.exposureMaxEur == null
    ? null
    : `entre ${euros(risk.exposureMinEur)} e ${euros(risk.exposureMaxEur)}`

/** `2027-04-16` as `16/04/2027`. */
export const shortDate = (iso: string) => iso.split('-').reverse().join('/')

export const LEVEL_LABEL = { low: 'baixo', medium: 'médio', high: 'alto' } as const

/** Shown when a risk is about the organization as a whole. */
export const WHOLE_ORGANIZATION = 'Toda a organização'
/** Shown when a risk's asset was deleted from the inventory since. */
export const ASSET_REMOVED = 'Ativo removido do inventário'

/** What the Designated Officer reads as the risk's name: the plain-language sentence when the consultant wrote one. */
export const clientTitle = (risk: Pick<Risk, 'threat' | 'plainLanguage'>) => risk.plainLanguage ?? risk.threat
