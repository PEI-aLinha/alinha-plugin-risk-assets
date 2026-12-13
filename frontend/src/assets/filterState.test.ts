import { describe, expect, it } from 'vitest'
import { ALL, NO_SERVICE, applyFilters, isFiltering, readFilters, serviceNames } from './filterState'
import type { Asset, CriticalService } from './types'

const service = (id: string, name: string): CriticalService => ({
  id, version: 0, name, description: null, owner: 'Direção', criticality: 'high',
  createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z',
})

const asset = (id: string, name: string, over: Partial<Asset> = {}): Asset => ({
  id, version: 0, name, type: 'server', description: null, owner: 'TI', criticality: 'high', serviceIds: [], nextReviewOn: null,
  createdAt: '2026-11-20T10:00:00Z', updatedAt: '2026-11-20T10:00:00Z', ...over,
})

const BILLING = service('s1', 'Serviço de faturação')
const PRODUCTION = service('s2', 'Produção')
const SERVICES = [BILLING, PRODUCTION]

const NAS = asset('a1', 'NAS', { type: 'storage', serviceIds: ['s1'], criticality: 'medium' })
const ERP = asset('a2', 'ERP', { type: 'application', serviceIds: ['s1', 's2'] })
const PRINTER = asset('a3', 'Impressora', { type: 'equipment', criticality: 'low' })
const ASSETS = [NAS, ERP, PRINTER]

const names = (id: string) => SERVICES.find((s) => s.id === id)?.name ?? ''
const filter = (query: string) => applyFilters(ASSETS, readFilters(new URLSearchParams(query)), names).map((a) => a.name)

describe('asset filters', () => {
  it('reads "all" for every filter missing from the URL', () => {
    expect(readFilters(new URLSearchParams())).toEqual({ q: '', type: ALL, service: ALL, criticality: ALL })
    expect(isFiltering(readFilters(new URLSearchParams()))).toBe(false)
    expect(isFiltering(readFilters(new URLSearchParams('type=server')))).toBe(true)
  })

  it('searches name, type label and service names, ignoring accents and case', () => {
    expect(filter('q=servico')).toEqual(['NAS', 'ERP'])
    expect(filter('q=IMPRESSORA')).toEqual(['Impressora'])
    expect(filter('q=armazenamento')).toEqual(['NAS'])
  })

  it('filters by type and criticality', () => {
    expect(filter('type=application')).toEqual(['ERP'])
    expect(filter('criticality=low')).toEqual(['Impressora'])
  })

  it('matches an asset with several services by any of them', () => {
    expect(filter('service=s2')).toEqual(['ERP'])
    expect(filter('service=s1')).toEqual(['NAS', 'ERP'])
  })

  it('keeps only the assets with no service for "none"', () => {
    expect(filter(`service=${NO_SERVICE}`)).toEqual(['Impressora'])
  })
})

describe('serviceNames', () => {
  it('joins the names in the order of the services list, and says "—" for none', () => {
    expect(serviceNames(ERP, SERVICES)).toBe('Serviço de faturação, Produção')
    expect(serviceNames(PRINTER, SERVICES)).toBe('—')
  })

  it('skips a service that no longer exists', () => {
    expect(serviceNames(asset('a4', 'X', { serviceIds: ['gone', 's2'] }), SERVICES)).toBe('Produção')
  })
})
