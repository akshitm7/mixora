@echo off
rem Makes dist\Mixora.exe
python -m pip install -r requirements.txt pyinstaller || exit /b 1
python -m PyInstaller --noconfirm --clean --workpath "%TEMP%\mixora-build" --onefile --windowed --name Mixora --icon mixora.ico ^
  --add-data "templates;templates" --add-data "static;static" --collect-all winrt --exclude-module numpy desktop.py
