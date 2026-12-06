"use client"

import { parseAsArrayOf, parseAsString, useQueryState } from "nuqs"
import { useState } from "react"

/**
 * `?open=<id>`: the record shown in the detail sheet. It lives in the address,
 * so a workflow (or a link from another module) can open a record directly.
 */
export function useOpenRecord() {
  const [open, setOpen] = useQueryState("open", parseAsString)
  return { open, setOpen: (id: string | null) => void setOpen(id) }
}

const SELECTED = parseAsArrayOf(parseAsString).withDefault([])

/**
 * Row selection, seeded from `?selected=<id,id,…>` when a workflow picked the
 * rows. A new `selected` value replaces the selection; dismissing the banner
 * removes the parameter but keeps the rows ticked.
 */
export function useWorkflowSelection() {
  const [fromWorkflow, setFromWorkflow] = useQueryState("selected", SELECTED)
  const key = fromWorkflow.join(",")
  const [seen, setSeen] = useState(key)
  const [selection, setSelection] = useState<string[]>(fromWorkflow)
  const [onlySelected, setOnlySelected] = useState(false)

  // Adjust state while rendering when the address changes (no effect, no extra paint).
  if (seen !== key) {
    setSeen(key)
    if (fromWorkflow.length > 0) setSelection(fromWorkflow)
    else setOnlySelected(false)
  }

  return {
    selection,
    setSelection,
    /** Ids a workflow selected, while its banner is showing. */
    workflowIds: fromWorkflow,
    /** Narrow the list to the workflow's rows. */
    onlySelected: onlySelected && fromWorkflow.length > 0,
    setOnlySelected,
    dismiss: () => {
      setOnlySelected(false)
      void setFromWorkflow(null)
    },
  }
}
