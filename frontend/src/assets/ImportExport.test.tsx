import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClientAssetsPage } from './AssetsPage'
import { ASSET_LIST, inventory } from '../test/assetFixtures'
import { RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'
import { page } from '../test/fixtures'

const open = (routes = inventory(), can = RESPONSIBLE) =>
  renderWithHost(<ClientAssetsPage />, { url: '/org/acme/assets', host: { api: fakeApi(routes), can } })

const csvFile = (text: string) => new File([text], 'ativos.csv', { type: 'text/csv' })
/** jsdom's File has no `text()` in older versions: give it one. */
const withText = (f: File, text: string) => Object.assign(f, { text: async () => text })

afterEach(() => vi.restoreAllMocks())

describe('inventory CSV', () => {
  it('exports the rows shown as a file', async () => {
    const create = vi.fn(() => 'blob:x')
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Exportar CSV' }))
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('does not offer the import to who cannot create assets', async () => {
    open(inventory(), (r, a = 'read') => a === 'read' || r === 'risk')
    await screen.findByRole('button', { name: 'Exportar CSV' })
    expect(screen.queryByRole('button', { name: 'Importar CSV' })).not.toBeInTheDocument()
  })

  it('imports the good lines, lists the bad ones and posts one asset per good line', async () => {
    const posts: unknown[] = []
    const routes = inventory({
      'POST /risk-assets/assets': (_p: string, init?: RequestInit) => { posts.push(JSON.parse(String(init?.body))); return {} },
    })
    open(routes)
    fireEvent.click(await screen.findByRole('button', { name: 'Importar CSV' }))
    const text = 'Nome;Tipo;Responsável\nFirewall;Rede;Ana\nX;Coisa;Ana'
    fireEvent.change(await screen.findByLabelText('Ficheiro CSV'), { target: { files: [withText(csvFile(text), text)] } })

    expect(await screen.findByText('1 ativo pronto a importar.')).toBeInTheDocument()
    expect(screen.getByText(/Linha 3:/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 ativo' }))

    await waitFor(() => expect(posts).toHaveLength(1))
    expect(posts[0]).toMatchObject({ name: 'Firewall', type: 'network', owner: 'Ana' })
  })

  it('keeps the dialog open and lists a line the server refuses', async () => {
    const routes = inventory({
      [ASSET_LIST]: page([]),
      'POST /risk-assets/assets': () => new Error('conflict'),
    })
    open(routes)
    fireEvent.click(await screen.findByRole('button', { name: 'Importar CSV' }))
    const text = 'Nome;Tipo;Responsável\nFirewall;Rede;Ana'
    fireEvent.change(await screen.findByLabelText('Ficheiro CSV'), { target: { files: [withText(csvFile(text), text)] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 1 ativo' }))

    expect(await screen.findByText(/Linha 2: não foi possível criar "Firewall"/)).toBeInTheDocument()
  })
})
