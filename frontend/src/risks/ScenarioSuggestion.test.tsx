import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ApiError } from '@alinha/plugin-sdk'
import { RisksPage } from './RisksPage'
import { formPatchOf } from './ScenarioSuggestion'
import { emptyForm } from './riskForm'
import type { RiskScenarioDraft } from './types'
import { ASSETS, MATRIX, OWNERS, RISKS, ROADMAP, page } from '../test/fixtures'
import { fakeApi, renderWithHost } from '../test/renderWithHost'

const DRAFT_PATH = 'POST /risk-assets/risks/r1/scenario-draft'
const PUT = 'PUT /risk-assets/risks/r1'

const DRAFT: RiskScenarioDraft = {
  scenario: 'O servidor fica cifrado e a empresa perde o acesso aos ficheiros durante dias.',
  impactMinEur: 8000,
  impactMaxEur: 40000,
  mitigation: 'Guardar uma cópia fora do servidor e testar a recuperação todos os trimestres.',
  mitigationCostEur: 1800,
  aiGenerated: true,
  requiresHumanReview: true,
  model: 'fake-model',
  promptVersion: 'risk-scenario.v1',
  generatedAt: '2026-12-13T10:00:00Z',
  sources: [],
  basedOn: ['o título, a vulnerabilidade e a descrição do risco', 'o ativo associado'],
}

const routes = (draft: unknown) => ({
  '/risk-assets/risks?page=0&pageSize=100': page(RISKS),
  '/risk-assets/risk-matrix': MATRIX,
  '/risk-assets/assets?page=0&pageSize=100': page(ASSETS),
  '/risk-assets/risk-owners': OWNERS,
  '/assessment/roadmap': ROADMAP,
  [DRAFT_PATH]: draft,
  [PUT]: (_: string, init?: RequestInit) => ({ ...RISKS[0], ...JSON.parse(String(init?.body)), version: 4 }),
})

const open = async (api: ReturnType<typeof fakeApi>) => {
  renderWithHost(<RisksPage />, { url: '/portfolio/acme/risks?risk=r1', host: { api } })
  return screen.findByRole('dialog', { name: 'Ransomware no servidor de produção' })
}

const ask = async (dialog: HTMLElement) => {
  fireEvent.click(within(dialog).getByRole('button', { name: 'Sugerir cenário com IA' }))
  return within(dialog).findByText(DRAFT.scenario)
}

const calls = (api: ReturnType<typeof fakeApi>, method: string) =>
  api.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === method)

