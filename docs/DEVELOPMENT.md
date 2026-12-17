# Develop and test the plugin

Read [README.md](../README.md) and [ARCHITECTURE.md](../ARCHITECTURE.md)
first: the widget's rules come from Fleet doctor's spec and are listed
under Rules there.

Run `./tests/run` for the portable checks: the template's structure check,
`FleetDoctorView.js` against every fixture (in UTC), the QML's static
rules (plain text, one process, nothing before settings, no bare
`Color`), the ask itself (`tests/ask.test.mjs`, Linux only: against a
fake that hangs, nothing it started is left running; what it prints is
bounded), and the shell scripts with `bash -n` and shellcheck.
shellcheck missing is a failure. On an Omarchy machine also run
`omarchy plugin validate "$PWD"`.

The plain-text check from the
[Build Omarchy Plugins](https://github.com/tcballard/build-omarchy-plugins)
`omarchy-plugin-test` skill reads every `Text` in the QML for
`Text.PlainText`. It is not part of `./tests/run`, since it comes with
the skills, not with this repository. Where the skills are installed:

```bash
python3 <skills>/omarchy-plugin-test/scripts/check_plain_text.py "$PWD"
```

It reads the QML as text and stops at a string it cannot follow, such as
a regular expression with a quote in it, so parsing stays in
`FleetDoctorView.js`. Portable checks, this one included, do not
establish live acceptance; see In the bar.

## Conventions

- Test changed behaviour with focused tests. A new state gets a fixture
  and a test (see Fixtures).
- Follow the Build Omarchy Plugins guidance, and check the current
  upstream contract (Omarchy, Quickshell) before relying on an API that
  may change between versions.
- The README keeps its centered title, its one category badge and the
  credit to Fleet doctor. Claim a screenshot, a package listing or a
  supported version only with evidence (`docs/ACCEPTANCE.json`).
- Pin workflow actions to a full SHA, and give each workflow the least
  token permissions it needs.
- Keep authoring files out of the checkout Omarchy installs: no agent
  instruction files (`AGENTS.md`, `CLAUDE.md` and the like), which
  marketplace review rejects in an installable plugin.
- `.template/blueprint` and the `.template` receipt keep the starter's
  provenance; change the product files themselves, not the blueprint.
- Fixtures and docs use only fictional machines (`laptop`, `server`,
  `tower`), the user `me` and documentation addresses (192.0.2.0/24):
  never a real hostname, username, address or home path.
- Docs: sentence case headings, straight quotes, no em dashes, no emoji.
- Release notes say what changed for the user, following Merge and Tell
  guidance where it is available (see [the release process](RELEASE.md)).

## Fixtures

`demo/make-fixtures` writes `demo/fixtures` from the real `fleetdoctor`,
run in Fleet doctor's own test fleet, with no ssh and no real machine. It
needs a Fleet doctor checkout at `../fleetdoctor` (or `$FLEETDOCTOR_DIR`).
Run it again after Fleet doctor's JSON grows, then `./tests/run`; a new
state gets a test (one test fails until every state has one).

## In the bar

Fleet doctor's ticket 061 is over, so the widget may be on your own bar
pointed at the real `fleetdoctor`, installed as the README says. The bar
runs the linked checkout, so a change there is live once the shell loads
it. The demo stays for two things; ARCHITECTURE.md, After ticket 061, says
why:

- Screenshots, and checking each state: `demo/run`, below.
- A live check of an unreleased change to when or how the widget asks
  (pacing, nothing before the settings, stopping an ask, bounded answers):
  from a scratch copy under another plugin id whose every default and
  fallback is the demo, before the change is in the linked checkout. A
  change to what the popup shows may be checked on the real bar.

For `demo/run`, link the checkout. With the widget not on the bar yet, let
`demo/run` add the entry with the demo command, in one write, rather than
`omarchy plugin enable`, which would add it with the default command and
ask the real `fleetdoctor` first. With the widget on the bar already,
`demo/run` points that entry at the demo:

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
- On the main machine and on a viewer.
- Two monitors: one ask between them, the same answer on both.
- Fix and Diff open a terminal with the id intact; Config opens the editor.
- Middle-click within 30 seconds of an ask: it asks when the floor passes.

Remove with `omarchy plugin remove io.github.frestina.fleetdoctor`, or
delete the link. The widget keeps no files.
