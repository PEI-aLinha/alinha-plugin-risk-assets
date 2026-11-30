import type { Risk, RiskInput, RiskTreatment } from './types'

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
}

export type RiskField = keyof RiskForm
export type RiskErrors = Partial<Record<RiskField, string>>

/** Same limits and messages as the server (`RiskValidator`), so the form says it before the request. */
export const THREAT_MAX = 200
export const VULNERABILITY_MAX = 500
export const ACCEPTANCE_JUSTIFICATION_MAX = 1000
export const PLAIN_LANGUAGE_MAX = 300

/** The wizard's steps (prototype: Identificar → Avaliar → Tratar) and the fields each one asks. */
export const STEPS: { label: string; description: string; fields: RiskField[] }[] = [
  { label: 'Identificar', description: 'O que pode correr mal e a que ativo', fields: ['assetId', 'threat', 'vulnerability', 'plainLanguage'] },
  { label: 'Avaliar', description: 'Quão provável e quão grave', fields: ['likelihood', 'impact'] },
  { label: 'Tratar', description: 'O que fazer e quem acompanha', fields: ['treatment', 'acceptanceJustification', 'ownerId'] },
]

export const emptyForm = (assetId: string | null = null): RiskForm => ({
  assetId, threat: '', vulnerability: '', likelihood: null, impact: null, treatment: null, ownerId: null,
  acceptanceJustification: '', plainLanguage: '',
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
})

/** Errors of [fields] (all by default). The server checks the same and more (scale values, membership). */
export function validate(form: RiskForm, fields: readonly RiskField[] = STEPS.flatMap((s) => s.fields)): RiskErrors {
  const errors: RiskErrors = {}
  const threat = form.threat.trim()
  if (fields.includes('threat')) {
    if (!threat) errors.threat = 'Descreva o que pode acontecer.'
    else if (threat.length > THREAT_MAX) errors.threat = `Use no máximo ${THREAT_MAX} caracteres.`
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
    else if (justification.length > ACCEPTANCE_JUSTIFICATION_MAX) {
      errors.acceptanceJustification = `Use no máximo ${ACCEPTANCE_JUSTIFICATION_MAX} caracteres.`
    }
  }
  if (fields.includes('likelihood') && form.likelihood === null) errors.likelihood = 'Escolha a probabilidade.'
  if (fields.includes('impact') && form.impact === null) errors.impact = 'Escolha o impacto.'
  return errors
}

/** The request body. Call only on a form without [validate] errors. */
export const toInput = (form: RiskForm): RiskInput => ({
  assetId: form.assetId,
  threat: form.threat.trim(),
  vulnerability: form.vulnerability.trim() || null,
  likelihood: form.likelihood ?? 0,
  impact: form.impact ?? 0,
  treatment: form.treatment,
  ownerId: form.ownerId,
  acceptanceJustification: form.treatment === 'accept' ? form.acceptanceJustification.trim() : null,
  plainLanguage: form.plainLanguage.trim() || null,
})

const FIELDS = new Set<string>(STEPS.flatMap((s) => s.fields))
export const isFormField = (field: string): field is RiskField => FIELDS.has(field)

/** The first step that has one of [errors], or null. */
export function firstStepWithError(errors: RiskErrors): number | null {
  const index = STEPS.findIndex((s) => s.fields.some((f) => errors[f]))
  return index === -1 ? null : index
}

export const isSameForm = (a: RiskForm, b: RiskForm) =>
  (Object.keys(a) as RiskField[]).every((k) => a[k] === b[k])
