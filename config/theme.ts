import { defineTheme } from "@/kit/customizer/settings"
import { LIBRARY_PRESETS } from "@/kit/theme/library"

/**
 * WebIntentOS's look, as the Kit customizer sees it. The default preset is the
 * cream, ink and yellow Mission Control theme in app/globals.css, so its token lists are empty; the
 * Kit's library presets restyle every surface for anyone who wants another
 * world. `config/theme.test.ts` checks every preset against the Kit contract.
 */
export const THEME = defineTheme({
  defaults: {
    preset: "default",
    custom: null,
    radius: "0.75rem",
    font: "hanken",
    scale: "md",
    contentWidth: "full",
    sidebarVariant: "inset",
    sidebarCollapsible: "icon",
    layout: "sidebar",
    direction: "ltr",
  },
  presets: [
    {
      id: "default",
      name: "WebIntentOS",
      swatches: ["#ffcc49", "#211f1a", "#f7f5ee", "#587e66"],
      radius: "0.75rem",
      light: {},
      dark: {},
    },
    // Library presets lead their charts with their own primary, not the default theme's gold.
    ...LIBRARY_PRESETS.map((preset) => ({ ...preset, light: { "chart-lead": "var(--primary)", ...preset.light } })),
  ],
  fonts: [
    { id: "hanken", label: "Hanken Grotesk", variable: "var(--font-hanken)" },
    { id: "system", label: "System UI", variable: "ui-sans-serif, system-ui, sans-serif" },
  ],
})
