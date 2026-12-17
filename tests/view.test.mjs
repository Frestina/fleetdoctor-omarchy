// FleetDoctorView.js against the fixtures: every state looks distinct, and
// none falls back to looking clean. Times are read in UTC (tests/run sets TZ).
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"

const require = createRequire(import.meta.url)
const View = require("../FleetDoctorView.js")
const NOW = Date.UTC(2026, 10, 15, 13, 5) // every fixture's generated_at
const ROOT = new URL("..", import.meta.url).pathname
const STATES = JSON.parse(fs.readFileSync(`${ROOT}demo/fixtures/states.json`, "utf8"))
const tested = new Set()

function runOf(name, change = {}) {
  tested.add(name)
  const s = STATES[name]
  assert.ok(s, `no state ${name}`)
  const stdout = s.stdout ? fs.readFileSync(`${ROOT}demo/fixtures/${s.stdout}`, "utf8") : ""
  return { started: true, exitCode: s.exit, stdout, stderr: s.stderr, ...change }
}

function show(name, showAll = false, change = {}) {
  return View.model(runOf(name, change), NOW, showAll)
}

function qmlSource() {
  return fs.readFileSync(`${ROOT}FleetDoctor.qml`, "utf8")
}

function group(m, name) {
  return m.machines.find(g => g.name === name)
}

// --- rule 1: quiet only when the exit code and the JSON both say clean ----

test("clean is quiet", () => {
  const m = show("clean")
  assert.equal(m.kind, "results")
  assert.equal(m.clean, true)
  assert.equal(m.level, "quiet")
  assert.equal(m.mark, "")
  assert.equal(m.count, 0)
  assert.equal(m.tooltip, "Fleet doctor: all 3 machines clean")
  assert.equal(m.header, "3 machines · last run 13:04")
  assert.deepEqual(m.machines.map(g => [g.name, g.word, g.level]),
    [["laptop", "clean", "ok"], ["server", "clean", "ok"], ["tower", "clean", "ok"]])
  assert.deepEqual(m.notices, [])
})

test("no run yet is never clean: every machine not checked yet", () => {
  const m = show("never-run")
  assert.equal(m.clean, false)
  assert.equal(m.level, "warn")
  assert.equal(m.mark, "?")
  assert.deepEqual(m.notices.map(n => n.text), ["Fleet doctor hasn't made a full run yet."])
  assert.deepEqual(m.machines.map(g => g.word), Array(3).fill("not checked yet"))
  assert.equal(m.machines[0].error, "") // the word says it once
  assert.match(m.tooltip, /laptop, server, tower not checked yet/)
  assert.match(m.tooltip, /no full run yet/)
  assert.equal(m.header, "3 machines · last run never")
})

test("stale results are never clean, and say since when", () => {
  const m = show("stale")
  assert.equal(m.clean, false)
  assert.equal(m.level, "warn")
  assert.equal(m.mark, "?")
  assert.deepEqual(m.notices.map(n => n.text), ["Fleet doctor hasn't run since 10:04."])
  assert.equal(m.tooltip, "Fleet doctor: stale since 10:04")
})

test("drift is orange with a count, under its machine, with a fix", () => {
  const m = show("drift")
  assert.equal(m.level, "warn")
  assert.equal(m.count, 1)
  assert.equal(m.mark, "1")
  assert.equal(m.tooltip, "Fleet doctor: 1 finding")
  const tower = group(m, "tower")
  assert.equal(tower.word, "drift")
  assert.equal(tower.findings.length, 1)
  const f = tower.findings[0]
  assert.equal(f.id, "file:tower:~/.config/fleetdrop/hosts")
  assert.equal(f.mark, "")
  assert.match(f.summary, /differs here/)
  assert.deepEqual(f.fixes, ["fix: copy ~/.config/fleetdrop/hosts from server over the one here (file.copy, destructive)"])
  assert.equal(f.canFix, true)
  assert.equal(f.canDiff, true)
  assert.equal(group(m, "laptop").findings.length, 0)
})

