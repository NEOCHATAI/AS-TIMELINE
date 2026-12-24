# Waits until the installed app is closed, then swaps in a build made with
# AS_TIMELINE_BUILD_OUT. The old build is moved aside, not deleted.
param(
	[int]$WaitMinutes = 720
)

$ErrorActionPreference = "Stop"
$project = (Resolve-Path (Join-Path $PSScriptRoot "..\..\..")).Path
$name = "AS TIMELINE-win32-x64"
$installed = Join-Path $project "release\$name"
$next = Join-Path $project ".cache\release-next\$name"
if (-not (Test-Path $next)) { throw "No new build at $next" }

$deadline = (Get-Date).AddMinutes($WaitMinutes)
$previous = Join-Path $project (".cache\release-previous-" + (Get-Date -Format "yyyyMMdd-HHmmss"))

function Test-Running {
	[bool](Get-Process -Name "AS TIMELINE" -ErrorAction SilentlyContinue |
		Where-Object { $_.Path -and $_.Path.StartsWith($installed, [StringComparison]::OrdinalIgnoreCase) })
}

$moved = $false
while (-not $moved -and (Get-Date) -lt $deadline) {
	if (-not (Test-Running)) {
		try {
			# A plain rename: it happens completely or not at all. (Move-Item
			# can fall back to copying file by file.)
			[System.IO.Directory]::Move($installed, $previous)
			$moved = $true
			break
		} catch [System.IO.IOException] {
			# Something still has a file open; try again.
		} catch [System.UnauthorizedAccessException] {
		}
	}
	Start-Sleep -Seconds 5
}
if (-not $moved) { throw "The app stayed open; nothing was changed." }

try {
	[System.IO.Directory]::Move($next, $installed)
} catch {
	[System.IO.Directory]::Move($previous, $installed)
	throw
}
"Installed the new build at $(Get-Date -Format 'HH:mm'). Old one kept in $previous"
