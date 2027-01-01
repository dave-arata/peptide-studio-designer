<#
.SYNOPSIS
Checks the embedded application in an isolated Electron profile.
.DESCRIPTION
Uses the pinned Electron runtime to run the built renderer with an offline
test harness. Never opens the installed app or its projects or task queue.
Only use this developer command with an installer you built yourself.
#>
[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Setup,[Parameter(Mandatory=$true)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$ExpectedHash)
$ErrorActionPreference='Stop'
$source=(Resolve-Path (Join-Path $PSScriptRoot '..')).ProviderPath
$package=(Resolve-Path -LiteralPath $Setup).ProviderPath
if ((Get-FileHash -LiteralPath $package).Hash -ne $ExpectedHash) {throw 'Setup does not match the test build.'}
$assembly=[Reflection.Assembly]::LoadFile($package)
Add-Type -AssemblyName System.IO.Compression
$payload=$assembly.GetManifestResourceStream('payload')
$zip=New-Object System.IO.Compression.ZipArchive($payload,[System.IO.Compression.ZipArchiveMode]::Read)
$allowed=@{}
foreach($row in Get-Content -LiteralPath "$package.manifest.tsv"){
  $hash,$size,$rel=$row -split "\t"
  if($allowed.ContainsKey($rel)){throw 'Duplicate path in manifest.'}
  $allowed[$rel]=$hash
}
$temp=(Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath.TrimEnd('\')
$name='ps-embedded-'+[guid]::NewGuid().ToString('N')
$work=Join-Path $temp $name
$null=New-Item -ItemType Directory -Path $work
try {
  $app=Join-Path $work 'resources\app'
  $total=0
  foreach($entry in $zip.Entries){
    $rel=$entry.FullName
    if(!$allowed.ContainsKey($rel)){throw "Unexpected payload file $rel"}
    $file=[IO.Path]::GetFullPath((Join-Path $work $rel))
    if(!$file.StartsWith("$work\",[StringComparison]::OrdinalIgnoreCase) -or $rel.Contains(':')){throw 'Unexpected path in manifest.'}
    $inputStream=$entry.Open()
    try{
      if($rel.StartsWith('resources/app/')){
        $null=[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
        $output=[IO.File]::Open($file,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write)
        try{$inputStream.CopyTo($output)}finally{$output.Dispose()}
        $hash=(Get-FileHash -LiteralPath $file).Hash
      }else{
        $hash=(Get-FileHash -InputStream $inputStream).Hash
      }
    }finally{$inputStream.Dispose()}
    if($hash -ne $allowed[$rel]){throw "Payload checksum mismatch for $rel"}
    $allowed.Remove($rel)
    $total++
  }
  if($allowed.Count){throw 'Missing embedded files.'}
  Write-Output "Verified all $total packaged files against the external manifest."
  $runtime=Join-Path $source 'node_modules\electron\dist\electron.exe'
  $meta=(Get-Content -Raw -LiteralPath (Join-Path $app 'package.json')|ConvertFrom-Json)
  if((Get-Content -Raw -LiteralPath (Join-Path $source 'node_modules\electron\dist\version')).Trim() -ne $meta.devDependencies.electron){throw 'Runtime mismatch.'}
  foreach($file in @('proof.cjs','assay-handoff-proof.cjs','record41-proof.cjs','campaign-offline-proof.cjs')){
    if(Test-Path -LiteralPath (Join-Path $app $file)){throw 'Release includes a development proof.'}
    Copy-Item -LiteralPath (Join-Path $source $file) -Destination $app
  }
  $env:PEPTIDE_STUDIO_OFFLINE='1'
  foreach($mode in 'assay-handoff','record41','plan-offline','hitman'){
    $log=Join-Path $work "$mode.log"
    $err=Join-Path $work "$mode.err"
    $process=Start-Process -FilePath $runtime -WorkingDirectory $app -ArgumentList @('.','--proof',"--$mode") -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $err -PassThru -Wait
    Get-Content $log -Tail 5
    if($process.ExitCode -ne 0) {Get-Content $err -Tail 15;throw "Offline check failed for $mode"}
  }
  $check=Join-Path $app 'assay-review-check.py'
  & python -I -B $check --test
  if($LASTEXITCODE){throw 'Offline reader did not reproduce the examples.'}
} finally {
  $zip.Dispose()
  $payload.Dispose()
  $actual=(Resolve-Path -LiteralPath $work).ProviderPath
  if ($actual -ne $work -or [IO.Path]::GetDirectoryName($actual) -ne $temp -or
      [IO.Path]::GetFileName($actual) -ne $name -or
      ((Get-Item -LiteralPath $actual -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Unexpected location for the isolated test directory $work"
  }
  Remove-Item -LiteralPath $actual -Recurse -Force
}
