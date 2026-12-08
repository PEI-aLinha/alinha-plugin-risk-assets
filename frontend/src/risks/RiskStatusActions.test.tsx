import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { RisksPage } from './RisksPage'
import { ASSETS, MATRIX, OWNERS, RISKS, ROADMAP, page, risk } from '../test/fixtures'
import { fakeApi, renderWithHost } from '../test/renderWithHost'

const LIST = '/risk-assets/risks?page=0&pageSize=100'

const routes = (over: Record<string, unknown> = {}) => ({
  [LIST]: page(RISKS),
  '/risk-assets/risk-matrix': MATRIX,
  '/risk-assets/assets?page=0&pageSize=100': page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  '/assessment/roadmap': ROADMAP,
  ...over,
})

const open = async (api: ReturnType<typeof fakeApi>, id = 'r1') => {
  renderWithHost(<RisksPage />, { url: `/portfolio/acme/risks?risk=${id}`, host: { api } })
  return screen.findByRole('dialog')
}

const posted = (api: ReturnType<typeof fakeApi>, path: string) => {
  const call = api.mock.calls.find(([p, init]) => p === path && (init as RequestInit | undefined)?.method === 'POST')
  return call ? JSON.parse(String((call[1] as RequestInit).body)) : undefined
}

describe('RiskStatusActions', () => {
  it('marks a risk as treated with its version', async () => {
    const api = fakeApi(routes({ 'POST /risk-assets/risks/r1/treated': { ...RISKS[0], status: 'treated', version: 4 } }))
    const dialog = await open(api)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Marcar como tratado' }))
    await waitFor(() => expect(posted(api, '/risk-assets/risks/r1/treated')).toMatchObject({ version: 3 }))
    expect(await screen.findByText('Risco marcado como tratado')).toBeInTheDocument()
  })

  it('asks why before archiving, and sends the reason', async () => {
    const api = fakeApi(routes({ 'POST /risk-assets/risks/r1/archive': { ...RISKS[0], status: 'archived', version: 4 } }))
    const dialog = await open(api)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Arquivar' }))
    const form = within(dialog).getByRole('form', { name: 'Arquivar o risco' })
    fireEvent.click(within(form).getByRole('button', { name: 'Arquivar' }))
    expect(await within(form).findByText(/Explique porque arquiva este risco/)).toBeInTheDocument()
    expect(posted(api, '/risk-assets/risks/r1/archive')).toBeUndefined()

    fireEvent.change(within(form).getByRole('textbox', { name: 'Motivo do arquivo' }), { target: { value: ' Servidor desativado em novembro ' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Arquivar' }))
    await waitFor(() => expect(posted(api, '/risk-assets/risks/r1/archive'))
      .toMatchObject({ version: 3, reason: 'Servidor desativado em novembro' }))
  })

  it('shows the server\'s refusal of a reason next to the field', async () => {
    const refusal = new ApiError(422, 'x', undefined, {
      code: 'VALIDATION_FAILED', detail: 'Há dados por corrigir.', errors: [{ field: 'reason', message: 'Motivo inválido.' }],
    })
    const api = fakeApi(routes({ 'POST /risk-assets/risks/r1/archive': refusal }))
    const dialog = await open(api)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Arquivar' }))
    const form = within(dialog).getByRole('form', { name: 'Arquivar o risco' })
    fireEvent.change(within(form).getByRole('textbox', { name: 'Motivo do arquivo' }), { target: { value: 'Servidor desativado' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Arquivar' }))
    expect(await within(form).findByText('Motivo inválido.')).toBeInTheDocument()
  })

  it('cannot mark a risk without treatment as treated', async () => {
    const api = fakeApi(routes())
    const dialog = await open(api, 'r2')
    expect(within(dialog).getByRole('button', { name: 'Marcar como tratado' })).toBeDisabled()
    expect(within(dialog).getByText('Para marcar como tratado, escolha primeiro um tratamento.')).toBeInTheDocument()
  })

  it('reopens a treated risk', async () => {
    const treated = risk({ id: 'r7', threat: 'Servidor antigo', treatment: 'avoid', status: 'treated', version: 2 })
    const api = fakeApi(routes({
      [LIST]: page([treated]),
      'POST /risk-assets/risks/r7/reopen': { ...treated, status: 'in_treatment', version: 3 },
    }))
    const dialog = await open(api, 'r7')
    expect(within(dialog).getByText('Este risco está tratado.')).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reabrir risco' }))
    await waitFor(() => expect(posted(api, '/risk-assets/risks/r7/reopen')).toMatchObject({ version: 2 }))
  })
})
