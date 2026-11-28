// Conversion of backups made by the earlier "Participant Manager" built in ChatGPT
// (JSON with "format": "participant-manager"). The result goes through the normal backup validation.
import { translate, type Lang } from '../i18n'
import { EMAIL_FIND_RE, uid } from '../text'
import { BACKUP_FORMAT, BACKUP_VERSION } from './backup'

type Obj = Record<string, unknown>

export interface ForeignSummary {
  activities: number
  participants: number
  pointsOfContact: number
  linkedPeople: number
  taskForces: string[]
  ignoredHistory: number
}

export function isChatGptBackup(d: unknown): d is Obj {
  const o = d as Obj
  return !!o && o.format === 'participant-manager' && Array.isArray(o.projects) && Array.isArray(o.participants)
}

const s = (v: unknown) => (typeof v === 'string' ? v : '')
const time = (v: unknown) => {
  const n = typeof v === 'string' ? Date.parse(v) : NaN
  return Number.isFinite(n) ? n : Date.now()
}
const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '')

/** A phone exported through Excel often keeps a leading apostrophe ("'+34…"): it is not part of the number. */
const phone = (v: unknown) => s(v).replace(/^'+/, '').trim()

const LABELS: Record<Lang, { rank: string; role: string; delegation: string; affiliation: string; favourite: string; yes: string; otherEmails: string; poc: string }> = {
  en: { rank: 'Rank', role: 'Role', delegation: 'Delegation role', affiliation: 'Affiliation', favourite: 'Favourite', yes: 'Yes', otherEmails: 'Other emails', poc: 'Points of contact' },
  es: { rank: 'Rango', role: 'Rol', delegation: 'Rol en la delegación', affiliation: 'Afiliación', favourite: 'Favorito', yes: 'Sí', otherEmails: 'Otros emails', poc: 'Puntos de contacto' },
}

/** Task force name from an activity name such as "TF SHADOWSTORM - SINGAPORE ACTION WEEK". */
function taskForceKey(name: string): string {
  const head = name.split(/\s+[-–—:]\s+/)[0]?.trim() ?? ''
  return head && head.length < name.trim().length ? head : ''
}

export function convertChatGptBackup(d: Obj, lang: Lang): { data: Obj; summary: ForeignSummary } {
  const L = LABELS[lang]
  const now = Date.now()
  const projectsIn = (d.projects as Obj[]).filter((p) => p && typeof p === 'object')
  const participantsIn = (d.participants as Obj[]).filter((p) => p && typeof p === 'object')
  const pocIn = Array.isArray(d.pointsOfContact) ? (d.pointsOfContact as Obj[]).filter((p) => p && typeof p === 'object') : []

  // Task forces: activities whose names share the same prefix before " - " (at least two of them)
  const groups = new Map<string, { name: string; ids: string[] }>()
  for (const p of projectsIn) {
    const k = taskForceKey(s(p.name))
    if (!k) continue
    const key = k.toUpperCase()
    if (!groups.has(key)) groups.set(key, { name: k, ids: [] })
    groups.get(key)!.ids.push(s(p.id))
  }
  const programmes: Obj[] = []
  const programmeOf = new Map<string, string>()
  for (const g of groups.values()) {
    if (g.ids.length < 2) continue
    const id = uid()
    programmes.push({ id, name: g.name, description: '', createdAt: now, updatedAt: now })
    for (const pid of g.ids) programmeOf.set(pid, id)
  }

  const customByProject = new Map<string, Set<string>>()
  const addCustom = (projectId: string, name: string) => {
    if (!customByProject.has(projectId)) customByProject.set(projectId, new Set())
    customByProject.get(projectId)!.add(name)
  }

  const person = (p: Obj, projectId: string): Obj => {
    const custom: Record<string, string> = {}
    const position = s(p.position).trim()
    const rank = s(p.rank).trim()
    const extras: [string, string][] = [
      [L.rank, position ? rank : ''], // the rank becomes the job title when there is no position
      [L.role, s(p.role).trim()],
      [L.delegation, s(p.delegationRole).trim()],
      [L.affiliation, s(p.affiliation).trim()],
      [L.favourite, p.favourite === true ? L.yes : ''],
    ]
    for (const [k, v] of extras) {
      if (v && v.toLowerCase() !== 'not specified') {
        custom[k] = v
        addCustom(projectId, k)
      }
    }
    if (p.custom && typeof p.custom === 'object') for (const [k, v] of Object.entries(p.custom as Obj)) if (typeof v === 'string' && v.trim()) custom[k] = v
    const emails = s(p.email).match(EMAIL_FIND_RE) ?? []
    const notes = [s(p.notes).trim(), emails.length > 1 ? `${L.otherEmails}: ${emails.slice(1).join(', ')}` : ''].filter(Boolean).join('\n')
    return {
      id: s(p.id),
      projectId,
      personId: s(p.contactId) || undefined,
      country: s(p.country).toUpperCase(),
      countryRaw: s(p.country).toUpperCase(),
      firstName: s(p.firstName),
      lastName: s(p.lastName),
      fullName: s(p.fullName),
      jobTitle: position || rank,
      organisation: s(p.organisation),
      department: s(p.department),
      email: emails[0] ?? s(p.email),
      phone: phone(p.phone),
      whatsapp: phone(p.whatsapp),
      notes,
      custom,
      createdAt: time(p.created),
      updatedAt: time(p.updated ?? p.created),
    }
  }

  const participants = participantsIn.map((p) => person(p, s(p.projectId)))
  let pocProjectId = ''
  if (pocIn.length) {
    pocProjectId = uid()
    participants.push(...pocIn.map((p) => person(p, pocProjectId)))
  }

  const projects: Obj[] = projectsIn.map((p) => ({
    id: s(p.id),
    name: s(p.name).trim(),
    location: s(p.location) || s(p.country),
    startDate: day(p.start),
    endDate: day(p.end),
    description: [s(p.description).trim(), s(p.notes).trim()].filter(Boolean).join('\n\n'),
    archived: p.archived === true,
    demo: p.demo === true || undefined,
    programmeId: programmeOf.get(s(p.id)),
    customFields: [...(customByProject.get(s(p.id)) ?? [])],
    createdAt: time(p.created),
    updatedAt: time(p.updated ?? p.created),
  }))
  if (pocProjectId)
    projects.push({
      id: pocProjectId,
      name: L.poc,
      location: '',
      startDate: '',
      endDate: '',
      description: '',
      archived: false,
      customFields: [...(customByProject.get(pocProjectId) ?? [])],
      createdAt: now,
      updatedAt: now,
    })

  const contactIds = new Map<string, Set<string>>()
  for (const p of participantsIn) {
    const c = s(p.contactId)
    if (!c) continue
    if (!contactIds.has(c)) contactIds.set(c, new Set())
    contactIds.get(c)!.add(s(p.projectId))
  }

  return {
    data: {
      app: 'participant-manager',
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: s(d.created) || new Date().toISOString(),
      programmes,
      projects,
      participants,
    },
    summary: {
      activities: projectsIn.length,
      participants: participantsIn.length,
      pointsOfContact: pocIn.length,
      linkedPeople: [...contactIds.values()].filter((set) => set.size > 1).length,
      taskForces: programmes.map((g) => s(g.name)),
      ignoredHistory: Array.isArray(d.history) ? d.history.length : 0,
    },
  }
}

export function foreignSummaryText(sum: ForeignSummary, lang: Lang): string {
  return translate(lang, 'foreignSummary', {
    activities: sum.activities,
    participants: sum.participants,
    poc: sum.pointsOfContact,
    linked: sum.linkedPeople,
    taskForces: sum.taskForces.length ? sum.taskForces.join(', ') : '—',
  })
}
