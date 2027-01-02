"""
What the Mac and Windows shells share: the menu (as a platform-neutral model
each shell draws natively), the prefs the panel draws with, module control and
the update check. shell_mac.py and shell_win.py subclass ShellBase.
"""

import json
import logging
import re
import threading
import time
import urllib.request

import runtime
import settings
from version import __version__, RELEASES_REPO

log = logging.getLogger("desktop.shell")


# Names as the web UI shows them (web/templates/base.html PLUGIN_NAMES)
PLUGIN_NAMES = {
    "clock_weather": "Clock & Weather", "flight_tracker": "Flight Tracker",
    "specific_flight_tracker": "Specific Flight Tracker", "stock_ticker": "Stock Ticker",
    "snow_report": "Snow Report", "sports": "Sports", "world_daylight": "World Daylight",
    "ap_news": "Breaking News", "event_countdown": "Event Countdown",
    "transit": "Transit Arrivals/Departures", "world_clock": "World Clock",
    "now_playing": "Now Playing", "system_stats": "System Stats", "ai_usage": "AI Usage",
    "calendar": "Calendar", "airport_heatmap": "Airport Heatmap", "maze": "Maze",
}
HIDDEN_PLUGINS = set()                      # modules left out of the Show Module menu

# The one-time tip window: on a later start (not the first one after setup), once the
# app has been in use this long, so people have had a chance to enjoy it first
TIP_AFTER_SECS = 24 * 3600
TIP_DELAY_SECS = 8                          # after startup, so it doesn't fight the panel window


def plugin_name(pid):
    return PLUGIN_NAMES.get(pid) or pid.replace("_", " ").title()


class Item:
    """One menu entry. `submenu` is a list of Items (None in it = separator)."""

    __slots__ = ("title", "action", "checked", "enabled", "key", "submenu", "default")

    def __init__(self, title, action=None, checked=False, enabled=True, key="", submenu=None, default=False):
        self.title, self.action, self.checked, self.enabled = title, action, checked, enabled
        self.key, self.submenu, self.default = key, submenu, default


SEP = None


