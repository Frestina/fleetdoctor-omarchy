# Architecture

One rule: Fleet doctor decides, the widget displays. The rules it is built
to are in Fleet doctor's `SPEC.md`, section "The bar widget", read with
"What must never happen", "JSON", "Notifications", "Security" and
"Command" (exit codes). They are not this repo's to change: what the
widget needs that `fleetdoctor --json` lacks is a Fleet doctor ticket (see
For Fleet doctor, below).

The widget reads one command, `fleetdoctor --json`, and nothing else: no
results file, no ssh of its own, no far side. On a viewer that command
already passes through to the main machine, so the widget has no host
setting. It changes nothing: a fix, a diff and the config each open a
terminal running `fleetdoctor`. It never runs `fleetdoctor news` and marks
nothing shown; news and notifications stay the notification timer's.

## Rules

These follow from Fleet doctor's spec and hold for every change here.

- Fleet doctor decides, the widget displays. `FleetDoctor.qml` only shows
  what `fleetdoctor --json` says, as `FleetDoctorView.js` sorts it; the
  rules live in the view, not in the QML.
- Rule 1, never quiet without knowing: quiet only when the exit code is 0
  and the JSON agrees. Every other state is its own, never clean.
- Rule 2, the widget changes nothing: its only process is
  `fleetdoctor --json`. Fix, diff and edit open a terminal running
  `fleetdoctor`, with ids POSIX single-quoted. It never runs
  `fleetdoctor news` and marks nothing shown. Stopping an ask stops what
  it started too, within the limits under Stopping an ask.
- Rule 3, pacing: at most one ask per 30 seconds and none while one runs,
  over every monitor; by itself every `refreshSec` (600 to 3600). Nothing
  asks before the bar has handed over the settings.
- The widget reads none of Fleet doctor's files and talks to no network
  and no ssh of its own. What the JSON lacks is a Fleet doctor ticket (For
  Fleet doctor, below), never a workaround here.
- Far-side text is text: through `plain()` and `Text.PlainText`, never
  rich text.
- Every state has a fixture in `demo/fixtures/states.json`, made by
  `demo/make-fixtures` from the real `fleetdoctor` in its fake fleet, never
  from a real fleet's output, and a test.
- Settings belong to the bar entry; removing the widget leaves the user's
  data and the rest of the desktop's configuration as they were.

## Design

- ID `io.github.frestina.fleetdoctor`, one kind: `bar-widget`, entry point
  `FleetDoctor.qml`, `allowMultiple: false`.
- Per-instance state: the popup, `showAll`, and a copy of the last answer.
  The bar builds one instance per monitor; they share one ask (see Pacing),
  through `bar.moduleWidgets()`. A `service` kind was not added: settings
  live on the bar entry, and the peers already reach each other.
- Durable state: the bar entry's two settings in `shell.json`, owned by the
  user. The widget keeps no files; removing it leaves nothing behind.
- External commands: `fleetdoctor` (the setting, else
  `~/.local/bin/fleetdoctor`), run under coreutils `timeout` with bash and
  `head` around it, and Omarchy's
  `omarchy-launch-floating-terminal-with-presentation`, which runs
  `xdg-terminal-exec`. No credentials, no network endpoint of its own; on a
  viewer, `fleetdoctor` makes the ssh call.
- IPC target `io.github.frestina.fleetdoctor`: `open`, `close`, `toggle`,
  `refresh` (ask again, now or once the floor lets), `all` (left and fixed
  findings on or off).

## `FleetDoctorView.js` (pure, no QML)

- `model(run, nowMs, showAll)` takes one run of `fleetdoctor --json` as
  `{started, exitCode, stdout, stderr, timedOut}` and returns the bar's
  level (`quiet`, `warn`, `bad`), its mark, the tooltip, the popup's header,
  notices, one group per machine with its findings and unknowns, the
  findings across machines it could not place under a machine, and how
  many left or fixed findings are hidden.
- `classify()` sorts the run by Fleet doctor's exit codes: not started or
  127 is not found; 2, or any code but 0 and 1, is the call failed, with
  stderr's first line; 0 or 1 with JSON that does not parse, or is not
  schema 1, is an answer that does not read. `shapeProblem()` checks only
  what the widget relies on, since schema 1 may grow fields. A finding's
  `machines` may be absent (a Fleet doctor from before its ticket 064);
  when present it must be a list of strings, and `null` is not one. A call
  stopped at `ASK_LIMIT` (120 seconds) is an error too: stopped by the widget, or
  exit 124, `timeout`'s own stop. Exit `TOO_LONG` (90) is an answer that
  does not read: more than `OUT_MAX` bytes.
