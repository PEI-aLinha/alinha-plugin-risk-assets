import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { ClientAssetsPage } from './AssetsPage'
import { ERP, NAS, inventory } from '../test/assetFixtures'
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

  it('keeps the drawer open and explains a conflict with someone else\'s change', async () => {
    render('/org/acme/assets?asset=a1', () => conflict)
    const dialog = await screen.findByRole('dialog', { name: 'ERP' })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))

    expect(await within(dialog).findByText('Alguém alterou este ativo entretanto. Feche e volte a abrir para ver a versão atual.')).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'ERP' })).toBeInTheDocument()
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
