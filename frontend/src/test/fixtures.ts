import type { Asset, Risk, RiskMatrixConfig, RiskOwner, Roadmap, RoadmapAction } from '../risks/types'

export const MATRIX: RiskMatrixConfig = {
  likelihood: [
    { value: 1, label: 'Baixa', description: 'Pouco provável: não aconteceu nos últimos anos.' },
    { value: 2, label: 'Média', description: 'Pode acontecer: já aconteceu a empresas parecidas.' },
    { value: 3, label: 'Alta', description: 'Provável: há sinais ou já aconteceu cá.' },
  ],
  impact: [
    { value: 1, label: 'Baixo', description: 'Incómodo, resolve-se no próprio dia.' },
    { value: 2, label: 'Médio', description: 'Atrasa o trabalho ou custa dinheiro, sem parar a empresa.' },
    { value: 3, label: 'Alto', description: 'Para a produção ou a faturação, ou expõe dados pessoais.' },
  ],
  bands: [
    { level: 'low', minScore: 1, maxScore: 2 },
    { level: 'medium', minScore: 3, maxScore: 4 },
    { level: 'high', minScore: 6, maxScore: 9 },
  ],
}

const five = (name: string) => [1, 2, 3, 4, 5].map((v) => ({ value: v, label: `${name} ${v}`, description: `${name} nível ${v}` }))
export const MATRIX_5X5: RiskMatrixConfig = {
  likelihood: five('P'),
  impact: five('I'),
  bands: [
    { level: 'low', minScore: 1, maxScore: 6 },
    { level: 'medium', minScore: 7, maxScore: 14 },
    { level: 'high', minScore: 15, maxScore: 25 },
  ],
}

export const SERVER = 'a0000000-0000-4000-8000-000000000001'
export const ERP = 'a0000000-0000-4000-8000-000000000002'
export const RUI = 'b0000000-0000-4000-8000-000000000001'

export const ASSETS: Asset[] = [
  { id: SERVER, version: 0, name: 'Servidor de produção', type: 'server', description: null, owner: 'TI', criticality: 'high', serviceIds: [], nextReviewOn: null, createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z' },
  { id: ERP, version: 0, name: 'ERP', type: 'application', description: null, owner: 'TI', criticality: 'medium', serviceIds: [], nextReviewOn: null, createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z' },
]

export const ACT_POLICY = 'c0000000-0000-4000-8000-000000000001'
export const ACT_MFA = 'c0000000-0000-4000-8000-000000000002'
export const ACT_BACKUPS = 'c0000000-0000-4000-8000-000000000003'

const action = (over: Partial<RoadmapAction>): RoadmapAction => ({
  id: ACT_POLICY, controlId: 'GR.PP-1-B', title: 'Aprovar a Política de Cibersegurança', priority: 'high',
  owner: 'responsible', dueOn: '2026-12-30', legalReferences: ['Regulamento 756/2026, anexos I e III, GR.PP-1'],
  evidence: [], baseRank: 1, rank: 1, proposed: false, linkedRisks: [], ...over,
})

/** The roadmap ranked by r1 (high): MFA and backups moved above the policy. */
export const ROADMAP: Roadmap = {
  id: 'd0000000-0000-4000-8000-000000000001',
  assessmentId: 'e0000000-0000-4000-8000-000000000001',
  generatedAt: '2026-11-28T10:00:00Z',
  rankingVersion: 'roadmap-ranking/1',
  actions: [
    action({ id: ACT_MFA, controlId: 'PR.GA-3-B', title: 'Ativar dois fatores no acesso remoto', baseRank: 2, rank: 1,
      legalReferences: ['Regulamento 756/2026, anexos I e III, PR.GA-3'],
      linkedRisks: [{ riskId: 'r1', level: 'high', title: 'Ransomware no servidor de produção', plainLanguage: null }] }),
    action({ id: ACT_BACKUPS, controlId: 'PR.SD-5-B', title: 'Fazer e testar cópias de segurança', baseRank: 3, rank: 2,
      dueOn: null, linkedRisks: [{ riskId: 'r1', level: 'high', title: 'Ransomware no servidor de produção', plainLanguage: null }] }),
    action({ rank: 3 }),
  ],
}

export const OWNERS: RiskOwner[] = [{ id: RUI, name: 'Rui Santos' }]
/** A former owner: still on a risk, no longer a member. */
export const ANA = 'b0000000-0000-4000-8000-000000000002'
/** `POST /users/names` as the core answers it (alinha#204): a member by name, a former member as removed. */
export const USER_NAMES = {
  names: {
    [RUI]: { name: 'Rui Santos', kind: 'person' },
    [ANA]: { name: 'Utilizador removido', kind: 'removed' },
  },
}

export const risk = (over: Partial<Risk>): Risk => ({
  id: 'r0000000-0000-4000-8000-000000000000',
  version: 0,
  assetId: null,
  threat: 'Risco',
  vulnerability: null,
  likelihood: 1,
  impact: 1,
  score: 1,
  level: 'low',
  treatment: null,
  ownerId: null,
  acceptanceJustification: null,
  plainLanguage: null,
  actionIds: [],
  description: null,
  reviewMonths: null,
  nextReviewAt: null,
  reviewOverdue: false,
  residualLikelihood: null,
  residualImpact: null,
  residualScore: null,
  residualLevel: null,
  exposureMinEur: null,
  exposureMaxEur: null,
  mitigationCostEur: null,
  mitigationDueOn: null,
  status: 'open',
  archivedReason: null,
  createdAt: '2026-11-25T10:00:00Z',
  updatedAt: '2026-11-25T10:00:00Z',
  ...over,
})

/** As the API returns them: highest score first. */
export const RISKS: Risk[] = [
  risk({
    id: 'r1', assetId: SERVER, threat: 'Ransomware no servidor de produção', vulnerability: 'Cópias de segurança no mesmo servidor',
    likelihood: 2, impact: 3, score: 6, level: 'high', treatment: 'mitigate', ownerId: RUI, version: 3,
    plainLanguage: 'Um vírus pode parar a produção durante dias.', actionIds: [ACT_MFA, ACT_BACKUPS],
    status: 'in_treatment', reviewMonths: 6, nextReviewAt: '2027-04-16',
    residualLikelihood: 1, residualImpact: 2, residualScore: 2, residualLevel: 'low',
  }),
  risk({ id: 'r2', assetId: ERP, threat: 'Acesso ao ERP sem MFA', likelihood: 2, impact: 2, score: 4, level: 'medium' }),
  risk({
    id: 'r3', assetId: null, threat: 'Phishing aos colaboradores', likelihood: 1, impact: 2, score: 2, level: 'low',
    treatment: 'accept', acceptanceJustification: 'Formação anual já cobre o essencial.', status: 'accepted',
    reviewMonths: 3, nextReviewAt: '2026-01-10', reviewOverdue: true,
  }),
]

export const page = <T,>(items: T[], total = items.length, pageNo = 0) => ({ items, page: pageNo, pageSize: 100, total })
