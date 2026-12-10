import type { useHost } from '@alinha/plugin-sdk'

/** The API's largest page (ADR 0003). */
export const PAGE_SIZE = 100

type Page<T> = { items: T[]; total: number }

/** Reads every page of a list, in the server's order. Summaries and filters need all of them, not the first page. */
export async function allPages<T>(api: ReturnType<typeof useHost>['api'], path: string, signal: AbortSignal): Promise<T[]> {
  const items: T[] = []
  for (let page = 0; ; page++) {
    const separator = path.includes('?') ? '&' : '?'
    const result = await api<Page<T>>(`${path}${separator}page=${page}&pageSize=${PAGE_SIZE}`, { signal })
    items.push(...result.items)
    if (result.items.length === 0 || items.length >= result.total) return items
  }
}
