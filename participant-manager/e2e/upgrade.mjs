// Data created with the previously published build must survive the upgrade to this build (same origin, same profile).
// Usage: node e2e/upgrade.mjs <folder of the previous build>
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
const { chromium } = createRequire(import.meta.url)('playwright')
const OLD = process.argv[2]
const PORT = 4181
const base = `http://localhost:${PORT}/`
const profile = '/tmp/claude-0/upgrade-profile'
fs.rmSync(profile, { recursive: true, force: true })
const serve = (dir) => spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort', '--outDir', dir], { stdio: 'ignore', detached: true })
// kill the whole process group (npx and the vite process it starts)
const stop = (proc) => {
  try {
    process.kill(-proc.pid)
  } catch {
    /* already stopped */
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const count = (page) =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const req = indexedDB.open('participant-manager')
        req.onsuccess = () => {
          const db = req.result
          const tx = db.transaction(['projects', 'participants'])
          const a = tx.objectStore('projects').count()
          const b = tx.objectStore('participants').count()
          tx.oncomplete = () => res({ version: db.version, projects: a.result, participants: b.result, stores: [...db.objectStoreNames] })
        }
      }),
  )

let s = serve(OLD)
await wait(2500)
let ctx = await chromium.launchPersistentContext(profile)
let p = await ctx.newPage()
await p.goto(base)
await p.getByRole('button', { name: /demonstration/i }).click()
await wait(1000)
await p.goto(base + '#/participants')
await p.getByRole('button', { name: 'Katrin Vogel', exact: true }).click()
await p.getByLabel('Job title / Rank').fill('Edited before upgrade')
await p.getByRole('button', { name: 'Save changes' }).click()
await p.getByText('Participant saved').waitFor()
const before = await count(p)
console.log('old build :', JSON.stringify(before))
await ctx.close()
stop(s)
await wait(1000)

s = serve(new URL('../app', import.meta.url).pathname)
await wait(2500)
ctx = await chromium.launchPersistentContext(profile)
p = await ctx.newPage()
await p.goto(base)
// The published version waits until every window of the app is closed before switching to a new version:
// wait for the new version to be downloaded, close the window and open the app again (what the user does).
await p.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting, null, { timeout: 30000 })
await p.close()
await wait(3000)
p = await ctx.newPage()
await p.goto(base)
await wait(1500)
const swState = await p.evaluate(async () => {
  const r = await navigator.serviceWorker.getRegistration()
  return { active: r?.active?.state, waiting: r?.waiting?.state, script: document.querySelector('script[type=module]')?.getAttribute('src') }
})
console.log('after reopening:', JSON.stringify(swState))
const hasTf = await p.getByRole('link', { name: 'Task forces' }).count()
const after = await count(p)
console.log('new build :', JSON.stringify(after), '| task forces menu:', hasTf)
await p.goto(base + '#/participants')
await wait(800)
const edited = await p.locator('table').getByText('Edited before upgrade').count()
console.log('edit kept :', edited)
await ctx.close()
stop(s)
const ok = after.projects === before.projects && after.participants === before.participants && hasTf === 1 && edited === 1 && after.stores.includes('programmes')
console.log(ok ? 'PASS upgrade keeps all data' : 'FAIL')
process.exit(ok ? 0 : 1)
