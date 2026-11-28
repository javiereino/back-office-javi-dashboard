import * as React from 'react'
import { toast } from 'sonner'
import { useLiveQuery } from 'dexie-react-hooks'
import {
  Network,
  Plus,
  Pencil,
  Trash2,
  ArrowLeft,
  Search,
  ChevronDown,
  ChevronRight,
  Users,
  Link2,
  Unlink,
  HelpCircle,
  CalendarDays,
} from 'lucide-react'
import { useApp } from '@/AppContext'
import { PageHeader, EmptyState } from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input, Label, Select, Textarea } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/checkbox'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog'
import { useConfirm } from '@/components/ui/confirm'
import { cn } from '@/components/ui/utils'
import { Flag } from '@/components/Flag'
import { ContactActions, ContactButtons } from '@/components/ContactActions'
import { CopyEmailsButton } from '@/components/CopyEmailsButton'
import { ParticipantDialog } from '@/components/ParticipantDialog'
import { useProgrammeData, useProgrammes } from '@/hooks/useProgrammeData'
import { createProgramme, db, deleteProgramme, linkPerson, separatePerson, updateProgramme, updateProject } from '@/lib/db'
import { countryGroupKey, participantCountryLabel } from '@/lib/countries'
import { displayName, groupByCountry, makeComparator } from '@/lib/participants'
import type { Person } from '@/lib/programme'
import { cleanLine, cleanMultiline, fold, initials, uid } from '@/lib/text'
import type { Participant, Programme, Project } from '@/lib/types'

const PREF = 'pm.programme'

function readSelected(): string | null {
  try {
    return localStorage.getItem(PREF)
  } catch {
    return null
  }
}
function writeSelected(id: string | null) {
  try {
    if (id) localStorage.setItem(PREF, id)
    else localStorage.removeItem(PREF)
  } catch {
    /* not remembered */
  }
}

function shortDate(p: Project, lang: string) {
  if (!p.startDate) return ''
  return new Date(p.startDate + 'T00:00:00').toLocaleDateString(lang, { month: 'short', year: 'numeric' })
}

/** A person shown as a participant record (merged values, stable key as id). */
function asParticipant(person: Person): Participant {
  return { ...person.records[0], ...person.view, id: person.key }
}

