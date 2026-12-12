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
