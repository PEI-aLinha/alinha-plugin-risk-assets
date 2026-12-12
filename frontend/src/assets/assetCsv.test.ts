import { describe, expect, it } from 'vitest'
import { assetTemplateCsv, assetsCsv, parseCsv, planImport } from './assetCsv'
import { BILLING, ERP, NAS } from '../test/assetFixtures'

const services = [BILLING]

describe('assetsCsv', () => {
  it('writes the header, then one row per asset with labels and service names', () => {
    const csv = assetsCsv([{ ...ERP, serviceIds: ['s1'] }, NAS], services)
    const [header, erp, nas] = csv.split('\r\n')
    expect(header).toBe('"Nome";"Tipo";"Descrição";"Responsável";"Criticidade";"Serviços críticos";"Próxima revisão"')
    expect(erp).toBe('"ERP";"Aplicação";"";"Equipa de TI";"Alta";"Faturação";""')
    expect(nas).toBe('"NAS de cópias";"Armazenamento";"";"Equipa de TI";"Média";"";""')
  })

  it('neutralises a cell a spreadsheet would run as a formula', () => {
    expect(assetsCsv([{ ...NAS, name: '=1+1' }], [])).toContain('"\'=1+1"')
  })
})

describe('parseCsv', () => {
  it('handles doubled quotes, delimiters and line breaks inside quotes', () => {
    expect(parseCsv('a;"b;""c""\nd";e\r\nf;g;h', ';')).toEqual([['a', 'b;"c"\nd', 'e'], ['f', 'g', 'h']])
  })
})

describe('planImport', () => {
  it('accepts its own template', () => {
    const plan = planImport(assetTemplateCsv(), services)
    expect(plan.errors).toEqual([])
    expect(plan.rows).toHaveLength(3)
    expect(plan.rows[0].input).toMatchObject({ name: 'Servidor de ficheiros', type: 'server', criticality: 'high' })
  })

  it('round-trips an export, with the BOM and service names', () => {
    const csv = '﻿' + assetsCsv([{ ...ERP, serviceIds: ['s1'] }], services)
    const plan = planImport(csv, services)
    expect(plan.errors).toEqual([])
    expect(plan.rows[0].input).toMatchObject({ name: 'ERP', type: 'application', owner: 'Equipa de TI', serviceIds: ['s1'] })
  })

  it('round-trips a vendor with its review date, in Portuguese', () => {
    const vendor = { ...NAS, name: 'Contabilista', type: 'vendor' as const, nextReviewOn: '2027-03-31' }
    const csv = assetsCsv([vendor], [])
    expect(csv.split('\r\n')[1]).toBe('"Contabilista";"Fornecedor";"";"Equipa de TI";"Média";"";"31/03/2027"')
    expect(planImport(csv, []).rows[0].input).toMatchObject({ type: 'vendor', nextReviewOn: '2027-03-31' })
  })

  it('rejects a review date that is not a date, and drops it for a type that is not a vendor', () => {
    const bad = planImport('Nome;Tipo;Responsável;Próxima revisão\nAlfa;Fornecedor;Ana;amanhã', [])
    expect(bad.errors[0].message).toMatch(/próxima revisão deve ser uma data/)
    const server = planImport('Nome;Tipo;Responsável;Próxima revisão\nAlfa;Servidor;Ana;31/03/2027', [])
    expect(server.rows[0].input.nextReviewOn).toBeNull()
  })

  it('reads a comma file and ids as well as labels, ignoring accents and case', () => {
    const plan = planImport('Nome,Tipo,Responsável,Criticidade\nCRM,CLOUD-SERVICE,Ana,media', services)
    expect(plan.rows[0].input).toMatchObject({ type: 'cloud-service', criticality: 'medium' })
  })

  it('reports each bad line and still keeps the good ones', () => {
    const csv = 'Nome;Tipo;Responsável;Criticidade;Serviços críticos\nAlfa;Servidor;Ana;Alta;\nBeta;Coisa;;Enorme;Inexistente'
    const plan = planImport(csv, services)
    expect(plan.rows.map((r) => r.input.name)).toEqual(['Alfa'])
    expect(plan.errors).toHaveLength(1)
    expect(plan.errors[0].line).toBe(3)
    expect(plan.errors[0].message).toMatch(/Inexistente.*Escolha o tipo.*responsável.*criticidade/)
  })

  it('asks for the template when a required column is missing, and rejects an empty file', () => {
    expect(planImport('Nome;Tipo\nAlfa;Servidor', services).errors[0].message).toMatch(/Faltam as colunas: Responsável/)
    expect(planImport('', services).errors[0].message).toMatch(/vazio/)
  })
})