test("a fix that failed is still drift, and red", () => {
  const m = show("fix-failed")
  assert.equal(m.level, "bad")
  assert.equal(m.count, 1)
  assert.equal(m.tooltip, "Fleet doctor: 1 finding (1 fix failed)")
  const f = group(m, "tower").findings[0]
  assert.equal(f.mark, "fix failed")
  assert.equal(f.level, "bad")
  assert.equal(f.canFix, true)
})

test("left and fixed findings show only on request, and are not drift", () => {
  for (const [name, mark] of [["left", "left"], ["fixed", "fixed"]]) {
    const m = show(name)
    assert.equal(m.clean, true, name)
    assert.equal(m.level, "quiet", name)
    assert.equal(m.count, 0, name)
    assert.equal(m.hidden, 1, name)
    assert.equal(group(m, "tower").findings.length, 0, name)
    const all = show(name, true)
    assert.equal(all.level, "quiet", name)
    const f = group(all, "tower").findings[0]
    assert.equal(f.mark, mark, name)
    assert.equal(f.canFix, false, name)
    assert.equal(f.canDiff, false, name)
  }
})

test("unknowns are their own state, each with its reason", () => {
  const m = show("unknown")
  assert.equal(m.clean, false)
  assert.equal(m.level, "warn")
  assert.equal(m.mark, "?")
  assert.equal(m.count, 0)
  assert.equal(m.tooltip, "Fleet doctor: 1 unknown")
  assert.equal(group(m, "tower").word, "unknown")
  assert.deepEqual(group(m, "tower").unknowns,
    [{ check: "file:~/.config/fleetdrop/hosts", reason: "cannot read ~/.config/fleetdrop/hosts: permission denied" }])
})

test("an unreachable machine says when it was last checked, and the error", () => {
  const m = show("unreachable")
  assert.equal(m.clean, false)
  assert.equal(m.mark, "?")
  const tower = group(m, "tower")
  assert.equal(tower.word, "unreachable, last checked 13:04")
  assert.equal(tower.error, "ssh: connect to host tower port 22: No route to host")
  assert.equal(m.tooltip, "Fleet doctor: tower unreachable")
  // Last checked on another day reads with its date.
  assert.equal(View.when("2026-11-13T22:40:00Z", NOW), "Nov 13 22:40")
  assert.equal(View.when(null, NOW), "never")
})

const STARSHIP = "file:*:~/.config/starship.toml" // mixed's finding across every machine

function ids(g) {
  return g.findings.map(f => f.id)
}

