import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { ClientAssetsPage } from './AssetsPage'
import { page } from '../test/fixtures'
import { ASSET_LIST, ERP, NAS, PRODUCTION, SERVICE_LIST, inventory } from '../test/assetFixtures'
import { RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

type Call = { path: string; init?: RequestInit }

/** The page with the inventory, recording the writes; [answer] is what a write returns (or throws). */
function render(url: string, answer: (call: Call) => unknown = () => ERP, can = RESPONSIBLE) {
  const writes: Call[] = []
  const record = (path: string, init?: RequestInit) => {
    writes.push({ path, init })
    return answer({ path, init })
  }
  const api = fakeApi({
    ...inventory(),
    'POST /risk-assets/assets': record,
    'PUT /risk-assets/assets/a1': record,
    'DELETE /risk-assets/assets/a1': record,
  })
  renderWithHost(<ClientAssetsPage />, { url, host: { api, can } })
  return writes
}

const body = (call: Call) => JSON.parse(call.init!.body as string)
const conflict = new ApiError(409, '/risk-assets/assets/a1', undefined, { code: 'VERSION_CONFLICT', detail: 'Versão antiga.' })

describe('AssetDrawer', () => {
  it('adds an asset and says so', async () => {
    const writes = render('/org/acme/assets?new=1', () => ({ ...NAS, id: 'a9', name: 'Router' }))
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar ativo' })

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nome' }), { target: { value: 'Router' } })
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Tipo' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Rede' }))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Equipa de TI' } })
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Faturação' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar ativo' }))

    expect(await screen.findByText('Ativo "Router" registado')).toBeInTheDocument()
    expect(body(writes[0])).toEqual({
      name: 'Router', type: 'network', owner: 'Equipa de TI', description: null, criticality: 'high', serviceIds: ['s1'],
    })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('shows its own checks next to the fields and sends nothing', async () => {
    const writes = render('/org/acme/assets?new=1')
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar ativo' })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar ativo' }))

    expect(await within(dialog).findByText('Indique o nome do ativo (pelo menos 2 letras).')).toBeInTheDocument()
    expect(within(dialog).getByText('Escolha o tipo de ativo.')).toBeInTheDocument()
    expect(within(dialog).getByText('Indique quem é responsável.')).toBeInTheDocument()
    expect(writes).toHaveLength(0)
  })

  it('edits an asset with the version it read', async () => {
    const writes = render('/org/acme/assets?asset=a1')
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Responsável' }), { target: { value: 'Rui Santos' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))

    expect(await screen.findByText('Alterações guardadas')).toBeInTheDocument()
    expect(body(writes[0])).toMatchObject({ version: ERP.version, owner: 'Rui Santos', serviceIds: ['s1', 's2'] })
  })

  it('after a conflict, blocks saving until the asset is reloaded, then saves with the new version', async () => {
    let current = ERP
    const writes: Call[] = []
    renderWithHost(<ClientAssetsPage />, {
      url: '/org/acme/assets?asset=a1',
      host: {
        can: RESPONSIBLE,
        api: fakeApi({
          ...inventory(),
          [ASSET_LIST]: () => page([current, NAS]),
          'PUT /risk-assets/assets/a1': (path: string, init?: RequestInit) => {
            writes.push({ path, init })
            return body({ path, init }).version === current.version ? { ...current, ...body({ path, init }) } : conflict
          },
        }),
      },
    })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })
    current = { ...ERP, version: ERP.version + 1, owner: 'Contabilidade' }

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))

    expect(await within(dialog).findByText('Alguém alterou este ativo entretanto.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Guardar alterações' })).toBeDisabled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar o ativo' }))

    await waitFor(() => expect(within(dialog).getByRole('textbox', { name: 'Responsável' })).toHaveValue('Contabilidade'))
    expect(within(dialog).queryByText('Alguém alterou este ativo entretanto.')).not.toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    expect(await screen.findByText('Alterações guardadas')).toBeInTheDocument()
    expect(body(writes[1]).version).toBe(ERP.version + 1)
  })

  it('keeps what was typed when the asset is read again in the background', async () => {
    let current = ERP
    const { queryClient } = renderWithHost(<ClientAssetsPage />, {
      url: '/org/acme/assets?asset=a1',
      host: { can: RESPONSIBLE, api: fakeApi({ ...inventory(), [ASSET_LIST]: () => page([current, NAS]) }) },
    })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Descrição/ }), { target: { value: 'Faturas e stock' } })

    current = { ...ERP, version: ERP.version + 1 }
    await queryClient.invalidateQueries()

    await waitFor(() => expect(queryClient.isFetching()).toBe(0))
    expect(within(screen.getByRole('dialog', { name: 'ERP' })).getByRole('textbox', { name: /Descrição/ })).toHaveValue('Faturas e stock')
  })

  it('drops a critical service removed meanwhile, instead of failing on every save', async () => {
    const writes: Call[] = []
    renderWithHost(<ClientAssetsPage />, {
      url: '/org/acme/assets?asset=a1',
      host: {
        can: RESPONSIBLE,
        api: fakeApi({
          ...inventory({ [SERVICE_LIST]: page([PRODUCTION]) }),
          'PUT /risk-assets/assets/a1': (path: string, init?: RequestInit) => {
            writes.push({ path, init })
            return body({ path, init }).serviceIds.includes('s1')
              ? new ApiError(404, path, undefined, { code: 'SERVICE_NOT_FOUND', detail: 'Este serviço não existe ou foi apagado.' })
              : { ...ERP, ...body({ path, init }) }
          },
        }),
      },
    })
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))

    expect(await screen.findByText('Alterações guardadas')).toBeInTheDocument()
    expect(body(writes[0]).serviceIds).toEqual(['s2'])
  })

  it('offers "Guardar alterações" only on the Detalhe tab', async () => {
    render('/org/acme/assets?asset=a1')
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.mouseDown(within(dialog).getByRole('tab', { name: 'Histórico' }))

    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Guardar alterações' })).not.toBeInTheDocument())
    expect(within(dialog).getByRole('button', { name: 'Fechar' })).toBeInTheDocument()
  })

  it('shows the server\'s field errors next to their fields', async () => {
    render('/org/acme/assets?asset=a1', () => new ApiError(422, '/risk-assets/assets/a1', undefined, {
      code: 'VALIDATION_FAILED', detail: 'Há dados por corrigir.', errors: [{ field: 'name', message: 'Já existe um ativo com este nome.' }],
    }))
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))

    const error = await within(dialog).findByText('Já existe um ativo com este nome.')
    expect(within(dialog).getByRole('textbox', { name: 'Nome' })).toHaveAccessibleDescription(error.textContent!)
  })

  it('removes an asset only after confirming', async () => {
    const writes = render('/org/acme/assets?asset=a1', () => undefined)
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover' }))
    const confirm = await screen.findByRole('dialog', { name: 'Remover este ativo?' })
    expect(writes).toHaveLength(0)
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remover' }))

    expect(await screen.findByText('"ERP" removido')).toBeInTheDocument()
    expect(writes[0].init?.method).toBe('DELETE')
  })

  it('asks before closing a form with unsaved changes', async () => {
    render('/org/acme/assets?asset=a1')
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Nome' }), { target: { value: 'ERP novo' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancelar' }))

    expect(await screen.findByRole('dialog', { name: 'Descartar as alterações?' })).toBeInTheDocument()
  })

  it('shows the asset read-only to who cannot edit it', async () => {
    render('/org/acme/assets?asset=a1', undefined, (_resource, action = 'read') => action === 'read')
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(dialog).getByText('Faturação, Produção')).toBeInTheDocument()
    expect(within(dialog).getByText('Equipa de TI')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Remover' })).not.toBeInTheDocument()
  })
})
