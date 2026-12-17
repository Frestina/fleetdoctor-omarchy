// What the Fleet doctor widget shows, from one run of `fleetdoctor --json`.
// Pure: no QML, no I/O, so `node --test` checks it against the fixtures in
// demo/fixtures.
//
// One rule: Fleet doctor decides, the widget displays. This file only sorts
// what fleetdoctor said into the bar's state, the popup's lines and the
// commands its buttons run in a terminal. It never reads quiet unless the exit
// code is 0 and the JSON agrees (rule 1), and its only commands are
// `fleetdoctor --json` and, in a terminal the user opens, fix, diff, edit and
// the plain report (rule 2).

var PLUGIN_ID = "io.github.frestina.fleetdoctor" // as in manifest.json; a test checks they match
var NOT_CHECKED = "not checked yet" // Fleet doctor's own word for a machine with no result
var ACROSS = "*" // the machine of a finding across machines
var DRIFT = ["open", "failed"]

// The ssh limit (see ARCHITECTURE.md): at most one ask per FLOOR seconds,
// however often the popup opens, and none while one is running.
var FLOOR = 30
var REFRESH_MIN = 600
var REFRESH_MAX = 3600
var REFRESH_DEFAULT = 600
// An ask still running after this long is stopped and shown as an error, so a
// hung ssh never leaves an old answer on show as if it were current. What
// it started gets TERM at ASK_LIMIT, and KILL KILL_AFTER seconds later if it
// is still running (see askArgv).
var ASK_LIMIT = 120
var KILL_AFTER = 5
// What the widget reads of one answer, at most: stdout up to OUT_MAX bytes
// (answers are a few kilobytes), stderr up to ERR_MAX. Longer stdout is cut
// before Quickshell collects it, and the ask exits TOO_LONG, which is not
// one of Fleet doctor's exit codes (0, 1, 2). Longer stderr is cut too, and
// the rest drained, so a chatty fleetdoctor is not stopped for it.
var OUT_MAX = 1048576
var ERR_MAX = 65536
var TOO_LONG = 90

// Nerd Font (Material Design) glyphs, by codepoint.
function glyph(cp) {
  var v = cp - 0x10000
  return String.fromCharCode(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff))
}
var ICON = { doctor: glyph(0xf04d9), refresh: glyph(0xf0450), terminal: glyph(0xf018d),
             fix: glyph(0xf05b7), diff: glyph(0xf08aa), edit: glyph(0xf03eb),
             show: glyph(0xf0208), hide: glyph(0xf0209) }

var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

// Unicode's format characters (category Cf: bidi overrides and isolates,
// zero-width ones). Listed, not \p{Cf}, so QML's engine needs no Unicode
// property escapes; a test checks the list against node's \p{Cf}.
var FORMAT = [[0xad, 0xad], [0x600, 0x605], [0x61c, 0x61c], [0x6dd, 0x6dd], [0x70f, 0x70f],
  [0x890, 0x891], [0x8e2, 0x8e2], [0x180e, 0x180e], [0x200b, 0x200f], [0x202a, 0x202e],
  [0x2060, 0x2064], [0x2066, 0x206f], [0xfeff, 0xfeff], [0xfff9, 0xfffb], [0x110bd, 0x110bd],
  [0x110cd, 0x110cd], [0x13430, 0x1343f], [0x1bca0, 0x1bca3], [0x1d173, 0x1d17a],
  [0xe0001, 0xe0001], [0xe0020, 0xe007f]]

// Finds fleetdoctor the way the brief says: the setting, and for the default,
// ~/.local/bin/fleetdoctor when the shell's PATH lacks it. One that is not
// there exits 127, which classify() reads as not found.
var FIND = 'if [ "$c" = fleetdoctor ] && ! command -v fleetdoctor >/dev/null 2>&1; then '
  + 'c="$HOME/.local/bin/fleetdoctor"; fi'

// --- text from checked machines -------------------------------------------

function isFormat(cp) {
  if (cp < 0xad) return false
  for (var i = 0; i < FORMAT.length; i++)
    if (cp >= FORMAT[i][0] && cp <= FORMAT[i][1]) return true
  return false
}

function hex(n, width) {
  var s = n.toString(16)
  while (s.length < width) s = "0" + s
  return s
}