describe('ScenarioSuggestion', () => {
  it('asks only when the button is pressed, and shows the proposal labelled as AI with its provenance', async () => {
    const api = fakeApi(routes(DRAFT))
    const dialog = await open(api)
    expect(api.mock.calls.filter(([path]) => String(path).includes('scenario-draft'))).toHaveLength(0)

    await ask(dialog)

    expect(within(dialog).getAllByText(/Proposta pela IA/).length).toBeGreaterThan(0)
    expect(within(dialog).getByText(/^entre 8\s?000\s€ e 40\s000\s€$/)).toBeInTheDocument()
    expect(within(dialog).getByText(DRAFT.mitigation)).toBeInTheDocument()
    expect(within(dialog).getByText(/^1\s?800\s€$/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Modelo fake-model · versão do pedido risk-scenario\.v1/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Feita com base em: o título, a vulnerabilidade e a descrição do risco; o ativo associado/)).toBeInTheDocument()
    expect(within(dialog).getByText(/estimativas da IA, não medições/)).toBeInTheDocument()
  })

  it('only fills the form: nothing is saved until the person saves, and what they save is their form', async () => {
    const api = fakeApi(routes(DRAFT))
    const dialog = await open(api)
    await ask(dialog)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Usar estas sugestões' }))

    expect(within(dialog).getByRole('textbox', { name: /^Descrição/ })).toHaveValue(DRAFT.scenario)
    expect(within(dialog).getByRole('textbox', { name: 'Mínimo (€)' })).toHaveValue('8000')
    expect(within(dialog).getByRole('textbox', { name: 'Máximo (€)' })).toHaveValue('40000')
    expect(within(dialog).getByRole('textbox', { name: 'Custo previsto (€)' })).toHaveValue('1800')
    await waitFor(() => expect(within(dialog).queryByRole('button', { name: 'Usar estas sugestões' })).not.toBeInTheDocument())
    expect(within(dialog).getByText(DRAFT.mitigation)).toBeInTheDocument() // now one of the form's new actions
    expect(calls(api, 'PUT')).toHaveLength(0)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar alterações' }))
    await waitFor(() => expect(calls(api, 'PUT')).toHaveLength(1))
    const body = JSON.parse(String((calls(api, 'PUT')[0]![1] as RequestInit).body))
    expect(body).toMatchObject({ description: DRAFT.scenario, exposureMinEur: 8000, exposureMaxEur: 40000, mitigationCostEur: 1800 })
    expect(body.proposedActions).toEqual([DRAFT.mitigation])
  })

  it('discards the proposal without touching the form', async () => {
    const dialog = await open(fakeApi(routes(DRAFT)))
    await ask(dialog)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Descartar' }))

    await waitFor(() => expect(within(dialog).queryByText(DRAFT.scenario)).not.toBeInTheDocument())
    expect(within(dialog).getByRole('textbox', { name: /^Descrição/ })).not.toHaveValue(DRAFT.scenario)
    expect(within(dialog).getByRole('button', { name: 'Sugerir cenário com IA' })).toBeInTheDocument()
  })

  it('shows the AI-unavailable notice and lets the form carry on, then retries', async () => {
    const unavailable = new ApiError(503, '/risk-assets/risks/r1/scenario-draft', undefined, {
      code: 'AI_UNAVAILABLE', detail: 'As sugestões de IA não estão disponíveis de momento.',
    })
    let answer: unknown = unavailable
    const api = fakeApi(routes(() => answer))
    const dialog = await open(api)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sugerir cenário com IA' }))
    expect(await within(dialog).findByText('Sugestões de IA indisponíveis')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Guardar alterações' })).toBeEnabled()

    answer = DRAFT
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tentar de novo' }))
    expect(await within(dialog).findByText(DRAFT.scenario)).toBeInTheDocument()
  })

  it('shows another failure as a message', async () => {
    const rejected = new ApiError(502, '/risk-assets/risks/r1/scenario-draft', undefined, {
      code: 'AI_DRAFT_REJECTED', detail: 'Não foi possível obter uma sugestão de IA fiável desta vez.',
    })
    const dialog = await open(fakeApi(routes(rejected)))

    fireEvent.click(within(dialog).getByRole('button', { name: 'Sugerir cenário com IA' }))

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Não foi possível obter uma sugestão de IA fiável')
  })

  it('says the proposal does not see unsaved edits', async () => {
    const dialog = await open(fakeApi(routes(DRAFT)))
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Ameaça' }), { target: { value: 'Outra ameaça' } })

    await ask(dialog)

    expect(within(dialog).getByText(/Não vê as alterações que ainda não guardou/)).toBeInTheDocument()
  })
})

describe('formPatchOf', () => {
  it('does not add the same mitigation twice and cuts texts to the form limits', () => {
    const form = { ...emptyForm(), proposedActions: [DRAFT.mitigation] }

    expect(formPatchOf(DRAFT, form).proposedActions).toEqual([DRAFT.mitigation])
    const long = formPatchOf({ ...DRAFT, scenario: 'x'.repeat(5000), mitigation: 'y'.repeat(5000) }, emptyForm())
    expect(long.description).toHaveLength(2000)
    expect(long.proposedActions?.[0]).toHaveLength(1000)
  })

  it('keeps the proposed actions the person already typed', () => {
    const patch = formPatchOf(DRAFT, { ...emptyForm(), proposedActions: ['Rever os acessos ao ERP'] })

    expect(patch.proposedActions).toEqual(['Rever os acessos ao ERP', DRAFT.mitigation])
  })
})
