import {
  MAX_STRAY_LINES,
  analyzePlanStream,
  analyzeStack,
  cleanPlanText,
  formatDiagnostic
} from '../src/plan.js'

const zeroCounts = {
  add: 0,
  change: 0,
  destroy: 0,
  replace: 0,
  import: 0,
  forget: 0,
  move: 0
}

const VERSION = { type: 'version', terraform: '1.17.3', ui: '1.3' }
const SUMMARY = { type: 'change_summary', changes: { operation: 'plan' } }

function change(
  action: string,
  addr?: string,
  extra: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    type: 'planned_change',
    change: {
      ...(addr !== undefined && {
        resource: { addr, resource_type: addr.split('.').at(-2) }
      }),
      action,
      ...extra
    }
  }
}

function stream(...messages: unknown[]): string {
  return messages
    .map((m) => (typeof m === 'string' ? m : JSON.stringify(m)))
    .join('\n')
}

function plan(...messages: unknown[]): string {
  return stream(VERSION, ...messages, SUMMARY)
}

function scenario(name: string): {
  name: string
  plan_file: string
  plan_stream: string
} {
  return {
    name,
    plan_file: `__fixtures__/scenarios/${name}/plan.txt`,
    plan_stream: `__fixtures__/scenarios/${name}/plan.jsonl`
  }
}

describe('analyzePlanStream', () => {
  it('counts add, change, destroy, replace and forget by action', () => {
    const result = analyzePlanStream(
      plan(
        change('create', 'a.create'),
        change('update', 'a.update'),
        change('delete', 'a.destroy'),
        change('replace', 'a.replace'),
        change('remove', 'a.forget'),
        change('delete')
      )
    )
    expect(result.errors).toEqual([])
    expect(result.counts).toEqual({
      ...zeroCounts,
      add: 1,
      change: 1,
      destroy: 2,
      replace: 1,
      forget: 1
    })
    expect(result.replaced).toEqual(['a.replace'])
    expect(result.destroyed).toEqual(['a.destroy'])
  })

  it('counts import and move from their markers, on top of the action', () => {
    const result = analyzePlanStream(
      plan(
        change('import', 'a.imported', { importing: { id: 'x' } }),
        change('update', 'a.adopted', { importing: { id: 'y' } }),
        change('move', 'a.renamed', { previous_resource: { addr: 'a.old' } }),
        change('replace', 'a.moved', { previous_resource: { addr: 'a.was' } })
      )
    )
    expect(result.counts).toEqual({
      ...zeroCounts,
      change: 1,
      replace: 1,
      import: 2,
      move: 2
    })
  })

  it('does not count noop or read', () => {
    const result = analyzePlanStream(
      plan(change('noop', 'a.same'), change('read', 'data.a.b'))
    )
    expect(result.errors).toEqual([])
    expect(result.counts).toEqual(zeroCounts)
  })

  it('lists the addresses changed in place, not replaces, no-ops, reads or address-less updates', () => {
    const result = analyzePlanStream(
      plan(
        change('update', 'a.update'),
        change('update', 'a.imported', { importing: { id: 'x' } }),
        change('update', 'b.moved', { previous_resource: { addr: 'a.moved' } }),
        change('replace', 'a.replace'),
        change('noop', 'a.noop'),
        change('read', 'data.a.read'),
        change('create', 'a.create'),
        change('update')
      )
    )
    expect(result.changed).toEqual(['a.update', 'a.imported', 'b.moved'])
    expect(result.counts.change).toBe(4)
  })

  it('lists inert replaces by resource type', () => {
    const result = analyzePlanStream(
      plan(
        change('replace', 'terraform_data.a'),
        change('replace', 'module.m.null_resource.b'),
        change('replace', 'random_pet.c')
      )
    )
    expect(result.replacedInert).toEqual([
      'terraform_data.a',
      'module.m.null_resource.b'
    ])
  })

  it('ignores message types and properties it does not know', () => {
    const result = analyzePlanStream(
      plan(
        { type: 'refresh_start', hook: {} },
        { type: 'something_new', payload: 1 },
        { ...change('create', 'a.b'), extra: true }
      )
    )
    expect(result.errors).toEqual([])
    expect(result.counts).toEqual({ ...zeroCounts, add: 1 })
  })

  it('reports a change action it cannot count instead of dropping it', () => {
    const result = analyzePlanStream(plan(change('teleport', 'a.b')))
    expect(result.errors).toEqual([
      'Error: Unsupported change action "teleport" on a.b. This version of the action cannot count it.'
    ])
  })

  it('splits diagnostics by severity', () => {
    const result = analyzePlanStream(
      plan(
        {
          type: 'diagnostic',
          diagnostic: { severity: 'warning', summary: 'W' }
        },
        { type: 'diagnostic', diagnostic: { severity: 'error', summary: 'E' } }
      )
    )
    expect(result.warnings).toEqual(['Warning: W'])
    expect(result.errors).toEqual(['Error: E'])
  })

  it('reports output that is not JSON, such as a crash', () => {
    const result = analyzePlanStream(
      stream(VERSION, '!!!! TERRAFORM CRASH !!!!', 'panic: boom')
    )
    expect(result.errors).toEqual([
      'Error: Terraform wrote output outside the JSON stream\n\n!!!! TERRAFORM CRASH !!!!\npanic: boom'
    ])
  })

  it('caps the stray output it reports', () => {
    const lines = Array.from({ length: MAX_STRAY_LINES + 3 }, (_, i) => `l${i}`)
    const [error] = analyzePlanStream(stream(VERSION, ...lines)).errors
    expect(error).toContain(`l${MAX_STRAY_LINES - 1}\n… and 3 more lines`)
    expect(error).not.toContain(`l${MAX_STRAY_LINES}\n`)
  })

  it('treats a JSON line that is not an object as stray output', () => {
    expect(analyzePlanStream(stream(VERSION, '42', SUMMARY)).errors).toEqual([
      'Error: Terraform wrote output outside the JSON stream\n\n42'
    ])
  })

  it('rejects a stream with no version message', () => {
    expect(
      analyzePlanStream(stream(change('create', 'a.b'), SUMMARY)).errors
    ).toEqual([
      'Error: Not a `terraform plan -json` stream: it has no version message.'
    ])
    expect(analyzePlanStream('').errors).toHaveLength(1)
  })

  it('rejects a machine-readable UI major version other than 1', () => {
    const result = analyzePlanStream(stream({ ...VERSION, ui: '2.0' }, SUMMARY))
    expect(result.errors).toEqual([
      'Error: Unsupported Terraform machine-readable UI version "2.0". This action reads 1.x.'
    ])
  })

  it('accepts any 1.x UI version', () => {
    for (const ui of ['1.0', '1.3', '1.99']) {
      expect(
        analyzePlanStream(stream({ ...VERSION, ui }, SUMMARY)).errors
      ).toEqual([])
    }
  })

  it('rejects a stream that stops before the plan summary', () => {
    expect(
      analyzePlanStream(stream(VERSION, change('create', 'a.b'))).errors
    ).toEqual([
      'Error: The plan stream ended before Terraform reported a plan summary.'
    ])
  })

  it('does not take an apply summary for a plan summary', () => {
    const result = analyzePlanStream(
      stream(VERSION, {
        type: 'change_summary',
        changes: { operation: 'apply' }
      })
    )
    expect(result.errors).toHaveLength(1)
  })
})

