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

// The control: the test can see a process left behind. Without timeout, a
// stop reaches only the direct child (here KILL, as when the shell goes),
// and fleetdoctor and its child keep running.
test("without timeout, stopping the direct child leaves the rest running", async () => {
  const { child, done, pids } = await ask(View.processArgv(HANG, ["--json"]))
  child.kill("SIGKILL")
  await done
  await pause(300)
  assert.deepEqual(pids.filter(alive), pids)
})

// --- what the ask prints is bounded where it is made ------------------------

// A fake fleetdoctor from a shell body, in a directory of its own.
function fake(body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fleetdoctor-widget-out-"))
  const p = path.join(dir, "fleetdoctor")
  fs.writeFileSync(p, "#!/bin/sh\n" + body + "\n", { mode: 0o755 })
  return p
}

// Runs the widget's ask on cmd; resolves its exit code and both streams'
// bytes, as Quickshell would collect them.
function run(cmd, ms = 10000) {
  return new Promise((resolve, reject) => {
    const child = spawn(View.askArgv(cmd)[0], View.askArgv(cmd).slice(1),
                        { env: { PATH: process.env.PATH, HOME: os.tmpdir() }, stdio: ["ignore", "pipe", "pipe"] })
    const out = [], err = []
    child.stdout.on("data", d => out.push(d))
    child.stderr.on("data", d => err.push(d))
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("the ask did not end")) }, ms)
    child.on("close", code => {
      clearTimeout(timer)
      resolve({ code, out: Buffer.concat(out), err: Buffer.concat(err) })
    })
  })
}

test("an answer over OUT_MAX is cut where it is made, and does not read", async () => {
  const r = await run(fake(`head -c ${View.OUT_MAX + 100} /dev/zero | tr '\\0' x`))
  assert.equal(r.code, View.TOO_LONG)
  assert.equal(r.out.length, View.OUT_MAX)
  const m = View.model({ started: true, exitCode: r.code, stdout: r.out.toString(), stderr: r.err.toString() }, Date.now())
  assert.equal(m.kind, "unread")
  assert.equal(m.level, "bad")
  assert.match(m.detail[0], /over 1048576 bytes/)
})

test("an answer that never ends is stopped at OUT_MAX, not at the time limit", async () => {
  const r = await run(fake("yes"), 5000)
  assert.equal(r.code, View.TOO_LONG)
  assert.equal(r.out.length, View.OUT_MAX)
})

test("an answer of exactly OUT_MAX bytes is read whole, with fleetdoctor's exit code", async () => {
  const r = await run(fake(`head -c ${View.OUT_MAX} /dev/zero | tr '\\0' x; exit 1`))
  assert.equal(r.code, 1)
  assert.equal(r.out.length, View.OUT_MAX)
})

test("stderr is cut at ERR_MAX and drained, so the answer still comes", async () => {
  const r = await run(fake(`head -c ${View.ERR_MAX * 4} /dev/zero | tr '\\0' e >&2; printf '{"ok": 1}'`))
  assert.equal(r.code, 0)
  assert.equal(r.err.length, View.ERR_MAX)
  assert.equal(r.out.toString(), '{"ok": 1}')
})

test("stdout and stderr stay apart, and each exit code comes through", async () => {
  for (const code of [0, 1, 2, 3]) {
    const r = await run(fake(`echo "out $1"; echo "err" >&2; exit ${code}`))
    assert.equal(r.code, code)
    assert.equal(r.out.toString(), "out --json\n")
    assert.equal(r.err.toString(), "err\n")
  }
  const missing = await run("/nonexistent/fleetdoctor")
  assert.equal(missing.code, 127)
})

test("text split across reads arrives byte for byte", async () => {
  // 3-byte characters over many pipe reads: the stream is never re-encoded.
  const r = await run(fake(`i=0; while [ $i -lt 30000 ]; do printf '\\342\\202\\254'; i=$((i+1)); done`))
  assert.equal(r.code, 0)
  assert.equal(r.out.toString(), "\u20ac".repeat(30000))
})
