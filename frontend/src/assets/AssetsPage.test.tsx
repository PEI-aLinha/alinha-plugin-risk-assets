import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { ClientAssetsPage, ConsultantAssetsPage } from './AssetsPage'
import { page } from '../test/fixtures'
import { ASSET_LIST, ERP, NAS, SERVICE_LIST, asset, inventory } from '../test/assetFixtures'
import { CONSULTANT, RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

const CLIENT_URL = '/org/acme/assets'
const client = (routes = inventory(), url = CLIENT_URL, can = RESPONSIBLE) =>
  renderWithHost(<ClientAssetsPage />, { url, host: { api: fakeApi(routes), can } })

const rows = () => within(screen.getByRole('table', { name: 'Ativos da organização' })).getAllByRole('row').slice(1)

describe('AssetsPage (Designated Officer)', () => {
  it('frames the inventory: title, the CNCS note and the summary line', async () => {
    client()

    expect(screen.getByRole('heading', { level: 1, name: 'Ativos e serviços críticos' })).toBeInTheDocument()
    expect(screen.getByText(/Este inventário é a base da análise de riscos e da Lista de Ativos que a empresa tem de comunicar ao CNCS\./)).toBeInTheDocument()
    expect(await screen.findByText('2 ativos')).toBeInTheDocument()
    expect(screen.getByText('· registados por si')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2 serviços críticos' })).toBeInTheDocument()
  })

  it('lists the assets with type, service names, owner and criticality', async () => {
    client()

    await screen.findByRole('table', { name: 'Ativos da organização' })
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers.join('|')).toMatch(/Ativo.*Tipo.*Serviço crítico.*Responsável.*Criticidade/)
    const [erp, nas] = rows()
    expect(erp).toHaveTextContent('ERP')
    expect(erp).toHaveTextContent('Aplicação')
    expect(erp).toHaveTextContent('Faturação, Produção')
    expect(erp).toHaveTextContent('Equipa de TI')
    expect(erp).toHaveTextContent('Alta')
    expect(nas).toHaveTextContent('—')
  })

  it('shows a vendor\'s next review and marks it when it is overdue', async () => {
    const late = asset('a3', 'Contabilista', { type: 'vendor', nextReviewOn: '2020-01-02' })
    const soon = asset('a4', 'Hospedagem', { type: 'vendor', nextReviewOn: '2999-03-31' })
    client(inventory({ [ASSET_LIST]: page([ERP, late, soon]) }))

    await screen.findByRole('table', { name: 'Ativos da organização' })
    const [erp, lateRow, soonRow] = rows()
    expect(lateRow).toHaveTextContent('Fornecedor')
    expect(lateRow).toHaveTextContent('Próxima revisão: 02/01/2020')
    expect(lateRow).toHaveTextContent('Revisão atrasada')
    expect(soonRow).toHaveTextContent('Próxima revisão: 31/03/2999')
    expect(soonRow).not.toHaveTextContent('Revisão atrasada')
    expect(erp).not.toHaveTextContent('Próxima revisão')
  })

  it('offers "Adicionar ativo" only to who can create assets', async () => {
    client()
    expect(await screen.findByRole('button', { name: 'Adicionar ativo' })).toBeInTheDocument()
  })

  it('says how to define critical services when there are none', async () => {
    client(inventory({ [SERVICE_LIST]: page([]) }))
    expect(await screen.findByRole('button', { name: 'Definir serviços críticos' })).toBeInTheDocument()
  })

  it('does not invite who cannot create services to define them', async () => {
    client(inventory({ [SERVICE_LIST]: page([]) }), CLIENT_URL, (resource, action = 'read') => resource !== 'critical-service' || action === 'read')
    expect(await screen.findByRole('button', { name: 'Sem serviços críticos' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Definir serviços críticos' })).not.toBeInTheDocument()
  })

  it('shows the empty state with its action when there is no asset', async () => {
    client(inventory({ [ASSET_LIST]: page([]) }))

    expect(await screen.findByText('Ainda não há ativos registados')).toBeInTheDocument()
    expect(screen.getByText('Comece pelos sistemas sem os quais a empresa para: faturação, produção, email.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Adicionar o primeiro ativo' })).toBeInTheDocument()
    expect(screen.queryByRole('search', { name: 'Filtrar ativos' })).not.toBeInTheDocument()
  })

  it('applies the filters in the URL, and says so when nothing matches', async () => {
    client(inventory(), `${CLIENT_URL}?type=storage`)
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]).toHaveTextContent('NAS de cópias')
    expect(screen.getByText('1 de 2')).toBeInTheDocument()
  })

  it('searches as you type, shows the selects behind "Filtros", and "Limpar" clears it all', async () => {
    const { router } = client()
    const search = await screen.findByRole('searchbox', { name: 'Pesquisar ativos' })

    fireEvent.change(search, { target: { value: 'produção' } })
    await waitFor(() => expect(rows()).toHaveLength(1))
    expect(rows()[0]).toHaveTextContent('ERP')
    expect(router.state.location.search).toBe('?q=produ%C3%A7%C3%A3o')

    expect(screen.queryByRole('combobox', { name: 'Tipo' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Filtros' }))
    expect(screen.getByRole('combobox', { name: 'Tipo' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Limpar' }))
    await waitFor(() => expect(rows()).toHaveLength(2))
    expect(router.state.location.search).toBe('')
  })

  it('says "Nenhum ativo corresponde aos filtros." for a filter that matches nothing', async () => {
    client(inventory(), `${CLIENT_URL}?type=database`)
    expect(await screen.findByText('Nenhum ativo corresponde aos filtros.')).toBeInTheDocument()
  })

  it('ignores an unknown asset id in the URL', async () => {
    client(inventory(), `${CLIENT_URL}?asset=gone`)
    await screen.findByRole('table', { name: 'Ativos da organização' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the error state with a retry when the inventory cannot be read', async () => {
    client(inventory({ [ASSET_LIST]: new ApiError(500, ASSET_LIST, undefined, { code: 'INTERNAL', detail: 'x' }) }))
    expect(await screen.findByRole('button', { name: /Tentar de novo/ })).toBeInTheDocument()
  })
})

describe('AssetsPage (consultant)', () => {
  it('reads the inventory the client filled in, without adding assets', async () => {
    renderWithHost(<ConsultantAssetsPage />, { url: '/portfolio/acme/assets', host: { api: fakeApi(inventory({ '/risk-assets/risks?page=0&pageSize=100': page([]) })), can: CONSULTANT } })

    expect(screen.getByRole('heading', { level: 1, name: 'Ativos' })).toBeInTheDocument()
    expect(screen.getByText('Inventário preenchido pelo cliente. Use-o para registar os riscos.')).toBeInTheDocument()
    expect(await screen.findByText('· registados pelo cliente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Adicionar ativo' })).not.toBeInTheDocument()
  })

  it('says the risks could not be read, instead of "Sem riscos", and retries', async () => {
    let fail = true
    renderWithHost(<ConsultantAssetsPage />, {
      url: '/portfolio/acme/assets',
      host: { can: CONSULTANT, api: fakeApi({ ...inventory(), '/risk-assets/risks?page=0&pageSize=100': () => (fail ? new ApiError(500, '/risk-assets/risks', undefined, undefined) : page([])) }) },
    })

    expect(await screen.findByText('Não foi possível ler os riscos.')).toBeInTheDocument()
    expect(screen.queryByText('Sem riscos')).not.toBeInTheDocument()

    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }))
    expect((await screen.findAllByText('Sem riscos')).length).toBeGreaterThan(0)
  })

  it('keeps the page and an open drawer when a background read fails', async () => {
    let fail = false
    const { queryClient } = renderWithHost(<ClientAssetsPage />, {
      url: '/org/acme/assets?asset=a1',
      host: { can: RESPONSIBLE, api: fakeApi({ ...inventory(), [ASSET_LIST]: () => (fail ? new ApiError(500, ASSET_LIST, undefined, undefined) : page([ERP, NAS])) }) },
    })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Rui Santos' } })

    fail = true
    await queryClient.invalidateQueries()
    await waitFor(() => expect(queryClient.isFetching()).toBe(0))

    expect(within(screen.getByRole('dialog', { name: 'ERP' })).getByRole('textbox', { name: 'Responsável' })).toHaveValue('Rui Santos')
  })
})

describe('AssetsPage AI questions', () => {
  const reply = { id: 'c1', messages: [{ role: 'assistant', text: 'O ERP merece mais atenção.', sources: [], organizationSources: [], notAnswered: false, heldForReview: false, createdAt: '2026-12-14T10:00:00Z' }] }
  const withAssistant = () => inventory({ 'POST /assistant/conversations': { id: 'c1', messages: [] }, '/assistant/conversations/c1/messages': reply })

  it('sends the question clicked to the assistant', async () => {
    const api = fakeApi(withAssistant())
    renderWithHost(<ClientAssetsPage />, { url: CLIENT_URL, host: { api, can: RESPONSIBLE } })

    fireEvent.click(await screen.findByRole('button', { name: 'Que ativos merecem atenção?' }))

    expect(await screen.findByText('O ERP merece mais atenção.')).toBeInTheDocument()
    const [, init] = api.mock.calls.find(([path]) => path === '/assistant/conversations/c1/messages')!
    expect(JSON.parse((init as RequestInit).body as string).text).toMatch(/Que ativos da minha organização/)
  })

  it('does not offer it to someone who may not use the assistant', async () => {
    client(withAssistant(), CLIENT_URL, (resource, action) => resource !== 'conversation' && RESPONSIBLE(resource, action))

    await screen.findByRole('table', { name: 'Ativos da organização' })
    expect(screen.queryByRole('button', { name: 'Que ativos merecem atenção?' })).not.toBeInTheDocument()
  })
})
