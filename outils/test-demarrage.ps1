# Machine Windows jetable de GitHub Actions uniquement.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Machine de test GitHub attendue' }
$archives = @(Get-ChildItem -LiteralPath sortie -Filter '*.zip' -File)
if ($archives.Count -ne 1) { throw 'Archive unique attendue' }
$dest = Join-Path $env:RUNNER_TEMP ('essai-' + [guid]::NewGuid())
Expand-Archive -LiteralPath $archives[0].FullName -DestinationPath $dest
$exe = Get-ChildItem -LiteralPath $dest -Recurse -Filter Kompagnon.exe -File
$exe = Rename-Item -LiteralPath $exe.FullName -NewName "Tizécaille.exe" -PassThru
if (Test-Path "$env:APPDATA/fr.organiseurdofus.app") { throw 'Profil non vierge' }
$p = Start-Process -FilePath $exe.FullName -WorkingDirectory $exe.DirectoryName -PassThru
try {
    for ($i=0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 1
        $p.Refresh()
        if ($p.HasExited) { throw ('Arrêt prématuré 0x{0:X8}' -f $p.ExitCode) }
        if ($p.MainWindowHandle -ne 0 -and $p.Responding -and $p.MainWindowTitle -eq 'Tizécaille') {
            Start-Sleep -Seconds 12
            $p.Refresh()
            if ($p.HasExited -or !$p.Responding -or !$p.MainWindowHandle) { throw 'Fenêtre instable' }
            $log = Get-Content "$env:APPDATA/fr.organiseurdofus.app/journal.txt" -Raw
            if ($log -notmatch 'Démarrage de Kompagnon' -or $log -match 'Fenêtre main impossible') { throw 'Initialisation incomplète' }
            Write-Output 'Démarrage autonome validé sur profil vierge, fenêtre visible et réactive.'
            return
        }
    }
    throw "Fenêtre principale absente ($($p.MainWindowTitle))"
} finally {
    if (!$p.HasExited) { $p.Kill($true) }
}
