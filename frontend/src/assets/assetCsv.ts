import { parsePtDate } from '@alinha/ui'
import { csvCell } from '../risks/exportRisks'
import { shortDate } from '../risks/types'
import { toInput, validateAsset, type AssetFormValues } from './assetFormModel'
import { ASSET_TYPE_LABEL, CRITICALITY_OPTIONS, type Asset, type AssetInput, type AssetType, type Criticality, type CriticalService } from './types'

/** The columns of the export and of the import template, so a file exported can be imported again. */
export const ASSET_CSV_HEADERS = ['Nome', 'Tipo', 'Descrição', 'Responsável', 'Criticidade', 'Serviços críticos', 'Próxima revisão'] as const

/** The most rows one import takes: an SME has tens of assets, and each row is a request. */
export const MAX_IMPORT_ROWS = 200

const SERVICE_SEPARATOR = '; '
const CRITICALITY_LABEL: Record<Criticality, string> = { high: 'Alta', medium: 'Média', low: 'Baixa' }

/** The inventory as CSV (`;`, as Portuguese spreadsheets expect), in the given order. */
export function assetsCsv(assets: Asset[], services: CriticalService[]): string {
  const rows = assets.map((a) => [
    a.name, ASSET_TYPE_LABEL[a.type], a.description ?? '', a.owner, CRITICALITY_LABEL[a.criticality],
    a.serviceIds.map((id) => services.find((s) => s.id === id)?.name).filter(Boolean).join(SERVICE_SEPARATOR),
    a.nextReviewOn ? shortDate(a.nextReviewOn) : '',
  ])
  return [[...ASSET_CSV_HEADERS], ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n')
}

/** The template: the header and two example rows that show the accepted values. */
export function assetTemplateCsv(): string {
  const examples = [
    ['Servidor de ficheiros', 'Servidor', 'Guarda os documentos da empresa', 'Equipa de TI', 'Alta', '', ''],
    ['Programa de faturação', 'Aplicação', '', 'Direção financeira', 'Média', '', ''],
    ['Empresa de contabilidade', 'Fornecedor', '', 'Direção financeira', 'Média', '', '31/03/2027'],
  ]
  return [[...ASSET_CSV_HEADERS], ...examples].map((r) => r.map(csvCell).join(';')).join('\r\n')
}

/** Splits CSV text into rows of cells: quotes, doubled quotes and line breaks inside quotes are handled. */
export function parseCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  const endRow = () => { row.push(cell); cell = ''; rows.push(row); row = [] }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === delimiter) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; endRow() }
    else cell += c
  }
  if (cell !== '' || row.length > 0) endRow()
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

const normalize = (s: string) => s.trim().normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
/** Undoes the leading `'` the export adds before `= + - @`, so an exported file imports back unchanged. */
const unescapeCell = (s: string) => (/^'[=+\-@]/.test(s) ? s.slice(1) : s).trim()

export interface ImportRow {
  /** The line in the file (the header is line 1), for the error message. */
  line: number
  input: AssetInput
}
export interface ImportError {
  line: number
  message: string
}
export interface ImportPlan {
  rows: ImportRow[]
  errors: ImportError[]
}

const TYPE_BY_NAME = new Map<string, AssetType>(
  (Object.entries(ASSET_TYPE_LABEL) as [AssetType, string][]).flatMap(([id, label]) => [[normalize(id), id], [normalize(label), id]]),
)
const CRITICALITY_BY_NAME = new Map<string, Criticality>(
  CRITICALITY_OPTIONS.flatMap(({ value, label }) => [[normalize(value), value], [normalize(label), value]]),
)

/**
 * Reads an import file into the assets to create and the lines to fix. Nothing is sent from here: the server still
 * checks every asset (unique name, known services). A line with any problem is left out, the others still import.
 */
export function planImport(text: string, services: CriticalService[]): ImportPlan {
  const clean = text.replace(/^\uFEFF/, '')
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? ''
  const delimiter = firstLine.split(';').length >= firstLine.split(',').length ? ';' : ','
  const [header, ...body] = parseCsv(clean, delimiter)
  if (!header) return { rows: [], errors: [{ line: 1, message: 'O ficheiro está vazio.' }] }
  const column = (name: string) => header.findIndex((h) => normalize(h) === normalize(name))
  const index = Object.fromEntries(ASSET_CSV_HEADERS.map((h) => [h, column(h)])) as Record<(typeof ASSET_CSV_HEADERS)[number], number>
  const missing = (['Nome', 'Tipo', 'Responsável'] as const).filter((h) => index[h] < 0)
  if (missing.length > 0) {
    return { rows: [], errors: [{ line: 1, message: `Faltam as colunas: ${missing.join(', ')}. Use o modelo.` }] }
  }
  if (body.length > MAX_IMPORT_ROWS) {
    return { rows: [], errors: [{ line: 1, message: `O ficheiro tem mais de ${MAX_IMPORT_ROWS} ativos. Divida-o em partes.` }] }
  }
  const serviceByName = new Map(services.map((s) => [normalize(s.name), s.id]))
  const cell = (r: string[], h: (typeof ASSET_CSV_HEADERS)[number]) => unescapeCell(index[h] < 0 ? '' : r[index[h]] ?? '')

  const rows: ImportRow[] = []
  const errors: ImportError[] = []
  body.forEach((r, i) => {
    const line = i + 2
    const problems: string[] = []
    const type = TYPE_BY_NAME.get(normalize(cell(r, 'Tipo')))
    const criticalityText = cell(r, 'Criticidade')
    const criticality = criticalityText ? CRITICALITY_BY_NAME.get(normalize(criticalityText)) : 'high'
    const serviceIds: string[] = []
    for (const name of cell(r, 'Serviços críticos').split(/[;|]/).map((s) => s.trim()).filter(Boolean)) {
      const id = serviceByName.get(normalize(name))
      if (id) serviceIds.push(id)
      else problems.push(`o serviço crítico "${name}" não existe`)
    }
    const reviewText = cell(r, 'Próxima revisão')
    const nextReviewOn = reviewText ? parsePtDate(reviewText) : ''
    if (nextReviewOn === null) problems.push('a próxima revisão deve ser uma data, por exemplo 31/03/2027')
    const values: AssetFormValues = {
      name: cell(r, 'Nome'), type: type ?? '', description: cell(r, 'Descrição'), owner: cell(r, 'Responsável'),
      criticality: criticality ?? 'high', serviceIds: [...new Set(serviceIds)],
      nextReviewOn: nextReviewOn ?? '',
    }
    problems.push(...Object.values(validateAsset(values)))
    if (!criticality) problems.push('a criticidade deve ser Alta, Média ou Baixa')
    if (problems.length > 0) errors.push({ line, message: problems.join(' ') })
    else rows.push({ line, input: toInput(values) })
  })
  return { rows, errors }
}