test("a finding across machines shows under each machine it is on, naming the others", () => {
  const m = show("mixed")
  assert.deepEqual(m.across, [])
  for (const [name, others] of [["laptop", "server, tower"], ["server", "laptop, tower"], ["tower", "laptop, server"]]) {
    const f = group(m, name).findings.find(x => x.id === STARSHIP)
    assert.ok(f, name)
    assert.equal(f.across, `across machines, also on ${others}`, name)
    assert.match(f.summary, /no majority \(laptop: /)
    assert.equal(f.since, "since 13:04")
    assert.equal(f.canFix, false)
    assert.deepEqual(f.fixes, [])
  }
  // In the JSON's order, with tower's own findings.
  assert.deepEqual(ids(group(m, "tower")), ["file:tower:~/.config/fleetdrop/hosts", STARSHIP, "user.keyring:tower:keyring"])
  // A finding on one machine is placed by machine, and has no across line.
  const keyring = group(m, "tower").findings.find(f => f.id === "user.keyring:tower:keyring")
  assert.equal(keyring.across, "")
  assert.deepEqual(keyring.fixes, ["fix: run the fix of check keyring (user.keyring, needs key, waiting for you)"])
  assert.equal(keyring.canFix, true)
  // The popup shows the line, as plain text like every Text.
  assert.match(qmlSource(), /text: finding\.modelData\.across\n/)
})

test("shown under three machines, it is still one finding in the counts", () => {
  const m = show("mixed")
  const rows = m.machines.reduce((n, g) => n + g.findings.length, 0) + m.across.length
  assert.equal(rows, 5)
  assert.equal(m.count, 3)
  assert.equal(m.mark, "3")
  assert.equal(m.level, "warn")
  assert.equal(m.tooltip, "Fleet doctor: 3 findings")
  // Left, it is one hidden finding too.
  const d = JSON.parse(runOf("mixed").stdout)
  d.findings.find(f => f.id === STARSHIP).state = "left"
  const run = { started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }
  assert.equal(View.model(run, NOW).hidden, 1)
  assert.equal(View.model(run, NOW).count, 2)
  assert.equal(View.model(run, NOW, true).machines.filter(g => ids(g).includes(STARSHIP)).length, 3)
})

test("an older fleetdoctor, with no machines on its findings: across machines goes apart", () => {
  const m = show("older")
  assert.equal(m.kind, "results")
  assert.deepEqual(m.across.map(f => [f.id, f.across]), [[STARSHIP, ""]])
  assert.match(m.across[0].summary, /no majority \(laptop: /)
  for (const g of m.machines) assert.ok(!ids(g).includes(STARSHIP), g.name)
  assert.deepEqual(ids(group(m, "tower")), ["file:tower:~/.config/fleetdrop/hosts", "user.keyring:tower:keyring"])
  assert.equal(m.count, 3)
  assert.equal(m.tooltip, "Fleet doctor: 3 findings")
})

test("a finding across machines naming a machine not listed, or none, goes apart", () => {
  for (const machines of [["laptop", "attic", "tower"], []]) {
    const d = JSON.parse(runOf("mixed").stdout)
    d.findings.find(f => f.id === STARSHIP).machines = machines
    const m = View.model({ started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }, NOW)
    assert.deepEqual(m.across.map(f => f.id), [STARSHIP], machines.join())
    for (const g of m.machines) assert.ok(!ids(g).includes(STARSHIP), g.name)
    assert.equal(group(m, "attic"), undefined, "no group made for it")
    assert.equal(m.count, 3)
  }
})

test("a finding across machines named twice shows once under each", () => {
  const d = JSON.parse(runOf("mixed").stdout)
  d.findings.find(f => f.id === STARSHIP).machines = ["tower", "laptop", "tower"]
  const m = View.model({ started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }, NOW)
  assert.equal(ids(group(m, "tower")).filter(id => id === STARSHIP).length, 1)
  assert.equal(group(m, "tower").findings.find(f => f.id === STARSHIP).across, "across machines, also on laptop")
  assert.ok(!ids(group(m, "server")).includes(STARSHIP))
})

test("machines that is not a list of names: the answer does not read", () => {
  for (const [id, machines] of [[STARSHIP, "laptop"], [STARSHIP, [1]], [STARSHIP, null], [STARSHIP, { laptop: true }],
                                ["user.keyring:tower:keyring", "tower"]]) {
    const d = JSON.parse(runOf("mixed").stdout)
    d.findings.find(f => f.id === id).machines = machines
    const m = View.model({ started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }, NOW)
    assert.equal(m.kind, "unread", JSON.stringify(machines))
    assert.equal(m.level, "bad")
    assert.equal(m.mark, "!")
    assert.deepEqual(m.detail, ["a finding whose machines is not a list of names."])
  }
})

test("a finding on one machine is placed by machine, whatever its machines says", () => {
  const d = JSON.parse(runOf("drift").stdout)
  d.findings[0].machines = ["laptop"]
  const m = View.model({ started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }, NOW)
  assert.equal(group(m, "tower").findings.length, 1)
  assert.equal(group(m, "tower").findings[0].across, "")
  assert.equal(group(m, "laptop").findings.length, 0)
})

test("the other machines' names are plain text", () => {
  const d = JSON.parse(runOf("mixed").stdout)
  const odd = "lap‮top\x1b[1m"
  d.machines[0].name = odd
  d.findings.find(f => f.id === STARSHIP).machines = [odd, "tower"]
  const m = View.model({ started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }, NOW)
  assert.equal(group(m, "tower").findings.find(f => f.id === STARSHIP).across,
    "across machines, also on lap\\u{202e}top\\x1b[1m")
  assert.ok(m.machines[0].findings.some(f => f.id === STARSHIP))
})

test("exit 1 with nothing listed is a contradiction, never quiet", () => {
  const m = show("disagree")
  assert.equal(m.clean, false)
  assert.equal(m.level, "warn")
  assert.equal(m.mark, "?")
  assert.match(m.notices[0].text, /exited 1/)
  assert.equal(m.tooltip, "Fleet doctor: exit 1 with nothing listed")
})

test("exit 0 with drift in the JSON shows the drift", () => {
  const m = show("drift", false, { exitCode: 0 })
  assert.equal(m.clean, false)
  assert.equal(m.count, 1)
  assert.match(m.notices[0].text, /exited 0/)
})

test("no machines at all is not clean", () => {
  const d = JSON.parse(runOf("clean").stdout)
  d.machines = []
  const m = View.model({ started: true, exitCode: 0, stdout: JSON.stringify(d), stderr: "" }, NOW)
  assert.equal(m.clean, false)
  assert.equal(m.mark, "?")
  assert.deepEqual(m.notices.map(n => n.text), ["fleetdoctor lists no machines."])
})

test("a machine clean in name but with an error is not clean", () => {
  const d = JSON.parse(runOf("clean").stdout)
  d.machines[2].error = "busy: another run held the machine"
  const m = View.model({ started: true, exitCode: 0, stdout: JSON.stringify(d), stderr: "" }, NOW)
  assert.equal(m.clean, false)
  assert.equal(group(m, "tower").error, "busy: another run held the machine")
})

test("a finding for a machine not in the list still shows, under its name", () => {
  const d = JSON.parse(runOf("drift").stdout)
  d.findings[0].machine = "attic"
  const m = View.model({ started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }, NOW)
  assert.equal(group(m, "attic").word, "not in the machine list")
  assert.equal(group(m, "attic").findings.length, 1)
})

test("a busy machine's error shows once, not again under each check", () => {
  const d = JSON.parse(runOf("unknown").stdout)
  const busy = "busy: another run or fix held the machine past the 60s deadline"
  d.machines[2].error = busy
  d.unknowns = [{ check: "file:~/.config/fleetdrop/hosts", machine: "tower", reason: busy }]
  const m = View.model({ started: true, exitCode: 1, stdout: JSON.stringify(d), stderr: "" }, NOW)
  assert.equal(group(m, "tower").error, busy)
  assert.deepEqual(group(m, "tower").unknowns, [])
  assert.equal(m.tooltip, "Fleet doctor: 1 unknown")
})

// --- the call itself -------------------------------------------------------

test("the call failed: red, with stderr's first line", () => {
  const m = show("broken-config")
  assert.equal(m.kind, "error")
  assert.equal(m.level, "bad")
  assert.equal(m.mark, "!")
  assert.equal(m.reason, "fleetdoctor: /home/me/.config/fleet/doctor/config.toml: Invalid value (at line 1, column 8)")
  assert.equal(m.tooltip, "Fleet doctor: " + m.reason)
  assert.deepEqual(m.machines, [])
})

test("a viewer that cannot reach the main machine is an error, never clean", () => {
  const m = show("main-unreachable")
  assert.equal(m.kind, "error")
  assert.equal(m.level, "bad")
  assert.equal(m.reason, "ssh: connect to host server port 22: No route to host")
  assert.deepEqual(m.detail, ["fleetdoctor: cannot reach the main machine, server: ssh: connect to host server port 22: No route to host"])
})

test("fleetdoctor not found: not started, or exit 127", () => {
  const a = show("missing")
  const b = View.model({ started: false, exitCode: 0, stdout: "", stderr: "" }, NOW)
  for (const m of [a, b]) {
    assert.equal(m.kind, "missing")
    assert.equal(m.level, "warn")
    assert.equal(m.mark, "!")
    assert.equal(m.tooltip, "Fleet doctor: fleetdoctor not found")
    assert.match(m.detail[0], /~\/\.local\/bin\/fleetdoctor/)
  }
})

test("an answer that does not read: not JSON, or another schema", () => {
  const a = show("not-json")
  assert.equal(a.kind, "unread")
  assert.equal(a.level, "bad")
  assert.match(a.detail[0], /printed nothing on stdout/)
  const b = show("schema-2")
  assert.equal(b.kind, "unread")
  assert.match(b.detail[0], /^schema 2, and this widget reads schema 1/)
  for (const bad of ["[]", "{\"schema\":1}", '{"schema":1,"stale":"no","last_full_run":null,"machines":[],"findings":[],"unknowns":[]}',
                     '{"schema":1,"stale":false,"last_full_run":"yesterday","machines":[],"findings":[],"unknowns":[]}',
                     '{"schema":1,"stale":false,"last_full_run":null,"machines":[{"name":"x"}],"findings":[],"unknowns":[]}'])
    assert.equal(View.model({ started: true, exitCode: 0, stdout: bad, stderr: "" }, NOW).kind, "unread", bad)
})

test("any other exit code is an error, with what it said", () => {
  const m = View.model({ started: true, exitCode: 3, stdout: "", stderr: "Traceback (most recent call last):\n  boom\n" }, NOW)
  assert.equal(m.kind, "error")
  assert.equal(m.reason, "Traceback (most recent call last):")
  assert.deepEqual(m.detail, ["  boom", "(exit 3)"])
  const quiet = View.model({ started: true, exitCode: 2, stdout: "", stderr: "" }, NOW)
  assert.equal(quiet.reason, "fleetdoctor exited 2 and said nothing")
})

test("an ask stopped at its limit is an error", () => {
  const m = View.model({ started: true, exitCode: 0, stdout: "", stderr: "", timedOut: true }, NOW)
  assert.equal(m.kind, "error")
  assert.equal(m.level, "bad")
  assert.match(m.reason, /did not answer within 120s/)
  // timeout's own stop, exit 124, reads the same.
  const byTimeout = View.model({ started: true, exitCode: 124, stdout: "", stderr: "" }, NOW)
  assert.equal(byTimeout.kind, "error")
  assert.match(byTimeout.reason, /did not answer within 120s/)
})

// --- the theme's warning colour ---------------------------------------------

test("the warning colour is the theme's orange, else yellow, else color3", () => {
  assert.equal(View.warnColor('accent = "#7aa2f7"\norange = "#ff9e64"\nyellow = "#e0af68"\n'), "#ff9e64")
  assert.equal(View.warnColor("yellow = '#e0af68'\ncolor3 = \"#aabbcc\""), "#e0af68")
  assert.equal(View.warnColor("  color3=#AABBCC  # a comment"), "#AABBCC")
  // None of them, nothing to read, or not a six-digit colour: "" (the accent).
  assert.equal(View.warnColor('accent = "#7aa2f7"'), "")
  assert.equal(View.warnColor(""), "")
  assert.equal(View.warnColor(undefined), "")
  assert.equal(View.warnColor('orange = "#fff"\norange_x = "#ff9e64"'), "")
  assert.equal(View.warnColor('# orange = "#ff9e64"'), "")
  assert.equal(View.warnColor('__proto__ = "#ff9e64"'), "")
})

test("the QML leaves colors.toml to the view", () => {
  assert.match(qmlSource(), /root\.warnColor = View\.warnColor\(raw\) \|\| Commons\.Color\.accent/)
  assert.doesNotMatch(qmlSource(), /\.match\(/)
})

// --- far-side text is text ------------------------------------------------

test("control and format characters are written out, markup stays text", () => {
  const m = show("odd-text")
  const f = group(m, "tower").findings[0]
  assert.equal(f.summary, "~/.config/fleetdrop/hosts is \\u{202e}evil\\u{202c} here \\x1b[31mred\\x1b[0m "
    + "<b>bold</b> <img src=\"https://192.0.2.1/t\">")
  assert.equal(View.plain("a\nb\tc\u0085d"), "a\\x0ab\\x09c\\x85d")
  assert.equal(View.plain("x\u{e0001}y\u{1f600}"), "x\\u{e0001}y\u{1f600}")
  assert.equal(View.plain("­​⁦﻿"), "\\u{00ad}\\u{200b}\\u{2066}\\u{feff}")
  assert.equal(View.plain("x".repeat(50), 10), "xxxxxxxxxx…")
  const stderr = View.lines("one‮\n\n\x1b[1mtwo\n")
  assert.deepEqual(stderr, ["one\\u{202e}", "\\x1b[1mtwo"])
})

test("the format characters listed are exactly Unicode's Cf", () => {
  const listed = c => View.FORMAT.some(([a, b]) => c >= a && c <= b)
  for (let c = 0; c < 0x110000; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue
    const cf = /\p{Cf}/u.test(String.fromCodePoint(c))
    if (cf !== listed(c)) assert.fail(`U+${c.toString(16)}: Cf ${cf}, listed ${listed(c)}`)
  }
})

// --- rule 2: commands are fleetdoctor's own, in a terminal ----------------

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "fleetdoctor-widget-test-"))
}

