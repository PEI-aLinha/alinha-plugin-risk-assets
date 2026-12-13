import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PaneModeContext } from '@alinha/ui'
import { ClientAssetsPage } from './AssetsPage'
import { inventory } from '../test/assetFixtures'
import { RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

describe('AssetsPage in the assistant pane', () => {
  it('keeps search and a single filters disclosure, with no note, export, view toggle or checkboxes', async () => {
    renderWithHost(
      <PaneModeContext.Provider value><ClientAssetsPage /></PaneModeContext.Provider>,
      { url: '/org/acme/assets', host: { api: fakeApi(inventory()), can: RESPONSIBLE } },
    )

    expect(await screen.findAllByTestId('pane-asset-row')).toHaveLength(2)
    expect(screen.getByRole('search', { name: 'Filtrar ativos' })).toBeInTheDocument()
    expect(screen.getByText('Filtros')).toBeInTheDocument()
    expect(screen.queryByText(/Este inventário é a base/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Exportar CSV|Importar CSV/ })).not.toBeInTheDocument()
    expect(screen.queryByText('Por serviço')).not.toBeInTheDocument()
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
  })
})
