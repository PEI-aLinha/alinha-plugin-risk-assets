import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { RisksPage } from './RisksPage'
import { ASSETS, MATRIX, OWNERS, RISKS, ROADMAP, RUI, SERVER, page, risk } from '../test/fixtures'
import { fakeApi, renderWithHost } from '../test/renderWithHost'

const LIST = '/risk-assets/risks?page=0&pageSize=100'
const PUT = 'PUT /risk-assets/risks/r1'

const routes = (put: unknown, list: unknown = page(RISKS)) => ({
  [LIST]: list,
  '/risk-assets/risk-matrix': MATRIX,
  '/risk-assets/assets?page=0&pageSize=100': page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  '/assessment/roadmap': ROADMAP,
  [PUT]: put,
})

const open = async (api: ReturnType<typeof fakeApi>) => {
  renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks?risk=r1', host: { api } })
  return screen.findByRole('dialog', { name: 'Ransomware no servidor de produção' })
}

const putBody = (api: ReturnType<typeof fakeApi>) => {
  const call = api.mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')
  return JSON.parse(String((call![1] as RequestInit).body))
}

describe('RiskEditDrawer', () => {
  it('opens with the saved data and sends it back with its version', async () => {
    const api = fakeApi(routes((_: string, init?: RequestInit) => ({ ...RISKS[0], ...JSON.parse(String(init?.body)), version: 4 })))
    const dialog = await open(api)
    const threat = within(dialog).getByRole('textbox', { name: 'Ameaça' })
    expect(threat).toHaveValue('Ransomware no servidor de produção')
    expect(within(dialog).getByRole('radio', { name: /Mitigar/ })).toBeChecked()

    expect(within(dialog).getByRole('textbox', { name: /O que isto significa para a empresa/ }))
      .toHaveValue('Um vírus pode parar a produção durante dias.')

    // Accepting asks why, before the request.
    fireEvent.click(within(dialog).getByRole('radio', { name: /Aceitar/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    const justification = await within(dialog).findByRole('textbox', { name: /Justificação da aceitação/ })
    expect(await within(dialog).findByText('Explique porque é que a empresa aceita este risco.')).toBeInTheDocument()
    expect(api.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(false)

    fireEvent.change(justification, { target: { value: 'O custo de tratar é maior do que o impacto.' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    await waitFor(() => expect(putBody(api)).toEqual({
      assetId: SERVER, threat: 'Ransomware no servidor de produção', vulnerability: 'Cópias de segurança no mesmo servidor',
      likelihood: 2, impact: 3, treatment: 'accept', ownerId: RUI, version: 3,
      acceptanceJustification: 'O custo de tratar é maior do que o impacto.',
      plainLanguage: 'Um vírus pode parar a produção durante dias.', actionIds: [], proposedActions: [],
      description: null, reviewMonths: 6, residualLikelihood: 1, residualImpact: 2,
      exposureMinEur: null, exposureMaxEur: null, mitigationCostEur: null, mitigationDueOn: null,
    }))
    expect(await screen.findByText('Risco atualizado')).toBeInTheDocument()
  })

  it('checks the form before sending it', async () => {
    const api = fakeApi(routes({}))
    const dialog = await open(api)
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Ameaça' }), { target: { value: ' ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    expect(await within(dialog).findByText('Descreva o que pode acontecer.')).toBeInTheDocument()
    expect(api.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(false)
  })

  it('asks for the optional exposure estimate, explains it is the company\'s own and sends it as numbers', async () => {
    const api = fakeApi(routes((_: string, init?: RequestInit) => ({ ...RISKS[0], ...JSON.parse(String(init?.body)), version: 4 })))
    const dialog = await open(api)
    const group = within(dialog).getByRole('group', { name: /Exposição estimada \(€\)/ })
    expect(group).toHaveTextContent('É a estimativa da própria empresa, não é calculada pelo sistema.')

    // Only one amount: the form says so before the request.
    fireEvent.change(within(group).getByRole('textbox', { name: 'Mínimo (€)' }), { target: { value: '1 000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    expect(await within(dialog).findByText('Indique também o valor máximo da exposição.')).toBeInTheDocument()
    expect(api.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'PUT')).toBe(false)

    fireEvent.change(within(group).getByRole('textbox', { name: 'Máximo (€)' }), { target: { value: '25000' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    await waitFor(() => expect(putBody(api)).toMatchObject({ exposureMinEur: 1000, exposureMaxEur: 25000 }))
  })

  it('shows the saved exposure estimate', async () => {
    const saved = { ...RISKS[0], exposureMinEur: 500, exposureMaxEur: 2000 }
    const dialog = await open(fakeApi(routes({}, page([saved, ...RISKS.slice(1)]))))
    expect(within(dialog).getByRole('textbox', { name: 'Mínimo (€)' })).toHaveValue('500')
    expect(within(dialog).getByRole('textbox', { name: 'Máximo (€)' })).toHaveValue('2000')
  })

  it('asks to reload when someone saved the risk in the meantime', async () => {
    const conflict = new ApiError(409, '/risk-assets/risks/r1', undefined, {
      code: 'VERSION_CONFLICT', detail: 'O risco foi alterado entretanto. Recarregue a página e volte a fazer as alterações.',
    })
    let list = page(RISKS)
    const api = fakeApi(routes(conflict, () => list))
    const dialog = await open(api)
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Ameaça' }), { target: { value: 'A minha versão' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))

    expect(await within(dialog).findByText(/O risco foi alterado entretanto/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Guardar alterações' })).toBeDisabled()

    list = page([{ ...RISKS[0], version: 4, threat: 'Ransomware no servidor de produção', vulnerability: 'Guardado por outra pessoa' }, ...RISKS.slice(1)])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Recarregar o risco' }))
    // The drawer opens again with the saved data and version.
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Fragilidade/ })).toHaveValue('Guardado por outra pessoa'))
    expect(screen.getByRole('textbox', { name: 'Ameaça' })).toHaveValue('Ransomware no servidor de produção')
    expect(screen.queryByText(/O risco foi alterado entretanto/)).not.toBeInTheDocument()
  })

  it('shows an owner error next to the owner', async () => {
    const refusal = new ApiError(422, '/risk-assets/risks/r1', undefined, {
      code: 'VALIDATION_FAILED', detail: 'Há dados por corrigir.', errors: [{ field: 'ownerId', message: 'Escolha uma pessoa da organização.' }],
    })
    const dialog = await open(fakeApi(routes(refusal)))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    const error = await within(dialog).findByText('Escolha uma pessoa da organização.')
    expect(within(dialog).getByRole('combobox', { name: /Responsável pelo risco/ })).toHaveAccessibleDescription(error.textContent!)
  })

  it('keeps an owner who left and a value of an older scale', async () => {
    const old = risk({ id: 'r1', threat: 'Ransomware no servidor de produção', likelihood: 5, impact: 1, score: 5, level: 'high', ownerId: 'gone' })
    const dialog = await open(fakeApi(routes({}, page([old]))))
    expect(within(dialog).getByRole('radio', { name: /Valor 5/ })).toBeChecked()
    expect(within(dialog).getByRole('combobox', { name: /Responsável pelo risco/ })).toHaveTextContent('Pessoa que já não está na organização')
  })

  it('asks before discarding unsaved edits when the status changes', async () => {
    const api = fakeApi({
      ...routes({}),
      'POST /risk-assets/risks/r1/treated': { ...RISKS[0], status: 'treated', version: 4 },
    })
    const dialog = await open(api)
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Ameaça' }), { target: { value: 'Outra ameaça' } })

    fireEvent.click(within(dialog).getByRole('button', { name: 'Marcar como tratado' }))

    expect(await screen.findByRole('dialog', { name: 'Descartar as alterações?' })).toBeInTheDocument()
  })
})
