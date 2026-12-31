# generira nastava.js iz kurikuluma i godisnjih planova (v1.7.0)
# Izvor: C:\Besplatne_pripreme\Islamska_vjeronauka_kurikulum.json + godisnji_plan_*.json
# Izlaz: nastava.js u istom direktoriju (window.GP_NASTAVA)
$ErrorActionPreference = 'Stop'
$korijen = 'C:\Besplatne_pripreme'
$kuri = (Get-Content "$korijen\Islamska_vjeronauka_kurikulum.json" -Raw -Encoding UTF8 | ConvertFrom-Json).razredi

# Planovi: jedinica (normalizovano, bez vodeceg broca "X.Y ") -> polugodiste (1: mjesec 9-12, 2: mjesec 1-6)
$semJedinica = @{}
function Norm($s) {
  if ($null -eq $s) { return '' }
  $t = ([string]$s).Trim().ToLowerInvariant()
  $t = $t -replace '^\s*(\d{1,2}|[ivx]{1,4})\.?\s*(\d{1,2})?\s*[.)]?\s+', ''
  $t = $t -replace '^\s*(\d{1,2}|[ivx]{1,4})\.?\s*(\d{1,2})?\s*[.)]?\s+', ''
  $t = $t -replace '[^a-zžšđčć0-9]+', ' '
  $t = ($t -replace '\s+', ' ').Trim()
  return $t
}
Get-ChildItem "$korijen\godisnji_plan_*.json" | ForEach-Object {
  $p = Get-Content $_.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($c in $p.casovi) {
    if (-not $c.jedinica) { continue }
    $n = Norm $c.jedinica
    if (-not $n) { continue }
    $sem = if ($c.mjesec -ge 9) { 1 } else { 2 }
    if (-not $semJedinica.ContainsKey($n)) { $semJedinica[$n] = $sem }
  }
}

$rimski = [ordered]@{ 'I'='I'; 'II'='II'; 'III'='III'; 'IV'='IV'; 'V'='V'; 'VI'='VI'; 'VII'='VII'; 'VIII'='VIII'; 'IX'='IX' }
$redoslijed = @('I','II','III','IV','V','VI','VII','VIII','IX','I_srednja','II_srednja','III_srednja','IV_srednja')
$razredi = @()
foreach ($k in $redoslijed) {
  $r = $kuri.$k
  if (-not $r) { continue }
  if ($k -like '*_srednja') {
    $broj = $k.Split('_')[0]
    $ozn = $broj
    $naziv = "$broj. razred SŠ"
    $nivo = 'SŠ'
  } else {
    $ozn = $k
    $k = $k + '_osnovna'
    $naziv = "$ozn. razred OŠ"
    $nivo = 'OŠ'
  }
  $blokovi = @()
  foreach ($b in ($r.jedinice | Group-Object blok)) {
    $jedinice = @()
    foreach ($j in $b.Group) {
      $n = Norm $j.naziv
      $s = if ($semJedinica.ContainsKey($n)) { $semJedinica[$n] } else { 0 }
      $sif = if ($j.sifra) { [string]$j.sifra } else { '' }
      $prefiks = if ($sif) { "$sif " } else { '' }
      $jedinice += [ordered]@{ n = ($prefiks + $j.naziv); s = $s }
    }
    $blokovi += [ordered]@{ b = $b.Name; j = $jedinice }
  }
  $razredi += [ordered]@{ k = $k; ozn = $ozn; razred = $naziv; nivo = $nivo; blokovi = $blokovi }
}

$modul = [ordered]@{
  predmet    = 'Islamska vjeronauka'
  generisano = (Get-Date -Format 'yyyy-MM-dd')
  razredi    = $razredi
}
$json = $modul | ConvertTo-Json -Depth 8
$js = "/* Nastavni blokovi i jedinice za svih 13 razreda — generisano iz kurikuluma i godisnjih planova (generiraj-nastavu.ps1). */`nwindow.GP_NASTAVA = " + $json + "；`n"
$js = $js -replace '；', ';'
[System.IO.File]::WriteAllText("$PSScriptRoot\nastava.js", $js, (New-Object System.Text.UTF8Encoding($false)))
"nastava.js generisan: " + (Get-Item "$PSScriptRoot\nastava.js").Length + " bytes, razreda: " + $razredi.Count