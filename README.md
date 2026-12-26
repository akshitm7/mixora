# Mixora (desktop)

A hands-on player for whatever you are already listening to on Windows: a record you can drag, a cassette,
or the cover art, with lyrics and colours taken from the artwork.

It reads Windows' media controls, so it needs **no account, login, API key or subscription of its own**.
You keep playing music in your usual app or browser.

## Use it
Build `Mixora.exe` (below) and double-click it. Start a song in a music app, then press **Open player**.
The app is not code-signed, so Windows may warn before opening it.

Requirements: Windows 10 or 11 with the Microsoft Edge WebView2 runtime (included in Windows 11).

## Run from source / build
```
pip install -r requirements.txt
python desktop.py        # the app in its own window
python app.py            # or in a browser at http://127.0.0.1:8890
build.bat                # creates dist\Mixora.exe
```

## What works
Home page with a playable demo · turntable, cassette, cover art · drag to seek · play, pause, next,
previous, shuffle, repeat (where the music app allows) · lyrics · history of what you played · volume and mute for the playing app ·
nine colour palettes · keyboard shortcuts (`?`).

## The island (desktop app only)
While music is loaded and you're in another program, a small black pill sits at the top of the screen with
the cover, song and the lyric line being sung. Point at it for previous, play/pause, next and seek; scroll
over it for volume; click the cover to bring Mixora back; drag it by the top row. It hides for anything
full screen. Under Customize choose In other apps, Minimised only, or Never.

## Played songs
Click a song under Played to open Spotify's search for it, then press play there. Windows gives no way to
start a particular song.

## Volume
This is the playing app's level in the Windows volume mixer, so the app's own slider does not move. In a
browser it changes the whole browser. It is hidden when Mixora can't match the app to a sound output.

## Opening a music app
When nothing is playing, the player offers **Open Spotify**: the desktop app if
installed, otherwise the website. You press play there.

## Limits
- Music only: video apps (Netflix and the like), items marked as video and items with no artist are
  ignored. That also hides untagged local files. A browser video that names a channel still looks like a song.
- Windows only. Each music app shares different things; some ignore "previous" or seek.
- No search, playlists, queue (what's next) or liked songs: Windows does not provide them.
- Tested with the Spotify app and Amazon Music in Chrome on one computer.
- Chrome counts as one player and cannot tell websites apart.

## Privacy
To find lyrics, the title, artist, album and length of music you play are sent to [lrclib.net](https://lrclib.net).
Items without an artist, or outside 1 to 12 minutes (most videos), are not sent or saved.
History stays on your computer. The app's server only accepts requests from your own computer.

## Code map
`desktop.py` window · `app.py` local server and lyrics · `media.py` Windows media sessions ·
`volume.py` app volume · `island.py` the island window ·
`templates/`, `static/` pages · `check.py` tries every control on your real players (interrupts music).

## Third-party
Fonts Bricolage Grotesque and Outfit (SIL Open Font License), pycaw (MIT), color-thief (MIT), chroma.js (BSD and Apache),
lyrics from LRCLIB (rights to lyrics belong to their owners; check before any commercial use).
Not affiliated with any music service.

## Status and next ideas
Early version. Possible next steps: tray icon, a signed installer,
testing more music apps. No licence has been chosen yet.
