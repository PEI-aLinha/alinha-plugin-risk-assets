import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { ClientAssetsPage } from './AssetsPage'
import { page } from '../test/fixtures'
import { ASSET_LIST, BILLING, ERP, NAS, PRODUCTION, SERVICE_LIST, inventory } from '../test/assetFixtures'
import { CONSULTANT, RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

type Call = { path: string; init?: RequestInit }

function render(answer: (call: Call) => unknown = () => BILLING, can = RESPONSIBLE, over: Record<string, unknown> = {}) {
  const writes: Call[] = []
  const record = (path: string, init?: RequestInit) => {
    writes.push({ path, init })
    return answer({ path, init })
  }
  const api = fakeApi({
    ...inventory(),
    'POST /risk-assets/services': record,
    'PUT /risk-assets/services/s1': record,
    'DELETE /risk-assets/services/s1': record,
    ...over,
  })
  renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets?services=1', host: { api, can } })
  return { writes, api }
}

const body = (call: Call) => JSON.parse(call.init!.body as string)
const drawer = () => screen.findByRole('dialog', { name: 'Serviços críticos' })

describe('ServicesDrawer', () => {
  it('lists each service with its owner, how many assets support it and its criticality', async () => {
    render()
    const dialog = await drawer()

    expect(within(dialog).getByText('Os serviços sem os quais a empresa não funciona. Cada ativo indica que serviço suporta.')).toBeInTheDocument()
    const billing = within(dialog).getByRole('listitem', { name: 'Faturação' })
    expect(billing).toHaveTextContent('1 ativo')
    expect(billing).toHaveTextContent('Direção financeira')
    expect(billing).toHaveTextContent('Alta')
  })

  it('adds a service', async () => {
    const { writes } = render(() => ({ ...BILLING, id: 's9', name: 'Expedição' }))
    const dialog = await drawer()

    fireEvent.click(within(dialog).getByRole('button', { name: '+ Novo serviço crítico' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nome do serviço' }), { target: { value: 'Expedição' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Armazém' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))

    expect(await screen.findByText('Serviço crítico guardado')).toBeInTheDocument()
    expect(body(writes[0])).toEqual({ name: 'Expedição', owner: 'Armazém', criticality: 'high', description: null })
  })

  it('asks for the name and the owner before sending', async () => {
    const { writes } = render()
    const dialog = await drawer()

    fireEvent.click(within(dialog).getByRole('button', { name: '+ Novo serviço crítico' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))

    expect(await within(dialog).findByText('Indique o nome do serviço.')).toBeInTheDocument()
    expect(within(dialog).getByText('Indique quem responde por este serviço.')).toBeInTheDocument()
    expect(writes).toHaveLength(0)
  })

  it('edits a service with the version it read', async () => {
    const { writes } = render()
    const dialog = await drawer()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Editar Faturação' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Contabilidade' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))

    await screen.findByText('Serviço crítico guardado')
    expect(writes[0].init?.method).toBe('PUT')
    expect(body(writes[0])).toMatchObject({ version: BILLING.version, name: 'Faturação', owner: 'Contabilidade' })
  })

  it('shows a renamed service in the table straight away', async () => {
    let renamed = false
    render(() => { renamed = true; return { ...BILLING, name: 'Vendas', version: BILLING.version + 1 } }, RESPONSIBLE, {
      [SERVICE_LIST]: () => page(renamed ? [{ ...BILLING, name: 'Vendas' }, PRODUCTION] : [BILLING, PRODUCTION]),
    })
    const dialog = await drawer()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Editar Faturação' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nome do serviço' }), { target: { value: 'Vendas' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))

    await screen.findByText('Serviço crítico guardado')
    // The drawer hides the page from assistive tech while open, so look past it.
    const table = screen.getByRole('table', { name: 'Ativos da organização', hidden: true })
    await waitFor(() => expect(within(table).getByText('ERP', { selector: 'td *, td' }).closest('tr')).toHaveTextContent('Vendas'))
  })

  it('shows a name already taken (409 SERVICE_NAME_TAKEN) under the name field', async () => {
    render(() => new ApiError(409, '/risk-assets/services', undefined, { code: 'SERVICE_NAME_TAKEN', detail: 'Já existe um serviço com este nome.' }))
    const dialog = await drawer()

    fireEvent.click(within(dialog).getByRole('button', { name: '+ Novo serviço crítico' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nome do serviço' }), { target: { value: 'faturação' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Contabilidade' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))

    const error = await within(dialog).findByText('Já existe um serviço com este nome.')
    expect(within(dialog).getByRole('textbox', { name: 'Nome do serviço' })).toHaveAccessibleDescription(expect.stringContaining(error.textContent!))
    expect(within(dialog).queryByText(/Alguém alterou/)).not.toBeInTheDocument()
  })

  it('after a version conflict, reloads the service before saving again', async () => {
    let current = BILLING
    const writes: Call[] = []
    render((c) => { writes.push(c); return body(c).version === current.version ? { ...current, ...body(c) } : new ApiError(409, c.path, undefined, { code: 'VERSION_CONFLICT', detail: 'x' }) },
      RESPONSIBLE, { [SERVICE_LIST]: () => page([current, PRODUCTION]) })
    const dialog = await drawer()
    current = { ...BILLING, version: BILLING.version + 1, owner: 'Contabilidade' }

    fireEvent.click(within(dialog).getByRole('button', { name: 'Editar Faturação' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))

    expect(await within(dialog).findByText('Alguém alterou este serviço entretanto.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Guardar serviço' })).toBeDisabled()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar o serviço' }))

    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: 'Responsável' })).toHaveValue('Contabilidade'))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))
    expect(await screen.findByText('Serviço crítico guardado')).toBeInTheDocument()
    expect(body(writes.at(-1)!).version).toBe(BILLING.version + 1)
  })

  it('when the reload itself fails, keeps what was typed and the conflict, and says so', async () => {
    let failing = false
    render(() => new ApiError(409, '/risk-assets/services/s1', undefined, { code: 'VERSION_CONFLICT', detail: 'x' }),
      RESPONSIBLE, {
        [SERVICE_LIST]: () => (failing ? new ApiError(503, SERVICE_LIST, undefined, { detail: 'Indisponível.' }) : page([BILLING, PRODUCTION])),
      })
    const dialog = await drawer()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Editar Faturação' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Rui Santos' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))
    await within(dialog).findByText('Alguém alterou este serviço entretanto.')
    failing = true

    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar o serviço' }))

    expect(await within(dialog).findByText('Não foi possível recarregar o serviço. Tente de novo.')).toBeInTheDocument()
    expect(within(dialog).getByRole('textbox', { name: 'Responsável' })).toHaveValue('Rui Santos')
    expect(within(dialog).getByText('Alguém alterou este serviço entretanto.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Guardar serviço' })).toBeDisabled()
  })

  it('marks the name and the owner as required', async () => {
    render()
    const dialog = await drawer()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Editar Faturação' }))

    expect(within(dialog).getByRole('textbox', { name: 'Nome do serviço' })).toBeRequired()
    expect(within(dialog).getByRole('textbox', { name: 'Responsável' })).toBeRequired()
  })

  it('shows a duplicate name under the name field', async () => {
    render(() => new ApiError(422, '/risk-assets/services', undefined, {
      code: 'VALIDATION_FAILED', detail: 'Há dados por corrigir.', errors: [{ field: 'name', message: 'Já existe um serviço com este nome.' }],
    }))
    const dialog = await drawer()

    fireEvent.click(within(dialog).getByRole('button', { name: '+ Novo serviço crítico' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nome do serviço' }), { target: { value: 'Faturação' } })
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Direção' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar serviço' }))

    const error = await within(dialog).findByText('Já existe um serviço com este nome.')
    expect(within(dialog).getByRole('textbox', { name: 'Nome do serviço' })).toHaveAccessibleDescription(error.textContent!)
  })

  it('removes a service after confirming, and reads the assets again', async () => {
    // After the DELETE, the server answers without the service, and with ERP unlinked from it.
    let removed = false
    const { writes, api } = render(() => {
      removed = true
      return undefined
    }, RESPONSIBLE, {
      [ASSET_LIST]: () => page(removed ? [{ ...ERP, serviceIds: ['s2'] }, NAS] : [ERP, NAS]),
      [SERVICE_LIST]: () => page(removed ? [PRODUCTION] : [BILLING, PRODUCTION]),
    })
    const dialog = await drawer()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover Faturação' }))
    const confirm = await screen.findByRole('dialog', { name: 'Remover este serviço?' })
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remover' }))

    expect(await screen.findByText('Serviço removido')).toBeInTheDocument()
    expect(writes[0].init?.method).toBe('DELETE')
    await waitFor(() => expect(api.mock.calls.filter(([p]) => p === ASSET_LIST).length).toBeGreaterThan(1))
  })

  it('is read-only for who cannot change services', async () => {
    renderWithHost(<ClientAssetsPage />, { url: '/portfolio/acme/assets?services=1', host: { api: fakeApi(inventory()), can: CONSULTANT } })
    const dialog = await drawer()

    expect(within(dialog).getByText('Só o Responsável designado altera os serviços críticos.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: '+ Novo serviço crítico' })).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Editar Faturação' })).not.toBeInTheDocument()
  })
})