// A fake command that prints each argument on its own line, NUL-free.
function printer(dir) {
  const p = path.join(dir, "printargs")
  fs.writeFileSync(p, '#!/bin/sh\nfor a in "$@"; do printf "[%s]\\n" "$a"; done\n', { mode: 0o755 })
  return p
}

test("a fix's id travels as one argument, whatever it holds", () => {
  const dir = tmp()
  const cmd = printer(dir)
  const id = View.model(runOf("odd-text"), NOW).machines[2].findings[0].id
  assert.equal(id, "file:tower:~/it's a $(dir) `x`")
  for (const [line, word] of [[View.fixLine(cmd, id), "fix"], [View.diffLine(cmd, id), "diff"]]) {
    // The launcher runs its argument through bash, as Omarchy's does.
    const bin = path.join(dir, "bin")
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, "omarchy-launch-floating-terminal-with-presentation"),
      '#!/bin/bash\ncmd="$*"\nexec bash -c "$cmd"\n', { mode: 0o755 })
    const out = execFileSync("bash", ["-lc", line], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }).toString()
    assert.equal(out, `[${word}]\n[${id}]\n`)
  }
  assert.equal(View.fixLine(cmd, "a\u0000b"), "")
  assert.equal(View.fixLine(cmd, ""), "")
})

