# Develop and test the plugin

Run `./tests/run` for the portable checks: the template's structure check,
`FleetDoctorView.js` against every fixture (in UTC), the QML's static
rules (plain text, one process, nothing before settings), and the demo
scripts with `bash -n` and shellcheck. shellcheck missing is a failure. On
an Omarchy machine also run `omarchy plugin validate "$PWD"`.

## Fixtures

`demo/make-fixtures` writes `demo/fixtures` from the real `fleetdoctor`,
run in Fleet doctor's own test fleet, with no ssh and no real machine. It
needs a Fleet doctor checkout at `../fleetdoctor` (or `$FLEETDOCTOR_DIR`).
Run it again after Fleet doctor's JSON grows, then `./tests/run`; a new
state gets a test (one test fails until every state has one).

## In the bar

Until Fleet doctor's ticket 061 is over, the widget is in the bar only
pointed at `demo/fleetdoctor`. Do not use `omarchy plugin enable` for it:
that adds the entry with the default command, and the widget would ask the
real `fleetdoctor`. Link the checkout, then let `demo/run` add the entry
with the demo command, in one write:

```bash
ln -s "$PWD" ~/.config/omarchy/plugins/io.github.frestina.fleetdoctor
omarchy-shell shell rescanPlugins
demo/run "<x>,<y> <w>x<h>" [STATE...]
```

`demo/run` captures each state to `demo/out/` (with no state, `mixed` to
`preview.png`) and puts `~/.config/omarchy/shell.json` back byte for byte,
which takes the entry out again. The states are the names in
`demo/fixtures/states.json`, plus `slow` and `hang`; `STATE+all` also shows
left and fixed findings. It keeps to the widget's 30-second floor, so each
state takes about 40 seconds. Check each image shows only the fictional
machines before committing it. Capture the popup and the bar icon above
it.

A changed QML file reached through the link is not reloaded by
`omarchy-shell shell rescanPlugins`; `omarchy restart shell` loads it. The
shell's log is the newest `/run/user/$UID/quickshell/by-id/*/log.log`; the
widget logs each ask there (`asking ... --json`), so you can check that
every ask used the demo.

Over IPC: `qs ipc call io.github.frestina.fleetdoctor open|close|toggle|refresh|all`.

## By hand, before a release

- Horizontal and vertical bars, and a theme switch (the orange follows it).
- On the main machine and on a viewer (after 061).
- Two monitors: one ask between them, the same answer on both.
- Fix and Diff open a terminal with the id intact; Config opens the editor.
- Middle-click within 30 seconds of an ask: it asks when the floor passes.

Remove with `omarchy plugin remove io.github.frestina.fleetdoctor`, or
delete the link. The widget keeps no files.
