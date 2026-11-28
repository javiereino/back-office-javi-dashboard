import Dexie, { type Table } from 'dexie'
import type { Participant, ParticipantDraft, Programme, Project } from './types'
import { uid } from './text'

export interface MetaRow {
  key: string
  value: unknown
}

class PMDatabase extends Dexie {
  programmes!: Table<Programme, string>
  projects!: Table<Project, string>
  participants!: Table<Participant, string>
  meta!: Table<MetaRow, string>

  constructor() {
    super('participant-manager')
    this.version(1).stores({
      projects: 'id, name, archived, updatedAt',
      participants: 'id, projectId, country, updatedAt',
      meta: 'key',
    })
    // v2: programmes (task forces) grouping several activities
    this.version(2).stores({
      programmes: 'id, name',
      projects: 'id, name, archived, updatedAt, programmeId',
    })
  }
}

export const db = new PMDatabase()

// ---------- meta ----------
export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined
}
export async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value })
}

// ---------- projects ----------
// ---------- programmes ----------
export async function createProgramme(name: string, description: string, demo?: boolean): Promise<Programme> {
  const now = Date.now()
  const p: Programme = { id: uid(), name, description, demo, createdAt: now, updatedAt: now }
  await db.programmes.add(p)
  return p
}

export async function updateProgramme(id: string, changes: Partial<Programme>) {
  await db.programmes.update(id, { ...changes, updatedAt: Date.now() })
}

/** Deletes the programme only; its activities and participants are kept. */
export async function deleteProgramme(id: string) {
  await db.transaction('rw', db.programmes, db.projects, async () => {
    await db.projects.where('programmeId').equals(id).modify((p) => {
      delete p.programmeId
    })
    await db.programmes.delete(id)
  })
}

/** Gives every listed record the same personId (they are the same person). */
export async function linkPerson(ids: string[], personId = uid()) {
  await db.participants.where('id').anyOf(ids).modify({ personId })
}

/** Separates one record from the others of the same person. */
export async function separatePerson(separateId: string, otherIds: string[]) {
  await db.transaction('rw', db.participants, async () => {
    await db.participants.update(separateId, { personId: uid() })
    const keep = uid()
    await db.participants.where('id').anyOf(otherIds.filter((i) => i !== separateId)).modify({ personId: keep })
  })
}

/** Applies the same field values to several records (e.g. a new email for all activities of a person). */
export async function updateParticipants(ids: string[], changes: Partial<ParticipantDraft>) {
  const now = Date.now()
  await db.participants.where('id').anyOf(ids).modify({ ...changes, updatedAt: now })
}

export type ProjectInput = Pick<Project, 'name' | 'location' | 'startDate' | 'endDate' | 'description'> &
  Partial<Pick<Project, 'customFields' | 'demo' | 'programmeId'>>

export async function createProject(input: ProjectInput): Promise<Project> {
  const now = Date.now()
  const project: Project = {
    id: uid(),
    name: input.name,
    location: input.location,
    startDate: input.startDate,
    endDate: input.endDate,
    description: input.description,
    customFields: input.customFields ?? [],
    programmeId: input.programmeId || undefined,
    archived: false,
    demo: input.demo,
    createdAt: now,
    updatedAt: now,
  }
  await db.projects.add(project)
  return project
}

export async function updateProject(id: string, changes: Partial<Project>) {
  await db.projects.update(id, { ...changes, updatedAt: Date.now() })
}

export async function duplicateProject(id: string, newName: string): Promise<Project> {
  return db.transaction('rw', db.projects, db.participants, async () => {
    const src = await db.projects.get(id)
    if (!src) throw new Error('Project not found')
    const now = Date.now()
    const copy: Project = { ...src, id: uid(), name: newName, archived: false, demo: false, createdAt: now, updatedAt: now }
    await db.projects.add(copy)
    const people = await db.participants.where('projectId').equals(id).toArray()
    await db.participants.bulkAdd(
      people.map((p) => ({ ...p, id: uid(), projectId: copy.id, createdAt: now, updatedAt: now })),
    )
    return copy
  })
}

export async function deleteProject(id: string) {
  await db.transaction('rw', db.projects, db.participants, async () => {
    await db.participants.where('projectId').equals(id).delete()
    await db.projects.delete(id)
  })
}

// ---------- participants ----------
export async function addParticipants(projectId: string, drafts: ParticipantDraft[]): Promise<string[]> {
  const now = Date.now()
  const rows: Participant[] = drafts.map((d) => ({ ...d, id: uid(), projectId, createdAt: now, updatedAt: now }))
  await db.participants.bulkAdd(rows)
  await db.projects.update(projectId, { updatedAt: now })
  return rows.map((r) => r.id)
}

export async function updateParticipant(id: string, changes: Partial<ParticipantDraft>) {
  await db.participants.update(id, { ...changes, updatedAt: Date.now() })
}

export async function deleteParticipants(ids: string[]) {
  await db.participants.bulkDelete(ids)
}

export async function moveParticipants(ids: string[], projectId: string) {
  const now = Date.now()
  await db.participants.where('id').anyOf(ids).modify({ projectId, updatedAt: now })
}

export async function copyParticipants(ids: string[], projectId: string) {
  const now = Date.now()
  const rows = await db.participants.bulkGet(ids)
  await db.participants.bulkAdd(
    rows.filter((r): r is Participant => !!r).map((r) => ({ ...r, id: uid(), projectId, createdAt: now, updatedAt: now })),
  )
}

/** Keeps `keepId` with the merged values and deletes the other records. */
export async function mergeParticipants(keepId: string, removeIds: string[], merged: Partial<ParticipantDraft>) {
  await db.transaction('rw', db.participants, async () => {
    await db.participants.update(keepId, { ...merged, updatedAt: Date.now() })
    await db.participants.bulkDelete(removeIds.filter((id) => id !== keepId))
  })
}

export async function clearAllData() {
  await db.transaction('rw', [db.programmes, db.projects, db.participants, db.meta], async () => {
    await db.programmes.clear()
    await db.projects.clear()
    await db.participants.clear()
    await db.meta.clear()
  })
}
