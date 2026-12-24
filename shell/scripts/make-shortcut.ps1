param([Parameter(Mandatory = $true)][string]$Target)

# Windows forbids ":" in file names. U+A789 is a look-alike, so the icon reads
# "AS: TIMELINE" on the desktop.
$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $Target)) { throw "App not found: $Target" }

$desktop = [Environment]::GetFolderPath('Desktop')
$final = Join-Path $desktop ('AS' + [char]0xA789 + ' TIMELINE.lnk')
# The shortcut COM object can't save non-ANSI names, so save then rename.
$temporary = Join-Path $desktop 'as-timeline-new.lnk'

$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($temporary)
$shortcut.TargetPath = $Target
$shortcut.WorkingDirectory = Split-Path -Parent $Target
$shortcut.IconLocation = "$Target,0"
$shortcut.Description = 'AS: TIMELINE video editor'
$shortcut.Save()

Move-Item -LiteralPath $temporary -Destination $final -Force
Write-Output "Shortcut: $final"
