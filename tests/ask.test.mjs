// The widget's ask, run as the QML runs it (askArgv's argv, no shell line),
// against a fleetdoctor that starts a child and hangs (tests/hang-fleetdoctor).
// Whether the ask is stopped at its limit or by the widget, nothing it
// started may be left running. Quickshell's running = false is QProcess's
// terminate(): TERM to the direct child only, which here is timeout. Linux
// only: it reads /proc.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { spawn } from "node:child_process"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const View = require("../FleetDoctorView.js")
const HANG = new URL("hang-fleetdoctor", import.meta.url).pathname
const left = new Set()

// Running, not a zombie waiting to be reaped.
function alive(pid) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8")
    return stat.slice(stat.lastIndexOf(")") + 2)[0] !== "Z"
  } catch {
    return false
  }
}

const pause = ms => new Promise(r => setTimeout(r, ms))

async function stillRunning(pids, ms = 3000) {
  const end = Date.now() + ms
  while (Date.now() < end && pids.some(alive)) await pause(50)
  return pids.filter(alive)
}

// Starts argv with the fake's pid file; resolves its pids once it has
// started its child.
async function ask(argv, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleetdoctor-widget-ask-"))
  const file = path.join(dir, "pids")
  fs.writeFileSync(file, "")
  const child = spawn(argv[0], argv.slice(1), {
    env: { PATH: process.env.PATH, HOME: dir, HANG_PIDS: file, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  })
  child.stdout.resume()
  child.stderr.resume()
  const done = new Promise(r => child.on("exit", (code, signal) => r({ code, signal })))
  const end = Date.now() + 5000
  let pids = []
  while (Date.now() < end) {
    pids = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number)
    if (pids.length === 2) break
    await pause(20)
  }
  assert.equal(pids.length, 2, "the fake started its child")
  pids.forEach(p => left.add(p))
  return { child, done, pids }
}

test.afterEach(() => {
  for (const p of left) if (alive(p)) process.kill(p, "SIGKILL")
  left.clear()
})

test("an ask stopped at its limit leaves nothing running, and reads as stopped", async () => {
  const { done, pids } = await ask(View.askArgv(HANG, 1))
  const { code } = await done
  assert.equal(code, 124)
  assert.deepEqual(await stillRunning(pids), [])
  const m = View.model({ started: true, exitCode: code, stdout: "", stderr: "" }, Date.now())
  assert.equal(m.kind, "error")
  assert.match(m.reason, /did not answer within/)
})

test("an ask the widget stops leaves nothing running", async () => {
  const { child, done, pids } = await ask(View.askArgv(HANG))
  child.kill("SIGTERM") // what running = false does
  await done
  assert.deepEqual(await stillRunning(pids), [])
})

test("what ignores TERM is killed", async () => {
  const { done, pids } = await ask(View.askArgv(HANG, 1, 1), { HANG_CHILD: "stubborn" })
  await done
  assert.deepEqual(await stillRunning(pids), [])
})

// The control: the test can see a process left behind. Without timeout, TERM
// stops fleetdoctor and its child keeps running.
test("without timeout, the same stop leaves the child running", async () => {
  const { child, done, pids } = await ask(View.processArgv(HANG, ["--json"]))
  child.kill("SIGTERM")
  await done
  await pause(300)
  assert.deepEqual(pids.filter(alive), [pids[1]])
})