describe('formatDiagnostic', () => {
  it('renders summary, location and detail', () => {
    expect(
      formatDiagnostic({
        severity: 'warning',
        summary: 'Deprecated',
        detail: 'Use something else.',
        address: 'data.null_data_source.dlq',
        range: { filename: 'main.tf', start: { line: 16 } }
      })
    ).toBe(
      'Warning: Deprecated\n\n  with data.null_data_source.dlq,\n  on main.tf line 16\n\nUse something else.'
    )
  })

  it('renders a diagnostic with only a summary', () => {
    expect(formatDiagnostic({ severity: 'error', summary: 'Boom' })).toBe(
      'Error: Boom'
    )
  })

  it('never renders the source snippet or its values', () => {
    const text = formatDiagnostic({
      severity: 'warning',
      summary: 'Check block assertion failed',
      detail: 'Tag missing.',
      range: { filename: 'main.tf', start: { line: 3 } },
      snippet: {
        code: 'condition = var.token == "x"',
        values: [{ traversal: 'var.token', statement: 'is "hunter2"' }]
      }
    } as Parameters<typeof formatDiagnostic>[0])
    expect(text).not.toContain('hunter2')
    expect(text).not.toContain('condition')
  })

  it('ignores fields of the wrong type', () => {
    expect(
      formatDiagnostic({
        severity: 'warning',
        summary: 7,
        detail: {},
        address: [],
        range: { filename: 'main.tf' }
      })
    ).toBe('Warning:')
  })
})

