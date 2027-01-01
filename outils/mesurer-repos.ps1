# Mesure hors jeu, uniquement sur une machine Windows jetable de GitHub.
$ErrorActionPreference = 'Stop'
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:GITHUB_ACTIONS -ne 'true') { throw 'Machine isolée requise' }
if (Test-Path "$env:APPDATA/fr.organiseurdofus.app") { throw 'Profil non vierge' }
$v = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
$release = Invoke-RestMethod 'https://api.github.com/repos/sc4fgtk5jk-png/Tizecaille-Organizer-Dofus-3-Overlays-/releases/latest'
if ($release.tag_name -ne "v$v" -or $release.prerelease) { throw 'Version stable différente' }
$asset = $release.assets | Where-Object name -eq "Tizecaille.zip"
$zip = "$env:RUNNER_TEMP/portable.zip"
Invoke-WebRequest $asset.browser_download_url -OutFile $zip
if ("sha256:$((Get-FileHash $zip).Hash)" -ne $asset.digest) { throw 'Empreinte invalide' }
Expand-Archive $zip "$env:RUNNER_TEMP/portable"
$dir = "$env:RUNNER_TEMP/portable"
if (!(Test-Path "$dir/WebView2Loader.dll") -or (Get-Item "$dir/Tizécaille.exe").VersionInfo.ProductVersion -ne $v) { throw 'Archive inattendue' }
$main = Start-Process "$dir/Tizécaille.exe" -WorkingDirectory $dir -PassThru
function Lire-Echantillon {
    $main.Refresh()
    if ($main.HasExited -or !$main.Responding -or !$main.MainWindowHandle) { throw 'Fenêtre inactive' }
    $web = @(Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" -Property ParentProcessId,ProcessId)
    $ids = @($main.Id)
    do {
        $children = @($web | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | Select-Object -ExpandProperty ProcessId)
        $ids += $children
    } while ($children.Count)
    $procs = @(Get-Process -Id $ids -ErrorAction SilentlyContinue)
    if ($procs.Count -lt 2) { throw 'WebView2 absent' }
    $cpu = @{}
    $ram = @(0.0,0.0)
    foreach ($proc in $procs) {
        $group = [int]($proc.Id -ne $main.Id)
        $cpu["$group/$($proc.Id)/$($proc.StartTime.Ticks)"] = $proc.CPU
        $ram[$group] += $proc.PrivateMemorySize64 / 1MB
    }
    return @{cpu=$cpu;ram=$ram;time=$clock.Elapsed.TotalSeconds}
}
try {
    Start-Sleep 40
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $previous = Lire-Echantillon
    $rows = foreach ($i in 1..60) {
        Start-Sleep 5
        $sample = Lire-Echantillon
        $delta = @(0.0,0.0)
        foreach ($k in $sample.cpu.Keys) {
            if ($previous.cpu.ContainsKey($k)) {
                $delta[[int]$k.Substring(0,1)] += [Math]::Max(0.0,($sample.cpu[$k] - $previous.cpu[$k]))
            }
        }
        $seconds = $sample.time - $previous.time
        $unit = 100.0 / ($seconds * [Environment]::ProcessorCount)
        [PSCustomObject]@{Version=$v;Seconds=$sample.time;CPUApp=$delta[0]*$unit;CPUWeb=$delta[1]*$unit;MiBApp=$sample.ram[0];MiBWeb=$sample.ram[1];WebViews=$sample.cpu.Count-1}
        $previous = $sample
    }
    $rows | Export-Csv -NoTypeInformation -Path "repos-$env:ESSAI.csv"
    foreach ($col in 'CPUApp','CPUWeb','MiBApp','MiBWeb') {
        $m = $rows | Measure-Object -Property $col -Average -Maximum
        Write-Output ("{0} moyenne {1:N3} maximum {2:N3}" -f $col,$m.Average,$m.Maximum)
    }
} finally {
    if (!$main.HasExited) { $main.Kill($true) }
}
