import { readFile } from 'node:fs/promises'
import type { PlanCounts, StackInput, StackResult } from './types.js'

/**
 * Analyze one stack: counts and diagnostics from its `terraform plan -json`
 * stream, plan text for display. Never throws; a missing file or an error
 * diagnostic is recorded as a failed stack.
 */
export async function analyzeStack(stack: StackInput): Promise<StackResult> {
  let stream: StreamAnalysis | undefined
  let readError: string | undefined

  try {
    stream = analyzePlanStream(await readFile(stack.plan_stream, 'utf8'))
  } catch {
    readError = `Plan stream not found: ${stack.plan_stream}`
  }

  const warnings = stream?.warnings ?? []
  const errors = stream?.errors ?? []
  let failed = stream === undefined || errors.length > 0

  let planText = ''
  if (!failed) {
    try {
      planText = cleanPlanText(await readFile(stack.plan_file, 'utf8'))
    } catch {
      failed = true
      readError = `Plan file not found: ${stack.plan_file}`
    }
  }

  return {
    name: stack.name,
    failed,
    counts: failed || !stream ? null : stream.counts,
    replaced: failed || !stream ? [] : stream.replaced,
    destroyed: failed || !stream ? [] : stream.destroyed,
    changed: failed || !stream ? [] : stream.changed,
    replacedInert: failed || !stream ? [] : stream.replacedInert,
    planText,
    warnings,
    errors,
    errorExcerpt: readError ?? errors[0]
  }
}

/**
 * Strip Terraform's state-refresh chatter from plan text. Every resource and
 * data source in state emits a "Refreshing state..." / "Reading..." / "Read
 * complete after ..." line on every plan — pure log noise with no diff signal
 * that, on a large stack, dwarfs the actual execution plan (often megabytes of
 * it) and blows the job summary's 1 MiB cap. Removing these lines keeps the
 * plan diff and the `Plan:` summary intact.
 *
 * Deterministic and safe: it only drops Terraform's own refresh log lines
 * (matched by the fixed phrases below), never the execution plan, drift notes,
 * or diagnostics. Counts and statuses come from the plan stream, so nothing
 * derived is affected.
 *
 * The match is anchored to column 0 (refresh lines always start with the bare
 * resource address) so an indented diff line whose author-controlled value
 * mimics the chatter (e.g. a tag containing ": Refreshing state...") can never
 * be stripped from the displayed plan.
 */
