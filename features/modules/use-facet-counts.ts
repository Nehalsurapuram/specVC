"use client"

import { keepPreviousData, useQueries } from "@tanstack/react-query"

import type { ListQuery } from "@/kit/data/list"
import { dataKeys, useAdapter } from "@/kit/data/hooks"
import type { Resources } from "@/lib/data"

/**
 * The number of rows per value of one filter, under every other filter the
 * page has. Each count is the `total` of a one-row page from the server, so
 * the numbers are exact and refresh with the list (same cache prefix).
 */
export function useFacetCounts<K extends keyof Resources & string>(resource: K, query: ListQuery, field: string, values: readonly string[]): Record<string, number | undefined> {
  const adapter = useAdapter<Resources>()
  const results = useQueries({
    queries: values.map((value) => {
      const facet: ListQuery = { search: query.search, page: 1, pageSize: 1, filters: { ...query.filters, [field]: [value] } }
      return { queryKey: dataKeys.list(resource, facet), queryFn: () => adapter.list(resource, facet), placeholderData: keepPreviousData }
    }),
  })
  return Object.fromEntries(values.map((value, index) => [value, results[index]?.data?.total]))
}