- Rule 1: `clean` only when the exit code is 0 and the JSON agrees: no
  finding `open` or `failed`, no unknown, every machine `clean` with no
  error (one "not checked yet" is `unknown`), at least one machine, and
  `stale` false. Exit 0 with drift in the JSON shows the drift; exit 1 with
  nothing listed is a notice of its own. Each of drift, unknown,
  unreachable, stale, the call failed, not found and an answer that does
  not read is a state of its own, never quiet. Each says what it knows:
  drift its count, each unknown its reason, an unreachable machine when it
  was last checked and its error, stale results "Fleet doctor hasn't run
  since <time>" (or that it has made no full run yet), and a failed call
  stderr's first line.
- Levels: `bad` (the theme's urgent red) when a fix failed or fleetdoctor
  could not be asked or read; `warn` (its orange) for everything else that
  is not clean. The mark: the count of findings in drift, `?` when nothing
  is in drift but something is not known (unknown, unreachable, not
  checked, stale, a contradiction), `!` when fleetdoctor could not be asked.
- Findings group under their machine, by `machine`; a finding on one
  machine is placed by it whatever its `machines` says. One across machines
  (`machine` `*`) shows under each machine in its `machines` (Fleet
  doctor's ticket 064), each once, in the JSON's order of findings, with
  the line "across machines, also on <the others>", when every name there
  is in the answer's machine list. With `machines` absent (an older
  fleetdoctor), empty, or naming a machine the answer does not list, it
  stays under "across machines" with no such line: the summary is never
  read to place it. Each row under a machine has Fix and Diff for the same
  id. The counts, the mark and the tooltip count findings, not rows. A
  finding or unknown for a machine not in `machines` gets a group of its
  own, so nothing the JSON says is dropped. An unknown whose reason is its
  machine's error (a busy machine) shows once, as `fleetdoctor` prints it.
- `left` and `fixed` findings are not drift; they show only with `showAll`,
  as `fleetdoctor --all`. Fix and Diff are offered only for drift with a
  fix, and an id that can travel as an argument (no NUL).
- Far-side text is text: `plain()` writes control characters (C0, DEL, C1)
  as `\xNN` and Unicode format characters (category Cf: bidi overrides,
  zero-width ones) as `\u{NNNN}`, as Fleet doctor's terminal output does,
  and bounds each field. Every string from the JSON and stderr goes through
  it; the QML renders it with `Text.PlainText`. The Cf ranges are listed,
  not `\p{Cf}`, so QML's engine needs no property escapes; a test checks
  the list against node's.
- Commands: `askArgv()` is the widget's only process, `fleetdoctor --json`
  as an argv list, under `timeout -k 5 120` (see Stopping an ask), with
  what it prints bounded (see Bounded answers). `fixLine()`, `diffLine()`,
  `reportLine()` and `editLine()` are shell lines for the terminal, each
  argument POSIX single-quoted (`quote()`): ids hold `~`, spaces, quotes
  and far-side names. `FIND` falls back to `~/.local/bin/fleetdoctor` for the default
  setting when the shell's PATH lacks it.
- `warnColor()` reads the theme's `colors.toml` for the warning colour:
  `orange`, else `yellow`, else `color3`, or `""` for the accent.
- `when()` formats times in this machine's zone; tests run in UTC. It loads
  in QML (`import "FleetDoctorView.js" as View`) and in node
  (`module.exports` when `module` exists).

## Pacing (rule 3 and the ssh limit)

On a viewer each ask is a new ssh connection to the main machine, under
Omarchy's `ufw limit 22/tcp` (6 per 30 seconds), shared with the
notification timer. Going over it would make the timer report the main
machine unreachable.

- The leader (the first of `bar.moduleWidgets()`) asks every `refreshSec`
  (600 to 3600, default 600). The popup asks when it opens.
- `FLOOR`: no ask within 30 seconds of the last one on any monitor, and none
  while one runs (`mayAsk()`). A popup opened within the floor shows the
  answer it has, which is that fresh. An ask by hand (middle-click, `r`,
  the button, IPC `refresh`) waits for the floor and then goes (`wanted`);
  the refresh button's tooltip says when.
- One copy asks; `finish()` hands the answer to every copy (`receive()`).
  A copy that comes later (a monitor plugged in) adopts the latest.
- An answer from a command the setting no longer names is not shown: the
  copy asks again.
- Nothing asks before the bar has handed over the settings. The host sets
  `settings` after the widget completes (its `injectProps()`); `settings`
  also changes once during creation, from `Panel`'s own `({})`, and that
  one does not count (`completed`). Before this, a widget pointed at the
  demo asked the real `fleetdoctor` once at load; see Lessons.

## Stopping an ask

Quickshell's `Process` stops a command with `running = false`, which is
`QProcess::terminate()`: TERM to the direct child only, in the shell's own
process group (checked in Quickshell 0.3.2, revision 2b4501a,
`src/io/process.cpp`). On a viewer, `fleetdoctor --json` starts an ssh to
the main machine, which TERM to `fleetdoctor` alone could leave running,
holding a connection under the main machine's ssh limit.

So the ask runs under coreutils `timeout`, which makes its own process
group. At 120 seconds, or when the widget stops it, the whole group gets
TERM, and KILL 5 seconds later if `fleetdoctor` is still running. The
bash wrapper between them (see Bounded answers), and the subshell that is
`fleetdoctor`'s parent, catch TERM and wait, so `timeout` keeps watching
until `fleetdoctor` has gone; a caught signal is reset on exec, so
`fleetdoctor` and its ssh get a plain TERM. The widget's own watchdog is
the backstop, at 130 seconds. `tests/ask.test.mjs` runs `askArgv()`
against a fake that starts a child and hangs (`tests/hang-fleetdoctor`),
and checks that nothing is left after either stop, or when both ignore
TERM, and that without `timeout` they would be.

What this does not reach: a process that leaves the group (`setsid`, as
an ssh `ControlPersist` master does by design), and one that ignores TERM
after `fleetdoctor` itself has exited, since `timeout` then exits without
waiting for it. A finished ask is not stopped: what `fleetdoctor` leaves
running on purpose is Fleet doctor's. When the shell itself exits or
reloads during an ask, Quickshell kills `timeout` with KILL, which reaches
no further. Each needs more than a process group (a systemd scope, which
would also stop what Fleet doctor keeps on purpose), so they stay as they
are.

## Bounded answers

Quickshell's `StdioCollector` keeps all a command prints. So the ask's
bash wrapper passes `fleetdoctor`'s stdout and stderr each through `head`,
apart (fd 3 carries stdout past the stderr pipe), and Quickshell never
holds more than `OUT_MAX` (1 MiB) of stdout or `ERR_MAX` (64 KiB) of
stderr. An answer is a few kilobytes. More stdout ends the ask at once:
`head` stops reading, `fleetdoctor`'s next write fails, and the wrapper
exits `TOO_LONG` (90, not one of Fleet doctor's 0, 1 and 2), shown as an
answer that does not read. More stderr is cut and the rest drained, so a
chatty `fleetdoctor` still answers. With `pipefail` the exit code is
`fleetdoctor`'s. The bytes pass through unchanged, never decoded in
pieces, so text split across reads arrives whole; `tests/ask.test.mjs`
checks each of these. A `SplitParser` with no marker would bound the QML
side too, but it decodes each read on its own and would break a character
split between two reads, an id included.

## `FleetDoctor.qml` (bar widget)

- A `Panel` with `manageIpc: false`. Settings `fleetdoctor` and
  `refreshSec`, read with `setting()` and clamped in the view.
- One `Process` with `StdioCollector`s; completion is handled on
  `onRunningChanged`, since a command that fails to start only flips
  `running`. `timeout` stops a call at `ASK_LIMIT`; a watchdog stops it
  10 seconds later should `timeout` not have ended.
- `BarIconButton`: dimmed only when the view is `clean`; lit before the
  first answer. The mark goes in `labelText` where the shell has it (from
  Omarchy 4.5.0), so the glyph keeps its size. Vertical bars show only the
  icon. Left-click: popup. Middle-click: ask again. Right-click:
  `fleetdoctor` (or `--all`) in a terminal.
- The popup: the header (machines, last full run, when asked), the error or
  notices, one block per machine with its state, error, unknowns and
  findings, then the findings across machines the view could not place, in
  a `Flickable` capped to the screen. While an ask runs the last answer
  stays, faded. Each finding shows its id, its mark (fix failed, left,
  fixed), for one across machines under a machine the others it is on, the
  summary, each fix as `fleetdoctor` prints it, since when it has been
  seen, and Diff and Fix. The footer has Show left
  and fixed (`a`) and Config.
- Warnings use the theme's `orange`, else `yellow`, else `color3`, else the
  accent, read from `colors.toml` (by `warnColor()`) and again when the
  palette changes.
- All text is rendered with `Text.PlainText`; a test checks every `Text`.
- The shell's palette is `Commons.Color` (`import qs.Commons as Commons`,
  as the shell's own `Ui/Button.qml` does): Qt 6.12's QtQuick has its own
  `Color` type, which shadows the bare `Color`. A test checks for none.

## `demo/`

- `fixtures/states.json`: every state, with its exit code, stdout file and
  stderr. `fixtures/*.json` are those answers.
- `make-fixtures` writes them from the real `fleetdoctor`, run in Fleet
  doctor's own test fleet (`tests/fleet.py`: fake ssh, throwaway homes),
  with the fictional machines `laptop` (the viewer), `server` (the main
  machine) and `tower`, as a viewer calls it. A few states are a real
  answer with one field changed (a fix that failed, one that ran, odd text,
  schema 2, and `older`: `mixed` with `machines` removed from every
  finding, as a fleetdoctor from before its ticket 064 answers), as each
  note says. Times are moved to the fixtures' now,
  2026-11-15 13:05 UTC. Run it again when Fleet doctor's JSON grows.
- `fleetdoctor`: a fake that answers `--json` from `states.json` for the
  state in `$XDG_RUNTIME_DIR/fleetdoctor-demo`, with its times moved to now;
  `slow` and `hang` test asking. Anything else says what it would have
  done.
- `run`: points the widget at the fake in `shell.json` (adding the entry,
  in one write, when it is not there), captures each state with `grim`,
  and puts `shell.json` back byte for byte on exit. It keeps to the floor,
  so each state takes about 40 seconds.

## For Fleet doctor

What the widget needs from `fleetdoctor --json` goes to Fleet doctor's
reviewer session as a ticket within schema 1's rules (fields only grow).
The widget does not work around it. Nothing is open now. Done:

- A finding across machines named its machines only in its `summary`, so
  the popup could show it only under "across machines". Fleet doctor's
  ticket 064 added `machines` to every finding, and the popup now shows
  such a finding under each machine it is on.
- The 30-second floor between asks: Fleet doctor's spec, The bar widget,
  now says it, so opening the popup over and over cannot spend the ssh
  limit.

## Decisions on the brief's open questions

- A floor between asks: yes, 30 seconds, for the ssh limit above.
- Besides Fix: Diff (read only) and Config (`fleetdoctor edit`, the user's
  editor) open in a terminal. `leave` is not offered: it writes the config
  without a question, so it would need a confirm of its own; deferred.

## After ticket 061

Fleet doctor's ticket 061, two weeks of the notifications alone on the
real fleet, is over (2026-12-17). Until then the widget was in the user's
own bar only pointed at `demo/fleetdoctor`. It may now go on the real bar,
with `omarchy plugin enable` as the README says.

The demo stays for two things (docs/DEVELOPMENT.md, In the bar):

- Screenshots, and checking each state: only the demo gives every state
  on demand, and only fictional machines.
- A live check of an unreleased change to when or how the widget asks
  (pacing, nothing before the settings, stopping an ask, bounded answers).
  That uses a scratch copy under another plugin id whose every default and
  fallback is the demo (see Lessons), before the change reaches the linked
  checkout the bar runs. Such a change gone wrong asks the main machine
  too often, or leaves an ssh to it running, and spends the limit the
  notification timer shares, which would then report the main machine
  unreachable. A change to what the popup shows may be checked on the
  real bar.

What the user wished they could see at a glance in those weeks, which
shapes the popup:

- Drift notified once and then left drops out of sight. One machine's
  terminal configs, plain files where the stow links should be, were
  reported every hour for weeks, and the user, notified once, did not act
  on them or know whether they had been changed on purpose. The popup
  keeps such drift in view: every open finding stays listed under its
  machine for as long as Fleet doctor reports it, with a "since" line
  saying when it was first seen, and the bar keeps its count until the
  finding is fixed or left. A finding across machines shows under each
  machine it is on. Diff shows what the fix would change, which is what
  settles fixing, adopting or leaving it.

## Lessons

- 2026-11-15, the first live check: the widget was put in the user's own bar pointed
  at the demo, and asked the real `fleetdoctor --json` twice, each time at
  load, before the host's settings came: `Panel`'s own `settings` change
  during creation made it ready with the default command. Both were
  read-only calls through to the main machine; nothing was marked shown.
  Fixed by `completed` above, with a test, and checked live from a copy
  whose every default was the demo. A changed QML file reached through a
  link is not reloaded by `omarchy-shell shell rescanPlugins` (the old
  compiled file stays); `omarchy restart shell` loads it.
- 2026-11-15, stopping an ask: checked live from a copy under another
  plugin id, every default and fallback the demo, whose `hang` also
  started a child. In the shell, `timeout` led its own process group with
  the fake and its child in it; at 120 seconds the ask ended with exit 124,
  shown as "did not answer within 120s; stopped", and nothing it started
  was left. `View.warnColor()` read the theme's orange in the shell's JS
  engine. A new plugin id is picked up by `rescanPlugins`; no shell restart
  was needed.
- 2026-11-15, bounded answers: checked live the same way, with the bash
  wrapper. A demo state that prints without end (`yes`) ended the ask 33 ms
  after it started, exit 90, shown as an answer that does not read, with
  nothing left running; `hang` was still stopped whole at 120 seconds.

Nothing runs with elevated privileges, and nothing is installed outside the
plugin folder. Node.js and shellcheck are development dependencies for the
checks only; `demo/make-fixtures` needs a Fleet doctor checkout.