export function cleanPlanText(text: string): string {
  const noise =
    /^\S.*: (?:Refreshing state\.\.\.|Still refreshing state\.\.\.|Reading\.\.\.|Still reading\.\.\.|Read complete after \d)/
  return text
    .split('\n')
    .filter((line) => !noise.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Types with no remote object: a replace deletes nothing (random_* and time_static are out: others read their values). */
export const INERT_TYPES: ReadonlySet<string> = new Set([
  'terraform_data',
  'null_resource',
  'time_sleep'
])

export const SUPPORTED_UI_MAJOR = '1'
export const MAX_STRAY_LINES = 40

interface StreamResource {
  addr?: unknown
  resource_type?: unknown
}

interface StreamChange {
  resource?: StreamResource
  action?: unknown
  importing?: unknown
  previous_resource?: unknown
}

interface StreamDiagnostic {
  severity?: unknown
  summary?: unknown
  detail?: unknown
  address?: unknown
  range?: { filename?: unknown; start?: { line?: unknown } }
}

interface StreamMessage {
  type?: unknown
  ui?: unknown
  change?: StreamChange
  changes?: { operation?: unknown }
  diagnostic?: StreamDiagnostic
}

export interface StreamAnalysis {
  counts: PlanCounts
  replaced: string[]
  destroyed: string[]
  changed: string[]
  replacedInert: string[]
  warnings: string[]
  errors: string[]
}

const UNCOUNTED_ACTIONS: ReadonlySet<string> = new Set([
  'noop',
  'read',
  'move',
  'import'
])

/**
 * Read a `terraform plan -json` stream (one JSON message per line). Counts use
 * Terraform's own action vocabulary. A stream that cannot be trusted to be a
 * complete plan yields an error instead of partial counts.
 */
export function analyzePlanStream(raw: string): StreamAnalysis {
  const counts: PlanCounts = {
    add: 0,
    change: 0,
    destroy: 0,
    replace: 0,
    import: 0,
    forget: 0,
    move: 0
  }
  const replaced: string[] = []
  const destroyed: string[] = []
  const changed: string[] = []
  const replacedInert: string[] = []
  const warnings: string[] = []
  const errors: string[] = []
  const stray: string[] = []
  let ui: string | undefined
  let planned = false

  for (const line of raw.split('\n')) {
    if (line.trim() === '') continue
    const message = parseMessage(line)
    if (message === undefined) {
      stray.push(line)
      continue
    }

    if (message.type === 'version') {
      if (typeof message.ui === 'string') ui = message.ui
    } else if (message.type === 'diagnostic' && message.diagnostic) {
      const text = formatDiagnostic(message.diagnostic)
      if (message.diagnostic.severity === 'error') errors.push(text)
      else warnings.push(text)
    } else if (message.type === 'change_summary') {
      if (message.changes?.operation === 'plan') planned = true
    } else if (message.type === 'planned_change' && message.change) {
      const { action, importing, previous_resource, resource } = message.change
      const addr = typeof resource?.addr === 'string' ? resource.addr : null
      const type = resource?.resource_type

      if (importing != null) counts.import++
      if (previous_resource != null) counts.move++

      if (action === 'create') {
        counts.add++
      } else if (action === 'update') {
        counts.change++
        if (addr !== null) changed.push(addr)
      } else if (action === 'delete') {
        counts.destroy++
        if (addr !== null) destroyed.push(addr)
      } else if (action === 'replace') {
        counts.replace++
        if (addr !== null) {
          replaced.push(addr)
          if (typeof type === 'string' && INERT_TYPES.has(type))
            replacedInert.push(addr)
        }
      } else if (action === 'remove') {
        counts.forget++
      } else if (typeof action !== 'string' || !UNCOUNTED_ACTIONS.has(action)) {
        errors.push(
          `Error: Unsupported change action ${JSON.stringify(action)} on ${addr ?? 'an unnamed resource'}. This version of the action cannot count it.`
        )
      }
    }
  }

  if (stray.length > 0) {
    const shown = stray.slice(0, MAX_STRAY_LINES).join('\n')
    const more = stray.length - MAX_STRAY_LINES
    errors.push(
      `Error: Terraform wrote output outside the JSON stream\n\n${shown}${more > 0 ? `\n… and ${more} more lines` : ''}`
    )
  }

  if (ui === undefined) {
    if (errors.length === 0) {
      errors.push(
        'Error: Not a `terraform plan -json` stream: it has no version message.'
      )
    }
  } else if (ui.split('.')[0] !== SUPPORTED_UI_MAJOR) {
    errors.push(
      `Error: Unsupported Terraform machine-readable UI version ${JSON.stringify(ui)}. This action reads ${SUPPORTED_UI_MAJOR}.x.`
    )
  }

  if (errors.length === 0 && !planned) {
    errors.push(
      'Error: The plan stream ended before Terraform reported a plan summary.'
    )
  }

  return {
    counts,
    replaced,
    destroyed,
    changed,
    replacedInert,
    warnings,
    errors
  }
}

function parseMessage(line: string): StreamMessage | undefined {
  try {
    const value: unknown = JSON.parse(line)
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as StreamMessage)
      : undefined
  } catch {
    return undefined
  }
}

/**
 * Render a diagnostic the way Terraform's text output does, minus the source
 * snippet: `snippet.values` carries the values of the referenced expressions.
 */
export function formatDiagnostic(d: StreamDiagnostic): string {
  const label = d.severity === 'error' ? 'Error' : 'Warning'
  const summary = typeof d.summary === 'string' ? d.summary : ''
  const blocks = [`${label}: ${summary}`.trimEnd()]

  const where: string[] = []
  if (typeof d.address === 'string') where.push(`  with ${d.address},`)
  const filename = d.range?.filename
  const line = d.range?.start?.line
  if (typeof filename === 'string' && typeof line === 'number') {
    where.push(`  on ${filename} line ${line}`)
  }
  if (where.length > 0) blocks.push(where.join('\n'))

  if (typeof d.detail === 'string' && d.detail.trim() !== '') {
    blocks.push(d.detail.trim())
  }
  return blocks.join('\n\n')
}
