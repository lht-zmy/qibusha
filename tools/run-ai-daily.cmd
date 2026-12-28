@echo off
chcp 65001 >nul
cd /d "%~dp0.."
if not exist "tools\logs" mkdir "tools\logs"
echo [%date% %time%] QBS AI daily 1000 start >> "tools\logs\ai-daily-task.log"
set "QBS_NODE=C:\Users\Administrator\.workbuddy\binaries\node\versions\24.14.0\node.exe"
if not exist "%QBS_NODE%" set "QBS_NODE=C:\Users\Administrator\.workbuddy\binaries\node\versions\22.23.4-6\node.exe"
"%QBS_NODE%" "tools\ai-daily-1000.js" --games 1000 --duel 400 --five 300 --eight 300 --out "src\js\data\ai-stats.json" --batch 25 >> "tools\logs\ai-daily-task.log" 2>&1
echo [%date% %time%] QBS AI daily 1000 exit=%ERRORLEVEL% >> "tools\logs\ai-daily-task.log"