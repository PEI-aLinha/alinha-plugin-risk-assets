import type { Risk, RiskInput, RiskReviewMonths, RiskTreatment } from './types'

/** The form's state. `null` means "not chosen" (no asset: a risk to the whole organization; no owner). */
export interface RiskForm {
  assetId: string | null
  threat: string
  vulnerability: string
  likelihood: number | null
  impact: number | null
  treatment: RiskTreatment | null
  ownerId: string | null
  /** Kept while another treatment is chosen, so switching back does not lose it; sent only with `accept`. */
  acceptanceJustification: string
  plainLanguage: string
  /** Roadmap actions that mitigate the risk. Kept while another treatment is chosen; sent only with `mitigate`. */
  actionIds: string[]
  /** New roadmap actions to create with the risk, in its save (alinha#239). Sent only with `mitigate`. */
  proposedActions: string[]
  /** Technical description, for the technical team (risk-assets#19). */
  description: string
  /** "Próxima revisão": 3, 6 or 12 months, or none. */
  reviewMonths: RiskReviewMonths | null
  /** Whether the residual risk is given; the two values are kept while it is off, and sent only when on. */
  hasResidual: boolean
  residualLikelihood: number | null
  residualImpact: number | null
  /** Own estimate of the financial exposure, in whole euros, as typed ("" when not given): both or neither. */
  exposureMinEur: string
  exposureMaxEur: string
  /** What the mitigation is expected to cost (whole euros, as typed) and by when (`yyyy-mm-dd`); "" when not given. Sent only with `mitigate`. */
  mitigationCostEur: string
  mitigationDueOn: string
}

export type RiskField = keyof RiskForm
export type RiskErrors = Partial<Record<RiskField, string>>

/** Same limits and messages as the server (`RiskValidator`), so the form says it before the request. */
/** Minimums as in the prototype; a text saved before them stays valid while unchanged (same as the server). */
export const THREAT_MIN = 5
export const ACCEPTANCE_JUSTIFICATION_MIN = 10
export const THREAT_MAX = 200
export const VULNERABILITY_MAX = 500
export const ACCEPTANCE_JUSTIFICATION_MAX = 1000
export const PLAIN_LANGUAGE_MAX = 300
export const DESCRIPTION_MAX = 2000
/** The most an exposure estimate may be, in euros (same as the server). */
export const EXPOSURE_MAX_EUR = 1_000_000_000
export const RESIDUAL_ABOVE_CURRENT =
  'O risco residual não pode ser maior do que o risco atual: o tratamento só o mantém ou reduz.'

/** The wizard's steps (prototype: Identificar → Avaliar → Tratar) and the fields each one asks. */
export const STEPS: { label: string; description: string; fields: RiskField[] }[] = [
  { label: 'Identificar', description: 'O que pode correr mal e a que ativo', fields: ['assetId', 'threat', 'vulnerability', 'description', 'plainLanguage'] },
  { label: 'Avaliar', description: 'Quão provável e quão grave', fields: ['likelihood', 'impact', 'exposureMinEur', 'exposureMaxEur'] },
  { label: 'Tratar', description: 'O que fazer e quem acompanha', fields: ['treatment', 'acceptanceJustification', 'actionIds', 'proposedActions', 'mitigationCostEur', 'mitigationDueOn', 'residualLikelihood', 'reviewMonths', 'ownerId'] },
]

export const emptyForm = (assetId: string | null = null): RiskForm => ({
  assetId, threat: '', vulnerability: '', likelihood: null, impact: null, treatment: null, ownerId: null,
  acceptanceJustification: '', plainLanguage: '', actionIds: [], proposedActions: [],
  description: '', reviewMonths: null, hasResidual: false, residualLikelihood: null, residualImpact: null,
  exposureMinEur: '', exposureMaxEur: '', mitigationCostEur: '', mitigationDueOn: '',
})

export const formOf = (risk: Risk): RiskForm => ({
  assetId: risk.assetId,
  threat: risk.threat,
  vulnerability: risk.vulnerability ?? '',
  likelihood: risk.likelihood,
  impact: risk.impact,
  treatment: risk.treatment,
  ownerId: risk.ownerId,
  acceptanceJustification: risk.acceptanceJustification ?? '',
  plainLanguage: risk.plainLanguage ?? '',
  actionIds: [...(risk.actionIds ?? [])],
  proposedActions: [],
  description: risk.description ?? '',
  reviewMonths: risk.reviewMonths ?? null,
  hasResidual: risk.residualLikelihood != null,
  residualLikelihood: risk.residualLikelihood ?? null,
  residualImpact: risk.residualImpact ?? null,
  exposureMinEur: risk.exposureMinEur == null ? '' : String(risk.exposureMinEur),
  exposureMaxEur: risk.exposureMaxEur == null ? '' : String(risk.exposureMaxEur),
  mitigationCostEur: risk.mitigationCostEur == null ? '' : String(risk.mitigationCostEur),
  mitigationDueOn: risk.mitigationDueOn ?? '',
})

