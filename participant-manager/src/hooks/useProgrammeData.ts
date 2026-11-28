import * as React from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '@/lib/db'
import { buildPersons, type Person } from '@/lib/programme'
import type { Participant, Programme, Project } from '@/lib/types'

export interface ProgrammeData {
  programme: Programme | undefined
  projects: Project[]
  records: Participant[]
  persons: Person[]
  suggestions: { a: string; b: string }[]
  /** person of each record id */
  personOf: Map<string, Person>
}

export function useProgrammes() {
  return useLiveQuery(() => db.programmes.toArray(), [])
}

/** All activities, records and consolidated persons of a programme. */
export function useProgrammeData(programmeId: string | null | undefined): ProgrammeData | undefined {
  const raw = useLiveQuery(async () => {
    if (!programmeId) return null
    const [programme, projects] = await Promise.all([db.programmes.get(programmeId), db.projects.where('programmeId').equals(programmeId).toArray()])
    const records = projects.length ? await db.participants.where('projectId').anyOf(projects.map((p) => p.id)).toArray() : []
    return { programme, projects, records }
  }, [programmeId])
  return React.useMemo(() => {
    if (raw === undefined) return undefined
    if (raw === null) return { programme: undefined, projects: [], records: [], persons: [], suggestions: [], personOf: new Map() }
    const { persons, suggestions } = buildPersons(raw.records, raw.projects)
    const personOf = new Map<string, Person>()
    for (const p of persons) for (const r of p.records) personOf.set(r.id, p)
    return { ...raw, persons, suggestions, personOf }
  }, [raw])
}
