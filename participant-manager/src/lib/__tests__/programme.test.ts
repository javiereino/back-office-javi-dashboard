import { describe, expect, it } from 'vitest'
import { buildPersons, completeFromKnown, matcher } from '../programme'
import { emptyDraft, type Participant, type Project } from '../types'

const proj = (id: string, date: string): Project => ({
  id, name: id, location: '', startDate: date, endDate: '', description: '', archived: false, customFields: [], programmeId: 'tf', createdAt: 0, updatedAt: 0,
})
let n = 0
const rec = (projectId: string, first: string, last: string, extra: Partial<Participant> = {}): Participant => ({
  ...emptyDraft(), id: `r${++n}`, projectId, firstName: first, lastName: last, createdAt: 0, updatedAt: n, ...extra,
})

const projects = [proj('madrid', '2026-01-10'), proj('lima', '2026-05-10'), proj('rome', '2026-09-10')]

describe('programme persons', () => {
  it('merges records with the same email or phone across activities and keeps the latest values', () => {
    const a = rec('madrid', 'Lucía', 'Herrera', { email: 'l@x.example', jobTitle: 'Inspectora', country: 'ES' })
    const b = rec('lima', 'Lucia', 'Herrera Gil', { email: 'L@X.example', phone: '+34 600 555 214', jobTitle: 'Comisaria' })
    const c = rec('rome', 'L.', 'Herrera', { phone: '0034 600 555 214' })
    const other = rec('rome', 'Hugo', 'Lefèvre', { email: 'h@x.example' })
    const { persons, suggestions } = buildPersons([a, b, c, other], projects)
    expect(persons).toHaveLength(2)
    const lucia = persons.find((p) => p.records.length === 3)!
    expect(lucia.projects.map((p) => p.id)).toEqual(['madrid', 'lima', 'rome'])
    expect(lucia.view.jobTitle).toBe('Comisaria') // most recently modified non-empty value
    expect(lucia.view.country).toBe('ES') // filled from an older record
    expect(suggestions).toHaveLength(0)
  })

  it('only suggests when the name is the only thing in common, and respects explicit separation', () => {
    const a = rec('madrid', 'Ana', 'Pérez', { email: 'ana1@x.example' })
    const b = rec('lima', 'Ana', 'Perez', { email: 'ana2@x.example' })
    expect(buildPersons([a, b], projects).suggestions).toHaveLength(1)
    const sep = buildPersons([{ ...a, personId: 'p1' }, { ...b, personId: 'p2' }], projects)
    expect(sep.persons).toHaveLength(2)
    expect(sep.suggestions).toHaveLength(0)
    const linked = buildPersons([{ ...a, personId: 'p1' }, { ...b, personId: 'p1' }], projects)
    expect(linked.persons).toHaveLength(1)
  })

  it('never joins two explicitly separated people through a third record', () => {
    const a = rec('madrid', 'X', 'One', { email: 'same@x.example', personId: 'p1' })
    const b = rec('lima', 'Y', 'Two', { phone: '+34 600 555 999', personId: 'p2' })
    const bridge = rec('rome', 'Z', 'Three', { email: 'same@x.example', phone: '+34 600 555 999' })
    const { persons } = buildPersons([a, b, bridge], projects)
    expect(persons).toHaveLength(2)
  })
})

describe('import matching', () => {
  const known = rec('madrid', 'Giulia', 'Romano', { email: 'g@x.example', phone: '+39 06 5550 4410', country: 'IT', countryRaw: 'IT', organisation: 'SCI' })
  const { persons } = buildPersons([known], projects)
  const match = matcher(persons)
  it('recognises a known person by email and completes only empty fields', () => {
    const row = { ...emptyDraft(), firstName: 'Giulia', lastName: 'Romano', email: 'g@x.example', organisation: 'New Org' }
    const m = match(row)!
    expect(m.kind).toBe('sure')
    const { draft, filled } = completeFromKnown(row, m.person.view)
    expect(draft.phone).toBe('+39 06 5550 4410')
    expect(draft.country).toBe('IT')
    expect(draft.organisation).toBe('New Org') // never overwritten
    expect(filled.sort()).toEqual(['country', 'phone'])
  })
  it('marks a name-only match as uncertain', () => {
    expect(match({ ...emptyDraft(), firstName: 'Giulia', lastName: 'Romano' })!.kind).toBe('name')
    expect(match({ ...emptyDraft(), firstName: 'Someone', lastName: 'Else' })).toBeNull()
  })
})
