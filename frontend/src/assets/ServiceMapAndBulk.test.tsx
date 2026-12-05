import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { ClientAssetsPage, ConsultantAssetsPage } from './AssetsPage'
import { page } from '../test/fixtures'
import { ASSET_LIST, ERP, NAS, inventory } from '../test/assetFixtures'
import { CONSULTANT, RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

type Call = { path: string; init?: RequestInit }
const body = (call: Call) => JSON.parse(call.init!.body as string)

describe('the "Por serviço" view', () => {
  it('switches with the "Vista" control and keeps it in the URL', async () => {
    const { router } = renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets', host: { api: fakeApi(inventory()), can: RESPONSIBLE } })

    fireEvent.click(await screen.findByRole('radio', { name: 'Por serviço' }))

    expect(await screen.findByRole('region', { name: 'Faturação' })).toBeInTheDocument()
    expect(router.state.location.search).toBe('?view=services')
  })

  it('shows an asset under each service it supports, and the rest under "Sem serviço crítico"', async () => {
    renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets?view=services', host: { api: fakeApi(inventory()), can: RESPONSIBLE } })

    const billing = await screen.findByRole('region', { name: 'Faturação' })
    const production = screen.getByRole('region', { name: 'Produção' })
    const none = screen.getByRole('region', { name: 'Sem serviço crítico' })
    expect(within(billing).getByRole('button', { name: /ERP/ })).toBeInTheDocument()
    expect(within(production).getByRole('button', { name: /ERP/ })).toBeInTheDocument()
    expect(within(none).getByRole('button', { name: /NAS de cópias/ })).toBeInTheDocument()
    expect(within(billing).getByText('1 ativo')).toBeInTheDocument()
  })

  it('opens an asset from its card', async () => {
    renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets?view=services', host: { api: fakeApi(inventory()), can: RESPONSIBLE } })

    fireEvent.click(within(await screen.findByRole('region', { name: 'Sem serviço crítico' })).getByRole('button', { name: /NAS de cópias/ }))

    expect(await screen.findByRole('dialog', { name: 'NAS de cópias' })).toBeInTheDocument()
  })
})

describe('bulk actions', () => {
  function render(answer: (call: Call) => unknown = (c) => ({ ...ERP, ...body(c) })) {
    const writes: Call[] = []
    const record = (path: string, init?: RequestInit) => {
      writes.push({ path, init })
      return answer({ path, init })
    }
    renderWithHost(<ClientAssetsPage />, {
      url: '/org/acme/assets',
      host: {
        api: fakeApi({
          ...inventory(),
          'PUT /risk-assets/assets/a1': record, 'PUT /risk-assets/assets/a2': record,
          'DELETE /risk-assets/assets/a1': record, 'DELETE /risk-assets/assets/a2': record,
        }),
        can: RESPONSIBLE,
      },
    })
    return writes
  }

  /** The table's checkbox (the cards below it render too: jsdom has no media queries). */
  const box = (name: string) => within(screen.getByRole('table', { name: 'Ativos da organização' })).getByRole('checkbox', { name })

  const selectBoth = async () => {
    await screen.findByRole('table', { name: 'Ativos da organização' })
    fireEvent.click(box('Selecionar ERP'))
    fireEvent.click(box('Selecionar NAS de cópias'))
    return screen.findByRole('region', { name: 'Ações em massa' })
  }

  it('hides the bulk actions in "Por serviço", which has no checkboxes', async () => {
    render()
    await selectBoth()

    fireEvent.click(screen.getByRole('radio', { name: 'Por serviço' }))

    await waitFor(() => expect(screen.queryByRole('region', { name: 'Ações em massa' })).not.toBeInTheDocument())
  })

  it('changes the criticality of each selected asset with its own version and services', async () => {
    const writes = render()
    const bar = await selectBoth()
    expect(bar).toHaveTextContent('2 ativos selecionados')

    fireEvent.click(within(bar).getByRole('combobox', { name: 'Mudar criticidade' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Baixa' }))

    expect(await screen.findByText('Criticidade alterada em 2 ativos')).toBeInTheDocument()
    const sent = writes.map(body)
    expect(sent).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'ERP', criticality: 'low', version: ERP.version, serviceIds: ['s1', 's2'] }),
      expect.objectContaining({ name: 'NAS de cópias', criticality: 'low', version: NAS.version, serviceIds: [] }),
    ]))
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Ações em massa' })).not.toBeInTheDocument())
  })

  it('changes the owner to one already in the inventory', async () => {
    const writes = render()
    const bar = await selectBoth()

    fireEvent.click(within(bar).getByRole('combobox', { name: 'Mudar responsável' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Equipa de TI' }))

    expect(await screen.findByText('Responsável alterado em 2 ativos')).toBeInTheDocument()
    expect(writes.map(body).every((b) => b.owner === 'Equipa de TI')).toBe(true)
  })

  it('removes the selected assets only after confirming in a dialog with the count', async () => {
    const writes = render(() => undefined)
    const bar = await selectBoth()

    // A double click: the second lands on the same button (behind the dialog), never on a confirmation.
    fireEvent.click(within(bar).getByRole('button', { name: 'Remover' }))
    fireEvent.click(within(bar).getByRole('button', { name: 'Remover', hidden: true }))
    expect(writes).toHaveLength(0)
    const confirm = await screen.findByRole('dialog', { name: 'Remover 2 ativos?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remover 2 ativos' }))

    expect(await screen.findByText('2 ativos removidos')).toBeInTheDocument()
    expect(writes.map((w) => w.init?.method)).toEqual(['DELETE', 'DELETE'])
  })

  it('says how many failed, and keeps those selected', async () => {
    render((c) => (c.path.endsWith('a2') ? new ApiError(409, c.path, undefined, { code: 'VERSION_CONFLICT', detail: 'x' }) : { ...ERP, ...body(c) }))
    const bar = await selectBoth()

    fireEvent.click(within(bar).getByRole('combobox', { name: 'Mudar criticidade' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Média' }))

    expect(await screen.findByText('1 de 2 ativos não foi alterado. Tente de novo.')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Ações em massa' })).getByText('1 ativo selecionado')).toBeInTheDocument()
    expect(box('Selecionar NAS de cópias')).toBeChecked()
  })

  it('cancelling the dialog removes nothing', async () => {
    const writes = render(() => undefined)
    const bar = await selectBoth()
    fireEvent.click(within(bar).getByRole('button', { name: 'Remover' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Remover 2 ativos?' })).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Remover 2 ativos?' })).not.toBeInTheDocument())
    expect(writes).toHaveLength(0)
  })

  it('clears the selection', async () => {
    render()
    const bar = await selectBoth()
    fireEvent.click(within(bar).getByRole('button', { name: 'Limpar seleção' }))
    expect(screen.queryByRole('region', { name: 'Ações em massa' })).not.toBeInTheDocument()
  })

  it('drops from the selection the rows a filter hides', async () => {
    const { router } = renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets', host: { api: fakeApi(inventory()), can: RESPONSIBLE } })
    await selectBoth()

    await router.navigate('/org/acme/assets?type=storage')

    expect(await screen.findByText('1 ativo selecionado')).toBeInTheDocument()
  })

  it('offers no selection to the consultant', async () => {
    renderWithHost(<ConsultantAssetsPage />, { url: '/portfolio/acme/assets', host: { api: fakeApi({ ...inventory(), '/risk-assets/risks?page=0&pageSize=100': page([]) }), can: CONSULTANT } })
    await screen.findByRole('table', { name: 'Ativos da organização' })
    expect(screen.queryByRole('checkbox', { name: 'Selecionar ERP' })).not.toBeInTheDocument()
  })

  it('reads every asset once more after the changes', async () => {
    let reads = 0
    renderWithHost(<ClientAssetsPage />, {
      url: '/org/acme/assets',
      host: { api: fakeApi({ ...inventory(), [ASSET_LIST]: () => { reads++; return page([ERP, NAS]) }, 'DELETE /risk-assets/assets/a1': () => undefined, 'DELETE /risk-assets/assets/a2': () => undefined }), can: RESPONSIBLE },
    })
    const bar = await selectBoth()
    fireEvent.click(within(bar).getByRole('button', { name: 'Remover' }))
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Remover 2 ativos?' })).getByRole('button', { name: 'Remover 2 ativos' }))
    await screen.findByText('2 ativos removidos')
    await waitFor(() => expect(reads).toBe(2))
  })
})
