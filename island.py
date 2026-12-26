"""The island: a small pill at the top of the screen with the current song, shown while Mixora is minimised."""
import ctypes
import threading
import time
from ctypes import wintypes

import webview

SMALL = (340, 52, 26)   # width, height, corner radius (before screen scaling)
LARGE = (420, 156, 30)

TOPMOST = -1
NOACTIVATE, SHOWWINDOW = 0x0010, 0x0040
EXSTYLE, TOOLWINDOW, NEVER_FOCUS = -20, 0x00000080, 0x08000000
RESTORE, NEAREST_MONITOR = 9, 2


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


def handle(window):
    return window.native.Handle.ToInt64()


class Api:
    """What the island's page may ask for. Names starting with _ stay private."""

    def __init__(self, island):
        self._island = island

    def expand(self, on):
        self._island.expand(bool(on))

    def open(self):
        self._island.open_main()

    def dismiss(self):
        self._island.hide()

    def enable(self, on):
        self._island.enable(bool(on))


class Island:
    def __init__(self, main, url):
        self.main = main
        self.enabled = True
        self.shown = False
        self.large = False
        self._spot = None  # (centre x, top) once it has been on screen, so a dragged island stays put
        self._lock = threading.Lock()
        self.window = webview.create_window(
            'Mixora island', url, width=SMALL[0], height=SMALL[1], min_size=(1, 1), frameless=True,
            easy_drag=False, on_top=True, hidden=True, background_color='#000000', js_api=Api(self))
        main.events.minimized += self.show
        main.events.restored += self.hide
        main.events.maximized += self.hide
        main.events.closed += self.close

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

    def show(self, *_):
        if not self.enabled:
            return
        with self._lock:
            hwnd = handle(self.window)
            # No taskbar button, and clicking it leaves the keyboard with whatever you're working in.
            user32.SetWindowLongW(hwnd, EXSTYLE, user32.GetWindowLongW(hwnd, EXSTYLE) | TOOLWINDOW | NEVER_FOCUS)
            if self._spot is None:
                self._spot = self._home()
            front = user32.GetForegroundWindow()
            self.window.show()
            self.large = False
            self._place(*self._scaled(SMALL))
            user32.SetForegroundWindow(front)
            self.shown = True
        self._tell()

    def hide(self, *_):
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
        self.shown = False
        self.window.destroy()
