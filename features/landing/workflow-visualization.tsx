import {
  BarChart3Icon,
  BoxesIcon,
  ClipboardListIcon,
  CompassIcon,
  FileDownIcon,
  type LucideIcon,
  PackageSearchIcon,
  SearchIcon,
  SparklesIcon,
} from "lucide-react"

import { IconTile, type TileTone } from "@/kit/ui-patterns/icon-tile"
import { StatusBadge, type Tone } from "@/kit/ui-patterns/status-badge"
import { cn } from "@/lib/utils"

import { Section, SectionHeading } from "./section-heading"

type Node = { tool: string; icon: LucideIcon; kind: string; status: { tone: Tone; label: string }; tile: TileTone; highlight?: boolean }

const INTENT = (label: string): Node => ({ tool: label, icon: SparklesIcon, kind: "intent", status: { tone: "success", label: "Validated" }, tile: "lead" })

/** Each graph is a list of columns; a column with two nodes runs them in parallel. */
const GRAPHS: { title: string; objective: string; columns: Node[][] }[] = [
  {
    title: "Restock low inventory",
    objective: "Identify products with low inventory and create restocking tasks",
    columns: [
      [INTENT("Inventory · check + create")],
      [{ tool: "checkInventory", icon: BoxesIcon, kind: "read", status: { tone: "success", label: "Completed" }, tile: "success" }],
      [{ tool: "createRestockTask", icon: ClipboardListIcon, kind: "write · medium risk", status: { tone: "warning", label: "Awaiting approval" }, tile: "warning", highlight: true }],
      [{ tool: "navigateToPage", icon: CompassIcon, kind: "app action", status: { tone: "muted", label: "Pending" }, tile: "muted" }],
    ],
  },
  {
    title: "Monthly sales report",
    objective: "Generate a monthly sales report and export it as CSV",
    columns: [
      [INTENT("Reports · generate")],
      [
        { tool: "searchTransactions", icon: SearchIcon, kind: "read · parallel", status: { tone: "success", label: "Completed" }, tile: "success" },
        { tool: "searchOrders", icon: PackageSearchIcon, kind: "read · parallel", status: { tone: "success", label: "Completed" }, tile: "success" },
      ],
      [{ tool: "generateReport", icon: BarChart3Icon, kind: "write · low risk", status: { tone: "info", label: "Running" }, tile: "info", highlight: true }],
      [{ tool: "exportCSV", icon: FileDownIcon, kind: "export", status: { tone: "muted", label: "Pending" }, tile: "muted" }],
    ],
  },
]

function GraphNode({ node }: { node: Node }) {
  return (
    <div
      className={cn(
        "flex w-full flex-col gap-2.5 rounded-xl border bg-card p-3 shadow-(--surface-shadow)",
        node.highlight && node.status.tone === "warning" && "border-warning/50 ring-3 ring-warning/15",
        node.highlight && node.status.tone === "info" && "border-info/40 ring-3 ring-info/10"
      )}
    >
      <div className="flex items-center gap-2.5">
        <IconTile icon={node.icon} size="sm" tone={node.tile} />
        <div className="flex min-w-0 flex-col">
          <span className={cn("truncate text-sm font-medium", node.kind !== "intent" && "font-mono")}>{node.tool}</span>
          <span className="text-xs text-muted-foreground">{node.kind}</span>
        </div>
      </div>
      <StatusBadge tone={node.status.tone} className="self-start">
        {node.status.label}
      </StatusBadge>
    </div>
  )
}

/** Arrow between columns: down on small screens, right from lg. */
function Connector() {
  return (
    <div aria-hidden className="flex shrink-0 items-center justify-center py-1 lg:px-1 lg:py-0">
      <svg viewBox="0 0 32 12" className="h-3 w-8 rotate-90 text-primary/50 lg:rotate-0">
        <path d="M0 6h28" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" fill="none" />
        <path d="M24 2l5 4-5 4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}

export function WorkflowVisualization() {
  return (
    <Section id="workflows" className="bg-muted/50" labelledBy="workflows-title">
      <SectionHeading
        id="workflows-title"
        eyebrow="Workflow visualization"
        title="See the plan before it runs, and every step as it does"
        lede="Each objective becomes a graph of registered tools. Status, risk and approvals are visible on every node, and every run is recorded in the audit trail."
      />
      <div className="mt-16 flex flex-col gap-6">
        {GRAPHS.map((graph) => (
          <figure key={graph.title} className="rounded-2xl border bg-card/60 p-4 shadow-(--surface-shadow) sm:p-6">
            <figcaption className="mb-5 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
              <span className="font-semibold tracking-tight">{graph.title}</span>
              <span className="text-sm text-muted-foreground">“{graph.objective}”</span>
            </figcaption>
            <ol className="flex flex-col items-stretch lg:flex-row lg:items-center">
              {graph.columns.map((column, index) => (
                <li key={index} className="contents">
                  {index > 0 && <Connector />}
                  <div className={cn("flex flex-1 gap-3", column.length > 1 ? "flex-col sm:flex-row lg:flex-col" : "")}>
                    {column.map((node) => (
                      <GraphNode key={node.tool} node={node} />
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </figure>
        ))}
      </div>
      <p className="mt-6 text-center text-sm text-muted-foreground">Static illustration. In the app the same graph updates live as each step runs.</p>
    </Section>
  )
}
