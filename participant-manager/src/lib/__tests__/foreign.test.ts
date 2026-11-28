import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import { parseBackupText } from '../export/backup'
import { buildPersons } from '../programme'

const text = fs.readFileSync(new URL('../../../samples/chatgpt-format-sample.json', import.meta.url), 'utf8')

describe('backup from the ChatGPT version', () => {
  const res = parseBackupText(text, 'es')
  if (res.encrypted) throw new Error('unexpected')
  const b = res.backup
  it('converts activities, participants and points of contact', () => {
    expect(res.foreign).toMatchObject({ activities: 3, participants: 4, pointsOfContact: 1, linkedPeople: 1, ignoredHistory: 1 })
    expect(b.projects).toHaveLength(4)
    expect(b.projects.find((p) => p.name === 'Puntos de contacto')).toBeTruthy()
    expect(b.participants).toHaveLength(5)
    expect(res.skipped).toBe(0)
  })
  it('groups the activities that share a task force prefix', () => {
    expect(b.programmes.map((g) => g.name)).toEqual(['TF EXAMPLESTORM'])
    const tf = b.programmes[0].id
    expect(b.projects.filter((p) => p.programmeId === tf).map((p) => p.startDate).sort()).toEqual(['2026-10-19', '2026-11-16'])
    expect(b.projects.find((p) => p.name === 'TF OTHER CASE')!.programmeId).toBeUndefined()
  })
  it('keeps fields without inventing anything', () => {
    const riya = b.participants.find((p) => p.fullName === 'Riya FICTIONAL')!
    expect(riya.jobTitle).toBe('Inspector') // rank used as title when there is no position
    expect(riya.phone).toBe('+977 9800000001') // leading apostrophe removed
    expect(riya.email).toBe('riya1@example.org')
    expect(riya.notes).toContain('riya2@example.org')
    expect(riya.custom['Rol en la delegación']).toBe('Head of delegation')
    const sam = b.participants.find((p) => p.fullName === 'Sam Placeholder')!
    expect(sam.custom).toEqual({}) // "Not specified" is not data
    const alex = b.participants.filter((p) => p.fullName === 'Alex Sample')
    expect(alex.find((p) => p.custom['Favorito'])).toBeTruthy()
  })
  it('keeps the same person linked across activities', () => {
    const { persons } = buildPersons(b.participants, b.projects)
    const alex = persons.find((p) => p.view.fullName === 'Alex Sample')!
    expect(alex.records).toHaveLength(2)
    expect(alex.view.jobTitle).toBe('Intelligence Analyst Supervisor')
  })
})
