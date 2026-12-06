"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { dataKeys } from "@/kit/data/hooks"
import { hrefFor, RESOURCE_PAGE, type AppAction } from "@/lib/app-actions/schema"

import { useNavVersion } from "./nav-version"
import { useRunStore } from "./run-store"

/**
 * Applies typed application actions from workflows to the real app: page
 * navigation with filters, row selection, opening a record, refreshing data
 * and downloads. Actions were validated on the server and are validated again
 * by the store before they reach this function; nothing else is executed.
 */
export function AppActionBridge() {
  const router = useRouter()
  const queryClient = useQueryClient()
  const bump = useNavVersion((state) => state.bump)
  const setDispatcher = useRunStore((state) => state.setDispatcher)

  useEffect(() => {
    const go = (href: string) => {
      bump()
      router.push(href)
    }
    const dispatch = (action: AppAction) => {
      switch (action.type) {
        case "navigate":
          go(hrefFor(action))
          break
        case "select":
          go(hrefFor({ page: RESOURCE_PAGE[action.resource], params: { selected: action.ids.join(",") } }))
          break
        case "open":
          go(hrefFor({ page: RESOURCE_PAGE[action.resource], params: { open: action.id } }))
          break
        case "refresh":
          for (const resource of action.resources) void queryClient.invalidateQueries({ queryKey: dataKeys.resource(resource) })
          void queryClient.invalidateQueries({ queryKey: dataKeys.resource("badges") })
          router.refresh()
          break
        case "download": {
          const link = document.createElement("a")
          link.href = action.url
          link.download = action.filename
          link.rel = "noopener"
          document.body.append(link)
          link.click()
          link.remove()
          break
        }
        case "dashboard":
          go(hrefFor({ page: "overview", params: { range: action.range } }))
          break
      }
    }
    setDispatcher(dispatch)
    return () => setDispatcher(null)
  }, [bump, queryClient, router, setDispatcher])

  return null
}
