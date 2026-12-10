import { fireEvent, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { describe as describeEvent } from './RiskHistory'
import { RiskReadDrawer } from './RiskReadDrawer'
import { RisksPage } from './RisksPage'
import { ASSETS, MATRIX, OWNERS, RISKS, page } from '../test/fixtures'
import { ANALYST, RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

const HISTORY = '/audit/events?entityType=risk&entityId=r1&pageSize=50'
const NAMES = 'POST /users/names'
const event = (action: string, details: Record<string, unknown>, actor = 'u1') =>
  ({ id: `${action}-${actor}`, actor, action, entityType: 'risk', entityId: 'r1', details, provenance: null, occurredAt: '2026-11-28T15:40:00Z' })

const PEOPLE: Record<string, { name: string; kind: string }> = {
  u1: { name: 'Marta Costa', kind: 'person' },
  c2: { name: 'Pedro Lima', kind: 'person' },
  gone: { name: 'Utilizador removido', kind: 'removed' },
}
/** `POST /users/names`: answers only the subjects it was asked for, like the core. */
const names = (_path: string, init?: RequestInit) => {
  const { subjects } = JSON.parse(String(init?.body)) as { subjects: string[] }
  return { names: Object.fromEntries(subjects.filter((s) => s in PEOPLE).map((s) => [s, PEOPLE[s]])) }
}

const routes = (history: unknown) => ({
  '/risk-assets/risks?page=0&pageSize=100': page(RISKS),
  '/risk-assets/risk-matrix': MATRIX,
  '/risk-assets/assets?page=0&pageSize=100': page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  [HISTORY]: history,
  [NAMES]: names,
})

async function openHistory(history: unknown, { url = '/portfolio/acme/risks?risk=r1', host = {} } = {}) {
  const view = renderWithHost(<RisksPage />, { url, host: { api: fakeApi(routes(history)), ...host } })
  const dialog = await screen.findByRole('dialog', { name: /Ransomware no servidor de produção|Um vírus pode parar a produção/ })
  fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'Histórico' }))
  return { dialog, ...view }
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

  it('describes status changes and the new fields', () => {
    expect(describeEvent(event('risk.status-changed', { from: 'in_treatment', to: 'treated' }))).toBe('mudou o estado para tratado')
    expect(describeEvent(event('risk.status-changed', {}))).toBe('mudou o estado do risco')
    expect(describeEvent(event('risk.updated', { changed: ['description', 'reviewMonths', 'residual'] })))
      .toBe('alterou a descrição, a próxima revisão e o risco residual')
    expect(describeEvent(event('risk.updated', { changed: ['treatment'], from: 'treated', to: 'accepted' })))
      .toBe('alterou o tratamento; o estado passou para aceite')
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

  it('shows the consultant who changed the risk by name, never by id', async () => {
    const { dialog } = await openHistory({
      items: [
        event('risk.updated', { changed: ['treatment'] }),
        event('risk.updated', { changed: ['impact'] }, 'c2'),
        event('risk.updated', { changed: ['ownerId'] }, 'system'),
        event('risk.registered', { level: 'high' }, 'gone'),
      ],
    })
    expect(await within(dialog).findByText('Pedro Lima')).toBeInTheDocument()
    const entries = within(dialog).getAllByRole('listitem')
    expect(entries[0]).toHaveTextContent('Marta Costa alterou o tratamento')
    expect(entries[1]).toHaveTextContent('Pedro Lima alterou o impacto')
    expect(entries[2]).toHaveTextContent('Sistema alterou o responsável')
    expect(entries[3]).toHaveTextContent('Utilizador removido registou o risco, com nível alto')
    expect(dialog).not.toHaveTextContent(/\bc2\b|\bgone\b/)
    expect(within(dialog).queryByRole('button', { name: 'Guardar alterações' })).not.toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Fechar' })).toBeInTheDocument()
  })

  it('shows the Designated Officer the history of a risk in the register', async () => {
    const { dialog } = await openHistory({ items: [event('risk.updated', { changed: ['treatment'] }, 'c2')] },
      { url: '/org/acme/risks?risk=r1', host: { can: RESPONSIBLE, user: { id: 'd1', name: 'Rui Santos', roles: ['responsible'] } } })
    expect(await within(dialog).findByRole('list', { name: 'Histórico do risco' })).toBeInTheDocument()
    expect(await within(dialog).findByText('Pedro Lima')).toBeInTheDocument()
    expect(within(dialog).getByRole('listitem')).toHaveTextContent('Pedro Lima alterou o tratamento')
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
  })

  it('has no history tab, and reads no audit trail, without audit:read', () => {
    const { host } = renderWithHost(
      <RiskReadDrawer risk={RISKS[0]} matrix={MATRIX} assetName="Servidor de produção" ownerName={null} onClose={() => {}} />,
      { host: { can: ANALYST, api: fakeApi(routes({ items: [] })) } },
    )
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('tab', { name: 'Histórico' })).not.toBeInTheDocument()
    expect(within(dialog).getByText('Responsável pelo risco')).toBeInTheDocument()
    expect(host.api).not.toHaveBeenCalled()
  })

  it('says when there is no history', async () => {
    const { dialog } = await openHistory({ items: [] })
    expect(await within(dialog).findByText('Ainda não há alterações registadas.')).toBeInTheDocument()
  })

  it('shows the error when the history cannot be read', async () => {
    const { dialog } = await openHistory(new ApiError(403, HISTORY, undefined, { code: 'FORBIDDEN', detail: 'Sem acesso ao histórico.' }))
    expect(await within(dialog).findByText('Sem acesso ao histórico.')).toBeInTheDocument()
  })
})
