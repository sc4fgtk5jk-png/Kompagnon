$ErrorActionPreference='Stop'
$icons=@{}
$runes=[ordered]@{}
foreach($type in 'resources','equipment','consumables','quest','cosmetics'){
 $seen=@{}
 for($page=1;$page -le 80;$page++){
  $url="https://api.dofusdu.de/dofus3/v1/fr/items/$($type)?page%5Bnumber%5D=$page&page%5Bsize%5D=500"
  $d=Invoke-RestMethod $url -TimeoutSec 20 -MaximumRetryCount 2
  foreach($item in $d.items){
   $id=[string]$item.ankama_id
   if($seen.ContainsKey($id)){throw "Doublon $type $page $id"}
   $seen[$id]=1
   if($item.type.id -eq 133 -and $item.name -like "Rune *"){$runes[$item.name.Substring(5).ToLowerInvariant()]=[int]$id}
   if($item.image_urls.icon -match '^https://api\.dofusdu\.de/dofus3/v1/img/item/([1-9][0-9]*)-64\.png$'){$icons[$id]=[int]$Matches[1]}
  }
  if(!$d._links.next){break}
  Start-Sleep -Milliseconds 250
 }
 "$type $($seen.Count)"
}
if($icons['289'] -ne 34009){throw 'Blé'}
$sorted=[ordered]@{}
foreach($k in ($icons.Keys|Sort-Object {[int]$_})){$sorted[$k]=$icons[$k]}
Set-Content ui/icones-objets.js ("// DofusDude • Ankama ID → icône (outils/icones-objets.ps1)"+[Environment]::NewLine+"window.iconesObjets="+($sorted|ConvertTo-Json -Compress)+";") -Encoding utf8NoBOM
$icons.Count

Add-Content ui/icones-objets.js ("window.iconesRunes="+($runes|ConvertTo-Json -Compress)+";") -Encoding utf8NoBOM
$runes.Count