test("the default command falls back to ~/.local/bin/fleetdoctor", () => {
  const home = tmp()
  fs.mkdirSync(path.join(home, ".local/bin"), { recursive: true })
  fs.copyFileSync(printer(home), path.join(home, ".local/bin/fleetdoctor"))
  fs.chmodSync(path.join(home, ".local/bin/fleetdoctor"), 0o755)
  const env = { HOME: home, PATH: "/usr/bin:/bin" }
  const [timeout, ...rest] = View.askArgv("")
  assert.equal(execFileSync(timeout, rest, { env }).toString(), "[--json]\n")
  assert.equal(execFileSync("bash", ["-c", View.shellLine("fleetdoctor", ["fix", "x y"])], { env }).toString(), "[fix]\n[x y]\n")
  // A path given is used as it is, never the fallback.
  const [bash, ...given] = View.processArgv(printer(home), ["--json"])
  assert.equal(execFileSync(bash, given, { env }).toString(), "[--json]\n")
})

test("the widget's own call is --json and nothing else, under timeout", () => {
  const argv = View.askArgv("fleetdoctor")
  assert.deepEqual(argv.slice(0, 4), ["timeout", "-k", String(View.KILL_AFTER), String(View.ASK_LIMIT)])
  assert.deepEqual(argv.slice(4), View.processArgv("fleetdoctor", ["--json"]))
  assert.deepEqual(argv.slice(8), ["fleetdoctor", "--json"])
  assert.ok(!argv.includes("--foreground"), "the ask needs timeout's own process group")
  assert.match(View.reportLine("fleetdoctor", true), /'--all'/)
  assert.match(View.editLine("fleetdoctor"), /'edit'/)
})

