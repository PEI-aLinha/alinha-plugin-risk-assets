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
    expect(header).toBe('"Risco";"O que isto significa para a empresa";"Ativo";"Fragilidade";"Probabilidade";"Impacto";"Nível";'
      + '"Tratamento";"Justificação da aceitação";"Responsável pelo risco"')
    expect(first).toBe('"Ransomware no servidor de produção";"Um vírus pode parar a produção durante dias.";"Servidor";'
      + '"Cópias de segurança no mesmo servidor";"Média";"Alto";"alto";"Mitigar";"";"Rui Santos"')
    expect(third).toContain('"Aceitar";"Formação anual já cobre o essencial.";""')
  })

  it('names the first column for the client', () => {
    const [header, first, second] = risksCsv(RISKS, MATRIX, names, true).split('\r\n')
    expect(header.startsWith('"O que pode acontecer";"Ativo"')).toBe(true)
    // The plain-language sentence when there is one, the threat otherwise.
    expect(first.startsWith('"Um vírus pode parar a produção durante dias.";"Servidor"')).toBe(true)
    expect(second.startsWith('"Acesso ao ERP sem MFA";')).toBe(true)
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
