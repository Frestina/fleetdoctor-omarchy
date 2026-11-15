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
  `~/.local/bin/fleetdoctor`) and Omarchy's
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
  findings across machines, and how many left or fixed findings are hidden.
- `classify()` sorts the run by Fleet doctor's exit codes: not started or
  127 is not found; 2, or any code but 0 and 1, is the call failed, with
  stderr's first line; 0 or 1 with JSON that does not parse, or is not
  schema 1, is an answer that does not read. `shapeProblem()` checks only
  what the widget relies on, since schema 1 may grow fields. A call stopped
  at `ASK_LIMIT` (120 seconds) is an error too.
- Rule 1: `clean` only when the exit code is 0 and the JSON agrees: no
  finding `open` or `failed`, no unknown, every machine `clean` with no
  error (one "not checked yet" is `unknown`), at least one machine, and
  `stale` false. Exit 0 with drift in the JSON shows the drift; exit 1 with
  nothing listed is a notice of its own. Each of drift, unknown,
  unreachable, stale, the call failed, not found and an answer that does
  not read is a state of its own, never quiet.
- Levels: `bad` (the theme's urgent red) when a fix failed or fleetdoctor
  could not be asked or read; `warn` (its orange) for everything else that
  is not clean. The mark: the count of findings in drift, `?` when nothing
  is in drift but something is not known (unknown, unreachable, not
  checked, stale, a contradiction), `!` when fleetdoctor could not be asked.
- Findings group under their machine. One with `machine` `*` goes under
  "across machines", since the JSON names its machines only in `summary`.
  A finding or unknown for a machine not in `machines` gets a group of its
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
  as an argv list. `fixLine()`, `diffLine()`, `reportLine()` and
  `editLine()` are shell lines for the terminal, each argument POSIX
  single-quoted (`quote()`): ids hold `~`, spaces, quotes and far-side
  names. `FIND` falls back to `~/.local/bin/fleetdoctor` for the default
  setting when the shell's PATH lacks it.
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

## `FleetDoctor.qml` (bar widget)

- A `Panel` with `manageIpc: false`. Settings `fleetdoctor` and
  `refreshSec`, read with `setting()` and clamped in the view.
- One `Process` with `StdioCollector`s; completion is handled on
  `onRunningChanged`, since a command that fails to start only flips
  `running`. A watchdog stops a call at `ASK_LIMIT`.
- `BarIconButton`: dimmed only when the view is `clean`; lit before the
  first answer. The mark goes in `labelText` where the shell has it (from
  Omarchy 4.5.0), so the glyph keeps its size. Vertical bars show only the
  icon. Left-click: popup. Middle-click: ask again. Right-click:
  `fleetdoctor` (or `--all`) in a terminal.
- The popup: the header (machines, last full run, when asked), the error or
  notices, one block per machine with its state, error, unknowns and
  findings, then the findings across machines, in a `Flickable` capped to
  the screen. While an ask runs the last answer stays, faded. Each finding
  shows its id, its mark (fix failed, left, fixed), the summary, each fix
  as `fleetdoctor` prints it, and Diff and Fix. The footer has Show left
  and fixed (`a`) and Config.
- Warnings use the theme's `orange`, else `yellow`, else `color3`, else the
  accent, read from `colors.toml` and again when the palette changes.
- All text is rendered with `Text.PlainText`; a test checks every `Text`.

## `demo/`

- `fixtures/states.json`: every state, with its exit code, stdout file and
  stderr. `fixtures/*.json` are those answers.
- `make-fixtures` writes them from the real `fleetdoctor`, run in Fleet
  doctor's own test fleet (`tests/fleet.py`: fake ssh, throwaway homes),
  with the fictional machines `laptop` (the viewer), `server` (the main
  machine) and `tower`, as a viewer calls it. A few states are a real
  answer with one field changed (a fix that failed, one that ran, odd text,
  schema 2), as each note says. Times are moved to the fixtures' now,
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

What the widget would need from `fleetdoctor --json`, to bring to Fleet
doctor's reviewer session as tickets within schema 1's rules (fields only
grow). The widget does not work around them.

- A finding across machines has `machine` `*` and no list of the machines
  it concerns; only its `summary` names them. The popup shows such findings
  under "across machines", not under each machine.
- The spec says the widget asks "again when its popup opens". It also asks
  at most every 30 seconds, so opening the popup over and over cannot spend
  the ssh limit. The spec could say so.

## Decisions on the brief's open questions

- A floor between asks: yes, 30 seconds, for the ssh limit above.
- Besides Fix: Diff (read only) and Config (`fleetdoctor edit`, the user's
  editor) open in a terminal. `leave` is not offered: it writes the config
  without a question, so it would need a confirm of its own; deferred.

## Until ticket 061 ends

Fleet doctor's ticket 061 runs until about 2026-11-28: two weeks testing
whether the notifications alone show drift first. Until the user says it
is over, the widget may be in the user's own bar only pointed at `demo/fleetdoctor`,
never at the real `fleetdoctor`.

What the user wished they could see at a glance in those weeks, which
shapes the popup:

- (nothing noted yet)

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

Nothing runs with elevated privileges, and nothing is installed outside the
plugin folder. Node.js and shellcheck are development dependencies for the
checks only; `demo/make-fixtures` needs a Fleet doctor checkout.
