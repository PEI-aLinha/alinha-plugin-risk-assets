import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { IntegrationSuggestions, type Suggestion } from './IntegrationSuggestions'
import { CONSULTANT, fakeApi, RESPONSIBLE, renderWithHost } from '../test/renderWithHost'

const asset: Suggestion = {
  id: 'a1', kind: 'asset', status: 'proposed', title: 'Repositório acme/web', detail: 'Repositório de código ligado à plataforma.',
  source: { provider: 'code-repository', evidenceId: 'e1' }, createdAt: '2026-12-11T10:00:00Z',
}
const risk: Suggestion = {
  id: 'r1', kind: 'risk', status: 'proposed', title: 'Repositório acme/web: sem revisão', threat: 'Erros chegam ao produto.',
  assetSuggestionId: 'a1', source: { provider: 'code-repository', evidenceId: 'e2' }, createdAt: '2026-12-11T10:00:00Z',
}

const profileAsset: Suggestion = {
  id: 'p1', kind: 'asset', status: 'proposed', title: 'Cópias de segurança',
  detail: 'Sugestão geral para a sua organização. As cópias dos ficheiros e dos dados.',
  source: { provider: 'organization', evidenceId: null }, createdAt: '2026-12-12T10:00:00Z',
}

describe('IntegrationSuggestions', () => {
  it('labels a proposal from the profile as such, with no evidence, and accepts it', async () => {
    const api = fakeApi({ '/risk-assets/suggestions': [profileAsset], 'POST /risk-assets/suggestions/assets/p1/accept': profileAsset })
    renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

    expect(await screen.findByText('Perfil da organização')).toBeInTheDocument()
    expect(screen.getByText(/Sugestão geral para a sua organização/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Aceitar' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/assets/p1/accept', { method: 'POST' }))
  })

  it('dismisses a proposal from the profile', async () => {
    const api = fakeApi({ '/risk-assets/suggestions': [profileAsset], 'POST /risk-assets/suggestions/assets/p1/dismiss': profileAsset })
    renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

    fireEvent.click(await screen.findByRole('button', { name: 'Ignorar' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/assets/p1/dismiss', { method: 'POST' }))
  })

  it('lists the proposals of its kind and accepts one only when asked', async () => {
    const api = fakeApi({ '/risk-assets/suggestions': [asset, risk], 'POST /risk-assets/suggestions/assets/a1/accept': asset })
    renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

    expect(await screen.findByText('Sugestões a partir das integrações')).toBeInTheDocument()
    expect(screen.getByText('Repositório acme/web')).toBeInTheDocument()
    expect(screen.queryByText(/sem revisão/)).not.toBeInTheDocument()
    expect(api).not.toHaveBeenCalledWith(expect.stringContaining('/accept'), expect.anything())

    fireEvent.click(screen.getByRole('button', { name: 'Aceitar' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/assets/a1/accept', { method: 'POST' }))
  })

  it('dismisses a proposed risk for the consultant', async () => {
    const api = fakeApi({ '/risk-assets/suggestions': [asset, risk], 'POST /risk-assets/suggestions/risks/r1/dismiss': risk })
    renderWithHost(<IntegrationSuggestions kind="risk" />, { host: { api, can: CONSULTANT } })

    fireEvent.click(await screen.findByRole('button', { name: 'Ignorar' }))
    await waitFor(() => expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/risks/r1/dismiss', { method: 'POST' }))
  })

  it('shows nothing when there is nothing to decide', () => {
    const api = fakeApi({ '/risk-assets/suggestions': [] })
    renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

    expect(screen.queryByText('Sugestões a partir das integrações')).not.toBeInTheDocument()
  })

  describe('deciding several at once', () => {
    const more = (n: number): Suggestion[] => Array.from({ length: n }, (_, i) => ({
      ...asset, id: `m${i + 1}`, title: `Ativo sugerido ${i + 1}`, source: { provider: 'organization' as const, evidenceId: null },
    }))

    it('has no selection when there is only one proposal', async () => {
      const api = fakeApi({ '/risk-assets/suggestions': [asset] })
      renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

      await screen.findByText('Repositório acme/web')
      expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    })

    it('accepts the selected proposals one by one, each through its own endpoint', async () => {
      const list = more(3)
      const api = fakeApi({
        '/risk-assets/suggestions': list,
        'POST /risk-assets/suggestions/assets/m1/accept': list[0], 'POST /risk-assets/suggestions/assets/m2/accept': list[1],
      })
      renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

      fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar Ativo sugerido 1' }))
      fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Ativo sugerido 2' }))
      fireEvent.click(screen.getByRole('button', { name: 'Aceitar selecionadas (2)' }))

      await waitFor(() => expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/assets/m2/accept', { method: 'POST' }))
      expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/assets/m1/accept', { method: 'POST' })
      expect(api).not.toHaveBeenCalledWith('/risk-assets/suggestions/assets/m3/accept', { method: 'POST' })
    })

    it('ignores the selected proposals', async () => {
      const list = more(2)
      const api = fakeApi({
        '/risk-assets/suggestions': list,
        'POST /risk-assets/suggestions/assets/m1/dismiss': list[0], 'POST /risk-assets/suggestions/assets/m2/dismiss': list[1],
      })
      renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

      fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar todas' }))
      fireEvent.click(screen.getByRole('button', { name: 'Ignorar selecionadas (2)' }))

      await waitFor(() => expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/assets/m2/dismiss', { method: 'POST' }))
      expect(api).toHaveBeenCalledWith('/risk-assets/suggestions/assets/m1/dismiss', { method: 'POST' })
    })

    it('keeps the bulk buttons off until something is selected', async () => {
      const api = fakeApi({ '/risk-assets/suggestions': more(2) })
      renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

      await screen.findByText('Ativo sugerido 1')
      expect(screen.queryByRole('button', { name: /selecionadas/ })).not.toBeInTheDocument()
    })

    it('says how many could not be decided and keeps those selected, when some fail', async () => {
      const list = more(2)
      const api = fakeApi({ '/risk-assets/suggestions': list, 'POST /risk-assets/suggestions/assets/m1/accept': list[0] })
      renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

      fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar todas' }))
      fireEvent.click(screen.getByRole('button', { name: 'Aceitar selecionadas (2)' }))

      expect(await screen.findByText(/Não foi possível decidir 1 de 2/)).toBeInTheDocument()
    })

    it('shows eight proposals per page', async () => {
      const api = fakeApi({ '/risk-assets/suggestions': more(11) })
      renderWithHost(<IntegrationSuggestions kind="asset" />, { host: { api, can: RESPONSIBLE } })

      await screen.findByText('Ativo sugerido 1')
      expect(screen.queryByText('Ativo sugerido 9')).not.toBeInTheDocument()
      expect(screen.getByText('1–8 de 11')).toBeInTheDocument()
    })
  })
})
