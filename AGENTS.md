# Project instructions

This is Fleet doctor's bar widget, an Omarchy plugin project. Read README.md and ARCHITECTURE.md before changes.

- Run ./tests/run. Follow docs/DEVELOPMENT.md for native checks.
- Use [build-omarchy-plugins](https://github.com/tcballard/build-omarchy-plugins) guidance and verify current upstream contracts before relying on version-specific APIs.
- Preserve the centered README title, single category badge where applicable, and prominent original-project credit. Do not claim a screenshot, package listing or supported version without evidence.
- Keep settings owned by this project. Removal must preserve user data and unrelated desktop configuration.
- Use focused tests for changed behaviour. Portable checks do not establish live acceptance.
- SHA-pin workflow actions, minimize token permissions, keep authoring files out of installed runtime payloads.
- Keep release notes outcome-focused using Merge and Tell guidance when available.
- Never edit .template/blueprint to change an initialized product; those files retain starter provenance. Edit product files directly.
- Fleet doctor decides, the widget displays. Its rules are Fleet doctor's `SPEC.md`, "The bar widget", with "What must never happen", "JSON", "Notifications", "Security" and "Command"; they are not this repo's to change. `FleetDoctor.qml` only displays what `fleetdoctor --json` says, sorted by `FleetDoctorView.js`. Keep rules out of QML.
- Rule 1: never quiet without knowing. Quiet only when the exit code is 0 and the JSON agrees; every other state is its own, never clean.
- Rule 2: the widget changes nothing. Its only process is `fleetdoctor --json`; fix, diff and edit open a terminal running fleetdoctor, ids POSIX single-quoted. Never run `fleetdoctor news` or mark anything shown.
- Rule 3: at most one ask per 30 seconds and none while one runs, over every monitor; by itself every `refreshSec` (600 to 3600). Nothing asks before the bar has handed over the settings.
- Never read Fleet doctor's files, or talk to the network or ssh from the widget. What the JSON lacks is a Fleet doctor ticket (ARCHITECTURE.md, For Fleet doctor), never a workaround here.
- Far-side text is text: through `plain()` and `Text.PlainText`, never rich text.
- Every new state gets a fixture in `demo/fixtures/states.json` and a test. Make fixtures with `demo/make-fixtures` from the real fleetdoctor in its fake fleet, never from a real fleet's output.
- Until Fleet doctor's ticket 061 is over (the user says so), the widget may be in the user's own bar only pointed at `demo/fleetdoctor`, never at the real `fleetdoctor`: add it with `demo/run`, never with `omarchy plugin enable`. Write down what the user wishes they could see at a glance, in ARCHITECTURE.md.
- Never commit real hostnames, usernames, addresses or home paths. Fixtures and docs use fictional machines (`laptop`, `server`, `tower`), the user `me`, and documentation addresses (192.0.2.0/24).
- Docs: sentence case headings, straight quotes, no em dashes, no emoji.
