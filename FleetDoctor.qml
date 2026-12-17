import QtQuick
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "FleetDoctorView.js" as View

// Bar widget for Fleet doctor (github.com/Frestina/fleetdoctor). Fleet doctor
// decides whether each machine is clean; this widget only shows what
// `fleetdoctor --json` says, sorted by FleetDoctorView.js. It reads no results
// file, makes no ssh call of its own (on a viewer fleetdoctor passes the call
// through to the main machine), and changes nothing: a fix, a diff and the
// config each open a terminal running fleetdoctor. It never runs
// `fleetdoctor news` and marks nothing shown; that is the notification timer's.
//
// left = popup · middle = ask again · right = `fleetdoctor` in a terminal.
//
// Each ask may be an ssh connection under the main machine's `ufw limit`, so
// the copies on every monitor share one: one asks, all show its answer. The
// timer asks every refreshSec, the popup asks when it opens, never within
// View.FLOOR seconds of the last ask and never while one runs.
Panel {
  id: root
  moduleName: "io.github.frestina.fleetdoctor"
  ipcTarget: "io.github.frestina.fleetdoctor"
  // Own the target so it can carry refresh and all alongside open/close/toggle.
  manageIpc: false

  readonly property string fleetdoctor: View.command(setting("fleetdoctor", "fleetdoctor"))
  readonly property int refreshSec: View.refreshSec(setting("refreshSec", View.REFRESH_DEFAULT))

  // The last answer, as {started, exitCode, stdout, stderr, timedOut}, and
  // when it came. Every copy holds the same one (receive()).
  property var lastRun: null
  property real answeredAt: 0
  // Left and fixed findings too, as `fleetdoctor --all`; this copy only.
  property bool showAll: false
  readonly property var view: lastRun ? View.model(lastRun, answeredAt, showAll) : null

  // This copy's own ask. askedAt is when it started, for the floor.
  property bool asking: false
  property real askedAt: 0
  // Asked for by hand or by a new setting while the floor held: asks once it
  // may. A popup opening does not wait: within the floor its answer is fresh.
  property bool wanted: false
  // Per run: a command that fails to start only flips running, with no exited
  // or stream signals, so finish() keys off running and these.
  property bool procStarted: false
  property int procExitCode: 0
  property bool timedOut: false
  property string askedCommand: ""
  // Ticks, so the tooltip's "asks again in" and the caption keep up.
  property real now: Date.now()
  // The bar hands a widget its settings once it is loaded (its host's
  // injectProps, after Component.onCompleted). Until then the fleetdoctor
  // setting reads its default, so nothing asks before: a widget pointed at
  // the demo must never ask the real fleetdoctor, not even once. settings
  // also changes once while the widget is being created, from Panel's own
  // ({}), which is not the host's: only a change after completion counts,
  // and no timer stands in for it.
  property bool completed: false
  property bool ready: false

  readonly property string level: view ? view.level : "quiet"
  readonly property bool anyAsking: peerAsking(now, asking)

  // Every live copy of this widget, one per monitor.
  function peers() {
    var items = root.bar && typeof root.bar.moduleWidgets === "function"
      ? root.bar.moduleWidgets(root.moduleName) : []
    if (items.indexOf(root) < 0) items = items.concat([root])
    return items
  }

  function peerAsking() {
    var ps = peers()
    for (var i = 0; i < ps.length; i++) if (ps[i] && ps[i].asking === true) return true
    return false
  }

  function lastAsk() {
    var ps = peers(), last = 0
    for (var i = 0; i < ps.length; i++)
      if (ps[i] && typeof ps[i].askedAt === "number" && ps[i].askedAt > last) last = ps[i].askedAt
    return last
  }

  // The one place an ask starts: none running on any monitor, and the floor
  // passed. Returns whether it started.
  function ask() {
    var t = Date.now()
    if (!View.mayAsk(lastAsk(), t, peerAsking())) return false
    asking = true
    askedAt = t
    procStarted = false
    procExitCode = 0
    timedOut = false
    askedCommand = root.fleetdoctor
    root.now = t
    proc.command = View.askArgv(root.fleetdoctor)
    console.info(root.moduleName + ": asking " + root.fleetdoctor + " --json")
    proc.running = true
    return true
  }

  // By hand (middle-click, r, the button, IPC): now, or as soon as the floor lets.
  function askSoon() {
    wanted = !ready || !ask()
  }

  function finish() {
    var run = { started: procStarted, exitCode: procExitCode, stdout: out.text,
                stderr: errOut.text, timedOut: timedOut, command: askedCommand }
    var at = Date.now()
    asking = false
    var ps = peers()
    for (var i = 0; i < ps.length; i++)
      if (ps[i] && typeof ps[i].receive === "function") ps[i].receive(run, at)
  }

  function receive(run, at) {
    root.now = Date.now()
    // Asked with a command this setting no longer names: not its answer.
    if (run.command !== root.fleetdoctor) {
      wanted = true
      return
    }
    root.lastRun = run
    root.answeredAt = at
  }

  // A copy that comes later (a monitor plugged in) shows the latest answer.
  function adopt() {
    var ps = peers(), best = null
    for (var i = 0; i < ps.length; i++)
      if (ps[i] !== root && ps[i] && ps[i].lastRun && (!best || ps[i].answeredAt > best.answeredAt)) best = ps[i]
    if (best) receive(best.lastRun, best.answeredAt)
  }

  function leader() {
    return peers()[0] === root
  }

  function tick() {
    if (!ready) return
    root.now = Date.now()
    if (wanted && ask()) wanted = false
    else if (leader() && !peerAsking() && View.due(lastAsk(), root.now, root.refreshSec)) ask()
  }

  function run(line) {
    if (!root.bar || !line) return
    root.close()
    root.bar.run(line)
  }

  function fix(f) { run(View.fixLine(root.fleetdoctor, f.id)) }
  function diff(f) { run(View.diffLine(root.fleetdoctor, f.id)) }
  function report() { run(View.reportLine(root.fleetdoctor, root.showAll)) }
  function edit() { run(View.editLine(root.fleetdoctor)) }

  readonly property string caption: {
    if (anyAsking) return "Asking…"
    if (!view) return wanted ? "Asks at " + View.clock(View.nextAsk(lastAsk())) : ""
    return view.header + " · asked " + View.when(answeredAt, now)
  }

  readonly property string refreshTip: {
    var next = View.nextAsk(lastAsk())
    if (anyAsking) return "Asking fleetdoctor now"
    if (next > now) return "Ask again (r): at " + View.clock(next) + ", 30 seconds after the last ask"
    return "Ask again (r)"
  }

  // Muted text as see-through bar foreground, so it recedes on light and dark
  // themes alike.
  function dim(alpha) {
    return Qt.rgba(root.barForeground.r, root.barForeground.g, root.barForeground.b, alpha)
  }

  function levelColor(level) {
    if (level === "bad") return Commons.Color.urgent
    if (level === "warn") return root.warnColor
    if (level === "ok") return root.dim(0.7)
    return root.dim(0.5)
  }

  // Warnings in the theme's orange (or yellow), which the shell's palette
  // lacks; its accent can be any hue, red included. Read by the view.
  property color warnColor: Commons.Color.accent

  function loadWarnColor(raw) {
    root.warnColor = View.warnColor(raw) || Commons.Color.accent
  }

  onOpenedChanged: if (opened && ready) ask()
  onSettingsChanged: if (completed) ready = true
  onReadyChanged: if (ready) Qt.callLater(root.tick)
  onFleetdoctorChanged: {
    if (!ready) return
    lastRun = null
    askSoon()
  }
  Component.onCompleted: {
    completed = true
    adopt()
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  IpcHandler {
    target: root.ipcTarget
    function open(): void { root.open() }
    function close(): void { root.close() }
    function toggle(): void { root.toggle() }
    // Ask again, now or once the floor lets; every monitor shows the answer.
    function refresh(): void { root.askSoon() }
    // Left and fixed findings too, or not, as `fleetdoctor --all`.
    function all(): void { root.showAll = !root.showAll }
  }

  // `fleetdoctor --json`, the widget's only process. Both streams finish and
  // exited fires before running drops, so finish() sees the whole answer.
  Process {
    id: proc
    onStarted: root.procStarted = true
    onExited: function(exitCode) { root.procExitCode = exitCode }
    onRunningChanged: if (!running) root.finish()
    stdout: StdioCollector { id: out; waitForEnd: true }
    stderr: StdioCollector { id: errOut; waitForEnd: true }
  }

  // A hung call (an ssh that never answers) is stopped and shown as an error,
  // so an old answer never stays on show as if it were current. timeout in
  // askArgv stops it at ASK_LIMIT, with its whole process group; this is the
  // backstop, should timeout not have ended by then. running = false sends
  // TERM to timeout, which passes it to the group.
  Timer {
    interval: (View.ASK_LIMIT + View.KILL_AFTER + 5) * 1000
    running: root.asking
    onTriggered: {
      root.timedOut = true
      proc.running = false
    }
  }

  // Cheap, and asks only when due: by the leader at refreshSec, or one wanted.
  Timer {
    interval: 5000
    running: true
    repeat: true
    onTriggered: root.tick()
  }


  FileView {
    id: themeColors
    path: Commons.Color.currentThemePath + "/colors.toml"
    printErrors: false
    onLoaded: root.loadWarnColor(text())
    onLoadFailed: root.loadWarnColor("")
  }

  // A theme switch reaches the shell's palette over IPC, without a file
  // change to watch; read the new theme when the palette changes.
  Connections {
    target: Commons.Color
    function onAccentChanged() { themeColors.reload() }
    function onUrgentChanged() { themeColors.reload() }
    function onBackgroundChanged() { themeColors.reload() }
  }

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    // The count of findings, ? when something is not known, ! when fleetdoctor
    // could not be asked. None on a vertical bar: no room, and the tooltip
    // says it. The mark goes in labelText where the shell has it (from Omarchy
    // 4.5.0), so the glyph keeps its size; an older shell draws it in text.
    readonly property string mark: vertical || !root.view ? "" : root.view.mark
    readonly property bool hasLabel: "labelText" in button
    text: mark !== "" && !hasLabel ? View.ICON.doctor + " " + mark : View.ICON.doctor
    Component.onCompleted: {
      if (hasLabel) button.labelText = Qt.binding(function() { return button.mark })
    }
    slotSize: Style.bar.iconSlot * (mark !== "" ? 1.1 + 0.5 * mark.length : 1)
    active: root.level !== "quiet" || !root.view
    activeColor: root.level === "bad" ? Commons.Color.urgent : root.warnColor
    // Dim only when fleetdoctor exited 0 and its JSON says every machine is
    // clean (rule 1). Before the first answer it is lit, never quiet.
    dimmed: !!root.view && root.view.clean
    tooltipText: root.opened ? "" : (root.view ? root.view.tooltip
      : root.anyAsking ? "Fleet doctor: asking…" : "Fleet doctor: not asked yet")
    onPressed: function(b) {
      if (b === Qt.RightButton) root.report()
      else if (b === Qt.MiddleButton) root.askSoon()
      else root.toggle()
    }
  }

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: keyCatcher
    contentWidth: panel.fittedContentWidth(Style.space(440))
    contentHeight: panel.fittedContentHeight(content.implicitHeight)

    PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }
      onTextKey: function(t) {
        if (t === "r") root.askSoon()
        else if (t === "a") root.showAll = !root.showAll
      }

      Column {
        id: content
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.top: parent.top
        spacing: Style.space(10)
        readonly property real chromeHeight: hero.implicitHeight + footerRule.height
          + footer.implicitHeight + 3 * spacing

        // ---------- Hero: icon · title and when · actions ----------
        RowLayout {
          id: hero
          width: parent.width
          spacing: Style.space(12)

          Text {
            textFormat: Text.PlainText
            text: View.ICON.doctor
            color: root.level === "quiet" && root.view ? root.barForeground : root.levelColor(root.level === "quiet" ? "warn" : root.level)
            font.family: root.bar.fontFamily
            font.pixelSize: Style.font.display
          }

          Column {
            Layout.fillWidth: true
            spacing: Style.space(2)

            Text {
              textFormat: Text.PlainText
              text: "Fleet doctor"
              color: root.barForeground
              font.family: root.bar.fontFamily
              font.pixelSize: Style.font.title
              font.bold: true
            }

            Text {
              textFormat: Text.PlainText
              text: root.caption.toUpperCase()
              color: root.dim(0.6)
              font.family: root.bar.fontFamily
              font.pixelSize: Style.font.caption
              font.bold: true
              font.letterSpacing: 1.2
              elide: Text.ElideRight
              width: parent.width
            }
          }

          PanelActionButton {
            iconText: View.ICON.refresh
            tooltipText: root.refreshTip
            foreground: root.barForeground
            fontFamily: root.bar.fontFamily
            enabled: !root.anyAsking
            onClicked: root.askSoon()
          }

          PanelActionButton {
            iconText: View.ICON.terminal
            tooltipText: root.showAll ? "fleetdoctor --all in a terminal" : "fleetdoctor in a terminal"
            foreground: root.barForeground
            fontFamily: root.bar.fontFamily
            onClicked: root.report()
          }
        }

        Flickable {
          id: flick
          width: parent.width
          height: Math.min(body.implicitHeight, Math.max(Style.space(120),
            panel.availableCardHeight - panel.verticalContentInset - content.chromeHeight))
          contentHeight: body.implicitHeight
          clip: true
          boundsBehavior: Flickable.StopAtBounds

          Column {
            id: body
            width: flick.width
            spacing: Style.space(10)
            // The last answer while a new one is asked for: faded, as it may
            // be out of date.
            opacity: root.anyAsking && root.view ? 0.5 : 1
            Behavior on opacity { NumberAnimation { duration: Style.duration(150); easing.type: Easing.OutCubic } }

            // ---------- Not found, the call failed, or an answer that does not read ----------
            Column {
              visible: !!root.view && root.view.kind !== "results"
              width: parent.width
              spacing: Style.space(4)

              Text {
                width: parent.width
                textFormat: Text.PlainText
                text: root.view ? root.view.reason : ""
                wrapMode: Text.Wrap
                color: root.levelColor(root.level)
                font.family: root.bar.fontFamily
                font.pixelSize: Style.font.body
                font.bold: true
              }

              Repeater {
                model: root.view ? root.view.detail : []
                delegate: Text {
                  required property var modelData
                  width: body.width
                  textFormat: Text.PlainText
                  text: modelData
                  wrapMode: Text.WrapAnywhere
                  color: root.dim(0.75)
                  font.family: root.bar.fontFamily
                  font.pixelSize: Style.font.bodySmall
                }
              }
            }

            Text {
              visible: !root.view
              width: parent.width
              textFormat: Text.PlainText
              text: root.anyAsking ? "Asking fleetdoctor…" : "Not asked yet."
              color: root.dim(0.7)
              font.family: root.bar.fontFamily
              font.pixelSize: Style.font.bodySmall
            }

            // ---------- Stale, and an exit code the JSON does not agree with ----------
            Repeater {
              model: root.view ? root.view.notices : []
              delegate: Text {
                required property var modelData
                width: body.width
                textFormat: Text.PlainText
                text: modelData.text
                wrapMode: Text.Wrap
                color: root.levelColor(modelData.level)
                font.family: root.bar.fontFamily
                font.pixelSize: Style.font.body
                font.bold: true
              }
            }

            // ---------- One block per machine: its state, findings and unknowns ----------
            Repeater {
              model: root.view ? root.view.machines : []

              delegate: Column {
                id: machine
                required property var modelData
                width: body.width
                spacing: Style.space(4)

                RowLayout {
                  width: parent.width
                  spacing: Style.space(8)

                  Text {
                    textFormat: Text.PlainText
                    text: machine.modelData.name
                    color: root.barForeground
                    font.family: root.bar.fontFamily
                    font.pixelSize: Style.font.body
                    font.bold: true
                  }

                  Text {
                    Layout.fillWidth: true
                    textFormat: Text.PlainText
                    text: machine.modelData.word
                    color: root.levelColor(machine.modelData.level)
                    font.family: root.bar.fontFamily
                    font.pixelSize: Style.font.body
                    font.bold: !machine.modelData.clean
                    elide: Text.ElideRight
                  }
                }

                Text {
                  visible: machine.modelData.error !== ""
                  width: parent.width
                  textFormat: Text.PlainText
                  text: machine.modelData.error
                  wrapMode: Text.WrapAnywhere
                  color: root.dim(0.75)
                  font.family: root.bar.fontFamily
                  font.pixelSize: Style.font.bodySmall
                }

                Repeater {
                  model: machine.modelData.unknowns
                  delegate: Text {
                    required property var modelData
                    width: machine.width
                    textFormat: Text.PlainText
                    text: "unknown " + modelData.check + ": " + modelData.reason
                    wrapMode: Text.Wrap
                    color: root.warnColor
                    font.family: root.bar.fontFamily
                    font.pixelSize: Style.font.bodySmall
                  }
                }

                Repeater {
                  model: machine.modelData.findings
                  delegate: findingBlock
                }
              }
            }

            // ---------- Findings across machines the view could not place under each machine:
            // from an older fleetdoctor, with no `machines`, or naming a machine the answer does not list ----------
            Text {
              visible: !!root.view && root.view.across.length > 0
              textFormat: Text.PlainText
              text: "across machines"
              color: root.barForeground
              font.family: root.bar.fontFamily
              font.pixelSize: Style.font.body
              font.bold: true
            }

            Repeater {
              model: root.view ? root.view.across : []
              delegate: findingBlock
            }
          }
        }

        PanelSeparator { id: footerRule; foreground: root.barForeground }

        // ---------- Footer: left and fixed findings · the config ----------
        RowLayout {
          id: footer
          width: parent.width
          spacing: Style.space(4)

          Button {
            visible: !!root.view && root.view.hidden > 0
            iconText: root.showAll ? View.ICON.hide : View.ICON.show
            text: root.showAll ? "Hide left and fixed" : "Show left and fixed (" + (root.view ? root.view.hidden : 0) + ")"
            tooltipText: "Findings left on purpose, or fixed since the last run, as fleetdoctor --all shows them (a)"
            foreground: root.barForeground
            fontFamily: root.bar.fontFamily
            fontSize: Style.font.bodySmall
            onClicked: root.showAll = !root.showAll
          }

          Item { Layout.fillWidth: true }

          Button {
            iconText: View.ICON.edit
            text: "Config"
            tooltipText: "fleetdoctor edit, in a terminal: on a viewer, the main machine's config"
            foreground: root.barForeground
            fontFamily: root.bar.fontFamily
            fontSize: Style.font.bodySmall
            onClicked: root.edit()
          }
        }
      }
    }
  }

  // One finding: its id and mark, which other machines it is on when it is
  // across machines, the summary, its fixes, since when, and Diff and Fix,
  // which open a terminal running fleetdoctor. Nothing here changes anything.
  Component {
    id: findingBlock

    Rectangle {
      id: finding
      required property var modelData
      width: body.width
      implicitHeight: findingColumn.implicitHeight + Style.space(10)
      radius: Style.cornerRadius
      color: root.dim(0.05)

      Column {
        id: findingColumn
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.verticalCenter: parent.verticalCenter
        anchors.leftMargin: Style.space(8)
        anchors.rightMargin: Style.space(4)
        spacing: Style.space(2)

        RowLayout {
          width: parent.width
          spacing: Style.space(6)

          Text {
            visible: finding.modelData.mark !== ""
            textFormat: Text.PlainText
            text: finding.modelData.mark
            color: root.levelColor(finding.modelData.level === "none" ? "ok" : finding.modelData.level)
            font.family: root.bar.fontFamily
            font.pixelSize: Style.font.bodySmall
            font.bold: true
          }

          Text {
            Layout.fillWidth: true
            textFormat: Text.PlainText
            text: finding.modelData.idText
            color: root.dim(0.6)
            font.family: root.bar.fontFamily
            font.pixelSize: Style.font.caption
            elide: Text.ElideMiddle
          }

          PanelActionButton {
            visible: finding.modelData.canDiff
            iconText: View.ICON.diff
            tooltipText: "What the fix would change: fleetdoctor diff, in a terminal"
            foreground: root.barForeground
            fontFamily: root.bar.fontFamily
            onClicked: root.diff(finding.modelData)
          }

          PanelActionButton {
            visible: finding.modelData.canFix
            iconText: View.ICON.fix
            tooltipText: "fleetdoctor fix, in a terminal: it asks there before it changes anything"
            foreground: root.barForeground
            fontFamily: root.bar.fontFamily
            onClicked: root.fix(finding.modelData)
          }
        }

        Text {
          visible: finding.modelData.across !== ""
          width: parent.width
          textFormat: Text.PlainText
          text: finding.modelData.across
          wrapMode: Text.Wrap
          color: root.dim(0.6)
          font.family: root.bar.fontFamily
          font.pixelSize: Style.font.caption
          font.bold: true
        }

        Text {
          width: parent.width
          textFormat: Text.PlainText
          text: finding.modelData.summary
          wrapMode: Text.Wrap
          color: finding.modelData.drift ? root.barForeground : root.dim(0.6)
          font.family: root.bar.fontFamily
          font.pixelSize: Style.font.bodySmall
        }

        Repeater {
          model: finding.modelData.fixes
          delegate: Text {
            required property var modelData
            width: findingColumn.width
            textFormat: Text.PlainText
            text: modelData
            wrapMode: Text.Wrap
            color: root.dim(0.6)
            font.family: root.bar.fontFamily
            font.pixelSize: Style.font.caption
          }
        }

        Text {
          visible: finding.modelData.since !== ""
          textFormat: Text.PlainText
          text: finding.modelData.since
          color: root.dim(0.45)
          font.family: root.bar.fontFamily
          font.pixelSize: Style.font.caption
        }
      }
    }
  }
}