class ShellBase:
    # Wording that differs per platform (the window-mode names)
    MODE_TITLES = {"window": "Window + Menu Bar Icon", "menubar": "Menu Bar Only"}
    INSTALLER_SUFFIX = ".dmg"                    # release asset the update check links to

    def __init__(self, base_url, pm=None, setup_mode=False, lan_url=None):
        self.base_url = base_url
        self.lan_url = lan_url
        self.pm = pm
        self.setup_mode = setup_mode
        self.prefs = settings.load()
        self.panel = None
        self.settings_win = None
        self._quitting = False
        self._update = None                      # {"version", "url"} once a newer release is found
        self._tip_win = None
        self._checking = False                   # a menu-started update check is running

    # --- per-platform hooks ------------------------------------------

    def panel_visible(self) -> bool:
        raise NotImplementedError

    def toggle_panel(self):
        raise NotImplementedError

    def show_panel(self):
        raise NotImplementedError

    def toggle_fullscreen(self):
        raise NotImplementedError

    def open_settings(self, path="/config"):
        raise NotImplementedError

    def quit(self):
        raise NotImplementedError

    def alert(self, message, update=None):
        raise NotImplementedError

    # --- menu -----------------------------------------------------------

    def menu_model(self):
        """The ✈ menu (and the panel's right-click menu), rebuilt each time it opens."""
        p = self.prefs
        m = []
        if self.setup_mode:
            m.append(Item("Show Setup…", self.open_settings, default=True))
        else:
            m.append(Item("Hide Panel" if self.panel_visible() else "Show Panel", self.toggle_panel, default=True))
            m.append(Item("Settings…", lambda: self.open_settings("/config"), key=","))
            m.append(Item("Dashboard…", lambda: self.open_settings("/")))
            m.append(SEP)

            if self.pm:
                status = self.pm.get_status()
                held, active = status.get("held"), status.get("active_plugin")
                modules = [Item("Return to Rotation", self._return_to_rotation, checked=not held), SEP]
                for pid in sorted(self.pm._plugins, key=plugin_name):
                    if pid not in HIDDEN_PLUGINS:
                        modules.append(Item(plugin_name(pid), lambda pid=pid: self._show_module(pid),
                                            checked=pid == held))
                m.append(Item("Show Module", submenu=modules))
                if active:
                    m.append(Item(f"Now showing: {plugin_name(active)}", enabled=False))
                m.append(SEP)

            m.append(Item("Window Mode", submenu=[
                Item(title, lambda v=value: self.set_prefs(window_mode=v), checked=p["window_mode"] == value)
                for value, title in self.MODE_TITLES.items()]))
            m.append(Item("Panel Position", submenu=[
                Item(title, lambda v=value: self.set_prefs(level=v), checked=p["level"] == value)
                for value, title in (("normal", "Normal Window"), ("floating", "Always on Top"),
                                     ("desktop", "On the Desktop (behind windows)"))]))
            m.append(Item("Style", submenu=self._style_model(p)))
            m.append(Item("Full Screen", self.toggle_fullscreen))
            m.append(SEP)
            m.append(Item("Open in Browser", lambda: runtime.open_path(self.base_url)))
            m.append(Item("Support Flight Clock ♥", self.open_tip_window))

        if self._update:
            m.append(Item(f"Update Available: {self._update['version']}…",
                          lambda: runtime.open_path(self._update["url"])))
        else:
            m.append(Item("Check for Updates…", lambda: threading.Thread(
                target=self._check_for_updates, args=(True,), daemon=True).start()))
        m.append(Item(f"Flight Clock {__version__}", enabled=False))
        m.append(SEP)
        m.append(Item("Quit Flight Clock", self.quit, key="q"))
        return m

    def _style_model(self, p):
        """Style ▸ screen, case, case colour, and the options of each."""
        s = [Item(title, lambda v=value: self.set_prefs(screen=v), checked=p["screen"] == value)
             for value, title in settings.SCREENS.items()]
        s.append(SEP)
        s += [Item(case["name"], lambda v=value: self.set_prefs(case=v), checked=p["case"] == value)
              for value, case in settings.CASES.items()]
        colors = settings.CASES[p["case"]]["colors"]
        if colors:
            current = settings.case_color(p)
            s.append(Item("Colour", submenu=[
                Item(title, lambda v=value: self.set_prefs(case_color=v), checked=current == value)
                for value, title in colors.items()]))
        s.append(SEP)
        if p["screen"] == "led":
            s += [Item(title, lambda v=value: self.set_prefs(led_style=v), checked=p["led_style"] == value)
                  for value, title in (("round", "Round LEDs"), ("square", "Square LEDs"), ("sharp", "Sharp Pixels"))]
            s.append(Item("Glow", lambda: self.set_prefs(glow=not p["glow"]), checked=p["glow"]))
        if p["screen"] == "flipboard":
            s.append(Item("Flip Sound", lambda: self.set_prefs(flip_sound=not p["flip_sound"]), checked=p["flip_sound"]))
        if p["case"] == "none":
            s.append(Item("Bezel", lambda: self.set_prefs(bezel=not p["bezel"]), checked=p["bezel"]))
        return s

    @staticmethod
    def run_action(action):
        try:
            action()
        except Exception:
            log.exception("[shell] menu action failed")

    # --- prefs ----------------------------------------------------------

    def look(self) -> dict:
        """The prefs the panel page draws with (window.applyPrefs)."""
        p = self.prefs
        return {**{k: p[k] for k in ("screen", "case", "flip_sound", "led_style", "bezel", "glow")},
                "case_color": settings.case_color(p)}

    def push_look(self):
        """Tell the panel page about new prefs. evaluate_js waits for the page's answer, which
        needs the GUI thread, and menu clicks run *on* the GUI thread: calling it inline from a
        menu action deadlocks the app. So it always runs on a worker thread."""
        if not self.panel:
            return
        script = f"window.applyPrefs && window.applyPrefs({json.dumps(self.look())})"

        def push():
            try:
                self.panel.evaluate_js(script)
            except Exception:
                pass
        threading.Thread(target=push, daemon=True, name="push-look").start()

    # --- the one-time tip window ------------------------------------------

    def note_launch(self):
        """Count normal starts (the setup wizard's own run doesn't count)."""
        if self.setup_mode:
            return
        p = self.prefs
        changes = {"launches": int(p.get("launches") or 0) + 1}
        if not p.get("first_launch_at"):
            changes["first_launch_at"] = int(time.time())
        self.prefs = settings.update(changes)

    def tip_due(self) -> bool:
        p = self.prefs
        first = p.get("first_launch_at") or time.time()
        return (not self.setup_mode and not p.get("tip_asked") and int(p.get("launches") or 0) >= 2
                and time.time() - first >= TIP_AFTER_SECS)

    def maybe_ask_for_tip(self):
        """Call once at startup, after note_launch(): opens the tip window if it's time. Once only."""
        if not self.tip_due():
            return
        self.prefs = settings.update({"tip_asked": True})
        timer = threading.Timer(TIP_DELAY_SECS, self.open_tip_window)
        timer.daemon = True
        timer.start()

    def open_tip_window(self):
        """The "Enjoying Flight Clock?" window (desktop/panel/thanks.html); also the menu's
        Support Flight Clock item. pywebview windows are created off the GUI thread."""
        if self._tip_win is not None:
            try:
                self._tip_win.show()
                self._tip_win.restore()
                return
            except Exception:
                self._tip_win = None

        def make():
            import webview
            log.info("[shell] opening the tip window")
            win = webview.create_window("Enjoying Flight Clock?", f"{self.base_url}/desktop/thanks",
                                        width=440, height=640, resizable=False)
            self._tip_win = win
            win.events.closed += lambda *a: setattr(self, "_tip_win", None)
            self._bring_to_front()
        threading.Thread(target=make, daemon=True, name="tip-window").start()

    def close_tip_window(self):
        win, self._tip_win = self._tip_win, None
        if win is not None:
            try:
                win.destroy()                    # pywebview: safe from any thread
            except Exception:
                pass

    def _bring_to_front(self):
        """A new window appears in front (the Mac shell activates the app)."""

    # --- control --------------------------------------------------------

    def _show_module(self, pid):
        if self.pm:
            self.pm.force_plugin(pid, pin=True)
            if not self.panel_visible():
                self.show_panel()

    def _return_to_rotation(self):
        if self.pm:
            self.pm.release_hold()

    def relaunch(self):
        """Restart the app (after the setup wizard, or Restart Application in the web UI)."""
        runtime.spawn_relaunch()
        self.quit()

    # --- updates --------------------------------------------------------

    def start_update_checks(self):
        """core-src utilities/update_check does the schedule (about once a day), the settings
        pages' banner; the shell supplies the release lookup and its own notice."""
        from utilities import update_check
        update_check.set_checker(self._find_release, on_new=self._on_new_update)
        if not self.setup_mode:
            update_check.start()

    def _find_release(self):
        """The newest GitHub release if it's newer than this copy: {"version", "url" (the
        installer for this computer), "changes" (from its notes)}, else None. Raises when GitHub can't be reached."""
        req = urllib.request.Request(
            f"https://api.github.com/repos/{RELEASES_REPO}/releases/latest",
            headers={"Accept": "application/vnd.github+json", "User-Agent": f"FlightClock/{__version__}"})
        with urllib.request.urlopen(req, timeout=10) as r:
            rel = json.load(r)
        latest = str(rel.get("tag_name", "")).lstrip("v")
        if not latest or version_tuple(latest) <= version_tuple(__version__):
            return None
        asset = next((a["browser_download_url"] for a in rel.get("assets", [])
                      if a.get("name", "").endswith(self.INSTALLER_SUFFIX)), None)
        return {"version": latest, "url": asset or rel.get("html_url"),
                "changes": release_changes(rel.get("body"))}

    def _on_new_update(self, info):
        """A newer version turned up (once per version, across restarts): the menu item, and
        an alert unless the person is already checking from the menu (that shows its own)."""
        self._update = {k: info.get(k) for k in ("version", "url", "changes")}
        if not self._checking:
            self.alert(f"Flight Clock {info['version']} is available.", self._update)

    def _check_for_updates(self, interactive=False):
        """The menu's Check for Updates…"""
        from utilities import update_check
        self._checking = interactive
        try:
            info = update_check.check_now()
        finally:
            self._checking = False
        if info.get("available"):
            self._update = {k: info.get(k) for k in ("version", "url", "changes")}
            message = f"Flight Clock {info['version']} is available."
        elif info.get("error"):
            message = "Couldn't check for updates right now."
        else:
            message = f"You're up to date (Flight Clock {__version__})."
        if interactive:
            self.alert(message, self._update if info.get("available") else None)