// --- rule 3: pacing --------------------------------------------------------

test("refreshSec stays within 600 to 3600, default 600", () => {
  assert.equal(View.refreshSec(undefined), 600)
  assert.equal(View.refreshSec("nonsense"), 600)
  assert.equal(View.refreshSec(60), 600)
  assert.equal(View.refreshSec(900), 900)
  assert.equal(View.refreshSec(99999), 3600)
})

test("at most one ask per 30 seconds, and none while one runs", () => {
  assert.equal(View.mayAsk(0, NOW, false), true)
  assert.equal(View.mayAsk(NOW - 29_000, NOW, false), false)
  assert.equal(View.mayAsk(NOW - 30_000, NOW, false), true)
  assert.equal(View.mayAsk(0, NOW, true), false)
  assert.equal(View.due(0, NOW, 600), true)
  assert.equal(View.due(NOW - 500_000, NOW, 600), false)
  assert.equal(View.due(NOW - 600_000, NOW, 600), true)
  assert.equal(View.nextAsk(NOW), NOW + 30_000)
})

// --- the manifest and the QML --------------------------------------------

const manifest = JSON.parse(fs.readFileSync(`${ROOT}manifest.json`, "utf8"))
const qml = fs.readFileSync(`${ROOT}${manifest.entryPoints.barWidget}`, "utf8")

