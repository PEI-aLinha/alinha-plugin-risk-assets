import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { describe as describeEvent } from './RiskHistory'
import { RisksPage } from './RisksPage'
import { ASSETS, MATRIX, OWNERS, RISKS, page } from '../test/fixtures'
import { fakeApi, renderWithHost } from '../test/renderWithHost'

const HISTORY = '/audit/events?entityType=risk&entityId=r1&pageSize=50'
const event = (action: string, details: Record<string, unknown>, actor = 'u1') =>
  ({ id: `${action}-${actor}`, actor, action, entityType: 'risk', entityId: 'r1', details, provenance: null, occurredAt: '2026-11-28T15:40:00Z' })

const routes = (history: unknown) => ({
  '/risk-assets/risks?page=0&pageSize=100': page(RISKS),
  '/risk-assets/risk-matrix': MATRIX,
  '/risk-assets/assets?page=0&pageSize=100': page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  [HISTORY]: history,
})

async function openHistory(history: unknown) {
  renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks?risk=r1', host: { api: fakeApi(routes(history)) } })
  const dialog = await screen.findByRole('dialog', { name: 'Ransomware no servidor de produção' })
  fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'Histórico' }))
  return dialog
}

describe('RiskHistory', () => {
  it('describes each audit entry in plain words, without values', () => {
    expect(describeEvent(event('risk.registered', { level: 'high' }))).toBe('registou o risco, com nível alto')
    expect(describeEvent(event('risk.updated', { changed: ['likelihood', 'treatment'], levelBefore: 'high', level: 'medium' })))
      .toBe('alterou a probabilidade e o tratamento; o nível passou de alto para médio')
    expect(describeEvent(event('risk.updated', { changed: ['threat', 'vulnerability', 'ownerId'] })))
      .toBe('alterou a ameaça, a fragilidade e o responsável')
    expect(describeEvent(event('risk.updated', { changed: ['treatment', 'actions'] })))
      .toBe('alterou o tratamento e as ações do roadmap')
    expect(describeEvent(event('risk.updated', {}))).toBe('alterou o risco')
  })

  it('names the linked roadmap actions when the roadmap has them, and counts them otherwise', () => {
    const titleOf = (id: string) => ({ a: 'MFA', b: 'Cópias' } as Record<string, string>)[id]
    expect(describeEvent(event('risk.registered', { level: 'high', actionIds: ['a', 'b'] }), titleOf))
      .toBe('registou o risco, com nível alto, ligado a 2 ações do roadmap: "MFA" e "Cópias"')
    expect(describeEvent(event('risk.updated', { changed: ['threat', 'actions'], actionsAdded: ['a'], actionsRemoved: ['gone'] }), titleOf))
      .toBe('alterou a ameaça; ligou o risco a 1 ação do roadmap: "MFA"; desligou 1 ação do roadmap')
    expect(describeEvent(event('risk.updated', { changed: ['actions'], actionsAdded: ['a'] })))
      .toBe('ligou o risco a 1 ação do roadmap')
  })

  it('lists who changed the risk, the reader by name and other consultants as the consultant', async () => {
    const dialog = await openHistory({ items: [event('risk.updated', { changed: ['treatment'] }), event('risk.registered', { level: 'high' }, 'other')] })
    const entries = await within(dialog).findAllByRole('listitem')
    expect(entries[0]).toHaveTextContent('Marta Costa alterou o tratamento')
    expect(entries[1]).toHaveTextContent('A consultora registou o risco, com nível alto')
    expect(within(dialog).queryByRole('button', { name: 'Guardar alterações' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Fechar' })).toBeInTheDocument()
  })

  it('says when there is no history, and when it cannot be read', async () => {
    const dialog = await openHistory({ items: [] })
    expect(await within(dialog).findByText('Ainda não há alterações registadas.')).toBeInTheDocument()
  })

  it('shows the error when the history cannot be read', async () => {
    const dialog = await openHistory(new ApiError(403, HISTORY, undefined, { code: 'FORBIDDEN', detail: 'Sem acesso ao histórico.' }))
    expect(await within(dialog).findByText('Sem acesso ao histórico.')).toBeInTheDocument()
  })
})