def whats_new(update) -> str:
    """The update alert's list of changes, or "" when there are none."""
    changes = (update or {}).get("changes")
    return "What's new:\n" + "\n".join(f"• {c}" for c in changes) if changes else ""


def release_changes(body, limit=6) -> list:
    """What's new, from a release's notes (Markdown) as short plain lines: the first sentence of
    each bullet, and headings that name something ("New: Airport Heatmap"). Stops at Downloads."""
    out = []
    for line in (body or "").splitlines():
        line = line.strip()
        bullet = re.match(r"[-*+]\s+(.*)", line)
        heading = re.fullmatch(r"\*\*(.+?)\*\*|#+\s*(.+)", line)
        if not (bullet or heading):
            continue
        text = bullet.group(1) if bullet else heading.group(1) or heading.group(2)
        text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)               # pictures
        text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)          # links → their text
        text = re.sub(r"\*\*|`", "", text).strip()
        if heading:
            if text.lower().startswith("download"):
                break
            if ": " not in text:                                       # just "Improved", "Changed"
                continue
        text = re.split(r"(?<=[.!])\s", text, maxsplit=1)[0].rstrip(".")
        if len(text) > 140:
            text = text[:139].rsplit(" ", 1)[0] + "…"
        if text:
            out.append(text)
    return out[:limit]


def version_tuple(v):
    out = []
    for part in v.split("."):
        digits = "".join(ch for ch in part if ch.isdigit())
        out.append(int(digits or 0))
    return tuple(out)
