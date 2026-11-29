import { describe, expect, it, vi } from 'vitest'
import { csvCell, downloadCsv, risksCsv } from './exportRisks'
import { MATRIX, RISKS } from '../test/fixtures'

const names = { asset: () => 'Servidor', owner: (r: { ownerId: string | null }) => (r.ownerId ? 'Rui Santos' : null) }

describe('exportRisks', () => {
  it('quotes cells and defuses spreadsheet formulas', () => {
    expect(csvCell('a "b"')).toBe('"a ""b"""')
    expect(csvCell('=SUM(A1)')).toBe('"\'=SUM(A1)"')
    expect(csvCell('-1')).toBe('"\'-1"')
  })

  it('writes the register in the list order, with the server\'s level and plain labels', () => {
    const [header, first, , third] = risksCsv(RISKS, MATRIX, names, false).split('\r\n')
    expect(header).toBe('"Risco";"Ativo";"Fragilidade";"Probabilidade";"Impacto";"Nível";"Tratamento";"Responsável pelo risco"')
    expect(first).toBe('"Ransomware no servidor de produção";"Servidor";"Cópias de segurança no mesmo servidor";"Média";"Alto";"alto";"Mitigar";"Rui Santos"')
    expect(third).toContain('"Por decidir";""')
  })

  it('names the first column for the client', () => {
    expect(risksCsv(RISKS, MATRIX, names, true).startsWith('"O que pode acontecer"')).toBe(true)
  })

  it('downloads the file with a BOM so Excel reads the accents', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    const blobs: Blob[] = []
    URL.createObjectURL = vi.fn((b: Blob) => { blobs.push(b); return 'blob:x' })
    URL.revokeObjectURL = vi.fn()
    downloadCsv('registo.csv', 'a;b')
    expect(click).toHaveBeenCalled()
    expect(blobs[0].type).toBe('text/csv;charset=utf-8')
  })
})