/** Both residual values, never above the current risk (same rule as the server). */
function residualError(form: RiskForm): string | undefined {
  const { likelihood, impact, residualLikelihood, residualImpact } = form
  if (residualLikelihood === null || residualImpact === null) {
    return 'Indique a probabilidade e o impacto previstos depois do tratamento.'
  }
  if (likelihood !== null && impact !== null && residualLikelihood * residualImpact > likelihood * impact) {
    return RESIDUAL_ABOVE_CURRENT
  }
  return undefined
}

/** A typed amount as whole euros: spaces are ignored (`25 000`); `null` when it is not a whole number in range. */
export function parseEuros(text: string): number | null {
  const digits = text.replace(/[\s\u00a0\u202f]/g, '')
  if (!/^\d{1,10}$/.test(digits)) return null
  const value = Number(digits)
  return value <= EXPOSURE_MAX_EUR ? value : null
}

/** Both amounts or neither, whole euros from 0 to a thousand million, the minimum not above the maximum. */
function exposureErrors(form: RiskForm, fields: readonly RiskField[]): RiskErrors {
  const min = form.exposureMinEur.trim()
  const max = form.exposureMaxEur.trim()
  const range = 'Indique um valor inteiro em euros, entre 0 e 1 000 000 000.'
  const errors: RiskErrors = {}
  if (!min && !max) return errors
  if (!min) errors.exposureMinEur = 'Indique também o valor mínimo da exposição.'
  else if (parseEuros(min) === null) errors.exposureMinEur = range
  if (!max) errors.exposureMaxEur = 'Indique também o valor máximo da exposição.'
  else if (parseEuros(max) === null) errors.exposureMaxEur = range
  const low = parseEuros(min)
  const high = parseEuros(max)
  if (low !== null && high !== null && low > high) errors.exposureMaxEur = 'O valor máximo não pode ser menor do que o mínimo.'
  return Object.fromEntries(Object.entries(errors).filter(([k]) => fields.includes(k as RiskField)))
}

/** The expected cost of a mitigation, if typed: whole euros from 0 to a thousand million. Only for a mitigated risk. */
function mitigationErrors(form: RiskForm, fields: readonly RiskField[]): RiskErrors {
  const cost = form.mitigationCostEur.trim()
  if (form.treatment !== 'mitigate' || !cost || !fields.includes('mitigationCostEur')) return {}
  return parseEuros(cost) === null ? { mitigationCostEur: 'Indique um valor inteiro em euros, entre 0 e 1 000 000 000.' } : {}
}

/**
 * Errors of [fields] (all by default). The server checks the same and more (scale values, membership). [saved] is
 * the risk as stored, when editing: what it already had before a rule existed stays valid while unchanged.
 */