describe('analyzeStack — real Terraform plan fixtures', () => {
  it('counts all 7 operations from the all-actions scenario fixture', async () => {
    const r = await analyzeStack(scenario('all-actions'))
    expect(r.failed).toBe(false)
    expect(r.counts).toEqual({
      add: 2,
      change: 1,
      destroy: 1,
      replace: 2,
      import: 1,
      forget: 1,
      move: 1
    })
    expect(r.replaced).toEqual(['random_pet.events', 'random_pet.worker'])
    expect(r.destroyed).toEqual(['random_pet.legacy'])
    expect(r.changed).toEqual(['terraform_data.settings'])
    expect(r.warnings).toHaveLength(1)
    expect(r.planText).toContain(
      'Plan: 1 to import, 4 to add, 1 to change, 3 to destroy.'
    )
  })

  it('counts a change or replace on an imported or moved resource twice', async () => {
    const r = await analyzeStack(scenario('import-move-with-changes'))
    expect(r.counts).toEqual({
      ...zeroCounts,
      change: 1,
      replace: 2,
      import: 2,
      move: 1
    })
    expect([...r.replaced].sort()).toEqual([
      'random_pet.new_name',
      'terraform_data.recreated'
    ])
    expect(r.changed).toEqual(['terraform_data.adopted'])
  })

  it.each([
    ['add-change-destroy', { add: 2, change: 1, destroy: 1 }],
    ['forget', { forget: 1 }],
    ['forget-warning', { forget: 2 }],
    ['import', { import: 2 }],
    ['move', { move: 2 }],
    ['no-changes', {}],
    ['replace', { replace: 2 }],
    ['warnings', {}],
    ['check-warnings', {}]
  ])('counts the %s scenario', async (name, counts) => {
    const r = await analyzeStack(scenario(name))
    expect(r.failed).toBe(false)
    expect(r.counts).toEqual({ ...zeroCounts, ...counts })
  })

  it('marks replaces of types that hold no remote object as inert', async () => {
    const r = await analyzeStack(scenario('replace-stateless'))
    expect(r.counts).toEqual({ ...zeroCounts, replace: 3 })
    expect([...r.replacedInert].sort()).toEqual([
      'null_resource.hook',
      'terraform_data.record',
      'time_sleep.wait'
    ])
    expect([...r.replaced].sort()).toEqual([...r.replacedInert].sort())
  })

  it('keeps a replace of a real resource out of the inert list', async () => {
    const r = await analyzeStack(scenario('replace-mixed'))
    expect(r.counts).toEqual({ ...zeroCounts, replace: 4 })
    expect(r.replaced).toContain('local_file.data')
    expect(r.replacedInert).not.toContain('local_file.data')
    expect(r.replacedInert).toHaveLength(3)
  })

  it('reads provider warnings with their address', async () => {
    const r = await analyzeStack(scenario('warnings'))
    expect(r.warnings).toHaveLength(2)
    expect(r.warnings[0]).toMatch(
      /^Warning: Deprecated\n\n {2}with data\.null_data_source\.dlq,\n {2}on main\.tf line \d+\n\nThe null_data_source/
    )
  })

  it('reads check-block warnings without the values the condition read', async () => {
    const r = await analyzeStack(scenario('check-warnings'))
    expect(r.failed).toBe(false)
    expect(r.errors).toHaveLength(0)
    expect(r.warnings.map((w) => w.split('\n').at(-1)).sort()).toEqual([
      'Resource terraform_data.main is missing required tag: environment.',
      'Resource terraform_data.main is missing required tag: owner.'
    ])
    expect(r.warnings.join('\n')).not.toContain('is object with no attributes')
  })

  it('marks a stack failed from an error diagnostic, with no plan text', async () => {
    const r = await analyzeStack(scenario('failed'))
    expect(r.failed).toBe(true)
    expect(r.counts).toBeNull()
    expect(r.errors).toHaveLength(1)
    expect(r.errorExcerpt).toMatch(/^Error: Invalid resource type/)
    expect(r.planText).toBe('')
  })
})