// ---------- create / edit dialog ----------
function ProgrammeDialog({ open, onOpenChange, programme, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; programme?: Programme; onCreated: (id: string) => void }) {
  const { t, projects } = useApp()
  const programmes = useProgrammes()
  const [name, setName] = React.useState('')
  const [description, setDescription] = React.useState('')
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [error, setError] = React.useState('')

  React.useEffect(() => {
    if (!open) return
    setError('')
    setName(programme?.name ?? '')
    setDescription(programme?.description ?? '')
    setSelected(new Set((projects ?? []).filter((p) => programme && p.programmeId === programme.id).map((p) => p.id)))
  }, [open, programme, projects])

  const others = new Map((programmes ?? []).map((g) => [g.id, g.name]))
  const sorted = [...(projects ?? [])].sort((a, b) => (b.startDate || '').localeCompare(a.startDate || '') || a.name.localeCompare(b.name))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = cleanLine(name, 150)
    if (!n) return setError(t('nameRequired'))
    let id = programme?.id
    if (programme) await updateProgramme(programme.id, { name: n, description: cleanMultiline(description, 2000) })
    else id = (await createProgramme(n, cleanMultiline(description, 2000))).id
    for (const p of projects ?? []) {
      const want = selected.has(p.id)
      if (want && p.programmeId !== id) await updateProject(p.id, { programmeId: id })
      if (!want && p.programmeId === id) await updateProject(p.id, { programmeId: undefined })
    }
    if (!programme) {
      toast.success(t('programmeCreated'))
      onCreated(id!)
    } else toast.success(t('saved'))
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={programme ? t('editProgramme') : t('newProgramme')}>
        <form onSubmit={submit} className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="prog-name">{t('programmeName')}</Label>
            <Input id="prog-name" value={name} onChange={(e) => setName(e.target.value)} autoFocus required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="prog-desc">{t('description')}</Label>
            <Textarea id="prog-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <fieldset className="grid gap-2">
            <legend className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t('activitiesInProgramme')}</legend>
            <p className="text-xs text-muted-foreground">{t('activitiesInProgrammeHelp')}</p>
            <div className="grid max-h-72 gap-1 overflow-y-auto rounded-xl border border-border p-2">
              {sorted.map((p) => {
                const elsewhere = p.programmeId && p.programmeId !== programme?.id ? others.get(p.programmeId) : undefined
                return (
                  <label key={p.id} className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 hover:bg-muted">
                    <Checkbox
                      className="mt-0.5"
                      checked={selected.has(p.id)}
                      onCheckedChange={(v) =>
                        setSelected((s) => {
                          const n = new Set(s)
                          if (v) n.add(p.id)
                          else n.delete(p.id)
                          return n
                        })
                      }
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold">{p.name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {[p.location, p.startDate].filter(Boolean).join(' · ')}
                        {elsewhere && ` · ${t('inOtherProgramme', { name: elsewhere })}`}
                      </span>
                    </span>
                  </label>
                )
              })}
            </div>
          </fieldset>
          {error && <p className="text-sm font-semibold text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('cancel')}
            </Button>
            <Button type="submit">{programme ? t('saveChanges') : t('create')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- list of programmes ----------
function ProgrammeCard({ programme, onOpen, onEdit, onDelete }: { programme: Programme; onOpen: () => void; onEdit: () => void; onDelete: () => void }) {
  const { t } = useApp()
  const data = useProgrammeData(programme.id)
  return (
    <article className="panel flex flex-col gap-3 p-5">
      <div className="flex items-start gap-3">
        <Network className="mt-1 size-6 shrink-0 text-accent" />
        <div className="min-w-0 flex-1">
          {programme.demo && (
            <Badge tone="warning" className="mb-1">
              {t('demo')}
            </Badge>
          )}
          <h2 className="text-lg font-bold leading-snug text-balance">{programme.name}</h2>
          {programme.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground">{programme.description}</p>}
        </div>
        <Button variant="ghost" size="icon" aria-label={t('edit')} onClick={onEdit}>
          <Pencil />
        </Button>
        <Button variant="ghost" size="icon" aria-label={t('delete')} onClick={onDelete}>
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge tone="accent">{t('programmeActivities', { n: data?.projects.length ?? 0 })}</Badge>
        <Badge tone="success">{t('programmePeople', { n: data?.persons.length ?? 0 })}</Badge>
      </div>
      <div className="mt-auto pt-1">
        <Button onClick={onOpen}>
          <Users /> {t('viewPeople')}
        </Button>
      </div>
    </article>
  )
}

// ---------- person detail ----------
function PersonDialog({ person, open, onOpenChange, onEditRecord }: { person: Person | null; open: boolean; onOpenChange: (o: boolean) => void; onEditRecord: (r: Participant) => void }) {
  const { t, lang } = useApp()
  const confirm = useConfirm()
  if (!person) return null
  const projById = new Map(person.projects.map((p) => [p.id, p]))
  const v = person.view
  const separate = async (r: Participant) => {
    const ok = await confirm({
      title: t('separateRecord'),
      description: `${displayName(r)} · ${projById.get(r.projectId)?.name ?? ''}`,
      confirmLabel: t('separateRecord'),
      cancelLabel: t('cancel'),
    })
    if (!ok) return
    await separatePerson(
      r.id,
      person.records.map((x) => x.id),
    )
    toast.success(t('separatedMsg'))
    onOpenChange(false)
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={displayName(v) || v.email || '—'} description={[v.jobTitle, v.organisation, participantCountryLabel(v, lang)].filter(Boolean).join(' · ')} className="max-w-2xl">
        <div className="grid gap-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Flag code={v.country} />
            {v.email && <span>{v.email}</span>}
            {(v.phone || v.whatsapp) && <span className="font-mono">{v.phone || v.whatsapp}</span>}
          </div>
          <ContactButtons p={asParticipant(person)} />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            {t('participation')} ({person.projects.length})
          </h3>
          <ul className="grid gap-2">
            {person.records.map((r) => {
              const p = projById.get(r.projectId)
              return (
                <li key={r.id} className="panel grid gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                  <div className="min-w-0">
                    <div className="font-semibold">{p?.name}</div>
                    <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                      {p?.startDate && (
                        <span className="flex items-center gap-1">
                          <CalendarDays className="size-3" /> {shortDate(p, lang)}
                        </span>
                      )}
                      {p?.location && <span>{p.location}</span>}
                    </div>
                    <div className="mt-1 text-sm text-muted-foreground">{[r.jobTitle, r.organisation, r.email].filter(Boolean).join(' · ')}</div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => onEditRecord(r)}>
                      <Pencil /> {t('editInActivity')}
                    </Button>
                    {person.records.length > 1 && (
                      <Button size="sm" variant="ghost" onClick={() => separate(r)}>
                        <Unlink /> {t('separateRecord')}
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// ---------- consolidated people view ----------
function ProgrammeView({ programmeId, onBack, onEdit }: { programmeId: string; onBack: () => void; onEdit: () => void }) {
  const { t, lang } = useApp()
  const data = useProgrammeData(programmeId)
  const [query, setQuery] = React.useState('')
  const [country, setCountry] = React.useState('')
  const [min, setMin] = React.useState('any')
  const [collapsed, setCollapsed] = React.useState<Set<string>>(new Set())
  const [personKey, setPersonKey] = React.useState<string | null>(null)
  const [editing, setEditing] = React.useState<Participant | null>(null)

  const persons = data?.persons ?? []
  const byKey = React.useMemo(() => new Map(persons.map((p) => [p.key, p])), [persons])
  const rows = React.useMemo(() => persons.map(asParticipant), [persons])

  const countryOptions = React.useMemo(
    () => groupByCountry([...rows].sort(makeComparator(lang)), lang).map((g) => ({ key: g.key, label: g.label || t('noCountry'), n: g.items.length })),
    [rows, lang, t],
  )

  const filtered = React.useMemo(() => {
    const terms = fold(query).split(' ').filter(Boolean)
    return rows
      .filter((r) => {
        const person = byKey.get(r.id)!
        const n = person.projects.length
        if (min === 'one' && n !== 1) return false
        if (min !== 'any' && min !== 'one' && n < Number(min)) return false
        if (country && countryGroupKey(r) !== country) return false
        if (terms.length) {
          const hay = fold(
            [displayName(r), r.jobTitle, r.organisation, r.department, r.email, r.phone, participantCountryLabel(r, lang), ...person.projects.map((p) => p.name)].join(' '),
          )
          if (!terms.every((x) => hay.includes(x))) return false
        }
        return true
      })
      .sort(makeComparator(lang))
  }, [rows, byKey, query, min, country, lang])
  const groups = groupByCountry(filtered, lang)

  if (!data) return null
  if (!data.programme)
    return (
      <EmptyState icon={Network} title={t('noProgrammesTitle')}>
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft /> {t('back')}
        </Button>
      </EmptyState>
    )

  const person = personKey ? (byKey.get(personKey) ?? null) : null
  const projectsSorted = [...data.projects].sort((a, b) => (a.startDate || '').localeCompare(b.startDate || ''))

  const resolveSuggestion = async (a: Person, b: Person, same: boolean) => {
    const pidOf = (p: Person) => p.records.find((r) => r.personId)?.personId
    if (same) {
      await linkPerson([...a.records, ...b.records].map((r) => r.id), pidOf(a) ?? pidOf(b) ?? uid())
      toast.success(t('linkedMsg'))
    } else {
      await linkPerson(
        a.records.map((r) => r.id),
        pidOf(a) ?? uid(),
      )
      await linkPerson(
        b.records.map((r) => r.id),
        pidOf(b) ?? uid(),
      )
      toast.success(t('separatedMsg'))
    }
  }

  const chips = (p: Person) => (
    <div className="flex flex-wrap gap-1">
      {p.projects.map((pr) => (
        <span key={pr.id} title={`${pr.name}${pr.startDate ? ' · ' + pr.startDate : ''}`} className="max-w-48 truncate rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold">
          {pr.name}
          {pr.startDate && <span className="font-normal text-muted-foreground"> · {shortDate(pr, lang)}</span>}
        </span>
      ))}
    </div>
  )

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <button onClick={onBack} className="mb-1 flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> {t('programmesTitle')}
          </button>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-balance sm:text-[28px]">
            <Network className="size-6 text-accent" /> {data.programme.name}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('programmeActivities', { n: data.projects.length })} · {t('peopleCount', { shown: filtered.length, total: persons.length })}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <CopyEmailsButton list={filtered} />
          <Button variant="outline" onClick={onEdit}>
            <Pencil /> {t('editProgramme')}
          </Button>
        </div>
      </div>

      {!data.projects.length ? (
        <EmptyState icon={Network} title={t('programmeNoActivities')}>
          <Button onClick={onEdit}>
            <Pencil /> {t('editProgramme')}
          </Button>
        </EmptyState>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {projectsSorted.map((p) => (
              <Badge key={p.id} tone="accent">
                <CalendarDays /> {p.name}
                {p.startDate && ` · ${shortDate(p, lang)}`}
              </Badge>
            ))}
          </div>

          {data.suggestions.length > 0 && (
            <section className="panel-glow grid gap-3 p-4">
              <h2 className="flex items-center gap-2 font-semibold">
                <HelpCircle className="size-5 text-warning" /> {t('nameSuggestionsTitle', { n: data.suggestions.length })}
              </h2>
              <p className="text-sm text-muted-foreground">{t('nameSuggestionsHelp')}</p>
              <div className="grid gap-2">
                {data.suggestions.map((s) => {
                  const a = byKey.get(s.a)
                  const b = byKey.get(s.b)
                  if (!a || !b) return null
                  return (
                    <div key={s.a + s.b} className="grid gap-2 rounded-xl bg-muted/50 p-3 lg:grid-cols-[1fr_1fr_auto] lg:items-center">
                      {[a, b].map((x) => (
                        <div key={x.key} className="min-w-0 text-sm">
                          <div className="font-semibold">{displayName(x.view)}</div>
                          <div className="text-xs text-muted-foreground">
                            {[x.view.email, x.view.organisation, x.projects.map((p) => p.name).join(', ')].filter(Boolean).join(' · ')}
                          </div>
                        </div>
                      ))}
                      <div className="flex flex-wrap gap-2">
                        <Button size="sm" onClick={() => resolveSuggestion(a, b, true)}>
                          <Link2 /> {t('samePerson')}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => resolveSuggestion(a, b, false)}>
                          <Unlink /> {t('differentPeople')}
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )}

          <div className="panel grid gap-3 p-3 md:grid-cols-[minmax(0,2fr)_repeat(2,minmax(0,1fr))]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" className="pl-9" placeholder={t('searchPlaceholder')} aria-label={t('search')} value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <Select aria-label={t('f_country')} value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">{t('allCountries')}</option>
              {countryOptions.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label} ({c.n})
                </option>
              ))}
            </Select>
            <Select aria-label={t('minActivities')} value={min} onChange={(e) => setMin(e.target.value)}>
              <option value="any">{t('minAny')}</option>
              <option value="2">{t('minN', { n: 2 })}</option>
              <option value="3">{t('minN', { n: 3 })}</option>
              <option value="one">{t('onlyOnce')}</option>
            </Select>
          </div>

          {!filtered.length ? (
            <EmptyState icon={Search} title={t('noResults')} />
          ) : (
            <>
              <div className="panel hidden overflow-x-auto md:block">
                <table className="w-full border-separate border-spacing-0 text-sm" data-testid="programme-table">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="border-b border-border px-3 py-3 font-semibold">{t('f_name')}</th>
                      <th className="border-b border-border px-3 py-3 font-semibold">{t('f_organisation')}</th>
                      <th className="border-b border-border px-3 py-3 font-semibold">{t('f_email')}</th>
                      <th className="border-b border-border px-3 py-3 font-semibold">{t('f_phone')}</th>
                      <th className="border-b border-border px-3 py-3 font-semibold">{t('colActivities')}</th>
                      <th className="border-b border-border px-3 py-3 text-right font-semibold">{t('colActivityCount')}</th>
                      <th className="border-b border-border px-3 py-3">
                        <span className="sr-only">{t('actMore')}</span>
                      </th>
                    </tr>
                  </thead>
                  {groups.map((g) => {
                    const isCollapsed = collapsed.has(g.key)
                    return (
                      <tbody key={g.key || 'none'}>
                        <tr className="bg-group">
                          <td colSpan={7} className="border-b border-border px-3 py-2">
                            <button
                              className="flex w-full items-center gap-3 text-left"
                              aria-expanded={!isCollapsed}
                              onClick={() =>
                                setCollapsed((s) => {
                                  const n = new Set(s)
                                  if (n.has(g.key)) n.delete(g.key)
                                  else n.add(g.key)
                                  return n
                                })
                              }
                            >
                              {isCollapsed ? <ChevronRight className="size-4 text-muted-foreground" /> : <ChevronDown className="size-4 text-muted-foreground" />}
                              <Flag code={g.code} />
                              <span className="text-[13px] font-bold uppercase tracking-wider">{g.label || t('noCountry')}</span>
                              <span className="rounded-full bg-accent/15 px-2 text-xs font-semibold text-accent">{g.items.length}</span>
                            </button>
                          </td>
                        </tr>
                        {!isCollapsed &&
                          g.items.map((r, i) => {
                            const p = byKey.get(r.id)!
                            return (
                              <tr key={r.id} className={cn('hover:bg-accent/[0.06]', i % 2 === 1 && 'bg-row-alt')}>
                                <td className="border-b border-border/60 px-3 py-2.5">
                                  <button className="text-left font-semibold hover:text-accent hover:underline" onClick={() => setPersonKey(r.id)}>
                                    {displayName(r) || '—'}
                                  </button>
                                  {r.jobTitle && <div className="text-xs text-muted-foreground">{r.jobTitle}</div>}
                                </td>
                                <td className="min-w-40 border-b border-border/60 px-3 py-2.5">
                                  {r.organisation}
                                  {r.department && <div className="text-xs text-muted-foreground">{r.department}</div>}
                                </td>
                                <td className="whitespace-nowrap border-b border-border/60 px-3 py-2.5">{r.email}</td>
                                <td className="whitespace-nowrap border-b border-border/60 px-3 py-2.5 font-mono text-[13px]">{r.phone || r.whatsapp}</td>
                                <td className="min-w-56 border-b border-border/60 px-3 py-2.5">{chips(p)}</td>
                                <td className="tabular border-b border-border/60 px-3 py-2.5 text-right font-bold">{p.projects.length}</td>
                                <td className="border-b border-border/60 px-2 py-1.5">
                                  <ContactActions p={r} />
                                </td>
                              </tr>
                            )
                          })}
                      </tbody>
                    )
                  })}
                </table>
              </div>

              <div className="grid gap-5 md:hidden">
                {groups.map((g) => (
                  <section key={g.key || 'none'} className="grid gap-2">
                    <div className="flex items-center gap-2 px-1 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      <Flag code={g.code} /> {g.label || t('noCountry')}
                      <span className="ml-auto font-semibold normal-case tracking-normal">{g.items.length}</span>
                    </div>
                    {g.items.map((r) => {
                      const p = byKey.get(r.id)!
                      return (
                        <article key={r.id} className="panel grid gap-3 p-3.5">
                          <button className="flex items-start gap-3 text-left" onClick={() => setPersonKey(r.id)}>
                            <div className="grid size-11 shrink-0 place-items-center rounded-full bg-muted text-sm font-bold text-accent">{initials(displayName(r)) || '?'}</div>
                            <div className="min-w-0 flex-1">
                              <div className="font-bold leading-tight">{displayName(r) || '—'}</div>
                              <div className="mt-0.5 text-xs text-muted-foreground">{[r.jobTitle, r.organisation].filter(Boolean).join(' · ')}</div>
                            </div>
                            <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-bold text-accent">{p.projects.length}</span>
                          </button>
                          {chips(p)}
                          <ContactButtons p={r} />
                        </article>
                      )
                    })}
                  </section>
                ))}
              </div>
            </>
          )}
        </>
      )}

      <PersonDialog
        person={person}
        open={!!person}
        onOpenChange={(o) => !o && setPersonKey(null)}
        onEditRecord={(r) => {
          setPersonKey(null)
          setEditing(r)
        }}
      />
      {editing && (
        <ParticipantDialog
          open={!!editing}
          onOpenChange={(o) => !o && setEditing(null)}
          participant={editing}
          projectId={editing.projectId}
          siblings={data.personOf.get(editing.id)?.records ?? []}
        />
      )}
    </div>
  )
}

export default function Programmes() {
  const { t } = useApp()
  const confirm = useConfirm()
  const programmes = useProgrammes()
  const [selected, setSelected] = React.useState<string | null>(readSelected)
  const [dialog, setDialog] = React.useState<{ open: boolean; programme?: Programme }>({ open: false })
  const exists = useLiveQuery(async () => (selected ? !!(await db.programmes.get(selected)) : false), [selected])

  const select = (id: string | null) => {
    setSelected(id)
    writeSelected(id)
    window.scrollTo({ top: 0 })
  }

  const remove = async (g: Programme) => {
    const ok = await confirm({
      title: t('deleteProgrammeTitle', { name: g.name }),
      description: t('deleteProgrammeText'),
      confirmLabel: t('delete'),
      cancelLabel: t('cancel'),
      destructive: true,
    })
    if (!ok) return
    await deleteProgramme(g.id)
    if (selected === g.id) select(null)
    toast.success(t('programmeDeleted'))
  }

  const current = programmes?.find((g) => g.id === selected)

  return (
    <div>
      {selected && exists ? (
        <ProgrammeView programmeId={selected} onBack={() => select(null)} onEdit={() => setDialog({ open: true, programme: current })} />
      ) : (
        <>
          <PageHeader
            title={t('programmesTitle')}
            subtitle={t('programmesSubtitle')}
            actions={
              <Button variant="cta" onClick={() => setDialog({ open: true })}>
                <Plus /> {t('newProgramme')}
              </Button>
            }
          />
          {programmes && !programmes.length ? (
            <EmptyState icon={Network} title={t('noProgrammesTitle')} text={t('noProgrammesText')}>
              <Button variant="cta" onClick={() => setDialog({ open: true })}>
                <Plus /> {t('newProgramme')}
              </Button>
            </EmptyState>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
              {(programmes ?? [])
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((g) => (
                  <ProgrammeCard key={g.id} programme={g} onOpen={() => select(g.id)} onEdit={() => setDialog({ open: true, programme: g })} onDelete={() => remove(g)} />
                ))}
            </div>
          )}
        </>
      )}
      <ProgrammeDialog open={dialog.open} programme={dialog.programme} onOpenChange={(o) => setDialog((d) => ({ ...d, open: o }))} onCreated={(id) => select(id)} />
    </div>
  )
}