test("the plugin id and settings match the manifest", () => {
  assert.equal(View.PLUGIN_ID, manifest.id)
  assert.match(qml, new RegExp(`moduleName: "${manifest.id.replace(/\./g, "\\.")}"`))
  const w = manifest.barWidget
  assert.deepEqual(w.defaults, { fleetdoctor: "fleetdoctor", refreshSec: View.REFRESH_DEFAULT })
  const r = w.schema.find(s => s.key === "refreshSec")
  assert.deepEqual([r.min, r.max, r.defaultValue], [View.REFRESH_MIN, View.REFRESH_MAX, View.REFRESH_DEFAULT])
})

test("every Text in the QML is plain text", () => {
  const texts = qml.match(/(?<![\w.])Text\s*\{/g) || []
  const plain = qml.match(/textFormat:\s*Text\.PlainText/g) || []
  assert.ok(texts.length > 0)
  assert.equal(plain.length, texts.length, "every Text sets textFormat: Text.PlainText")
  assert.doesNotMatch(qml, /RichText|StyledText|AutoText/)
})

test("the shell's palette is Commons.Color, never the bare Color", () => {
  // Qt 6.12's QtQuick has its own Color type, which shadows the bare Color
  // of qs.Commons: qmllint, and the marketplace's static check, resolve
  // Color.accent against QQuickColor.
  assert.match(qml, /^import qs\.Commons as Commons$/m)
  assert.doesNotMatch(qml, /(?<![\w.])Color(?![\w])/)
  assert.match(qml, /Commons\.Color\.accent/)
})

test("the widget never runs news, marks nothing shown, and has one process", () => {
  for (const src of [qml, fs.readFileSync(`${ROOT}FleetDoctorView.js`, "utf8")]) {
    assert.doesNotMatch(src, /["']news["']|mark-shown|notify-send/)
  }
  assert.equal((qml.match(/^\s*Process\s*\{/gm) || []).length, 1)
  assert.equal((qml.match(/running\s*=\s*true/g) || []).length, 1, "one place starts the ask")
  assert.match(qml, /command = View\.askArgv\(/)
})

test("nothing asks before the bar has handed over the settings", () => {
  assert.doesNotMatch(qml, /triggeredOnStart:\s*true/)
  // Only settings arriving make it ready: no timer.
  assert.deepEqual(qml.match(/ready = true/g), ["ready = true"])
  // Panel's own settings: ({}) changes it once during creation: not the host's.
  assert.match(qml, /onSettingsChanged: if \(completed\) ready = true/)
  assert.match(qml, /Component\.onCompleted: \{\n\s*completed = true/)
  assert.match(qml, /function tick\(\) \{\n\s*if \(!ready\) return/)
  assert.match(qml, /onOpenedChanged: if \(opened && ready\) ask\(\)/)
  assert.match(qml, /wanted = !ready \|\| !ask\(\)/)
  assert.match(qml, /onFleetdoctorChanged: \{\n\s*if \(!ready\) return/)
})

test("every state in states.json has a test", () => {
  assert.deepEqual(Object.keys(STATES).filter(s => !tested.has(s)), [])
})
