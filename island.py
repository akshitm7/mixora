"""The island: a small pill at the top of the screen with the current song, for when you're not looking at Mixora.

Two ways, chosen in Customize: only while Mixora is minimised ('mini'), or also whenever you're in another
program and music is loaded ('away'). It steps aside for anything full screen.
"""
import ctypes
import threading
import time
from ctypes import wintypes

import webview

SMALL = (360, 52, 26)   # width, height, corner radius (before screen scaling)
LARGE = (420, 156, 44)

TOPMOST = -1
NOACTIVATE, SHOWWINDOW = 0x0010, 0x0040
EXSTYLE, TOOLWINDOW, NEVER_FOCUS = -20, 0x00000080, 0x08000000
RESTORE, NEAREST_MONITOR = 9, 2
MODES = ('mini', 'away', 'off')
# How Windows 11 decorates a window: (attribute, value) to square corners, no border, no backdrop material.
PLAIN = ((33, 1), (34, 0xFFFFFFFE), (38, 1))
BUSY_STATES = (2, 3, 4)  # full-screen program, full-screen game, presentation


class MonitorInfo(ctypes.Structure):
    _fields_ = [('size', wintypes.DWORD), ('monitor', wintypes.RECT), ('work', wintypes.RECT), ('flags', wintypes.DWORD)]


user32, gdi32 = ctypes.windll.user32, ctypes.windll.gdi32
user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int, wintypes.UINT]
user32.SetWindowRgn.argtypes = [wintypes.HWND, wintypes.HRGN, wintypes.BOOL]
user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
user32.MonitorFromWindow.restype = wintypes.HMONITOR
user32.GetMonitorInfoW.argtypes = [wintypes.HMONITOR, ctypes.POINTER(MonitorInfo)]
user32.GetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int]
user32.SetWindowLongW.argtypes = [wintypes.HWND, ctypes.c_int, ctypes.c_long]
user32.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
gdi32.CreateRoundRectRgn.restype = wintypes.HRGN
user32.GetForegroundWindow.restype = wintypes.HWND
user32.SetForegroundWindow.argtypes = [wintypes.HWND]
user32.IsIconic.argtypes = [wintypes.HWND]


def handle(window):
    return window.native.Handle.ToInt64()


def undecorate(hwnd):
    """Stop Windows drawing anything of its own around the island: what's left of its grey
    corners and outline ignores the rounded shape."""
    for attribute, value in PLAIN:
        ctypes.windll.dwmapi.DwmSetWindowAttribute(wintypes.HWND(hwnd), attribute, ctypes.byref(wintypes.DWORD(value)), 4)


def full_screen():
    """Is something full screen (a film, a game, a slideshow)? The island must not sit on it."""
    state = ctypes.c_int()
    ctypes.windll.shell32.SHQueryUserNotificationState(ctypes.byref(state))
    return state.value in BUSY_STATES


class Api:
    """What the island's page may ask for. Names starting with _ stay private."""

    def __init__(self, island):
        self._island = island

    def expand(self, on):
        self._island.expand(bool(on))

    def open(self):
        self._island.open_main()

    def dismiss(self):
        self._island.dismiss()

    def mode(self, mode):
        self._island.set_mode(mode)