export function validate(
  form: RiskForm,
  fields: readonly RiskField[] = STEPS.flatMap((s) => s.fields),
  saved?: RiskForm,
): RiskErrors {
  const errors: RiskErrors = {}
  const threat = form.threat.trim()
  if (fields.includes('threat')) {
    if (!threat) errors.threat = 'Descreva o que pode acontecer.'
    else if (threat.length < THREAT_MIN && threat !== saved?.threat.trim()) {
      errors.threat = `Descreva a ameaça com pelo menos ${THREAT_MIN} caracteres.`
    } else if (threat.length > THREAT_MAX) errors.threat = `Use no máximo ${THREAT_MAX} caracteres.`
  }
  if (fields.includes('vulnerability') && form.vulnerability.trim().length > VULNERABILITY_MAX) {
    errors.vulnerability = `Use no máximo ${VULNERABILITY_MAX} caracteres.`
  }
  if (fields.includes('plainLanguage') && form.plainLanguage.trim().length > PLAIN_LANGUAGE_MAX) {
    errors.plainLanguage = `Use no máximo ${PLAIN_LANGUAGE_MAX} caracteres.`
  }
  if (fields.includes('acceptanceJustification') && form.treatment === 'accept') {
    const justification = form.acceptanceJustification.trim()
    if (!justification) errors.acceptanceJustification = 'Explique porque é que a empresa aceita este risco.'
    else if (justification.length < ACCEPTANCE_JUSTIFICATION_MIN && justification !== saved?.acceptanceJustification.trim()) {
      errors.acceptanceJustification =
        `Explique com pelo menos ${ACCEPTANCE_JUSTIFICATION_MIN} caracteres porque é que a empresa aceita este risco.`
    } else if (justification.length > ACCEPTANCE_JUSTIFICATION_MAX) {
      errors.acceptanceJustification = `Use no máximo ${ACCEPTANCE_JUSTIFICATION_MAX} caracteres.`
    }
  }
  // A risk mitigated before links were required keeps its treatment without links (alinha#239).
  const unlinkedLegacy = saved?.treatment === 'mitigate' && saved.actionIds.length === 0
  const links = form.actionIds.length + form.proposedActions.length
  if (fields.includes('actionIds') && form.treatment === 'mitigate' && links === 0 && !unlinkedLegacy) {
    errors.actionIds = 'Para mitigar, ligue pelo menos uma ação do roadmap (ou proponha uma nova).'
  }
  if (fields.includes('description') && form.description.trim().length > DESCRIPTION_MAX) {
    errors.description = `Use no máximo ${DESCRIPTION_MAX} caracteres.`
  }
  if (fields.includes('residualLikelihood') && form.hasResidual) {
    const residual = residualError(form)
    if (residual) errors.residualLikelihood = residual
  }
  Object.assign(errors, exposureErrors(form, fields), mitigationErrors(form, fields))
  if (fields.includes('likelihood') && form.likelihood === null) errors.likelihood = 'Escolha a probabilidade.'
  if (fields.includes('impact') && form.impact === null) errors.impact = 'Escolha o impacto.'
  return errors
}

/**
 * The request body. Call only on a form without [validate] errors. [roadmapFramework]: the roadmap new actions go
 * to; sent only with proposed actions, and only when one was chosen (the server's default otherwise).
 */
export const toInput = (form: RiskForm, roadmapFramework?: string): RiskInput => ({
  assetId: form.assetId,
  threat: form.threat.trim(),
  vulnerability: form.vulnerability.trim() || null,
  likelihood: form.likelihood ?? 0,
  impact: form.impact ?? 0,
  treatment: form.treatment,
  ownerId: form.ownerId,
  acceptanceJustification: form.treatment === 'accept' ? form.acceptanceJustification.trim() : null,
  plainLanguage: form.plainLanguage.trim() || null,
  actionIds: form.treatment === 'mitigate' ? [...new Set(form.actionIds)] : [],
  proposedActions: form.treatment === 'mitigate' ? form.proposedActions : [],
  description: form.description.trim() || null,
  reviewMonths: form.reviewMonths,
  residualLikelihood: form.hasResidual ? form.residualLikelihood : null,
  residualImpact: form.hasResidual ? form.residualImpact : null,
  exposureMinEur: parseEuros(form.exposureMinEur),
  exposureMaxEur: parseEuros(form.exposureMaxEur),
  mitigationCostEur: form.treatment === 'mitigate' ? parseEuros(form.mitigationCostEur) : null,
  mitigationDueOn: form.treatment === 'mitigate' ? form.mitigationDueOn || null : null,
  ...(roadmapFramework && form.treatment === 'mitigate' && form.proposedActions.length > 0 ? { roadmapFramework } : {}),
})

const FIELDS = new Set<string>(STEPS.flatMap((s) => s.fields))
export const isFormField = (field: string): field is RiskField => FIELDS.has(field)

/** The first step that has one of [errors], or null. */
export function firstStepWithError(errors: RiskErrors): number | null {
  const index = STEPS.findIndex((s) => s.fields.some((f) => errors[f]))
  return index === -1 ? null : index
}

/** Same set of ids, in any order (ids are unique). */
const sameIds = (a: string[], b: string[]) => {
  const inB = new Set(b)
  return a.length === b.length && a.every((id) => inB.has(id))
}

export const isSameForm = (a: RiskForm, b: RiskForm) =>
  (Object.keys(a) as RiskField[]).every((k) =>
    k === 'actionIds' ? sameIds(a.actionIds, b.actionIds)
      : k === 'proposedActions' ? a.proposedActions.join('\n') === b.proposedActions.join('\n')
        : a[k] === b[k])