// Text as Fleet doctor's terminal output shows it: control characters (C0,
// DEL, C1) written \xNN, format characters \u{NNNN}, so neither can hide or
// reorder what is shown. Bounded to limit characters. Every string from the
// JSON or stderr goes through here before it is shown.
function plain(value, limit) {
  if (value === null || value === undefined) return ""
  var s = String(value), out = ""
  limit = limit || 400
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i), cp = c
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      var lo = s.charCodeAt(i + 1)
      if (lo >= 0xdc00 && lo <= 0xdfff) cp = 0x10000 + ((c - 0xd800) << 10) + (lo - 0xdc00)
    }
    var ch = cp > 0xffff ? s.substr(i, 2) : s.charAt(i)
    if (cp > 0xffff) i++
    if (cp < 0x20 || (cp >= 0x7f && cp <= 0x9f)) out += "\\x" + hex(cp, 2)
    else if (isFormat(cp)) out += "\\u{" + hex(cp, 4) + "}"
    else out += ch
    if (out.length > limit) return out.slice(0, limit) + "…"
  }
  return out
}

// stderr as lines, each plain, without blank ones; at most max lines.
function lines(text, max) {
  var all = String(text || "").split("\n").map(function(l) { return l.replace(/\r$/, "") })
    .filter(function(l) { return l.trim() !== "" })
  var shown = all.slice(0, max || 8).map(function(l) { return plain(l, 300) })
  if (all.length > shown.length) shown.push("(" + (all.length - shown.length) + " more lines)")
  return shown
}

// --- times ------------------------------------------------------------------

function pad(n) {
  return (n < 10 ? "0" : "") + n
}

// The JSON's times are UTC to the second: 2026-10-15T13:00:04Z.
function parseTime(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return null
  var ms = Date.parse(value)
  return isNaN(ms) ? null : ms
}

// "14:10" today, "Nov 3 06:00" on another day; in this machine's time zone.
// A time that does not read is shown as it came, plain.
function when(value, nowMs) {
  if (value === null || value === undefined) return "never"
  var ms = typeof value === "number" ? value : parseTime(value)
  if (ms === null) return plain(value, 40)
  var d = new Date(ms), n = new Date(nowMs)
  var time = pad(d.getHours()) + ":" + pad(d.getMinutes())
  if (d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate())
    return time
  return MONTHS[d.getMonth()] + " " + d.getDate() + " " + time
}

function clock(ms) {
  var d = new Date(ms)
  return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds())
}

// --- settings and pacing ----------------------------------------------------

function refreshSec(value) {
  var n = Number(value)
  if (!isFinite(n) || n <= 0) n = REFRESH_DEFAULT
  return Math.min(REFRESH_MAX, Math.max(REFRESH_MIN, Math.round(n)))
}

function command(value) {
  return String(value || "").trim() || "fleetdoctor"
}

// Whether an ask may start now: none running anywhere, and none started in
// the last FLOOR seconds. lastMs is the latest start over every monitor's copy.
function mayAsk(lastMs, nowMs, running) {
  if (running) return false
  return !lastMs || nowMs - lastMs >= FLOOR * 1000
}

// Whether the timer's ask is due: refreshSec since the last one started.
function due(lastMs, nowMs, refresh) {
  return !lastMs || nowMs - lastMs >= refreshSec(refresh) * 1000 - 1000
}

// When a floored ask may go again, for the refresh button's tooltip.
function nextAsk(lastMs) {
  return lastMs ? lastMs + FLOOR * 1000 : 0
}

// --- commands ---------------------------------------------------------------

