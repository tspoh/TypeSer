# Windows PowerShell 5.1 entry. Preparation, owned build and bounded lifecycle diagnostics.
# All state and helper functions belong to this invocation's local scope.
& {
    param([string]$Command = 'plan', [string]$Tool = 'all', [switch]$Offline,
          [switch]$Json, [switch]$InputFromStdin, [switch]$PreparedTarget, [string]$ApplicationRoot = '')
    Set-StrictMode -Version 3
    $ErrorActionPreference = 'Stop'

    function Fail([string]$Code, [string]$Message) {
        $failure = [InvalidOperationException]::new($Message)
        $failure.Data['typeserCode'] = $Code
        throw $failure
    }
    function Assert-Physical([string]$Root, [string]$Path) {
        $full = [IO.Path]::GetFullPath($Path)
        if ($full -cne $Path -or ($full -ine $Root -and
            -not $full.StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase))) {
            Fail 'path_outside_checkout' 'A required path is outside this physical checkout.'
        }
        $cursor = [IO.Path]::GetPathRoot($full)
        foreach ($part in $full.Substring($cursor.Length).Split('\')) {
            if (-not $part) { continue }
            $cursor = [IO.Path]::Combine($cursor, $part)
            try {
                $attributes = [IO.File]::GetAttributes($cursor)
                if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
                    Fail 'linked_path' 'A required path contains a link or junction. Use a physical checkout.'
                }
            } catch [IO.FileNotFoundException] { continue }
              catch [IO.DirectoryNotFoundException] { continue }
        }
        return $full
    }
    function Ensure-Directory([string]$Root, [string]$Path) {
        $null = Assert-Physical $Root $Path
        if (Test-Path -LiteralPath $Path) {
            if (-not (Get-Item -LiteralPath $Path -Force).PSIsContainer) {
                Fail 'directory_obstructed' 'A required directory is occupied by a file.'
            }
        } else {
            $parent = [IO.Path]::GetDirectoryName($Path)
            if ($Path -ine $Root) { Ensure-Directory $Root $parent }
            $null = [IO.Directory]::CreateDirectory($Path)
        }
        $null = Assert-Physical $Root $Path
    }
    function Read-Json([string]$Path, [string]$Code) {
        try {
            $text = [IO.File]::ReadAllText($Path, [Text.UTF8Encoding]::new($false, $true))
            return ConvertFrom-Json -InputObject $text -ErrorAction Stop
        } catch { Fail $Code 'A required JSON file is missing or invalid. No private values were printed.' }
    }
    function Assert-Fields($Value, [string[]]$Required, [string[]]$Optional = @()) {
        if ($Value -isnot [Management.Automation.PSCustomObject]) { Fail 'pinset_invalid' 'Invalid toolchain pinset object.' }
        $names = @($Value.PSObject.Properties | ForEach-Object { $_.Name })
        foreach ($name in $Required) {
            if ($names -cnotcontains $name) { Fail 'pinset_invalid' 'Missing pinset field.' }
        }
        foreach ($name in $names) {
            if ($Required -cnotcontains $name -and $Optional -cnotcontains $name) { Fail 'pinset_invalid' 'Unknown pinset field.' }
        }
    }
    function Assert-Relative([string]$Relative) {
        if (-not $Relative -or $Relative.Contains('\') -or [IO.Path]::IsPathRooted($Relative)) {
            Fail 'archive_path_invalid' 'An archive or inventory path is unsafe; no extraction is allowed.'
        }
        foreach ($part in $Relative.TrimEnd('/').Split('/')) {
            if (-not $part -or $part -in @('.', '..') -or $part -cne $part.TrimEnd(' ', '.') -or
                $part -match '[\x00-\x1f:<>"|?*]' -or $part -match '^(?i:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)') {
                Fail 'archive_path_invalid' 'An archive or inventory path is unsafe; no extraction is allowed.'
            }
        }
    }
    function Read-Pinset([string]$Root) {
        $file = Assert-Physical $Root ([IO.Path]::Combine($Root, 'scripts\toolchains\windows-x64.json'))
        $pins = Read-Json $file 'pinset_invalid'
        Assert-Fields $pins @('format', 'platform', 'tools')
        if ($pins.format -ne 1 -or $pins.platform -cne 'windows-x64' -or @($pins.tools).Count -ne 4) {
            Fail 'pinset_invalid' 'Expected the versioned Windows x64 pinset.'
        }
        $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($pin in $pins.tools) {
            Assert-Fields $pin @('id','version','runtimeVersion','directory','archiveRoot','fileName','url','algorithm','checksum','executable') @('npmVersion','bootstrapJar')
            $hosts = @{node='nodejs.org'; java='download.java.net'; maven='downloads.apache.org'; postgresql='get.enterprisedb.com'}
            if (@('node','java','maven','postgresql') -cnotcontains $pin.id -or -not $seen.Add($pin.id)) { Fail 'pinset_invalid' 'Unexpected or duplicate tool identity.' }
            foreach ($field in @('version','runtimeVersion','directory','archiveRoot','fileName','executable','url','algorithm','checksum')) {
                if ($pin.$field -isnot [string] -or -not $pin.$field) { Fail 'pinset_invalid' 'Pinset fields must be nonempty strings.' }
            }
            foreach ($field in @('directory','archiveRoot','fileName')) {
                Assert-Relative $pin.$field
                if ($pin.$field.Contains('/')) { Fail 'pinset_invalid' 'Tool root and archive names must be single path components.' }
            }
            Assert-Relative $pin.executable
            if ($pin.version -notmatch '^[0-9A-Za-z.+-]+$' -or $pin.runtimeVersion -notmatch '^\d+\.\d+(?:\.\d+)?$') { Fail 'pinset_invalid' 'Invalid pinned version.' }
            $uri = [Uri]$pin.url
            if ($uri.Scheme -cne 'https' -or $uri.Host -cne $hosts[$pin.id] -or $uri.UserInfo -or $uri.Query -or $uri.Fragment -or
                -not $uri.AbsolutePath.EndsWith('/' + $pin.fileName, [StringComparison]::Ordinal) -or -not $pin.fileName.EndsWith('.zip')) {
                Fail 'pinset_invalid' 'A tool must use its pinned official HTTPS archive URL.'
            }
            if (($pin.algorithm -ceq 'SHA256' -and $pin.checksum -cmatch '^[a-f0-9]{64}$') -or
                ($pin.algorithm -ceq 'SHA512' -and $pin.checksum -cmatch '^[a-f0-9]{128}$')) {} else { Fail 'pinset_invalid' 'Invalid pinned checksum.' }
            if ($pin.id -ceq 'node') {
                if ($pin.PSObject.Properties.Name -cnotcontains 'npmVersion' -or $pin.npmVersion -notmatch '^\d+\.\d+\.\d+$') { Fail 'pinset_invalid' 'The bundled npm version must be pinned.' }
            }
            if ($pin.id -ceq 'maven') {
                if ($pin.PSObject.Properties.Name -cnotcontains 'bootstrapJar') { Fail 'pinset_invalid' 'Maven bootstrap JAR must be pinned.' }
                Assert-Relative $pin.bootstrapJar
            }
        }
        return $pins
    }
    function Quote-Argument([string]$Value) {
        $builder = [Text.StringBuilder]::new(); $null = $builder.Append('"'); $slashes = 0
        foreach ($character in $Value.ToCharArray()) {
            if ($character -eq '\') { $slashes++; continue }
            if ($character -eq '"') { $null = $builder.Append(('\' * ($slashes * 2 + 1))) }
            else { $null = $builder.Append(('\' * $slashes)) }
            $slashes = 0; $null = $builder.Append($character)
        }
        $null = $builder.Append(('\' * ($slashes * 2))); $null = $builder.Append('"')
        return $builder.ToString()
    }
    function Invoke-ToolProcess([string]$Root, [string]$Executable, [string[]]$Arguments, [string]$InputText = '', [int]$TimeoutMs = 30000, [bool]$LiveProgress = $false) {
        $info = [Diagnostics.ProcessStartInfo]::new()
        $info.FileName = $Executable
        $info.Arguments = (($Arguments | ForEach-Object { Quote-Argument $_ }) -join ' ')
        $info.WorkingDirectory = $Root; $info.UseShellExecute = $false; $info.CreateNoWindow = $true
        $info.WindowStyle = [Diagnostics.ProcessWindowStyle]::Hidden
        $info.RedirectStandardInput = $true; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
        $info.EnvironmentVariables.Clear()
        foreach ($name in @('SystemRoot','WINDIR','COMSPEC','TEMP','TMP')) {
            $value = [Environment]::GetEnvironmentVariable($name)
            if ($value) { $info.EnvironmentVariables[$name] = $value }
        }
        $profileDirectory = [IO.Path]::Combine($Root, '.local\toolchains\.home')
        $info.EnvironmentVariables['USERPROFILE'] = $profileDirectory
        $info.EnvironmentVariables['PATH'] = [IO.Path]::Combine([Environment]::GetEnvironmentVariable('SystemRoot'), 'System32')
        $info.EnvironmentVariables['NPM_CONFIG_USERCONFIG'] = [IO.Path]::Combine($profileDirectory, 'npm-user.npmrc')
        $info.EnvironmentVariables['NPM_CONFIG_GLOBALCONFIG'] = [IO.Path]::Combine($profileDirectory, 'npm-global.npmrc')
        $info.EnvironmentVariables['NPM_CONFIG_CACHE'] = [IO.Path]::Combine($profileDirectory, 'npm-cache')
        $info.EnvironmentVariables['NPM_CONFIG_UPDATE_NOTIFIER'] = 'false'
        $process = [Diagnostics.Process]::new(); $process.StartInfo = $info
        try {
            if (-not $process.Start()) { Fail 'probe_failed' 'A managed tool process could not start.' }
            $stdout = $process.StandardOutput.ReadToEndAsync()
            if (-not $LiveProgress) { $stderr = $process.StandardError.ReadToEndAsync() }
            if ($InputText) { $process.StandardInput.Write($InputText) }; $process.StandardInput.Close()
            if ($LiveProgress) {
                $clock=[Diagnostics.Stopwatch]::StartNew();$errors=[Text.StringBuilder]::new();$lineTask=$process.StandardError.ReadLineAsync()
                while($true) {
                    if($lineTask.Wait(100)) {
                        $line=$lineTask.GetAwaiter().GetResult();if($null -eq $line){break}
                        $null=$errors.AppendLine($line)
                        if($line.StartsWith('TYPESER_PROGRESS ') -and $line.Length -le 1024) {
                            try {
                                $progress=ConvertFrom-Json -InputObject $line.Substring(17)
                                if($progress.phase -cmatch '^[a-z_]+$' -and $progress.elapsedSeconds -ge 0) { [Console]::Error.WriteLine(('TypeSer: '+$progress.phase+' ('+$progress.elapsedSeconds+' s)')) }
                            } catch { Fail 'progress_invalid' 'Managed progress was invalid. Inspect owned state; no second startup was attempted.' }
                        }
                        $lineTask=$process.StandardError.ReadLineAsync()
                    }
                    if($clock.ElapsedMilliseconds -gt $TimeoutMs){Fail 'probe_timeout' 'Managed startup is unconfirmed. Inspect its owned state; no force stop or second startup was attempted.'}
                }
                if(-not $process.WaitForExit([Math]::Max(1,$TimeoutMs-[int]$clock.ElapsedMilliseconds))){Fail 'probe_timeout' 'Managed startup is unconfirmed; inspect owned state.'}
                return [pscustomobject]@{code=$process.ExitCode;stdout=$stdout.GetAwaiter().GetResult();stderr=$errors.ToString()}
            }
            if (-not $process.WaitForExit($TimeoutMs)) { Fail 'probe_timeout' 'A managed operation did not finish. No force-stop was attempted; inspect its owned local state and logs.' }
            return [pscustomobject]@{code=$process.ExitCode; stdout=$stdout.GetAwaiter().GetResult(); stderr=$stderr.GetAwaiter().GetResult()}
        } finally { $process.Dispose() }
    }
    function Invoke-Owned([string]$Root, [string]$Executable, [string[]]$Arguments, [string]$InputText = '', [int]$TimeoutMs = 30000, [bool]$LiveProgress = $false) {
        $null = Assert-Physical $Root $Executable
        return Invoke-ToolProcess $Root $Executable $Arguments $InputText $TimeoutMs $LiveProgress
    }
    function Invoke-SelectedNode([string]$Root, [string]$Executable, $Pins, [string]$PinsetHash, [string[]]$Arguments, [string]$InputText = '', [int]$TimeoutMs = 30000) {
        $full = Get-SelectionToolPath $Executable
        if (-not $full -or -not [IO.File]::Exists($full) -or [IO.Path]::GetFileName($full) -ine 'node.exe') { Fail 'selected_tool_missing' 'Select an explicit physical Node executable.' }
        $managed = [IO.Path]::Combine($Root,'.local\toolchains')
        if ($full.StartsWith($managed + '\',[StringComparison]::OrdinalIgnoreCase)) {
            $pin = $Pins.tools | Where-Object { $_.id -ceq 'node' }
            $expected = [IO.Path]::Combine($managed,$pin.directory,$pin.executable.Replace('/','\'))
            if ($full -ine $expected) { Fail 'managed_tool_path_mismatch' 'A path in the managed namespace must be the declared tool.' }
            $state = Get-Installation $Root $pin $PinsetHash
            if ($state.state -cne 'verified') { Fail 'installation_unverified' 'Managed Node verification failed. It is not an existing-provider fallback.' }
        } elseif ($full -match '(?i)\\[.]local\\toolchains\\') { Fail 'foreign_managed_tool_namespace' 'A different checkout toolchain is not adopted.' }
        return Invoke-ToolProcess $Root $full $Arguments $InputText $TimeoutMs
    }
    function Assert-Version($Result, [string]$Pattern, [string]$ToolId) {
        $text = [regex]::Replace(($Result.stdout + $Result.stderr), '\x1b\[[0-9;]*m', '')
        if ($Result.code -ne 0) { Fail 'tool_probe_failed' ('The pinned ' + $ToolId + ' version probe failed. No other installation was used.') }
        if ($text -notmatch $Pattern) { Fail 'tool_version_mismatch' ('The verified archive did not run as the pinned ' + $ToolId + '. No other installation was used.') }
        return ($text -split '\r?\n' | Where-Object { $_ -match $Pattern } | Select-Object -First 1).Trim()
    }
    function Test-ToolVersion([string]$Root, $Pin, [string]$Directory, $Pins) {
        $executable = Assert-Physical $Root ([IO.Path]::Combine($Directory, $Pin.executable.Replace('/', '\')))
        $version = [regex]::Escape($Pin.runtimeVersion)
        $facts = @()
        switch -CaseSensitive ($Pin.id) {
            'node' {
                $result = Invoke-Owned $Root $executable @('--version')
                $facts += Assert-Version $result ('(?m)^v' + $version + '\s*$') 'Node'
                $npm = Assert-Physical $Root ([IO.Path]::Combine($Directory, 'node_modules\npm\bin\npm-cli.js'))
                $result = Invoke-Owned $Root $executable @($npm, '--version')
                $facts += Assert-Version $result ('(?m)^' + [regex]::Escape($Pin.npmVersion) + '\s*$') 'npm'
            }
            'java' {
                $result = Invoke-Owned $Root $executable @('--version')
                $facts += Assert-Version $result ('(?m)^openjdk ' + $version + '(?: |\r?$)') 'OpenJDK'
                $null = Assert-Version $result ([regex]::Escape('build ' + $Pin.version)) 'OpenJDK build'
            }
            'postgresql' {
                $result = Invoke-Owned $Root $executable @('--version')
                $facts += Assert-Version $result ('(?m)^postgres \(PostgreSQL\) ' + $version + '\s*$') 'PostgreSQL'
            }
            'maven' {
                $javaPin = $Pins.tools | Where-Object { $_.id -ceq 'java' }
                $javaDirectory = [IO.Path]::Combine($Root, '.local\toolchains', $javaPin.directory)
                $java = Assert-Physical $Root ([IO.Path]::Combine($javaDirectory, $javaPin.executable.Replace('/', '\')))
                $jar = Assert-Physical $Root ([IO.Path]::Combine($Directory, $Pin.bootstrapJar.Replace('/', '\')))
                $settings = [IO.Path]::Combine($Root, '.local\toolchains\.home\maven-settings.xml')
                $arguments = @(('-Duser.home=' + [IO.Path]::GetDirectoryName($settings)), ('-Dclassworlds.conf=' + [IO.Path]::Combine($Directory, 'bin\m2.conf')),
                    ('-Dmaven.home=' + $Directory), ('-Dmaven.multiModuleProjectDirectory=' + $Root), '-classpath', $jar,
                    'org.codehaus.plexus.classworlds.launcher.Launcher', '--version', '-s', $settings, '-gs', $settings,
                    ('-Dmaven.repo.local=' + [IO.Path]::Combine($Root, '.local\toolchains\.home\repository')))
                $result = Invoke-Owned $Root $java $arguments
                $facts += Assert-Version $result ('(?m)^Apache Maven ' + $version + '(?: |\r?$)') 'Maven'
            }
        }
        return @($facts)
    }
    function Get-Installation([string]$Root, $Pin, [string]$PinsetHash) {
        $directory = Assert-Physical $Root ([IO.Path]::Combine($Root, '.local\toolchains', $Pin.directory))
        if (-not (Test-Path -LiteralPath $directory)) { return [pscustomobject]@{id=$Pin.id; state='missing'; path=$directory} }
        $receiptPath = Assert-Physical $Root ([IO.Path]::Combine($directory, '.installation.json'))
        $receipt = Read-Json $receiptPath 'installation_unverified'
        Assert-Fields $receipt @('format','id','version','archiveChecksum','pinsetHash','files','probes')
        if ($receipt.format -ne 1 -or $receipt.id -cne $Pin.id -or $receipt.version -cne $Pin.version -or
            $receipt.archiveChecksum -cne $Pin.checksum -or $receipt.pinsetHash -cne $PinsetHash -or @($receipt.files).Count -lt 1) {
            Fail 'installation_unverified' 'An existing tool directory does not match the pinned installation receipt. It was not overwritten.'
        }
        $expected = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
        foreach ($file in $receipt.files) {
            Assert-Fields $file @('path','sha256'); Assert-Relative $file.path
            if ($file.sha256 -cnotmatch '^[a-f0-9]{64}$' -or -not $expected.Add($file.path)) { Fail 'installation_unverified' 'Invalid tool inventory.' }
            $target = Assert-Physical $Root ([IO.Path]::Combine($directory, $file.path.Replace('/', '\')))
            if (-not [IO.File]::Exists($target) -or (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant() -cne $file.sha256) {
                Fail 'installation_modified' 'A prepared tool file is missing or changed. The existing installation was not replaced.'
            }
        }
        $pending = [Collections.Generic.Stack[string]]::new(); $pending.Push($directory)
        while ($pending.Count) {
            foreach ($item in Get-ChildItem -LiteralPath $pending.Pop() -Force) {
                $null = Assert-Physical $Root $item.FullName
                if ($item.PSIsContainer) { $pending.Push($item.FullName); continue }
                $relative = $item.FullName.Substring($directory.Length + 1).Replace('\', '/')
                if ($relative -cne '.installation.json' -and -not $expected.Contains($relative)) { Fail 'installation_modified' 'An unrecorded file is present in a prepared tool directory.' }
            }
        }
        $null = Assert-Physical $Root ([IO.Path]::Combine($directory, $Pin.executable.Replace('/', '\')))
        return [pscustomobject]@{id=$Pin.id; state='verified'; path=$directory; version=$Pin.version; probes=@($receipt.probes); files=@($receipt.files).Count}
    }
    function Download-Archive([string]$Root, $Pin, [string]$Destination) {
        $null = Assert-Physical $Root $Destination
        Add-Type -AssemblyName System.Net.Http
        $handler = [Net.Http.HttpClientHandler]::new(); $handler.AllowAutoRedirect = $false
        $handler.SslProtocols = [Security.Authentication.SslProtocols]::Tls12
        $client = [Net.Http.HttpClient]::new($handler); $client.Timeout = [TimeSpan]::FromMinutes(20)
        $partial = $Destination + '.' + [Guid]::NewGuid().ToString('N') + '.partial'
        $null = Assert-Physical $Root $partial
        $file = $null; $response = $null; $sourceStream = $null
        try {
            [Console]::Error.WriteLine('Downloading pinned ' + $Pin.id + ' ' + $Pin.version + '...')
            $request = $client.GetAsync($Pin.url, [Net.Http.HttpCompletionOption]::ResponseHeadersRead)
            if (-not $request.Wait(30000)) { $client.CancelPendingRequests(); Fail 'download_timeout' 'The official archive server did not answer in time. No automatic retry or alternate source was used.' }
            $response = $request.GetAwaiter().GetResult()
            if ([int]$response.StatusCode -ne 200) { Fail 'download_unavailable' 'The pinned official archive is unavailable. No alternate source was used.' }
            if ($null -ne $response.Content.Headers.ContentLength -and $response.Content.Headers.ContentLength -gt 1073741824) { Fail 'download_size_invalid' 'The archive exceeds the bounded download size. Nothing was extracted.' }
            $sourceStream = $response.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
            $file = [IO.FileStream]::new($partial, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
            $buffer = [byte[]]::new(1048576); $deadline = [DateTime]::UtcNow.AddMinutes(20)
            while ($true) {
                $read = $sourceStream.ReadAsync($buffer, 0, $buffer.Length)
                if (-not $read.Wait(30000) -or [DateTime]::UtcNow -gt $deadline) { Fail 'download_timeout' 'The archive download timed out; its partial file was retained. No automatic retry was attempted.' }
                $count = $read.GetAwaiter().GetResult(); if ($count -eq 0) { break }
                if ($file.Length + $count -gt 1073741824) { Fail 'download_size_invalid' 'The archive exceeds the bounded download size; the partial file was retained.' }
                $file.Write($buffer, 0, $count)
            }
            $file.Flush($true); $file.Dispose(); $file = $null
            $null = Assert-Physical $Root $Destination
            [IO.File]::Move($partial, $Destination)
        } catch {
            if ($_.Exception.Data.Contains('typeserCode')) { throw }
            Fail 'download_failed' 'The pinned archive could not be downloaded. Any partial file was retained; check network and free space.'
        } finally {
            if ($file) { $file.Dispose() }; if ($sourceStream) { $sourceStream.Dispose() }; if ($response) { $response.Dispose() }; $client.Dispose()
        }
    }
    function Install-Tool([string]$Root, $Pin, $Pins, [string]$PinsetHash, [bool]$IsOffline, [bool]$ApplicationTools = $false) {
        $state = Get-Installation $Root $Pin $PinsetHash
        if ($state.state -ceq 'verified') { return $state }
        $cache = [IO.Path]::Combine($Root, '.local\toolchains\downloads'); Ensure-Directory $Root $cache
        $archive = Assert-Physical $Root ([IO.Path]::Combine($cache, $Pin.fileName))
        if (-not [IO.File]::Exists($archive)) {
            if ($IsOffline) { Fail 'archive_missing' 'The pinned archive is not cached. Run prepare without -Offline when downloads are permitted.' }
            Download-Archive $Root $Pin $archive
        }
        if ((Get-FileHash -LiteralPath $archive -Algorithm $Pin.algorithm).Hash.ToLowerInvariant() -cne $Pin.checksum) {
            Fail 'archive_checksum_mismatch' 'The cached/downloaded archive does not match its checked-in checksum. Nothing was extracted or replaced.'
        }
        Add-Type -AssemblyName System.IO.Compression
        $stream = [IO.File]::OpenRead($archive); $zip = $null
        try {
            try { $zip = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Read) }
            catch { Fail 'archive_invalid' 'The checksum-matched file is not a readable ZIP. Nothing was extracted.' }
            $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase); $length = [long]0
            $files = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
            $directories = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
            $stage = [IO.Path]::Combine($Root, '.local\toolchains', '.stage-' + [Guid]::NewGuid().ToString('N').Substring(0,12))
            $entries = $zip.Entries
            if ($ApplicationTools -and $Pin.id -ceq 'postgresql') {
                # The EDB archive also contains pgAdmin and StackBuilder. An application needs the server, client and licenses.
                $entries = @($entries | Where-Object { $_.FullName -cmatch '^pgsql/(?:(?:bin|lib|share)/|(?:commandlinetools_3rd_party_licenses|server_license)\.txt$)' })
            }
            foreach ($entry in $entries) {
                Assert-Relative $entry.FullName
                $normalized = $entry.FullName.TrimEnd('/')
                if (-not $seen.Add($entry.FullName.TrimEnd('/')) -or
                    ($entry.FullName -cne ($Pin.archiveRoot + '/') -and -not $entry.FullName.StartsWith($Pin.archiveRoot + '/', [StringComparison]::Ordinal))) {
                    Fail 'archive_layout_invalid' 'The archive root or entry uniqueness differs from the pinned layout. Nothing was extracted.'
                }
                $parent = $normalized
                while ($parent.Contains('/')) {
                    $parent = $parent.Substring(0, $parent.LastIndexOf('/'))
                    if ($files.Contains($parent)) { Fail 'archive_layout_invalid' 'An archive file is also used as a directory. Nothing was extracted.' }
                    $null = $directories.Add($parent)
                }
                if ($entry.FullName.EndsWith('/')) {
                    if ($files.Contains($normalized)) { Fail 'archive_layout_invalid' 'An archive file is also used as a directory. Nothing was extracted.' }
                    $null = $directories.Add($normalized)
                } else {
                    if ($directories.Contains($normalized)) { Fail 'archive_layout_invalid' 'An archive file is also used as a directory. Nothing was extracted.' }
                    $null = $files.Add($normalized)
                }
                $kind = ($entry.ExternalAttributes -shr 16) -band 61440
                if (($kind -ne 0 -and $kind -ne 32768 -and $kind -ne 16384) -or
                    ($entry.ExternalAttributes -band [int][IO.FileAttributes]::ReparsePoint) -ne 0) {
                    Fail 'archive_link' 'Archive links and special files are forbidden. Nothing was extracted.'
                }
                $length += $entry.Length
                if ($entry.Length -gt 1073741824 -or $length -gt 6442450944) { Fail 'archive_size_invalid' 'The archive exceeds the bounded toolchain extraction size. Nothing was extracted.' }
                $relative = $entry.FullName.Substring($Pin.archiveRoot.Length).TrimStart('/')
                $target = [IO.Path]::Combine($stage,$relative.Replace('/', '\')).TrimEnd('\')
                $parent = if ($entry.FullName.EndsWith('/')) { $target } else { [IO.Path]::GetDirectoryName($target) }
                if ($target.Length -ge 260 -or $parent.Length -ge 248) { Fail 'archive_path_too_long' 'This checkout path exceeds the Windows PowerShell 5.1 extraction limit. Use a shorter physical checkout. Nothing was extracted.' }
            }
            if (Test-Path -LiteralPath $stage) { Fail 'staging_collision' 'The new staging path is already occupied. It was not reused.' }
            Ensure-Directory $Root $stage
            foreach ($entry in $entries) {
                $relative = $entry.FullName.Substring($Pin.archiveRoot.Length).TrimStart('/')
                if (-not $relative) { continue }
                $target = Assert-Physical $Root ([IO.Path]::Combine($stage, $relative.Replace('/', '\')))
                if ($entry.FullName.EndsWith('/')) { Ensure-Directory $Root $target.TrimEnd('\'); continue }
                Ensure-Directory $Root ([IO.Path]::GetDirectoryName($target))
                $sourceStream = $entry.Open(); $file = $null
                try { $file = [IO.FileStream]::new($target, [IO.FileMode]::CreateNew); $sourceStream.CopyTo($file) }
                finally { if ($file) { $file.Dispose() }; $sourceStream.Dispose() }
            }
            $directory = Assert-Physical $Root $stage
            $inventory = [Collections.Generic.List[object]]::new()
            foreach ($entry in $entries) {
                if ($entry.FullName.EndsWith('/')) { continue }
                $relative = $entry.FullName.Substring($Pin.archiveRoot.Length + 1)
                $file = Assert-Physical $Root ([IO.Path]::Combine($directory, $relative.Replace('/', '\')))
                $inventory.Add([pscustomobject]@{path=$relative; sha256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant()})
            }
            $probes = @(Test-ToolVersion $Root $Pin $directory $Pins)
            $receipt = [ordered]@{format=1; id=$Pin.id; version=$Pin.version; archiveChecksum=$Pin.checksum; pinsetHash=$PinsetHash; files=$inventory; probes=$probes}
            $receiptPath = Assert-Physical $Root ([IO.Path]::Combine($directory, '.installation.json'))
            $file = [IO.FileStream]::new($receiptPath, [IO.FileMode]::CreateNew)
            try { $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($receipt | ConvertTo-Json -Depth 8)); $file.Write($bytes,0,$bytes.Length); $file.Flush($true) } finally { $file.Dispose() }
            $destination = Assert-Physical $Root ([IO.Path]::Combine($Root, '.local\toolchains', $Pin.directory))
            if (Test-Path -LiteralPath $destination) { Fail 'installation_race' 'The tool destination appeared during preparation. It was not overwritten.' }
            [IO.Directory]::Move($directory, $destination)
            return Get-Installation $Root $Pin $PinsetHash
        } finally { if ($zip) { $zip.Dispose() }; $stream.Dispose() }
    }
    function Inspect-Project([string]$Root, [string]$Node) {
        foreach ($relative in @('src\tooling\local-settings.ts','src\tooling\app-registry.ts','secrets\dev-secrets.json','node_modules')) {
            $null = Assert-Physical $Root ([IO.Path]::Combine($Root, $relative))
        }
        $code = @'
import {readLocalDevSettings} from './src/tooling/local-settings.ts';
import {AppCatalog} from './src/tooling/app-catalog.ts';
import {LauncherPaths} from './src/tooling/launcher-paths.ts';
import {existsSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
(() => {
    const root = realpathSync(process.cwd());
    const report = {nodePath: process.execPath, loaderPath: fileURLToPath(import.meta.resolve('./src/tooling/local-settings.ts')), registryPath: fileURLToPath(import.meta.resolve('./src/tooling/app-registry.ts')), settings: 'missing', registry: 'invalid', ports: [], dependencies: 'missing', dependencyPaths: {}};
    if (report.loaderPath !== path.join(root,'src/tooling/local-settings.ts') || report.registryPath !== path.join(root,'src/tooling/app-registry.ts')) throw new Error('Module ownership mismatch');
    if (existsSync(path.join(root,'secrets/dev-secrets.json'))) {
        try { readLocalDevSettings(); report.settings = 'valid'; } catch { report.settings = 'invalid'; }
    }
    try {
        const registry = new AppCatalog(new LauncherPaths(root)).combined.registry;
        const ports = [registry.environments.dev.authoringPort];
        for (const app of Object.values(registry.applications)) {
            const target = app.targets.dev;
            if (!target) continue;
            ports.push(target.entryPointId, target.entryPointId+1);
            if (app.requestMode !== 'dba') ports.push(target.entryPointId+2);
        }
        report.ports = [...new Set(ports)].sort((a,b)=>a-b); report.registry = 'valid';
    } catch {}
    const modules = path.join(root,'node_modules');
    if (existsSync(modules)) {
        report.dependencies = 'present_unverified';
        for (const specifier of ['vite','typescript','react','@babel/parser']) {
            try {
                const packageRoot = path.join(modules, specifier);
                if (!existsSync(path.join(packageRoot, 'package.json'))) {
                    if (report.dependencies !== 'outside_checkout') report.dependencies = 'incomplete';
                    continue;
                }
                if (realpathSync(packageRoot) !== packageRoot) { report.dependencies = 'outside_checkout'; continue; }
                const resolved = realpathSync(fileURLToPath(import.meta.resolve(specifier)));
                if (!resolved.startsWith(modules + path.sep)) { report.dependencies = 'outside_checkout'; continue; }
                report.dependencyPaths[specifier] = resolved;
            } catch { if (report.dependencies !== 'outside_checkout') report.dependencies = 'incomplete'; }
        }
    }
    process.stdout.write(JSON.stringify(report));
})();
'@
        $result = Invoke-Owned $Root $Node @('--input-type=module','-') $code
        if ($result.code -ne 0) { Fail 'loader_unavailable' 'The checkout-local settings/registry loaders could not run. No parent modules or environment credentials were used.' }
        try { return ConvertFrom-Json -InputObject $result.stdout } catch { Fail 'loader_unavailable' 'The checkout-local loaders returned an invalid diagnostic response.' }
    }
    function Read-Hidden([string]$Prompt) {
        $secure = Read-Host $Prompt -AsSecureString
        $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $secure.Dispose() }
    }
    function Assert-PlanFields($Value, [string[]]$Fields) {
        if ($Value -isnot [Management.Automation.PSCustomObject]) {
            Fail 'plan_input_invalid' 'Expected the documented plan object; no input values were printed.'
        }
        $names = @($Value.PSObject.Properties | ForEach-Object { $_.Name })
        if ($names.Count -ne $Fields.Count) { Fail 'plan_input_invalid' 'Unexpected or missing plan fields; do not include credentials.' }
        foreach ($name in $names) {
            if ($Fields -cnotcontains $name) { Fail 'plan_input_invalid' 'Unexpected plan field; do not include credentials.' }
        }
    }
    function Get-PlanNames($Value, [string[]]$Allowed) {
        if ($Value -isnot [Array] -or $Value.Count -eq 0) {
            Fail 'plan_selection_required' 'Choose at least one action and configuration, or cancel the plan.'
        }
        $seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::Ordinal)
        foreach ($name in $Value) {
            if ($name -isnot [string] -or $Allowed -cnotcontains $name -or -not $seen.Add($name)) {
                Fail 'plan_selection_invalid' 'A plan selection is unknown or repeated; no action was performed.'
            }
            $name
        }
    }
    function Read-StartupSelection([string]$Root, [bool]$FromStdin, [string]$Context = 'plan') {
        # This branch deliberately uses no tool executable, private settings or network.
        $files = @('common-resources/typeser-demo-apps.json')
        $index = 'common-resources/typeser-apps.json'
        $local = Assert-Physical $Root ([IO.Path]::GetFullPath([IO.Path]::Combine($Root,$index)))
        if (Test-Path -LiteralPath $local) {
            $optional = Read-Json $local 'registry_invalid'
            if ($optional.PSObject.Properties.Name -ccontains 'include') {
                Assert-PlanFields $optional @('include')
                if ($optional.include -isnot [array]) { Fail 'registry_invalid' 'Expected an include list.' }
                foreach ($file in $optional.include) {
                    if ($file -isnot [string] -or $file -cnotmatch '^solutions/[a-z0-9][a-z0-9_-]*/typeser-apps\.json$') {
                        Fail 'registry_invalid' 'Expected solutions/<name>/typeser-apps.json.'
                    }
                    $files += $file
                }
            } else { $files += $index }
        }
        $owners = @{}
        $applicationsByName = [ordered]@{}
        $environments = @{}
        foreach ($file in $files) {
            $manifest = Read-Json (Assert-Physical $Root ([IO.Path]::GetFullPath([IO.Path]::Combine($Root,$file)))) 'registry_invalid'
            if ($manifest.schemas -isnot [Management.Automation.PSCustomObject] -or $manifest.applications -isnot [Management.Automation.PSCustomObject]) {
                Fail 'registry_invalid' 'Plan requires configuration and application entries.'
            }
            foreach ($entry in $manifest.environments.PSObject.Properties) {
                if ($environments.ContainsKey($entry.Name)) {
                    foreach ($field in @('database','authoringProfile','authoringPort','runtimeProfile','runtimePort','rootOrigin')) {
                        if ($environments[$entry.Name].$field -cne $entry.Value.$field) { Fail 'registry_invalid' "Conflicting environment $($entry.Name) in $file." }
                    }
                } else { $environments[$entry.Name] = $entry.Value }
            }
            foreach ($key in $manifest.schemas.PSObject.Properties.Name) {
                if ($key -cnotmatch '^[a-z][a-z0-9_]*$') { Fail 'registry_invalid' 'Invalid configuration identifier.' }
                if ($owners.ContainsKey($key)) { Fail 'registry_invalid' "Duplicate configuration $key in $($owners[$key].file) and $file." }
                $owners[$key] = @{file=$file; registry=$manifest}
            }
            foreach ($key in $manifest.applications.PSObject.Properties.Name) {
                if ($applicationsByName.Contains($key)) { Fail 'registry_invalid' "Duplicate application $key in $file." }
                $applicationsByName[$key]=$manifest.applications.$key
            }
        }
        $configurationNames = @($owners.Keys | Where-Object { $owners[$_].registry.schemas.$_.targets.PSObject.Properties.Name -ccontains 'dev' } | Sort-Object)
        if (!$configurationNames.Count) { Fail 'registry_invalid' 'Plan requires named configurations in this checkout.' }
        $actionNames = @('check','settings','build','bootstrap','start','first-publication')
        $inputValue = $null
        if ($FromStdin) {
            $text = [Console]::In.ReadToEnd()
            if ($text.Trim()) {
                try { $inputValue = ConvertFrom-Json -InputObject $text -ErrorAction Stop }
                catch { Fail 'plan_input_invalid' 'Expected plan JSON on standard input; input values were not printed.' }
            }
        } else {
            if ($Context -ceq 'apply') {
                [Console]::Out.WriteLine('TypeSer apply supports build only. After selection it restores project dependencies, checks all TypeScript/Java sources and builds the selected browser entries. It does not install tools, connect to a database, or start services.')
                $interactiveActionNames=@('build')
            } else {
                [Console]::Out.WriteLine('TypeSer startup plan. This read-only step does not install, configure, connect to PostgreSQL, build, or start services.')
                $interactiveActionNames=$actionNames
            }
            $answer = Read-Host ('Actions, comma separated (' + ($interactiveActionNames -join ', ') + '); blank or cancel to stop')
            if ($answer -and $answer -cne 'cancel') {
                $actions = @(Get-PlanNames @($answer.Split(',') | ForEach-Object { $_.Trim() }) $interactiveActionNames)
                $answer = Read-Host ('Configurations, comma separated (' + ($configurationNames -join ', ') + '); blank or cancel to stop')
                if ($answer -and $answer -cne 'cancel') {
                    $selected = @(Get-PlanNames @($answer.Split(',') | ForEach-Object { $_.Trim() }) $configurationNames)
                    $nodePath = Read-Host 'Existing Node executable path (blank = not selected)'
                    $javaPath = Read-Host 'Existing Java executable path (blank = not selected)'
                    $mavenPath = Read-Host 'Existing Maven command path (blank = not selected)'
                    $database = $null
                    $needsDatabase = @($actions | Where-Object { $_ -cin @('check','settings','bootstrap','start','first-publication') }).Count -ne 0
                    $databaseHost = if ($needsDatabase) { Read-Host 'Existing PostgreSQL host: localhost, 127.0.0.1 or ::1 (blank = not selected)' } else { '' }
                    if ($needsDatabase -and $databaseHost) {
                        $portText = Read-Host 'Existing PostgreSQL port'
                        $port = 0
                        if (-not [int]::TryParse($portText, [ref]$port)) { Fail 'plan_database_invalid' 'Specify an existing local database port; no server was contacted.' }
                        $database = [pscustomobject]@{host=$databaseHost; port=$port; name=(Read-Host 'Existing database name (no user or password)')}
                    }
                    $inputValue = [pscustomobject]@{actions=$actions; configurations=$selected;
                        tools=[pscustomobject]@{node=$nodePath; java=$javaPath; maven=$mavenPath}; database=$database}
                }
            }
        }
        if ($null -eq $inputValue) {
            return [pscustomobject]@{selection=$null}
        }
        Assert-PlanFields $inputValue @('actions','configurations','tools','database')
        $actions = @(Get-PlanNames $inputValue.actions $actionNames)
        $configurations = @(Get-PlanNames $inputValue.configurations $configurationNames)
        Assert-PlanFields $inputValue.tools @('node','java','maven')
        $applications = @()
        foreach ($entry in $applicationsByName.GetEnumerator()) {
            if ($entry.Value.PSObject.Properties.Name -cnotcontains 'schema') { Fail 'registry_invalid' 'An application has no configuration.' }
            if ($configurations -ccontains $entry.Value.schema -and $entry.Value.targets.PSObject.Properties.Name -ccontains 'dev') { $applications += $entry.Key }
        }
        foreach ($configuration in $configurations) {
            if (@($applications | Where-Object { $applicationsByName[$_].schema -ceq $configuration }).Count -eq 0) {
                Fail 'registry_invalid' 'A selected configuration has no application entries.'
            }
        }
        foreach ($id in @('node','java','maven')) { $null = Get-SelectionToolSpelling $inputValue.tools.$id }
        if ($null -ne $inputValue.database) {
            Assert-PlanFields $inputValue.database @('host','port','name')
            $db = $inputValue.database
            if ($db.host -isnot [string] -or @('localhost','127.0.0.1','::1') -cnotcontains $db.host -or
                ($db.port -isnot [int] -and $db.port -isnot [long]) -or $db.port -lt 1 -or $db.port -gt 65535 -or
                $db.name -isnot [string] -or $db.name -cnotmatch '^[a-z_][a-z0-9_]{0,62}$') {
                Fail 'plan_database_invalid' 'Specify an existing loopback database identity without credentials.'
            }
        }
        return [pscustomobject]@{selection=$inputValue; actions=$actions; configurations=$configurations; applications=$applications}
    }
    function Get-SelectionToolSpelling($Value) {
        if ($null -eq $Value) { return $null }
        if ($Value -isnot [string]) { Fail 'plan_input_invalid' 'A tool path must be text or null.' }
        if ($Value -ceq '') { return $null }
        if ($Value -notmatch '^[A-Za-z]:[\\/]') { Fail 'plan_tool_path_invalid' 'Use an explicit absolute local tool path.' }
        foreach ($part in @($Value -split '[\\/]')) {
            if ($part -ceq '..') { Fail 'plan_tool_path_invalid' 'Use a direct physical tool path.' }
        }
        $full = [IO.Path]::GetFullPath($Value)
        return $full
    }
    function Get-SelectionToolPath($Value) {
        $full = Get-SelectionToolSpelling $Value
        if (-not $full) { return $null }
        $null = Assert-Physical ([IO.Path]::GetPathRoot($full).TrimEnd('\')) $full
        return $full
    }
    function New-StartupPlan([string]$Root, $Pins, [bool]$FromStdin) {
        $context = Read-StartupSelection $Root $FromStdin
        $inputValue = $context.selection
        if ($null -eq $inputValue) { return [ordered]@{command='plan'; status='cancelled'; root=$Root; actions=@(); configurations=@(); quickStartReady=$false} }
        $actions=@($context.actions); $configurations=@($context.configurations); $applications=@($context.applications)
        $actionNames=@('check','settings','build','bootstrap','start','first-publication')
        $missing = @(); $tools = @()
        foreach ($id in @('node','java','maven')) {
            $required = $id -ceq 'node' -or @($actions | Where-Object { $_ -cin @('check','build','start') }).Count -ne 0 -or
                ($id -ceq 'java' -and ($actions -ccontains 'first-publication' -or $actions -ccontains 'bootstrap'))
            $selectedPath = $inputValue.tools.$id
            if ($null -ne $selectedPath -and $selectedPath -isnot [string]) { Fail 'plan_input_invalid' 'A tool path must be text or null.' }
            $state = 'not_required'; $full = $null
            if ($required) {
                $state = 'not_selected'
                if ($selectedPath) {
                    if ($selectedPath -notmatch '^[A-Za-z]:[\\/]') { Fail 'plan_tool_path_invalid' 'Use an explicit absolute local tool path, without PATH discovery.' }
                    $full = [IO.Path]::GetFullPath($selectedPath)
                    $null = Assert-Physical ([IO.Path]::GetPathRoot($full).TrimEnd('\')) $full
                    $state = if ([IO.File]::Exists($full)) {'present_unverified'} else {'missing'}
                }
                if ($state -cne 'present_unverified') { $missing += $id }
            }
            $pin = $Pins.tools | Where-Object { $_.id -ceq $id }
            $tools += [ordered]@{id=$id; required=$required; state=$state; path=$full; referenceVersion=$pin.runtimeVersion; versionCheck='not_run'}
        }
        $needsDatabase = @($actions | Where-Object { $_ -cin @('check','settings','bootstrap','start','first-publication') }).Count -ne 0
        $database = [ordered]@{required=$needsDatabase; state='not_selected'; target=$null; connectionCheck='not_run'}
        if ($null -ne $inputValue.database) {
            Assert-PlanFields $inputValue.database @('host','port','name')
            $db = $inputValue.database
            if ($db.host -isnot [string] -or @('localhost','127.0.0.1','::1') -cnotcontains $db.host -or
                ($db.port -isnot [int] -and $db.port -isnot [long]) -or $db.port -lt 1 -or $db.port -gt 65535 -or
                $db.name -isnot [string] -or $db.name -cnotmatch '^[a-z_][a-z0-9_]{0,62}$') {
                Fail 'plan_database_invalid' 'Specify an existing loopback PostgreSQL host, integer port and database name, without credentials.'
            }
            $database.state='selected_unverified'; $database.target=$db
        }
        if ($needsDatabase -and $database.state -ceq 'not_selected') { $missing += 'database' }
        $steps = @()
        foreach ($action in $actionNames) {
            if ($actions -ccontains $action) { $steps += [ordered]@{action=$action; configurations=$configurations; status='not_run'} }
        }
        return [ordered]@{command='plan'; status='planned'; root=$Root; actions=$actions; configurations=$configurations;
            applications=$applications; tools=$tools; database=$database; missing=$missing; steps=$steps;
            settings='not_read'; toolsExecuted=$false; runtime='not_started'; quickStartReady=$false;
            nextStep='Use apply for only the single selected build. Other selected-resource actions remain unimplemented. This plan does not save or execute anything or invoke the prepared-target runner.'}
    }
    function New-SelectedBuildSettings([string]$Root) {
        $directory = [IO.Path]::Combine($Root,'.local\toolchains\.home'); Ensure-Directory $Root $directory
        $entries = @(@('npm-user.npmrc',''),@('npm-global.npmrc',''),@('maven-settings.xml','<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"/>'))
        foreach ($entry in $entries) {
            $file = Assert-Physical $Root ([IO.Path]::Combine($directory,$entry[0]))
            if ([IO.File]::Exists($file) -and [IO.File]::ReadAllText($file) -cne $entry[1]) { Fail 'build_settings_obstructed' 'Existing tool settings differ and were not overwritten.' }
        }
        $owner=[Security.Principal.WindowsIdentity]::GetCurrent().User
        $security=[Security.AccessControl.FileSecurity]::new(); $security.SetOwner($owner); $security.SetAccessRuleProtection($true,$false)
        $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($owner,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.AccessControlType]::Allow))
        foreach ($entry in $entries) {
            $file = Assert-Physical $Root ([IO.Path]::Combine($directory,$entry[0]))
            if ([IO.File]::Exists($file)) { continue }
            $temporary = Assert-Physical $Root ([IO.Path]::Combine($directory,'.build-' + [Guid]::NewGuid().ToString('N') + '.tmp'))
            $stream=[IO.FileStream]::new($temporary,[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::FullControl,[IO.FileShare]::None,4096,[IO.FileOptions]::None,$security)
            try { $bytes=[Text.UTF8Encoding]::new($false).GetBytes($entry[1]);$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true) } finally { $stream.Dispose() }
            $null=Assert-Physical $Root $file
            try { [IO.File]::Move($temporary,$file) } catch { Fail 'build_settings_race' 'A tool settings file appeared. It was not overwritten; inspect the private temporary file.' }
        }
    }
    function Apply-StartupSelection([string]$Root, $Pins, [string]$PinsetHash, [bool]$FromStdin) {
        $context=Read-StartupSelection $Root $FromStdin 'apply'
        if ($null -eq $context.selection) { return [pscustomobject]@{code=0;data=[ordered]@{command='apply';status='cancelled';root=$Root;quickStartReady=$false}} }
        if ($context.actions.Count -ne 1 -or $context.actions[0] -cne 'build') { Fail 'selected_actions_not_implemented' 'Apply currently accepts only the single build action.' }
        $selection=$context.selection
        foreach ($id in @('node','java','maven')) {
            $selected=Get-SelectionToolPath $selection.tools.$id
            if (-not $selected -or -not [IO.File]::Exists($selected)) { Fail 'selected_tool_missing' 'Select existing Node, JDK and Maven; missing tools are not installed.' }
        }
        $node=Get-SelectionToolPath $selection.tools.node
        $probe=Invoke-SelectedNode $Root $node $Pins $PinsetHash @('--version')
        $nodePin=$Pins.tools | Where-Object { $_.id -ceq 'node' }
        $null=Assert-Version $probe ('(?m)^v' + [regex]::Escape($nodePin.runtimeVersion) + '\s*$') 'Node'
        New-SelectedBuildSettings $Root
        $capability=Get-LauncherCapability $Root $true
        $envelope=[ordered]@{format=1;capability=$capability;selection=$selection} | ConvertTo-Json -Depth 8 -Compress
        $script=Assert-Physical $Root ([IO.Path]::Combine($Root,'scripts\typeser.mjs'))
        $operation=Invoke-SelectedNode $Root $node $Pins $PinsetHash @($script,'selected-build') $envelope 3600000
        try { $data=ConvertFrom-Json -InputObject $operation.stdout -ErrorAction Stop } catch { Fail 'launcher_response_invalid' 'Selected build did not return a structured result. Inspect its owned logs.' }
        return [pscustomobject]@{code=$operation.code;data=$data}
    }
    function New-Settings([string]$Root, [bool]$FromStdin) {
        $directory = [IO.Path]::Combine($Root, 'secrets'); Ensure-Directory $Root $directory
        $path = Assert-Physical $Root ([IO.Path]::Combine($directory, 'dev-secrets.json'))
        if (Test-Path -LiteralPath $path) { Fail 'settings_race' 'The settings file appeared. It was not overwritten; validate it with doctor.' }
        if ($FromStdin) {
            try {
                $inputJson = [Console]::In.ReadToEnd()
                if (-not $inputJson.TrimStart().StartsWith('{')) { Fail 'settings_input_invalid' 'Expected a database settings JSON object on standard input.' }
                $settingsInput = ConvertFrom-Json -InputObject $inputJson -ErrorAction Stop
            }
            catch { Fail 'settings_input_invalid' 'Expected three database settings as JSON on standard input. Values were not printed.' }
        } else {
            $settingsInput = [pscustomobject]@{TYPESER_DATABASE_URL=(Read-Hidden 'JDBC PostgreSQL URL (hidden)'); TYPESER_DATABASE_USER=(Read-Hidden 'Database user (hidden)'); TYPESER_DATABASE_PASSWORD=(Read-Hidden 'Database password (hidden)')}
        }
        $keys = @('TYPESER_DATABASE_URL','TYPESER_DATABASE_USER','TYPESER_DATABASE_PASSWORD')
        if ($settingsInput -isnot [Management.Automation.PSCustomObject]) { Fail 'settings_input_invalid' 'Expected exactly the three database setting names. No file was written.' }
        $providedKeys = @($settingsInput.PSObject.Properties | ForEach-Object { $_.Name })
        if ($providedKeys.Count -ne 3) { Fail 'settings_input_invalid' 'Expected exactly the three database setting names. No file was written.' }
        foreach ($key in $keys) {
            if ($providedKeys -cnotcontains $key -or $settingsInput.$key -isnot [string] -or
                -not $settingsInput.$key.Trim() -or $settingsInput.$key -match '^<[^>]+>$') { Fail 'settings_input_invalid' 'Database settings must be nonblank strings without placeholders. No file was written.' }
        }
        $random = [byte[]]::new(32); $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $generator.GetBytes($random) } finally { $generator.Dispose() }
        $values = [ordered]@{TYPESER_DATABASE_URL=$settingsInput.TYPESER_DATABASE_URL; TYPESER_DATABASE_USER=$settingsInput.TYPESER_DATABASE_USER; TYPESER_DATABASE_PASSWORD=$settingsInput.TYPESER_DATABASE_PASSWORD; TYPESER_DEPLOY_TOKEN=([BitConverter]::ToString($random).Replace('-','').ToLowerInvariant())}
        $temporary = Assert-Physical $Root ([IO.Path]::Combine($directory, '.dev-secrets-' + [Guid]::NewGuid().ToString('N') + '.tmp'))
        $security = [Security.AccessControl.FileSecurity]::new()
        $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $security.SetOwner($owner); $security.SetAccessRuleProtection($true, $false)
        $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($owner, [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.AccessControlType]::Allow))
        $file = [IO.FileStream]::new($temporary, [IO.FileMode]::CreateNew, [Security.AccessControl.FileSystemRights]::FullControl,
            [IO.FileShare]::None, 4096, [IO.FileOptions]::None, $security)
        try {
            $bytes = [Text.UTF8Encoding]::new($false).GetBytes(($values | ConvertTo-Json)); $file.Write($bytes,0,$bytes.Length); $file.Flush($true)
        } finally { $file.Dispose() }
        $null = Assert-Physical $Root $path
        try { [IO.File]::Move($temporary, $path) } catch { Fail 'settings_race' 'Settings could not be installed atomically. Existing settings were not overwritten; a private temporary file remains under secrets.' }
    }

    function Get-LauncherCapability([string]$Root, [bool]$Create) {
        $directory = [IO.Path]::Combine($Root, 'secrets')
        $path = Assert-Physical $Root ([IO.Path]::Combine($directory, 'launcher-control.key'))
        $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
        if (-not [IO.File]::Exists($path)) {
            if (-not $Create) { Fail 'launcher_key_missing' 'The private launcher control key is missing. No process was contacted or adopted.' }
            Ensure-Directory $Root $directory
            $security = [Security.AccessControl.FileSecurity]::new()
            $security.SetOwner($owner); $security.SetAccessRuleProtection($true, $false)
            $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($owner, [Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.AccessControlType]::Allow))
            $temporary = Assert-Physical $Root ([IO.Path]::Combine($directory, '.launcher-' + [Guid]::NewGuid().ToString('N') + '.tmp'))
            $random = [byte[]]::new(32); $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
            try { $generator.GetBytes($random) } finally { $generator.Dispose() }
            $text = [BitConverter]::ToString($random).Replace('-','').ToLowerInvariant()
            $stream = [IO.FileStream]::new($temporary,[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::FullControl,[IO.FileShare]::None,4096,[IO.FileOptions]::None,$security)
            try { $bytes=[Text.Encoding]::ASCII.GetBytes($text);$stream.Write($bytes,0,$bytes.Length);$stream.Flush($true) }
            finally { $stream.Dispose() }
            $null = Assert-Physical $Root $path
            try { [IO.File]::Move($temporary,$path) }
            catch { Fail 'launcher_key_race' 'The private control key appeared concurrently. Existing files were not overwritten; inspect the retained private temporary file.' }
        }
        $access = [IO.File]::GetAccessControl($path)
        $rules = @($access.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier]))
        if ($access.GetOwner([Security.Principal.SecurityIdentifier]) -ne $owner -or -not $access.AreAccessRulesProtected -or
            $rules.Count -ne 1 -or $rules[0].IdentityReference -ne $owner -or $rules[0].AccessControlType -ne [Security.AccessControl.AccessControlType]::Allow) {
            Fail 'launcher_key_permissions' 'The control key must be private to its current owner. Permissions were not changed.'
        }
        $value = [IO.File]::ReadAllText($path,[Text.Encoding]::ASCII)
        if ($value -cnotmatch '^[a-f0-9]{64}$') { Fail 'launcher_key_invalid' 'The private control key is invalid. It was not printed or overwritten.' }
        return $value
    }

    function New-PreparedSettings([string]$Root, [string]$Node) {
        $check = "import {LauncherPaths} from './src/tooling/launcher-paths.ts'; import {preparedTarget,assertNewCluster} from './src/tooling/owned-postgres.ts'; (()=>{ const p=new LauncherPaths(process.cwd()); const t=preparedTarget(p); assertNewCluster(p,t); process.stdout.write(JSON.stringify(t)); })();"
        $probe = Invoke-Owned $Root $Node @('--input-type=module','-') $check
        if ($probe.code -ne 0) { Fail 'prepared_target_invalid' 'The explicit fresh target failed its physical/ownership checks. No settings were written.' }
        $target = ConvertFrom-Json -InputObject $probe.stdout
        $directory = [IO.Path]::Combine($Root,'secrets'); Ensure-Directory $Root $directory
        foreach ($name in @('dev-secrets.json','postgres-initdb.pw','postgres.pgpass')) {
            $candidate = Assert-Physical $Root ([IO.Path]::Combine($directory,$name))
            if ([IO.File]::Exists($candidate)) { Fail 'prepared_settings_exist' 'Prepared settings already exist or are partial. No values were read, regenerated or overwritten.' }
        }
        $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
        $security = [Security.AccessControl.FileSecurity]::new(); $security.SetOwner($owner); $security.SetAccessRuleProtection($true,$false)
        $security.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($owner,[Security.AccessControl.FileSystemRights]::FullControl,[Security.AccessControl.AccessControlType]::Allow))
        $bytes = [byte[]]::new(64); $generator = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $generator.GetBytes($bytes) } finally { $generator.Dispose() }
        $password = [BitConverter]::ToString($bytes,0,32).Replace('-','').ToLowerInvariant()
        $token = [BitConverter]::ToString($bytes,32,32).Replace('-','').ToLowerInvariant()
        $settings = [ordered]@{TYPESER_DATABASE_URL=('jdbc:postgresql://127.0.0.1:' + $target.port + '/' + $target.database); TYPESER_DATABASE_USER=$target.owner; TYPESER_DATABASE_PASSWORD=$password; TYPESER_DEPLOY_TOKEN=$token}
        foreach ($entry in @(@('postgres-initdb.pw',($password + "`n")),@('postgres.pgpass',('127.0.0.1:' + $target.port + ':*:typeser_owner:' + $password + "`n")),@('dev-secrets.json',($settings | ConvertTo-Json)))) {
            $destination = Assert-Physical $Root ([IO.Path]::Combine($directory,$entry[0]))
            $stream = [IO.FileStream]::new($destination,[IO.FileMode]::CreateNew,[Security.AccessControl.FileSystemRights]::FullControl,[IO.FileShare]::None,4096,[IO.FileOptions]::None,$security)
            try { $content=[Text.UTF8Encoding]::new($false).GetBytes($entry[1]);$stream.Write($content,0,$content.Length);$stream.Flush($true) } finally { $stream.Dispose() }
        }
    }

    try {
        if ($Command -cnotin @('plan','apply','prepare','setup','doctor','start','status','stop','build') -or $Tool -cnotin @('all','node','java','maven','postgresql') -or
            ($Command -cne 'prepare' -and ($Tool -cne 'all' -or $Offline)) -or ($Command -cnotin @('plan','apply','setup') -and $InputFromStdin) -or
            ($PreparedTarget -and ($Command -cnotin @('setup','start') -or $InputFromStdin))) {
            Fail 'usage' 'Use plan [-InputFromStdin] (default), apply [-InputFromStdin] (build-only), prepare [-Tool node|java|maven|postgresql|all] [-Offline], setup [-InputFromStdin], doctor, build, start, status, or stop; add -Json. Plan performs no setup or startup. Runtime start still requires the separately verified owned PostgreSQL target.'
        }
        if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT -or -not [Environment]::Is64BitProcess -or
            -not [Environment]::Is64BitOperatingSystem -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString() -cne 'X64') { Fail 'unsupported_platform' 'This preparation candidate requires Windows x64 and 64-bit PowerShell.' }
        if ($PSVersionTable.PSVersion.Major -ne 5 -or $PSVersionTable.PSVersion.Minor -lt 1) { Fail 'unsupported_powershell' 'Run scripts/toolchains/checkout.ps1 with Windows PowerShell 5.1.' }
        # A caller may inherit PowerShell 7's PSModulePath. Bind the existing Windows
        # host modules explicitly, in this invocation's local scope, without profiles.
        foreach ($hostModule in @('Microsoft.PowerShell.Management','Microsoft.PowerShell.Utility')) {
            Import-Module -Name ([IO.Path]::Combine($PSHOME, 'Modules', $hostModule, ($hostModule + '.psd1'))) -Scope Local -Force -ErrorAction Stop
        }
        $distribution = [IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot,'..','..')).TrimEnd('\')
        $root = $distribution
        if ($ApplicationRoot) {
            if ($Command -cne 'prepare' -or $Tool -cnotin @('java','postgresql')) { Fail 'usage' 'An application can prepare Java or PostgreSQL.' }
            $root = Assert-Physical $ApplicationRoot $ApplicationRoot
            if (-not [IO.File]::Exists((Assert-Physical $root ([IO.Path]::Combine($root,'typeser-apps.json'))))) { Fail 'application_invalid' 'Expected the new application registry.' }
        } else {
            foreach ($name in @('pom.xml','common-resources/typeser-demo-apps.json')) {
                $file = Assert-Physical $root ([IO.Path]::GetFullPath([IO.Path]::Combine($root, $name)))
                if (-not [IO.File]::Exists($file)) { Fail 'checkout_invalid' 'Launch this script from a physical TypeSer checkout containing pom.xml and common-resources/typeser-demo-apps.json.' }
            }
        }
        $pins = Read-Pinset $distribution
        $pinsetHash = (Get-FileHash -LiteralPath ([IO.Path]::Combine($distribution,'scripts\toolchains\windows-x64.json')) -Algorithm SHA256).Hash.ToLowerInvariant()
        $result = $null; $exitCode = 0
        if ($Command -ceq 'plan') {
            $result = New-StartupPlan $root $pins ([bool]$InputFromStdin)
            if ($result.status -ceq 'planned' -and $result.missing.Count -ne 0) { $exitCode = 2 }
        } elseif ($Command -ceq 'apply') {
            $selectedResult=Apply-StartupSelection $root $pins $pinsetHash ([bool]$InputFromStdin)
            $result=$selectedResult.data; $exitCode=$selectedResult.code
        } elseif ($Command -cin @('start','status','stop','build')) {
            $activePath = Assert-Physical $root ([IO.Path]::Combine($root,'.local\launcher\active.json'))
            if ($Command -cin @('status','stop') -and -not [IO.File]::Exists($activePath)) {
                $result = [ordered]@{root=$root;phase='not_running';quickStartReady=$false}
            } else {
                $nodePin = $pins.tools | Where-Object { $_.id -ceq 'node' }
                $nodeState = Get-Installation $root $nodePin $pinsetHash
                if ($nodeState.state -cne 'verified') { Fail 'node_not_prepared' 'Run prepare -Tool node. No PATH installation is used by lifecycle commands.' }
                $node = Assert-Physical $root ([IO.Path]::Combine($nodeState.path,$nodePin.executable.Replace('/','\')))
                $script = Assert-Physical $root ([IO.Path]::Combine($root,'scripts\typeser.mjs'))
                $capability = Get-LauncherCapability $root ($Command -cin @('start','build'))
                $envelope = @{capability=$capability;preparedTarget=[bool]$PreparedTarget} | ConvertTo-Json -Compress
                $operation = Invoke-Owned $root $node @($script,'managed',$Command) $envelope 3600000 ($Command -ceq 'start')
                try { $result = ConvertFrom-Json -InputObject $operation.stdout -ErrorAction Stop }
                catch { Fail 'launcher_response_invalid' 'The owned launcher did not return a structured result. Inspect its local run logs; no process was force-stopped.' }
                $exitCode = $operation.code
            }
        } elseif ($Command -ceq 'prepare') {
            $base = [IO.Path]::Combine($root,'.local\toolchains'); Ensure-Directory $root $base
            $lockPath = Assert-Physical $root ([IO.Path]::Combine($base,'.prepare.lock'))
            if ([IO.File]::Exists($lockPath) -and ([IO.FileInfo]$lockPath).Length -ne 0) { Fail 'lock_obstructed' 'The preparation lock path is occupied by unrelated content.' }
            try { $lock = [IO.FileStream]::new($lockPath,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None) }
            catch { Fail 'preparation_busy' 'Another preparation owns this checkout lock. No second installer was started.' }
            try {
                $profileDirectory = [IO.Path]::Combine($base,'.home'); Ensure-Directory $root $profileDirectory
                foreach ($entry in @(@('npm-user.npmrc',''),@('npm-global.npmrc',''),@('maven-settings.xml','<settings xmlns="http://maven.apache.org/SETTINGS/1.2.0"/>'))) {
                    $path = Assert-Physical $root ([IO.Path]::Combine($profileDirectory,$entry[0]))
                    if ([IO.File]::Exists($path)) {
                        if ([IO.File]::ReadAllText($path) -cne $entry[1]) { Fail 'tool_settings_obstructed' 'Managed tool settings differ from the public empty configuration. They were not overwritten.' }
                    } else {
                        $file = [IO.FileStream]::new($path,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
                        try { $bytes=[Text.UTF8Encoding]::new($false).GetBytes($entry[1]);$file.Write($bytes,0,$bytes.Length);$file.Flush($true) }
                        finally { $file.Dispose() }
                    }
                }
                $states = @()
                foreach ($pin in $pins.tools) {
                    if ($Tool -cne 'all' -and $pin.id -cne $Tool -and -not ($Tool -ceq 'maven' -and $pin.id -ceq 'java')) { continue }
                    $states += Install-Tool $root $pin $pins $pinsetHash ([bool]$Offline) ([bool]$ApplicationRoot)
                }
                $result = [ordered]@{command='prepare'; status='tools_verified'; tools=$states; root=$root; settings='unchanged'; database='not_touched'; runtime='not_started'; quickStartReady=$false}
            } finally { $lock.Dispose() }
        } else {
            $states = @()
            foreach ($pin in $pins.tools) {
                if ($Command -ceq 'setup' -and $pin.id -cne 'node') { continue }
                try { $states += Get-Installation $root $pin $pinsetHash }
                catch { $states += [pscustomobject]@{id=$pin.id; state='invalid'; code='installation_unverified'} }
            }
            $nodePin = $pins.tools | Where-Object { $_.id -ceq 'node' }
            $nodeState = $states | Where-Object { $_.id -ceq 'node' }
            if ($Command -ceq 'setup' -and $nodeState.state -cne 'verified') { Fail 'node_not_prepared' 'Run prepare -Tool node first. No PATH Node or parent checkout will be used to handle settings.' }
            $inspection = $null
            if ($nodeState.state -ceq 'verified') {
                $node = [IO.Path]::Combine($nodeState.path,$nodePin.executable.Replace('/','\'))
                $inspection = Inspect-Project $root $node
            }
            if ($Command -ceq 'setup') {
                if ($inspection.settings -ceq 'invalid') { Fail 'settings_invalid' 'Correct secrets/dev-secrets.json using dev-secrets.example.json. Existing values were not overwritten or printed.' }
                $action = 'reused'
                if ($inspection.settings -ceq 'missing') {
                    if ($PreparedTarget) { New-PreparedSettings $root $node } else { New-Settings $root ([bool]$InputFromStdin) }
                    $inspection = Inspect-Project $root $node; $action='created'
                }
                if ($inspection.settings -cne 'valid') { Fail 'settings_invalid' 'The existing settings loader refused the settings file. No environment fallback was attempted.' }
                $result = [ordered]@{command='setup'; status=$action; settings='valid'; loaderPath=$inspection.loaderPath; nodePath=$inspection.nodePath; valuesPrinted=$false; database='not_touched'; runtime='not_started'; quickStartReady=$false}
            } else {
                $ports = @()
                if ($inspection) {
                    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
                    foreach ($port in $inspection.ports) { $ports += [pscustomobject]@{port=$port; occupied=(@($listeners | Where-Object { $_.Port -eq $port }).Count -ne 0)} }
                }
                $ok = @($states | Where-Object { $_.state -cne 'verified' }).Count -eq 0 -and $inspection -and
                    $inspection.settings -ceq 'valid' -and $inspection.registry -ceq 'valid' -and
                    $inspection.dependencies -ceq 'present_unverified' -and @($ports | Where-Object { $_.occupied }).Count -eq 0
                if (-not $ok) { $exitCode = 2 }
                $result = [ordered]@{command='doctor'; preparationChecksPass=[bool]$ok; root=$root; tools=$states; project=$inspection; ports=$ports;
                    database='not_checked'; runtime='not_started_by_this_command'; publication='not_checked'; quickStartReady=$false;
                    nextStep='Prepare missing pinned tools, run setup, and resolve occupied ports without stopping other processes. Project dependency presence is not npm-ci/build evidence.';
                    runtimeRequirement='The backend requires PostgreSQL 18+ writable primary and a safe provisioned runtime role. The launcher does not force WAL settings. This command does not connect to or change a database. Use an explicitly approved format-2 prepared target; clean installation, publication and full stop/restart still require live acceptance.'}
            }
        }
        if ($Json) { $result | ConvertTo-Json -Depth 12 }
        elseif ($Command -ceq 'start' -and $result.PSObject.Properties['firstStartResult']) {
            [Console]::Out.WriteLine(('TypeSer: '+$result.phase))
            if($result.firstStartResult) {
                foreach($application in $result.firstStartResult.applications) {
                    $publication=if($application.publication){$application.publication.code}else{'unconfirmed'}
                    [Console]::Out.WriteLine(($application.schema+': publication='+$publication+'; source='+$application.source+'; runtime HTTP='+$application.runtime.http))
                    [Console]::Out.WriteLine($application.applicationUrl)
                }
                [Console]::Out.WriteLine(('Result: '+$result.firstStartResult.code))
            } else { [Console]::Out.WriteLine('The start result is unconfirmed. Inspect status and the retained run before another action.') }
            [Console]::Out.WriteLine('Prepared intermediate result. Full stop/restart and journal persistence still require live acceptance.')
        }
        else { [Console]::Out.WriteLine(($result | ConvertTo-Json -Depth 12)) }
        exit $exitCode
    } catch {
        $failure = $_.Exception
        while (-not $failure.Data.Contains('typeserCode') -and $failure.InnerException) { $failure = $failure.InnerException }
        $code = 'operation_failed'; $message = 'Preparation failed. No private input was printed. Check physical paths, free space and the pinned tool prerequisites.'
        if ($failure.Data.Contains('typeserCode')) { $code=[string]$failure.Data['typeserCode']; $message=$failure.Message }
        $missingCommand = $null
        if ($failure -is [Management.Automation.CommandNotFoundException]) {
            $property = $failure.PSObject.Properties['CommandName']
            if ($property -and @('Get-FileHash','Get-Item','Get-ChildItem','Test-Path','ConvertFrom-Json','ConvertTo-Json','Where-Object','ForEach-Object','Sort-Object','Select-Object','Get-Acl') -ccontains [string]$property.Value) { $missingCommand=[string]$property.Value }
        }
        [Console]::Out.WriteLine((@{status='failed'; code=$code; message=$message; failureType=$failure.GetType().FullName; missingCommand=$missingCommand; quickStartReady=$false} | ConvertTo-Json -Compress))
        exit 1
    }
} @args
