$ErrorActionPreference = 'Stop'
$dir = 'C:\Users\TNT\Documents\Strata\Workspace\Besplatne_pripreme_izvorni_kod\Izvor\Data'
$files = Get-ChildItem $dir -Filter 'teme_vjeronauka_*.csv'
$redoslijed = @('I','II','III','IV','V','VI','VII','VIII','IX')
$nivoi = [ordered]@{}
foreach($f in $files){
  $m = [regex]::Match($f.Name, 'teme_vjeronauka_(.+?)_(osnovna|srednja)\.csv')
  if(-not $m.Success){ continue }
  $label = $m.Groups[1].Value + ' ' + $m.Groups[2].Value
  $rows = Import-Csv $f.FullName
  $bloks = [ordered]@{}
  foreach($r in $rows){
    $b = ([string]$r.blok).Trim(); $t = ([string]$r.tema).Trim()
    if(-not $t){ continue }
    if(-not $bloks.Contains($b)){ $bloks[$b] = @() }
    $bloks[$b] += $t
  }
  $nivoi[$label] = @($bloks.GetEnumerator() | ForEach-Object { @{ blok = $_.Key; teme = @($_.Value) } })
}
# Sortiraj nivoe po nastavnim razredima
$sortirano = [ordered]@{}
foreach($n in $redoslijed){
  foreach($k in $nivoi.Keys){
    if($k -like "$n *"){ $sortirano[$k] = $nivoi[$k] }
  }
}
$obj = @{ predmet = 'Islamska vjeronauka'; nivoi = $sortirano }
$json = $obj | ConvertTo-Json -Depth 6
$js = "/* Baza nastavnih tema - generisano iz WinUI Data CSV fajlova (teme_vjeronauka_*.csv, sk. 2026/2027).`n * Ne ureduj rucno; regenerisi iz WinUI aplikacije. */`nwindow.GP_TEME = $json;`n"
$out = Join-Path $PSScriptRoot 'teme.js'
[System.IO.File]::WriteAllText($out, $js, (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Zapisano: $out ($(([string](Get-Item $out).Length)) bytes)"