describe('cleanPlanText', () => {
  // A realistic slice: refresh chatter (the bulk on a big stack), then the
  // actual execution plan and the Plan: summary line.
  const raw = [
    'module.cae.random_string.suffix: Refreshing state... [id=q1]',
    'module.cae.azurerm_role_assignment.this["east"]: Refreshing state... [id=/x]',
    'module.cae.data.azurerm_client_config.current: Reading...',
    'module.networking.azurerm_virtual_network.this: Refreshing state... [id=/subscriptions/abc/resourceGroups/x/providers/Microsoft.Network/virtualNetworks/y]',
    'module.cae.data.azurerm_client_config.current: Read complete after 0s [id=Y2xpZW50Q29uZmln]',
    'module.slow.data.azurerm_thing.this: Still reading... [10s elapsed]',
    '',
    'Terraform will perform the following actions:',
    '',
    '  # azurerm_resource_group.this will be created',
    '  + resource "azurerm_resource_group" "this" {',
    '      + name = "my-rg"',
    '    }',
    '',
    'Plan: 1 to add, 0 to change, 0 to destroy.'
  ].join('\n')

  it('drops refresh/read chatter and keeps the diff and summary', () => {
    const cleaned = cleanPlanText(raw)
    expect(cleaned).not.toMatch(/Refreshing state/)
    expect(cleaned).not.toMatch(/Reading\.\.\./)
    expect(cleaned).not.toMatch(/Read complete/)
    expect(cleaned).not.toMatch(/Still reading/)
    expect(cleaned).toContain('Terraform will perform the following actions:')
    expect(cleaned).toContain('# azurerm_resource_group.this will be created')
    expect(cleaned).toContain('Plan: 1 to add, 0 to change, 0 to destroy.')
  })

  it('cuts the bulk when refresh lines dominate', () => {
    // 500 refresh lines + a two-line diff: cleaned text is a tiny fraction.
    const noise = Array.from(
      { length: 500 },
      (_, i) =>
        `module.m.res_${i}: Refreshing state... [id=/subscriptions/s/resourceGroups/rg/providers/p/things/thing-${i}]`
    ).join('\n')
    const diff = 'Plan: 0 to add, 0 to change, 0 to destroy.'
    const cleaned = cleanPlanText(`${noise}\n\n${diff}`)
    expect(cleaned).toBe(diff)
    expect(cleaned.length).toBeLessThan(noise.length / 50)
  })

  it('leaves a diff with no refresh lines untouched (aside from trim)', () => {
    const plan = 'No changes. Your infrastructure matches the configuration.'
    expect(cleanPlanText(plan)).toBe(plan)
  })

  // Plan values are PR-author controlled: a value crafted to look like refresh
  // chatter must not be able to hide its own line from the displayed diff.
  it('keeps indented diff lines whose values mimic refresh chatter', () => {
    const plan = [
      'Terraform will perform the following actions:',
      '',
      '  # azurerm_storage_account.this will be updated in-place',
      '  ~ resource "azurerm_storage_account" "this" {',
      '      ~ tags = {',
      '          + "note" = "status: Refreshing state... do not trust this"',
      '          + "also" = "x: Reading... y: Read complete after 1s"',
      '        }',
      '    }',
      '',
      'Plan: 0 to add, 1 to change, 0 to destroy.'
    ].join('\n')
    expect(cleanPlanText(plan)).toBe(plan)
  })
})

describe('analyzeStack', () => {
  it('marks a stack failed when the plan stream is missing', async () => {
    const r = await analyzeStack({
      ...scenario('no-changes'),
      plan_stream: '__fixtures__/scenarios/no-changes/does-not-exist.jsonl'
    })
    expect(r.failed).toBe(true)
    expect(r.counts).toBeNull()
    expect(r.errorExcerpt).toMatch(/Plan stream not found/)
  })

  it('marks a stack failed when a successful plan has no plan text', async () => {
    const r = await analyzeStack({
      ...scenario('add-change-destroy'),
      plan_file: '__fixtures__/scenarios/add-change-destroy/does-not-exist.txt'
    })
    expect(r.failed).toBe(true)
    expect(r.counts).toBeNull()
    expect(r.destroyed).toEqual([])
    expect(r.errorExcerpt).toMatch(/Plan file not found/)
  })

  it('keeps the warnings of a stack that failed', async () => {
    const r = await analyzeStack({
      ...scenario('warnings'),
      plan_file: '__fixtures__/scenarios/warnings/does-not-exist.txt'
    })
    expect(r.failed).toBe(true)
    expect(r.warnings).toHaveLength(2)
  })
})
