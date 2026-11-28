// Consolidated view of a programme (task force): the same person across several activities.
// Records are merged automatically only on a shared email or phone number. A shared name alone is only a
// suggestion for the user. An explicit personId (set when the user links or separates) always wins.
import { duplicateKeys, nameKey } from './participants'
import { CORE_FIELDS, type CoreField, type Participant, type ParticipantDraft, type Project } from './types'

export interface Person {
  /** Stable key for React and selection: the smallest record id of the person. */
  key: string
  /** Records of this person, most recent activity first. */
  records: Participant[]
  /** Activities attended, oldest first. */
  projects: Project[]
  /** Most recent non-empty value of each field across the records. */
  view: ParticipantDraft
}

export interface NameSuggestion {
  a: string
  b: string
}

function activityTime(p: Project | undefined) {
  return p?.startDate ? Date.parse(p.startDate) : (p?.createdAt ?? 0)
}

class Groups {
  parent = new Map<string, string>()
  pid = new Map<string, string | undefined>()
  add(id: string, personId?: string) {
    this.parent.set(id, id)
    this.pid.set(id, personId)
  }
  find(x: string): string {
    let r = x
    while (this.parent.get(r) !== r) r = this.parent.get(r)!
    this.parent.set(x, r)
    return r
  }
  /** Joins two groups unless the user marked them as different people. */
  union(a: string, b: string): boolean {
    const ra = this.find(a)
    const rb = this.find(b)
    if (ra === rb) return true
    const pa = this.pid.get(ra)
    const pb = this.pid.get(rb)
    if (pa && pb && pa !== pb) return false
    this.parent.set(rb, ra)
    this.pid.set(ra, pa ?? pb)
    return true
  }
  separated(a: string, b: string) {
    const pa = this.pid.get(this.find(a))
    const pb = this.pid.get(this.find(b))
    return !!(pa && pb && pa !== pb)
  }
}

/** Fields shown for a person: for each field, the value from the most recently modified record that has one. */
export function mergedView(records: Participant[]): ParticipantDraft {
  const byRecency = [...records].sort((a, b) => b.updatedAt - a.updatedAt)
  const first = byRecency[0]
  const view: ParticipantDraft = { ...first, custom: {} }
  for (const f of CORE_FIELDS) {
    const src = byRecency.find((r) => (r[f] as string)?.trim())
    ;(view as unknown as Record<string, string>)[f] = src ? (src[f] as string) : ''
    if (f === 'country' && src) view.countryRaw = src.countryRaw
  }
  if (!view.country && !view.countryRaw) {
    const raw = byRecency.find((r) => r.countryRaw)
    if (raw) view.countryRaw = raw.countryRaw
  }
  for (const r of [...byRecency].reverse()) Object.assign(view.custom, r.custom)
  return view
}

export function buildPersons(records: Participant[], projects: Project[]): { persons: Person[]; suggestions: NameSuggestion[] } {
  const projectsById = new Map(projects.map((p) => [p.id, p]))
  const g = new Groups()
  for (const r of records) g.add(r.id, r.personId)

  // 1. explicit links
  const firstByPid = new Map<string, string>()
  for (const r of records) {
    if (!r.personId) continue
    const other = firstByPid.get(r.personId)
    if (other) g.union(other, r.id)
    else firstByPid.set(r.personId, r.id)
  }
  // 2. same email or phone
  const owner = new Map<string, string>()
  for (const r of records) {
    for (const { reason, key } of duplicateKeys(r)) {
      if (reason === 'name') continue
      const other = owner.get(key)
      if (other) g.union(other, r.id)
      else owner.set(key, r.id)
    }
  }
  // 3. same name only -> suggestion
  const byName = new Map<string, string[]>()
  for (const r of records) {
    const k = nameKey(r)
    if (!k) continue
    if (!byName.has(k)) byName.set(k, [])
    byName.get(k)!.push(r.id)
  }
  const suggestions: NameSuggestion[] = []
  const seenPairs = new Set<string>()
  for (const ids of byName.values()) {
    for (let i = 1; i < ids.length; i++) {
      const a = g.find(ids[0])
      const b = g.find(ids[i])
      if (a === b || g.separated(a, b)) continue
      const pair = [a, b].sort().join('|')
      if (seenPairs.has(pair)) continue
      seenPairs.add(pair)
      suggestions.push({ a, b })
    }
  }

  const byRoot = new Map<string, Participant[]>()
  for (const r of records) {
    const root = g.find(r.id)
    if (!byRoot.has(root)) byRoot.set(root, [])
    byRoot.get(root)!.push(r)
  }
  const keyOfRoot = new Map<string, string>()
  const persons: Person[] = [...byRoot.entries()].map(([root, recs]) => {
    recs.sort((a, b) => activityTime(projectsById.get(b.projectId)) - activityTime(projectsById.get(a.projectId)))
    const key = [...recs.map((r) => r.id)].sort()[0]
    keyOfRoot.set(root, key)
    const projs = [...new Set(recs.map((r) => r.projectId))]
      .map((id) => projectsById.get(id))
      .filter((p): p is Project => !!p)
      .sort((a, b) => activityTime(a) - activityTime(b))
    return { key, records: recs, projects: projs, view: mergedView(recs) }
  })
  return {
    persons,
    suggestions: suggestions.map((s) => ({ a: keyOfRoot.get(s.a)!, b: keyOfRoot.get(s.b)! })),
  }
}

// ---------- matching new import rows against the programme ----------

export interface KnownMatch {
  person: Person
  /** 'sure' = same email or phone; 'name' = same name only (needs the user's confirmation). */
  kind: 'sure' | 'name'
}

export function matcher(persons: Person[]) {
  const strong = new Map<string, Person>()
  const names = new Map<string, Person>()
  for (const p of persons) {
    for (const r of p.records) {
      for (const { reason, key } of duplicateKeys(r)) {
        if (reason === 'name') names.set(key, p)
        else strong.set(key, p)
      }
    }
  }
  return (d: ParticipantDraft): KnownMatch | null => {
    const keys = duplicateKeys(d)
    for (const k of keys) if (k.reason !== 'name' && strong.has(k.key)) return { person: strong.get(k.key)!, kind: 'sure' }
    for (const k of keys) if (k.reason === 'name' && names.has(k.key)) return { person: names.get(k.key)!, kind: 'name' }
    return null
  }
}

/** Fields that can be completed from what is already known about the person. Never overwrites a value. */
export const COMPLETABLE: CoreField[] = ['country', 'firstName', 'lastName', 'fullName', 'jobTitle', 'organisation', 'department', 'email', 'phone', 'whatsapp']

export function completeFromKnown(d: ParticipantDraft, known: ParticipantDraft): { draft: ParticipantDraft; filled: CoreField[] } {
  const draft: ParticipantDraft = { ...d, custom: { ...d.custom } }
  const filled: CoreField[] = []
  for (const f of COMPLETABLE) {
    if (f === 'country') {
      if (!draft.country && !draft.countryRaw && (known.country || known.countryRaw)) {
        draft.country = known.country
        draft.countryRaw = known.countryRaw || known.country
        filled.push('country')
      }
      continue
    }
    const current = (draft[f] as string).trim()
    const value = (known[f] as string)?.trim()
    if (!current && value) {
      // don't add first/last name when the row already carries the full name
      if ((f === 'firstName' || f === 'lastName') && draft.fullName) continue
      if (f === 'fullName' && (draft.firstName || draft.lastName)) continue
      ;(draft as unknown as Record<string, string>)[f] = value
      filled.push(f)
    }
  }
  return { draft, filled }
}
