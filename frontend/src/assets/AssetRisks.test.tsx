import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ClientAssetsPage, ConsultantAssetsPage } from './AssetsPage'
import { describe as describeEvent } from './AssetHistory'
import { page, risk } from '../test/fixtures'
import { inventory } from '../test/assetFixtures'
import { CONSULTANT, RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

const RISK_LIST = '/risk-assets/risks?page=0&pageSize=100'
const HISTORY = '/audit/events?entityType=asset&entityId=a1&pageSize=50'
const RISKS = [
  risk({ id: 'r1', assetId: 'a1', threat: 'Acesso ao ERP sem MFA', level: 'high', plainLanguage: 'Alguém pode entrar no ERP com uma senha roubada.' }),
  risk({ id: 'r2', assetId: 'a1', threat: 'ERP sem cópias', level: 'medium' }),
]
const event = (action: string, details: Record<string, unknown>, actor = 'u1') =>
  ({ id: `${action}-${actor}`, actor, action, entityType: 'asset', entityId: 'a1', details, provenance: null, occurredAt: '2026-11-28T15:40:00Z' })

const routes = (over: Record<string, unknown> = {}) => fakeApi({ ...inventory(), [RISK_LIST]: page(RISKS), ...over })

/** Can everything the Designated Officer can, plus the audit trail (core permission). */
const OFFICER = (resource: string, action = 'read') => resource === 'audit' || RESPONSIBLE(resource, action)
/** The consultant's grants, plus the audit trail. */
const CONSULTANT_AUDIT = (resource: string, action = 'read') => resource === 'audit' || CONSULTANT(resource, action)

const table = () => screen.findByRole('table', { name: 'Ativos da organização' })

describe('the risks of an asset', () => {
  it('shows the consultant a risk column with the highest level and the count, and "Sem riscos"', async () => {
    renderWithHost(<ConsultantAssetsPage />, { url: '/portfolio/acme/assets', host: { api: routes(), can: CONSULTANT } })

    const [erp, nas] = within(await table()).getAllByRole('row').slice(1)
    await waitFor(() => expect(within(erp).getByText('Alto')).toBeInTheDocument())
    expect(erp).toHaveTextContent('2')
    expect(nas).toHaveTextContent('Sem riscos')
  })

  it('lets the consultant register a risk on an asset from its row', async () => {
    renderWithHost(<ConsultantAssetsPage />, { url: '/portfolio/acme/assets', host: { api: routes(), can: CONSULTANT } })

    const link = within(await table()).getByRole('link', { name: 'Registar risco sobre ERP' })
    expect(link).toHaveAttribute('href', '/portfolio/acme/risks?new=1&asset=a1')
  })

  it('lists the asset\'s risks in the drawer, with a link to register another', async () => {
    renderWithHost(<ConsultantAssetsPage />, { url: '/portfolio/acme/assets?asset=a1', host: { api: routes({ [HISTORY]: { items: [] } }), can: CONSULTANT_AUDIT } })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Riscos/ }))

    expect(await within(dialog).findByText('Acesso ao ERP sem MFA')).toBeInTheDocument()
    expect(within(dialog).getByText('ERP sem cópias')).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: 'Registar risco sobre este ativo' })).toHaveAttribute('href', '/portfolio/acme/risks?new=1&asset=a1')
  })

  it('shows the Designated Officer the plain-language sentence, linking to the risk, and no register link', async () => {
    renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets?asset=a1', host: { api: routes({ [HISTORY]: { items: [] } }), can: OFFICER } })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Riscos/ }))

    const link = await within(dialog).findByRole('link', { name: /Alguém pode entrar no ERP com uma senha roubada\./ })
    expect(link).toHaveAttribute('href', '/org/acme/risks?risk=r1')
    expect(within(dialog).queryByRole('link', { name: 'Registar risco sobre este ativo' })).not.toBeInTheDocument()
  })

  it('says so when an asset has no risks', async () => {
    renderWithHost(<ConsultantAssetsPage />, { url: '/portfolio/acme/assets?asset=a2', host: { api: routes(), can: CONSULTANT } })
    const dialog = await screen.findByRole('dialog', { name: 'NAS de cópias' })

    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: /Riscos/ }))

    expect(await within(dialog).findByText('Ainda não há riscos registados sobre este ativo.')).toBeInTheDocument()
  })

  it('never reads the risks without risk:read: no column, no tab', async () => {
    const api = routes()
    const analyst = (resource: string, action = 'read') => resource === 'asset' || (resource === 'critical-service' && action === 'read')
    renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets?asset=a1', host: { api, can: analyst } })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    expect(within(dialog).queryByRole('tab', { name: /Riscos/ })).not.toBeInTheDocument()
    expect(within(screen.getByRole('table', { hidden: true })).queryByText('Risco')).not.toBeInTheDocument()
    expect(api).not.toHaveBeenCalledWith(RISK_LIST, expect.anything())
  })
})

describe('the history of an asset', () => {
  it('describes each audit entry in plain words, without values', () => {
    expect(describeEvent(event('asset.created', { criticality: 'high' }))).toBe('registou o ativo')
    expect(describeEvent(event('asset.updated', { changed: ['owner', 'serviceIds'] }))).toBe('alterou o responsável e os serviços críticos')
    expect(describeEvent(event('asset.updated', { changed: ['name', 'type', 'criticality'] }))).toBe('alterou o nome, o tipo e a criticidade')
  })

  it('lists the entries, with the reader\'s own name on their own changes', async () => {
    renderWithHost(<ClientAssetsPage />, {
      url: '/org/acme/assets?asset=a1',
      host: { api: routes({ [HISTORY]: { items: [event('asset.updated', { changed: ['owner'] }), event('asset.created', {}, 'u2')] } }), can: OFFICER },
    })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'Histórico' }))

    const list = await within(dialog).findByRole('list', { name: 'Histórico do ativo' })
    const [mine, other] = within(list).getAllByRole('listitem')
    expect(mine).toHaveTextContent('Marta Costa alterou o responsável')
    expect(other).toHaveTextContent('Outra pessoa da organização registou o ativo')
  })

  it('has no history tab without audit:read (analysts)', async () => {
    const analyst = (resource: string, action = 'read') => resource === 'asset' || (resource === 'critical-service' && action === 'read')
    renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets?asset=a1', host: { api: routes(), can: analyst } })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })
    expect(within(dialog).queryByRole('tab', { name: 'Histórico' })).not.toBeInTheDocument()
  })
})
