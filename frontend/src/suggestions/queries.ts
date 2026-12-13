import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHost } from '@alinha/plugin-sdk'
import type { Suggestion } from './IntegrationSuggestions'

const SUGGESTIONS = '/risk-assets/suggestions'
const SUGGESTION_KEY = ['risk-assets', 'suggestions'] as const

/** The pending proposals; an error (no access, plugin absent) just means there is nothing to show. */
export function useSuggestions() {
  const { api } = useHost()
  return useQuery<Suggestion[]>({
    queryKey: SUGGESTION_KEY,
    queryFn: () => api<Suggestion[]>(SUGGESTIONS),
    retry: false,
  })
}

/** Accepting creates the asset or risk, so the inventory and the register are read again. */
export function useDecideSuggestion() {
  const { api } = useHost()
  const client = useQueryClient()
  return useMutation<Suggestion, Error, { suggestion: Suggestion; action: 'accept' | 'dismiss' }>({
    mutationFn: ({ suggestion, action }) =>
      api<Suggestion>(`${SUGGESTIONS}/${suggestion.kind}s/${suggestion.id}/${action}`, { method: 'POST' }),
    onSuccess: () => client.invalidateQueries({ queryKey: ['risk-assets'] }),
  })
}

/** What a bulk decision did: the ids that were decided and the ones the server refused. */
export interface BulkResult { done: string[]; failed: string[] }

/**
 * Decides several proposals, one request each, in order: every decision is its own audited call, and a proposal the
 * server refuses (a risk whose asset is not accepted yet) never stops the others. A risk goes after its asset.
 */
export function useDecideMany() {
  const { api } = useHost()
  const client = useQueryClient()
  return useMutation<BulkResult, Error, { suggestions: Suggestion[]; action: 'accept' | 'dismiss' }>({
    mutationFn: async ({ suggestions, action }) => {
      const ordered = [...suggestions].sort((a, b) => Number(a.kind === 'risk') - Number(b.kind === 'risk'))
      const result: BulkResult = { done: [], failed: [] }
      for (const suggestion of ordered) {
        try {
          await api<Suggestion>(`${SUGGESTIONS}/${suggestion.kind}s/${suggestion.id}/${action}`, { method: 'POST' })
          result.done.push(suggestion.id)
        } catch {
          result.failed.push(suggestion.id)
        }
      }
      return result
    },
    onSettled: () => client.invalidateQueries({ queryKey: ['risk-assets'] }),
  })
}
