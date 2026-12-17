<h1 align="center">Fleet doctor</h1>

<p align="center">Whether every machine <a href="https://github.com/Frestina/fleetdoctor">Fleet doctor</a> watches is clean, in your Omarchy bar.</p>

<p align="center"><a href="https://github.com/tcballard/omarchy-badges"><img alt="Built for Omarchy: Plugin" height="20" src="https://raw.githubusercontent.com/tcballard/omarchy-badges/75975e5b5bf75e7ede3764bcd2950046f7abfe2c/badges/v1/omarchy-plugin.svg"></a></p>

[Fleet doctor](https://github.com/Frestina/fleetdoctor) watches a few
Linux machines for drift in the setup they share (stow links, git repos,
config files, tools) and offers small fixes you approve. This widget shows
its results: an icon that stays quiet while every machine is clean, and a
popup with each machine, its findings and its unknowns.

Fleet doctor decides, the widget displays. It reads `fleetdoctor --json`
and nothing else. On a viewer that call already reaches the main machine,
so there is nothing to set up. It never reads quiet without knowing: a
machine that could not be checked, results that are too old, or a call
that failed each show as their own state, never as clean. It changes
nothing itself, and gives no notifications of its own: Fleet doctor's
notification timer does that.

**Preview:** a real on-device screenshot is pending.

- **The bar icon** is dim only when `fleetdoctor` exited 0 and its answer
  says every machine is clean and the results are fresh. It turns orange
  with a count of findings; orange with `?` when a machine is unknown,
  unreachable or not checked yet, or Fleet doctor hasn't run lately; red
  when a fix failed, or with `!` when `fleetdoctor` could not be asked or
  its answer does not read.
- **Left-click:** each machine and its state, its unknowns with why, and
  its findings with what each fix would do and since when they have been
  seen. A finding across machines shows under each machine it is on,
  naming the others. An older Fleet doctor, which does not name those
  machines, has them under "across machines" instead. A finding in drift
  stays listed until it is fixed or left, so drift you were notified about
  once stays in view.
- **Middle-click** (or <kbd>r</kbd> in the popup): ask again.
- **Right-click:** `fleetdoctor` in a terminal.

## Fix, Diff and Config

A finding in drift that has a fix has two buttons. Each opens a terminal
running Fleet doctor, so its questions, needs-key windows and Ctrl-C work
as they do at the command line:

- **Fix** runs `fleetdoctor fix '<id>'`. It asks there before it changes
  anything.
- **Diff** runs `fleetdoctor diff '<id>'`: what the fix would change.

**Config** in the footer runs `fleetdoctor edit` (on a viewer, the main
machine's config). Findings left on purpose, and ones fixed since the last
run, are hidden as `fleetdoctor` hides them; **Show left and fixed**
(<kbd>a</kbd>) shows them, as `fleetdoctor --all` does.

## How often it asks

By itself, every 10 minutes (the `refreshSec` setting, 600 to 3600), and
again when the popup opens, but never within 30 seconds of the last ask
and never while one is running, on any monitor. On a viewer each ask is an
ssh connection to the main machine, under its firewall's limit of 6 in 30
seconds, which the notification timer shares. Fleet doctor's results
change once an hour.

## Install

Fleet doctor must be installed and set up first (`fleetdoctor init`); see
its README. Then link this checkout as a plugin and add the widget to the
bar:

```bash
git clone https://github.com/Frestina/fleetdoctor-omarchy
ln -s "$PWD/fleetdoctor-omarchy" ~/.config/omarchy/plugins/io.github.frestina.fleetdoctor
omarchy-shell shell rescanPlugins
omarchy plugin enable io.github.frestina.fleetdoctor
```

Settings, with `omarchy bar set io.github.frestina.fleetdoctor KEY VALUE`:

- `fleetdoctor`: the command or its full path. The default also finds
  `~/.local/bin/fleetdoctor` when the shell's PATH lacks it.
- `refreshSec`: seconds between asks, 600 to 3600.

Remove it with `omarchy plugin remove io.github.frestina.fleetdoctor`, or
delete the link. The widget keeps no files.

## Development

Run the portable checks from the repository root:

```bash
./tests/run
```

[Build, run and remove](docs/DEVELOPMENT.md) · [Architecture](ARCHITECTURE.md) · [Release process](docs/RELEASE.md)

## Compatibility

Intended target: Omarchy 4 / Hyprland. Accepted on Omarchy 4.6.1-1
(Qt 6.12.1), on one laptop as a viewer, reading Fleet doctor 0.1.0; what
was run and what was not is in the [acceptance evidence](docs/ACCEPTANCE.json).

## Credits

A widget for [Fleet doctor](https://github.com/Frestina/fleetdoctor), shaped
after [cronward-omarchy](https://github.com/Frestina/cronward-omarchy).
Built from [Build Omarchy Plugins](https://github.com/tcballard/build-omarchy-plugins)
guidance and the Omarchy template set. [Sources, inspiration and assets](CREDITS.md).

## Licence

[MIT](LICENSE). Third-party software and media retain their own licences.
