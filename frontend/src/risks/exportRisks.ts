import { OLDER_ROADMAP_ACTION } from './RoadmapActionPicker'
import { actionCount, type RiskNames } from './RiskTable'
import { LEVEL_LABEL, STATUS_LABEL, TREATMENT_LABEL, clientTitle, shortDate, type Risk, type RiskMatrixConfig, type RoadmapAction } from './types'

/** Quotes a cell; a leading `= + - @` gets a `'` so a spreadsheet does not run it as a formula (CSV injection). */
export function csvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value
  return `"${safe.replace(/"/g, '""')}"`
}

/**
 * The linked actions of [risk]: their titles, `; `-separated, when the roadmap can be read ([actions]); otherwise how
 * many there are.
 */
function linkedActions(risk: Risk, actions: RoadmapAction[] | undefined): string {
  if (risk.actionIds.length === 0) return ''
  if (!actions) return actionCount(risk.actionIds.length)
  return risk.actionIds.map((id) => actions.find((a) => a.id === id)?.title ?? OLDER_ROADMAP_ACTION).join('; ')
}

/** The register as CSV (`;`, as Portuguese spreadsheets expect), in the list's order and with the server's levels. */
export function risksCsv(
  risks: Risk[], matrix: RiskMatrixConfig, names: RiskNames, forClient: boolean, actions?: RoadmapAction[],
): string {
  const label = (steps: RiskMatrixConfig['likelihood'], v: number) => steps.find((s) => s.value === v)?.label ?? String(v)
  const headers = [
    ...(forClient ? ['O que pode acontecer'] : ['Risco', 'O que isto significa para a empresa']),
    'Ativo', 'Fragilidade', 'Probabilidade', 'Impacto', 'Nível', 'Tratamento', 'Ações ligadas', 'Justificação da aceitação',
    'Responsável pelo risco', 'Estado', 'Próxima revisão', 'Nível residual',
  ]
  const rows = risks.map((r) => [
    ...(forClient ? [clientTitle(r)] : [r.threat, r.plainLanguage ?? '']),
    names.asset(r),
    r.vulnerability ?? '',
    label(matrix.likelihood, r.likelihood),
    label(matrix.impact, r.impact),
    LEVEL_LABEL[r.level],
    r.treatment ? TREATMENT_LABEL[r.treatment] : 'Por decidir',
    linkedActions(r, actions),
    r.acceptanceJustification ?? '',
    names.owner(r) ?? '',
    STATUS_LABEL[r.status],
    r.nextReviewAt ? shortDate(r.nextReviewAt) : '',
    r.residualLevel ? LEVEL_LABEL[r.residualLevel] : '',
  ])
  return [headers, ...rows].map((row) => row.map(csvCell).join(';')).join('\r\n')
}

/** Saves [csv] as a file; the BOM makes Excel read the accents as UTF-8. */
export function downloadCsv(filename: string, csv: string): void {
  const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}