class Island:
    def __init__(self, main, url, has_music):
        self.main = main
        self.has_music = has_music
        self.mode = 'away'
        self.shown = False
        self.large = False
        self._dismissed = False  # closed with its ×: stay away until Mixora has been used again
        self._away = 0           # checks in a row that wanted it, so a passing click doesn't flash it
        self._spot = None  # (centre x, top) once it has been on screen, so a dragged island stays put
        self._lock = threading.RLock()
        self._stop = threading.Event()
        # shadow=False: the window shadow shows as grey patches behind the rounded corners.
        self.window = webview.create_window(
            'Mixora island', url, width=SMALL[0], height=SMALL[1], min_size=(1, 1), frameless=True,
            easy_drag=False, on_top=True, hidden=True, shadow=False, background_color='#000000', js_api=Api(self))
        main.events.shown += self._start
        main.events.closed += self.close

    def _start(self, *_):
        threading.Thread(target=self._watch, daemon=True).start()

    def _watch(self):
        self._stop.wait(2)  # let both windows finish opening
        while not self._stop.is_set():
            try:
                self.update()
            except Exception as e:  # never let one bad look end the watching
                print(f'Mixora: island: {e!r}', flush=True)
            self._stop.wait(.3)

    def wanted(self):
        main = handle(self.main)
        minimised = bool(user32.IsIconic(main))
        front = user32.GetForegroundWindow()
        if front == main and not minimised:
            self._dismissed = False
            return False
        if self.mode == 'off' or self._dismissed or full_screen():
            return False
        if minimised:
            return True
        if self.mode != 'away' or (self.shown and front == handle(self.window)):
            return self.shown and self.mode == 'away'
        return self.has_music()

    def update(self):
        with self._lock:
            want = self.wanted()
            self._away = self._away + 1 if want else 0
            if want and not self.shown and self._away >= 2:
                self.show()
            elif not want and self.shown:
                self.hide()

    def set_mode(self, mode):
        self.mode = mode if mode in MODES else 'away'

    def dismiss(self):
        self._dismissed = True
        self.hide()

    def _rect(self):
        rect = wintypes.RECT()
        user32.GetWindowRect(handle(self.window), ctypes.byref(rect))
        return rect

    def _home(self):
        """Top centre of the screen Mixora is on."""
        info = MonitorInfo(size=ctypes.sizeof(MonitorInfo))
        user32.GetMonitorInfoW(user32.MonitorFromWindow(handle(self.main), NEAREST_MONITOR), ctypes.byref(info))
        return (info.work.left + info.work.right) // 2, info.work.top + 8

    def _place(self, width, height, radius):
        """Size, position and round the window. Sizes are in real screen pixels."""
        hwnd = handle(self.window)
        x, top = self._spot
        user32.SetWindowPos(hwnd, TOPMOST, x - width // 2, top, width, height, NOACTIVATE | SHOWWINDOW)
        user32.SetWindowRgn(hwnd, gdi32.CreateRoundRectRgn(0, 0, width + 1, height + 1, radius * 2, radius * 2), True)

    def _scaled(self, size):
        scale = user32.GetDpiForWindow(handle(self.window)) / 96
        return [round(v * scale) for v in size]

    def enable(self, on):
        self.enabled = on
        if not on:
            self.hide()

    def show(self):
        with self._lock:
            hwnd = handle(self.window)
            # No taskbar button, and clicking it leaves the keyboard with whatever you're working in.
            user32.SetWindowLongW(hwnd, EXSTYLE, user32.GetWindowLongW(hwnd, EXSTYLE) | TOOLWINDOW | NEVER_FOCUS)
            if self._spot is None:
                self._spot = self._home()
            undecorate(hwnd)
            front = user32.GetForegroundWindow()
            self.window.show()
            undecorate(hwnd)  # showing it can switch the backdrop back on
            self.large = False
            self._place(*self._scaled(SMALL))
            user32.SetForegroundWindow(front)
            self.shown = True
        self._tell()

    def hide(self):
        if not self.shown:
            return
        with self._lock:
            self._remember()
            self.window.hide()
            self.shown = False
        self._tell()

    def _remember(self):
        rect = self._rect()
        self._spot = (rect.left + rect.right) // 2, rect.top

    def _tell(self):
        """The page only watches the music while it can be seen."""
        self.window.evaluate_js(f'window.setShown && window.setShown({str(self.shown).lower()})')

    def expand(self, on):
        with self._lock:
            if not self.shown or on == self.large:
                return
            self.large = on
            self._remember()
            rect = self._rect()
            start = (rect.right - rect.left, rect.bottom - rect.top, self._scaled(SMALL if on else LARGE)[2])
            end = self._scaled(LARGE if on else SMALL)
            steps = 10
            for i in range(1, steps + 1):
                t = 1 - (1 - i / steps) ** 3  # quick at first, settling at the end
                self._place(*(round(a + (b - a) * t) for a, b in zip(start, end)))
                time.sleep(.012)

    def open_main(self):
        self.hide()
        hwnd = handle(self.main)
        user32.ShowWindow(hwnd, RESTORE)
        user32.SetForegroundWindow(hwnd)

    def close(self, *_):
        self._stop.set()
        self.shown = False
        self.window.destroy()
