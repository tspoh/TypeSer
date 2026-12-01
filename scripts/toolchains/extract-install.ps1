param([Parameter(Mandatory)][string]$Archive, [Parameter(Mandatory)][string]$Destination, [Parameter(Mandatory)][ValidateSet('java','postgresql')][string]$Tool)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
# The caller supplies a freshly created, physical, empty staging directory.
if ((Get-ChildItem -Force -LiteralPath $Destination) -or
    ((Get-Item -LiteralPath $Destination).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid extraction directory' }
$base = [IO.Path]::GetFullPath($Destination).TrimEnd('\') + '\'
$zip = [IO.Compression.ZipFile]::OpenRead($Archive)
try {
    $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $root = $null
    [long]$total = 0
    if ($zip.Entries.Count -gt 200000) { throw 'Too many ZIP entries' }
    foreach ($entry in $zip.Entries) {
        $name = $entry.FullName.TrimEnd('/')
        $parts = $name.Split('/')
        foreach ($part in $parts) {
            if (!$part -or $part -in @('.', '..') -or $part -ne $part.TrimEnd(' ', '.') -or
                $part -match '[\\\x00-\x1f:<>"|?*]' -or $part -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') { throw 'Unsafe ZIP entry' }
        }
        if (!$root) { $root = $parts[0] }
        $kind = ($entry.ExternalAttributes -shr 16) -band 61440
        if ($parts[0] -cne $root -or !$seen.Add($name) -or $kind -notin @(0,16384,32768) -or
            ($entry.ExternalAttributes -band 1024)) { throw 'Unexpected ZIP layout or link' }
        $total += $entry.Length
        if ($total -gt 6GB -or $entry.Length -gt 1GB) { throw 'ZIP exceeds extraction limit' }
        if ($parts.Length -eq 1) {
            if (!$entry.FullName.EndsWith('/')) { throw 'Expected one ZIP directory' }
            continue
        }
        # The project needs PostgreSQL server/client files and their licenses (same selection as checkout.ps1).
        if ($Tool -eq 'postgresql' -and $parts[1] -cnotin @('bin','lib','share','commandlinetools_3rd_party_licenses.txt','server_license.txt')) { continue }
        $target = [IO.Path]::GetFullPath([IO.Path]::Combine($base, $name.Substring($root.Length + 1)))
        if (!$target.StartsWith($base,[StringComparison]::OrdinalIgnoreCase)) { throw 'Unsafe ZIP destination' }
        if ($entry.FullName.EndsWith('/')) { [void][IO.Directory]::CreateDirectory($target); continue }
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target, $false)
    }
} finally { $zip.Dispose() }
