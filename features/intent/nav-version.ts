"use client"

import { create } from "zustand"

/**
 * Bumped by the app-action dispatcher each time a workflow navigates.
 * List pages key their table on it: the kit's list state keeps its own copy
 * of the search box and would otherwise put back the old `q` after a
 * programmatic navigation. Remounting makes the page read the new URL.
 */
export const useNavVersion = create<{ version: number; bump: () => void }>((set) => ({
  version: 0,
  bump: () => set((state) => ({ version: state.version + 1 })),
}))
