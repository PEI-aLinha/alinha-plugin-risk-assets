import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { PaneModeContext } from '@alinha/ui'
import { RisksPage } from './RisksPage'
import { ASSETS, MATRIX, OWNERS, RISKS, USER_NAMES, page } from '../test/fixtures'
import { RESPONSIBLE, fakeApi, renderWithHost } from '../test/renderWithHost'

const routes = {
  '/risk-assets/risks?page=0&pageSize=100': page(RISKS),
  '/risk-assets/risk-matrix': MATRIX,
  '/risk-assets/assets?page=0&pageSize=100': page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  'POST /users/names': USER_NAMES,
  '/risk-assets/risks/exposure-summary': { minTotalEur: 11000, maxTotalEur: 125000, withEstimate: 2, openRisks: 3, mitigationTotalEur: 7500, withMitigationCost: 2 },
}

describe('RisksPage in the assistant pane', () => {
  it('shows one summary line and a uniform list, without the hero, the matrix or the notes', async () => {
    renderWithHost(
      <PaneModeContext.Provider value><RisksPage /></PaneModeContext.Provider>,
      { host: { api: fakeApi(routes), can: RESPONSIBLE } },
    )

    const line = await screen.findByTestId('exposure-summary')
    const text = (line.textContent ?? '').replace(/[  ]/g, ' ')
    expect(text).toContain('Exposição estimada: 11 000 €–125 000 €')
    expect(text).toContain('3 riscos')
    expect(text).not.toContain('Não é calculada')
    expect(screen.queryByText('Risco mais grave')).not.toBeInTheDocument()
    expect(screen.queryByText(/Matriz de risco/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Só de leitura/)).not.toBeInTheDocument()
    expect(screen.queryByTestId('mitigation-summary')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('pane-risk-row')).toHaveLength(RISKS.length)
  })
})