function quote(value) {
  return "'" + String(value).replace(/'/g, "'\\''") + "'"
}

// For a Process: argv that runs fleetdoctor with args, never through a line,
// with what it prints bounded where it is made: stdout and stderr each pass
// through head, kept apart (fd 3 carries stdout past the stderr pipe), so
// Quickshell never holds more than OUT_MAX and ERR_MAX bytes. With pipefail
// the exit code is fleetdoctor's, or TOO_LONG when stdout had more. The
// wrapper, and the subshell that is fleetdoctor's parent, outlast TERM
// (trap :) and wait, so timeout's KILL still comes for a fleetdoctor that
// ignores TERM; a handled trap is reset on exec, so fleetdoctor and its ssh
// get plain TERM.
var BOUND = '{ trap : TERM; "$c" "$@" 2>&1 1>&3 3>&- | { head -c ' + ERR_MAX + '; cat >/dev/null; } >&2 3>&-; } 3>&1'
  + ' | { head -c ' + OUT_MAX + '; if [ "$(head -c 1 | wc -c)" -ne 0 ]; then exit ' + TOO_LONG + '; fi; }'

function processArgv(cmd, args) {
  return ["bash", "-c", 'trap : TERM; set -o pipefail; c=$1; shift; ' + FIND + '; ' + BOUND, "bash", command(cmd)].concat(args)
}

// The one command the widget runs by itself, under coreutils timeout. timeout
// puts the ask in a process group of its own, so a stop reaches everything
// fleetdoctor started, such as a viewer's ssh to the main machine, and not
// only fleetdoctor: Quickshell's running = false signals the direct child
// alone. At limit seconds (ASK_LIMIT), or on the widget's own stop, the
// group gets TERM, and KILL killAfter seconds later if fleetdoctor is still
// running. timeout exits 124 when it stopped the ask (see classify). The
// limits are arguments only for the tests.
function askArgv(cmd, limit, killAfter) {
  return ["timeout", "-k", String(killAfter || KILL_AFTER), String(limit || ASK_LIMIT)]
    .concat(processArgv(cmd, ["--json"]))
}

// For a terminal: a shell line that runs fleetdoctor with args, each quoted.
function shellLine(cmd, args) {
  return "c=" + quote(command(cmd)) + "; " + FIND + '; "$c"' + args.map(function(a) { return " " + quote(a) }).join("")
}

// Omarchy's floating terminal (xdg-terminal-exec underneath), which waits for
// a key at the end, so what fleetdoctor said stays on screen.
function terminal(line) {
  return "omarchy-launch-floating-terminal-with-presentation " + quote(line)
}

// An id travels as one argument, as it came: a NUL cannot, so no button.
function usableId(id) {
  return typeof id === "string" && id !== "" && id.indexOf("\u0000") < 0
}

function fixLine(cmd, id) {
  return usableId(id) ? terminal(shellLine(cmd, ["fix", id])) : ""
}

function diffLine(cmd, id) {
  return usableId(id) ? terminal(shellLine(cmd, ["diff", id])) : ""
}

function reportLine(cmd, all) {
  return terminal(shellLine(cmd, all ? ["--all"] : []))
}

function editLine(cmd) {
  return terminal(shellLine(cmd, ["edit"]))
}

// --- the theme ------------------------------------------------------------

// The warning colour from a theme's colors.toml: its orange, else yellow, else
// color3, as "#rrggbb"; "" when it has none of them (the QML then uses the
// accent). Only `name = "#rrggbb"` lines count, quoted or not.
function warnColor(text) {
  var found = Object.create(null)
  String(text || "").split("\n").forEach(function(line) {
    var match = line.match(/^\s*([A-Za-z0-9_-]+)\s*=\s*["']?(#[0-9A-Fa-f]{6})/)
    if (match) found[match[1]] = match[2]
  })
  return found.orange || found.yellow || found.color3 || ""
}

// --- reading the answer -----------------------------------------------------

function firstLine(text) {
  var l = lines(text, 1)
  return l.length ? l[0] : ""
}

function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v)
}

// A finding's machines (from Fleet doctor's ticket 064): absent from an
// older fleetdoctor, else a list of names.
function isNames(v) {
  return Array.isArray(v) && v.every(function(n) { return typeof n === "string" })
}

// Why the JSON does not read as schema 1, or "" when it does. Only what the
// widget relies on is checked: the contract may grow fields within schema 1.
function shapeProblem(d) {
  if (!isObject(d)) return "not a JSON object"
  if (d.schema !== 1)
    return d.schema === undefined ? "no schema" : "schema " + plain(JSON.stringify(d.schema), 20)
      + ", and this widget reads schema 1: update the widget"
  if (typeof d.stale !== "boolean") return "no stale"
  if (d.last_full_run !== null && parseTime(d.last_full_run) === null) return "last_full_run is not a time"
  if (!Array.isArray(d.machines) || !Array.isArray(d.findings) || !Array.isArray(d.unknowns))
    return "machines, findings or unknowns is not a list"
  for (var i = 0; i < d.machines.length; i++) {
    var m = d.machines[i]
    if (!isObject(m) || typeof m.name !== "string" || typeof m.state !== "string") return "a machine without a name or state"
  }
  for (var j = 0; j < d.findings.length; j++) {
    var f = d.findings[j]
    if (!isObject(f) || typeof f.id !== "string" || typeof f.machine !== "string" || typeof f.state !== "string")
      return "a finding without an id, machine or state"
    if (f.machines !== undefined && !isNames(f.machines)) return "a finding whose machines is not a list of names"
  }
  for (var k = 0; k < d.unknowns.length; k++) {
    var u = d.unknowns[k]
    if (!isObject(u) || typeof u.machine !== "string" || typeof u.check !== "string") return "an unknown without a machine or check"
  }
  return ""
}

// Sorts one run, {started, exitCode, stdout, stderr, timedOut}, by the
// contract in Fleet doctor's spec (Command, exit codes):
//   stopped by the widget, or 124 (timeout stopped it): did not answer
//   TOO_LONG: stdout was over OUT_MAX bytes, an answer that does not read
//   not started or 127: fleetdoctor not found
//   2, or any code but 0 and 1: the call failed, with stderr's first line
//   0 or 1 with JSON that is not schema 1: an answer that does not read
function classify(run) {
  if (run.timedOut || run.exitCode === 124)
    return { kind: "error", reason: "fleetdoctor did not answer within " + ASK_LIMIT + "s; stopped",
             detail: lines(run.stderr) }
  if (run.started && run.exitCode === TOO_LONG)
    return { kind: "unread", reason: "fleetdoctor's answer does not read",
             detail: ["It is over " + OUT_MAX + " bytes, more than the widget reads."] }
  if (!run.started || run.exitCode === 127)
    return { kind: "missing", reason: "fleetdoctor not found",
             detail: ["No `fleetdoctor` on the shell's PATH and no ~/.local/bin/fleetdoctor. Install "
               + "Fleet doctor, or set the widget's fleetdoctor setting to its full path."] }
  if (run.exitCode !== 0 && run.exitCode !== 1) {
    var said = lines(run.stderr)
    return { kind: "error",
             reason: said.length ? said[0] : "fleetdoctor exited " + run.exitCode + " and said nothing",
             detail: said.slice(1).concat(run.exitCode === 2 ? [] : ["(exit " + run.exitCode + ")"]) }
  }
  var data
  try {
    data = JSON.parse(run.stdout)
  } catch (e) {
    return { kind: "unread", reason: "fleetdoctor's answer does not read",
             detail: [String(run.stdout || "").trim() === "" ? "It printed nothing on stdout (exit "
               + run.exitCode + ")." : "It is not JSON (exit " + run.exitCode + ")."] }
  }
  var problem = shapeProblem(data)
  if (problem)
    return { kind: "unread", reason: "fleetdoctor's answer does not read", detail: [problem + "."] }
  return { kind: "results", data: data }
}

function inDrift(f) {
  return DRIFT.indexOf(f.state) >= 0
}

var MARKS = { left: "left", fixed: "fixed", failed: "fix failed" }
var CLASSES = { normal: "normal", destructive: "destructive", needs_key: "needs key" }

// One fix as `fleetdoctor` prints it: description (kind, class, approved,
// waiting for you).
function fixText(f, fx) {
  if (!isObject(fx)) return ""
  var tags = [plain(fx.kind, 60), fx["class"] in CLASSES ? CLASSES[fx["class"]] : plain(fx["class"], 30)]
  if (fx.approved === true) tags.push("approved")
  if (fx["class"] === "needs_key" && inDrift(f)) tags.push("waiting for you")
  return plain(fx.description, 300) + " (" + tags.filter(function(t) { return t !== "" }).join(", ") + ")"
}

function findingRow(f, nowMs) {
  var alts = Array.isArray(f.alternatives) ? f.alternatives : []
  var drift = inDrift(f)
  var hasFix = isObject(f.fix)
  return {
    id: f.id, // as it came: what the fix and diff commands get, quoted
    idText: plain(f.id, 200),
    summary: plain(f.summary, 400),
    state: plain(f.state, 20),
    mark: f.state in MARKS ? MARKS[f.state] : (f.state === "open" ? "" : plain(f.state, 20)),
    level: f.state === "failed" ? "bad" : drift ? "warn" : "none",
    drift: drift,
    since: f.first_seen ? "since " + when(f.first_seen, nowMs) : "",
    fixes: (hasFix ? [f.fix] : []).concat(alts).map(function(fx, i) {
      return (i ? "or: " : "fix: ") + fixText(f, fx)
    }).filter(function(t) { return !/^(fix|or): $/.test(t) }),
    // Fix and diff only for drift that has a fix, and an id that can travel.
    canFix: drift && hasFix && usableId(f.id),
    canDiff: drift && hasFix && usableId(f.id),
    across: "", // under a machine, for a finding across machines: the others it is on
  }
}

// The machines a finding across machines is shown under: its `machines`,
// each once, when every one is in the answer's machine list. null leaves it
// under "across machines": an older fleetdoctor (no `machines`), an empty
// list, or a name the answer does not list. The summary is never read.
function placedOn(f, listed) {
  if (!isNames(f.machines) || f.machines.length === 0) return null
  var on = []
  for (var i = 0; i < f.machines.length; i++) {
    var name = f.machines[i]
    if (!listed[name]) return null
    if (on.indexOf(name) < 0) on.push(name)
  }
  return on
}

function machineRow(m, nowMs) {
  var notChecked = m.error === NOT_CHECKED
  var clean = m.state === "clean" && (m.error === null || m.error === undefined)
  var word = m.state === "unreachable" ? "unreachable, last checked " + when(m.last_checked, nowMs)
    : notChecked ? NOT_CHECKED
    : plain(m.state, 40)
  return {
    name: plain(m.name, 80), key: m.name,
    state: m.state, word: word, clean: clean,
    level: clean ? "ok" : "warn",
    error: m.error && !notChecked ? plain(m.error, 400) : "",
    rawError: m.error,
    findings: [], unknowns: [],
  }
}

// Everything the widget shows, from one run (see classify). nowMs is the time
// of the run, showAll whether left and fixed findings show, as
// `fleetdoctor --all` does.
function model(run, nowMs, showAll) {
  var c = classify(run)
  var out = { kind: c.kind, level: "quiet", count: 0, mark: "", tooltip: "",
              header: "", reason: c.reason || "", detail: c.detail || [],
              notices: [], machines: [], across: [], hidden: 0, clean: false }
  if (c.kind !== "results") {
    out.level = c.kind === "missing" ? "warn" : "bad"
    out.mark = "!"
    out.tooltip = "Fleet doctor: " + out.reason
    out.header = c.kind === "missing" ? "not found" : c.kind === "unread" ? "answer does not read" : "call failed"
    return out
  }

  var d = c.data
  var byName = Object.create(null), listed = Object.create(null)
  out.machines = d.machines.map(function(m) {
    var row = machineRow(m, nowMs)
    byName[m.name] = row
    listed[m.name] = true
    return row
  })
  // A finding or unknown for a machine not in the list still shows, under
  // its own name: nothing the JSON says is dropped.
  var group = function(name) {
    if (!(name in byName)) {
      byName[name] = { name: plain(name, 80), key: name, state: "", word: "not in the machine list",
                       clean: false, level: "warn", error: "", rawError: null,
                       findings: [], unknowns: [] }
      out.machines.push(byName[name])
    }
    return byName[name]
  }

  var drift = 0, failed = 0
  d.findings.forEach(function(f) {
    if (inDrift(f)) {
      drift++
      if (f.state === "failed") failed++
    } else {
      out.hidden++
      if (!showAll) return
    }
    if (f.machine !== ACROSS) {
      group(f.machine).findings.push(findingRow(f, nowMs))
      return
    }
    // Across machines: under each machine it names, saying the others, when
    // the JSON names them all (see placedOn); else in a section of its own.
    // Still one finding in the counts.
    var on = placedOn(f, listed)
    if (!on) {
      out.across.push(findingRow(f, nowMs))
      return
    }
    on.forEach(function(name) {
      var row = findingRow(f, nowMs)
      var others = on.filter(function(n) { return n !== name }).map(function(n) { return plain(n, 80) })
      row.across = "across machines" + (others.length ? ", also on " + others.join(", ") : "")
      byName[name].findings.push(row)
    })
  })

  var unknowns = 0
  d.unknowns.forEach(function(u) {
    unknowns++
    var g = group(u.machine)
    // A busy machine gives every check its error; the machine's line says it.
    if (g.rawError !== null && g.rawError !== undefined && u.reason === g.rawError) return
    g.unknowns.push({ check: plain(u.check, 120), reason: plain(u.reason, 400) })
  })

  var unreachable = out.machines.filter(function(m) { return m.state === "unreachable" })
  var notChecked = out.machines.filter(function(m) { return m.rawError === NOT_CHECKED })
  var notClean = out.machines.filter(function(m) { return !m.clean })

  if (d.stale)
    out.notices.push({ level: "warn", text: d.last_full_run === null
      ? "Fleet doctor hasn't made a full run yet."
      : "Fleet doctor hasn't run since " + when(d.last_full_run, nowMs) + "." })
  if (out.machines.length === 0)
    out.notices.push({ level: "warn", text: "fleetdoctor lists no machines." })

  var needs = d.stale || drift > 0 || unknowns > 0 || notClean.length > 0 || out.machines.length === 0
  // Rule 1: quiet only when the exit code and the JSON both say clean.
  if (run.exitCode === 1 && !needs)
    out.notices.push({ level: "warn", text: "fleetdoctor exited 1, needing a look, but its answer "
      + "lists nothing that does: see fleetdoctor in a terminal." })
  if (run.exitCode === 0 && needs && out.machines.length > 0)
    out.notices.push({ level: "warn", text: "fleetdoctor exited 0, but its answer lists what "
      + "needs a look, shown here." })
  out.clean = run.exitCode === 0 && !needs

  out.count = drift
  out.level = out.clean ? "quiet" : failed > 0 ? "bad" : "warn"
  out.mark = drift > 0 ? String(drift) : out.clean ? "" : "?"

  // The tooltip: what needs a look, most telling first.
  var parts = []
  if (drift) parts.push(drift + (drift === 1 ? " finding" : " findings")
    + (failed ? " (" + failed + " fix failed)" : ""))
  if (unknowns) parts.push(unknowns + " unknown")
  unreachable.forEach(function(m) { parts.push(m.name + " unreachable") })
  if (notChecked.length) parts.push(notChecked.map(function(m) { return m.name }).join(", ") + " " + NOT_CHECKED)
  if (d.stale) parts.push(d.last_full_run === null ? "no full run yet" : "stale since " + when(d.last_full_run, nowMs))
  if (!parts.length && !out.clean) parts.push(out.machines.length ? "exit 1 with nothing listed" : "no machines")
  var n = out.machines.length
  out.tooltip = "Fleet doctor: " + (out.clean ? (n === 1 ? "1 machine clean" : "all " + n + " machines clean")
    : parts.join(" · "))
  out.header = (n === 1 ? "1 machine" : n + " machines") + " · last run "
    + (d.last_full_run === null ? "never" : when(d.last_full_run, nowMs))
  return out
}

if (typeof module !== "undefined") module.exports = {
  PLUGIN_ID: PLUGIN_ID, NOT_CHECKED: NOT_CHECKED, FLOOR: FLOOR, ASK_LIMIT: ASK_LIMIT, KILL_AFTER: KILL_AFTER,
  OUT_MAX: OUT_MAX, ERR_MAX: ERR_MAX, TOO_LONG: TOO_LONG,
  REFRESH_MIN: REFRESH_MIN, REFRESH_MAX: REFRESH_MAX, REFRESH_DEFAULT: REFRESH_DEFAULT, FORMAT: FORMAT,
  ICON: ICON,
  plain: plain, lines: lines, when: when, clock: clock, parseTime: parseTime,
  refreshSec: refreshSec, command: command, mayAsk: mayAsk, due: due, nextAsk: nextAsk,
  quote: quote, processArgv: processArgv, askArgv: askArgv, shellLine: shellLine, terminal: terminal,
  usableId: usableId, fixLine: fixLine, diffLine: diffLine, reportLine: reportLine, editLine: editLine,
  warnColor: warnColor, firstLine: firstLine, shapeProblem: shapeProblem, classify: classify, model: model,
}
