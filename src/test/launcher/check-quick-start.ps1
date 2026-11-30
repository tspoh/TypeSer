# Autonomous Windows preparation checks. Uses only fake settings and verified ZIP inputs.
& {
    param([string]$NodeArchive = '', [switch]$OnlineChecks)
    Set-StrictMode -Version 3
    $ErrorActionPreference = 'Stop'
    function Check([bool]$Condition, [string]$Message) {
        if (-not $Condition) { throw $Message }
    }
    function New-Fixture([string]$Source, [string]$Base, [string]$Name) {
        $directory = [IO.Path]::Combine($Base,$Name)
        Check (-not (Test-Path -LiteralPath $directory)) 'Fixtures must be new directories.'
        $null = [IO.Directory]::CreateDirectory($directory)
        foreach ($file in @('scripts\toolchains\checkout.ps1','pom.xml','common-resources\typeser-demo-apps.json','scripts\toolchains\windows-x64.json',
                'src\tooling\local-settings.ts','src\tooling\app-registry.ts','src\tooling\app-catalog.ts',
                'src\tooling\launcher-paths.ts','src\tooling\toolchain-provider.ts')) {
            $target = [IO.Path]::Combine($directory,$file)
            $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
            [IO.File]::Copy([IO.Path]::Combine($Source,$file),$target,$false)
        }
        return $directory
    }
    function Run-Launcher([string]$Fixture, [string]$Options, [string]$StdinText = '') {
        $info = [Diagnostics.ProcessStartInfo]::new()
        $info.FileName = [IO.Path]::Combine($env:SystemRoot,'System32\WindowsPowerShell\v1.0\powershell.exe')
        $script = [IO.Path]::Combine($Fixture,'scripts\toolchains\checkout.ps1').Replace("'","''")
        $code = "if (Get-Command node -ErrorAction SilentlyContinue) { exit 93 }; & '$script' $Options" + '; exit $LASTEXITCODE'
        $info.Arguments = '-NoProfile -NonInteractive -Command "' + $code.Replace('"','\"') + '"'
        $info.WorkingDirectory = $env:SystemRoot
        $info.UseShellExecute = $false; $info.CreateNoWindow = $true
        $info.RedirectStandardInput = $true; $info.RedirectStandardOutput = $true; $info.RedirectStandardError = $true
        $info.EnvironmentVariables.Clear()
        foreach ($name in @('SystemRoot','WINDIR','COMSPEC','TEMP','TMP','PSExecutionPolicyPreference')) {
            $value = [Environment]::GetEnvironmentVariable($name)
            if ($value) { $info.EnvironmentVariables[$name] = $value }
        }
        $info.EnvironmentVariables['PATH'] = [IO.Path]::Combine($env:SystemRoot,'System32')
        # Deliberately unusable outside configuration: the launcher must not inherit it.
        $info.EnvironmentVariables['NODE_OPTIONS'] = '--require C:/__typeser_probe_must_not_load.cjs'
        $info.EnvironmentVariables['NODE_PATH'] = [IO.Path]::Combine([IO.Path]::GetDirectoryName($Fixture),'node_modules')
        $info.EnvironmentVariables['JAVA_TOOL_OPTIONS'] = '-Dtypeser.probe.must.not.inherit=true'
        $info.EnvironmentVariables['MAVEN_OPTS'] = '-Dtypeser.probe.must.not.inherit=true'
        $process = [Diagnostics.Process]::Start($info)
        try {
            $stdout = $process.StandardOutput.ReadToEndAsync(); $stderr = $process.StandardError.ReadToEndAsync()
            if ($StdinText) { $process.StandardInput.Write($StdinText) }; $process.StandardInput.Close()
            Check ($process.WaitForExit(180000)) 'An autonomous child did not finish; no force kill was attempted.'
            $out = $stdout.GetAwaiter().GetResult(); $err = $stderr.GetAwaiter().GetResult()
            Check ($process.ExitCode -ne 93) 'Node unexpectedly remained on the child PATH.'
            return [pscustomobject]@{code=$process.ExitCode; output=$out; stderr=$err; data=(ConvertFrom-Json -InputObject $out)}
        } finally { $process.Dispose() }
    }
    function Write-Pins([string]$Fixture, $Pins) {
        [IO.File]::WriteAllText([IO.Path]::Combine($Fixture,'scripts\toolchains\windows-x64.json'),($Pins | ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
    }
    function New-Archive([string]$Fixture, [object[]]$Entries) {
        Add-Type -AssemblyName System.IO.Compression
        $pins = Get-Content -LiteralPath ([IO.Path]::Combine($Fixture,'scripts\toolchains\windows-x64.json')) -Raw | ConvertFrom-Json
        $pin = $pins.tools | Where-Object {$_.id -ceq 'node'}
        $cache = [IO.Path]::Combine($Fixture,'.local\toolchains\downloads'); $null = [IO.Directory]::CreateDirectory($cache)
        $target = [IO.Path]::Combine($cache,$pin.fileName)
        $file = [IO.FileStream]::new($target,[IO.FileMode]::CreateNew)
        $zip = [IO.Compression.ZipArchive]::new($file,[IO.Compression.ZipArchiveMode]::Create)
        try {
            foreach ($item in $Entries) {
                $entry = $zip.CreateEntry($item.name)
                if ($item.ContainsKey('attributes')) { $entry.ExternalAttributes=$item.attributes }
                $stream = $entry.Open(); try { $bytes=[Text.Encoding]::UTF8.GetBytes('synthetic archive fixture'); $stream.Write($bytes,0,$bytes.Length) } finally { $stream.Dispose() }
            }
        } finally { $zip.Dispose(); $file.Dispose() }
        $pin.checksum=(Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
        Write-Pins $Fixture $pins
    }

    $root = [IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot,'../../..')).TrimEnd('\')
    $base = [IO.Path]::Combine($root,'.local\verification','os02-slice1-tests-' + [Guid]::NewGuid().ToString('N'))
    Check ($base.StartsWith($root + '\',[StringComparison]::OrdinalIgnoreCase)) 'Test paths must stay in this checkout.'
    $null = [IO.Directory]::CreateDirectory($base)
    $results = [Collections.Generic.List[object]]::new()
    $start = [DateTime]::UtcNow
    try {
        # AST check: product state must not be assigned at script/module scope.
        $tokens=$null; $errors=$null
        $ast=[Management.Automation.Language.Parser]::ParseFile([IO.Path]::Combine($root,'scripts\toolchains\checkout.ps1'),[ref]$tokens,[ref]$errors)
        Check (@($errors).Count -eq 0) 'Launcher must parse in Windows PowerShell 5.1.'
        Check (@($ast.EndBlock.Statements).Count -eq 1 -and $ast.EndBlock.Statements[0] -is [Management.Automation.Language.PipelineAst]) 'Launcher must keep state inside one invocation block.'
        $results.Add(@{case='Windows PowerShell 5.1 AST/local scope';pass=$true})

        $empty = New-Fixture $root $base 'no Node and spaces'
        $run = Run-Launcher $empty 'doctor -Json'
        Check ($run.code -eq 2 -and $run.data.root -ceq $empty -and @($run.data.tools | Where-Object {$_.state -cne 'missing'}).Count -eq 0) 'No-Node doctor must diagnose this copy without parent tools.'
        Check (-not (Test-Path -LiteralPath ([IO.Path]::Combine($empty,'.local')))) 'Doctor must not create local directories.'
        Check (-not $run.data.quickStartReady) 'Preparation must not imply quick-start readiness.'
        $results.Add(@{case='no Node on PATH, different cwd, read-only doctor';pass=$true})
        $run=Run-Launcher $empty 'prepare -Tool node -Offline -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'archive_missing') 'Offline missing archive must fail without download or fallback.'
        $results.Add(@{case='offline missing dependency';pass=$true})

        $bad = New-Fixture $root $base 'wrong checksum'
        $cache=[IO.Path]::Combine($bad,'.local\toolchains\downloads');$null=[IO.Directory]::CreateDirectory($cache)
        [IO.File]::WriteAllText([IO.Path]::Combine($cache,'node-v24.18.0-win-x64.zip'),'wrong archive')
        $run=Run-Launcher $bad 'prepare -Tool node -Offline -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'archive_checksum_mismatch') 'Wrong checksum must fail before extraction.'
        Check (@(Get-ChildItem -LiteralPath ([IO.Path]::Combine($bad,'.local\toolchains')) -Directory -Force | Where-Object {$_.Name -like '.stage-*'}).Count -eq 0) 'Checksum refusal must create no extraction stage.'
        $results.Add(@{case='checksum refusal before extraction';pass=$true})

        foreach ($scenario in @(
            @{name='traversal';entries=@(@{name='node-v24.18.0-win-x64/../../outside.txt'});code='archive_path_invalid'},
            @{name='absolute';entries=@(@{name='/outside.txt'});code='archive_path_invalid'},
            @{name='stream';entries=@(@{name='node-v24.18.0-win-x64/a:stream'});code='archive_path_invalid'},
            @{name='reserved';entries=@(@{name='node-v24.18.0-win-x64/CON.txt'});code='archive_path_invalid'},
            @{name='trailing dot';entries=@(@{name='node-v24.18.0-win-x64/a.'});code='archive_path_invalid'},
            @{name='link';entries=@(@{name='node-v24.18.0-win-x64/link';attributes=-1610612736});code='archive_link'},
            @{name='case collision';entries=@(@{name='node-v24.18.0-win-x64/a'},@{name='node-v24.18.0-win-x64/A'});code='archive_layout_invalid'},
            @{name='parent file';entries=@(@{name='node-v24.18.0-win-x64/a'},@{name='node-v24.18.0-win-x64/a/b'});code='archive_layout_invalid'}
            @{name='path length';entries=@(@{name=('node-v24.18.0-win-x64/' + ('x' * 180) + '/leaf')});code='archive_path_too_long'}
        )) {
            $fixture=New-Fixture $root $base $scenario.name
            New-Archive $fixture $scenario.entries
            $run=Run-Launcher $fixture 'prepare -Tool node -Offline -Json'
            Check ($run.code -eq 1 -and $run.data.code -ceq $scenario.code) ('Unsafe archive refusal failed: ' + $scenario.name)
            Check (@(Get-ChildItem -LiteralPath ([IO.Path]::Combine($fixture,'.local\toolchains')) -Directory -Force | Where-Object {$_.Name -like '.stage-*'}).Count -eq 0) 'Every entry must be checked before extraction.'
            $results.Add(@{case=('unsafe ZIP: ' + $scenario.name);pass=$true})
        }
        $invalid=New-Fixture $root $base 'invalid pinset'
        $invalidPins=Get-Content -LiteralPath ([IO.Path]::Combine($invalid,'scripts\toolchains\windows-x64.json')) -Raw | ConvertFrom-Json
        Add-Member -InputObject $invalidPins -NotePropertyName 'unknown' -NotePropertyValue 1
        Write-Pins $invalid $invalidPins
        $run=Run-Launcher $invalid 'doctor -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'pinset_invalid' -and -not (Test-Path -LiteralPath ([IO.Path]::Combine($invalid,'.local')))) 'Unknown pinset fields must fail without writes.'
        $results.Add(@{case='strict pinset schema';pass=$true})
        if ($OnlineChecks) {
            $unavailable=New-Fixture $root $base 'official 404'
            $unavailablePins=Get-Content -LiteralPath ([IO.Path]::Combine($unavailable,'scripts\toolchains\windows-x64.json')) -Raw | ConvertFrom-Json
            $unavailableNode=$unavailablePins.tools | Where-Object {$_.id -ceq 'node'}
            $unavailableNode.fileName='typeser-unavailable-archive.zip'
            $unavailableNode.url='https://nodejs.org/dist/v24.18.0/typeser-unavailable-archive.zip'
            Write-Pins $unavailable $unavailablePins
            $run=Run-Launcher $unavailable 'prepare -Tool node -Json'
            Check ($run.code -eq 1 -and $run.data.code -ceq 'download_unavailable') 'An unavailable official artifact must fail without mirror or retry.'
            $results.Add(@{case='online official archive unavailable';pass=$true})
        }
        $obstructed=New-Fixture $root $base 'unowned installation'
        $directory=[IO.Path]::Combine($obstructed,'.local\toolchains\node-24.18.0');$null=[IO.Directory]::CreateDirectory($directory)
        $sentinel=[IO.Path]::Combine($directory,'keep.txt');[IO.File]::WriteAllText($sentinel,'preserve existing different data')
        $hash=(Get-FileHash -LiteralPath $sentinel).Hash
        $run=Run-Launcher $obstructed 'prepare -Tool node -Offline -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'installation_unverified' -and (Get-FileHash -LiteralPath $sentinel).Hash -ceq $hash) 'Unowned tool content must remain unchanged.'
        $results.Add(@{case='existing unowned tool content preserved';pass=$true})
        $configuration=New-Fixture $root $base 'different tool settings'
        $homeDirectory=[IO.Path]::Combine($configuration,'.local\toolchains\.home');$null=[IO.Directory]::CreateDirectory($homeDirectory)
        $settingsPath=[IO.Path]::Combine($homeDirectory,'maven-settings.xml');[IO.File]::WriteAllText($settingsPath,'preserve existing different configuration')
        $hash=(Get-FileHash -LiteralPath $settingsPath).Hash
        $run=Run-Launcher $configuration 'prepare -Tool node -Offline -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'tool_settings_obstructed' -and (Get-FileHash -LiteralPath $settingsPath).Hash -ceq $hash) 'Different managed settings must be refused without overwrite.'
        $results.Add(@{case='different managed configuration retained';pass=$true})
        foreach ($dangling in @($false,$true)) {
            $fixture=New-Fixture $root $base ('junction-' + $dangling)
            $outside=[IO.Path]::Combine($base,'junction-target-' + $dangling);$null=[IO.Directory]::CreateDirectory($outside)
            $null=New-Item -ItemType Junction -Path ([IO.Path]::Combine($fixture,'.local')) -Value $outside
            if ($dangling) { [IO.Directory]::Delete($outside) } # Only this new, empty, verified fixture directory.
            $run=Run-Launcher $fixture 'prepare -Tool node -Offline -Json'
            Check ($run.code -eq 1 -and $run.data.code -ceq 'linked_path') 'Live and dangling junctions must be rejected before writes.'
            Check (-not (Test-Path -LiteralPath ([IO.Path]::Combine($outside,'toolchains')))) 'No writes may escape through a junction.'
            $results.Add(@{case=('junction refusal, dangling=' + $dangling);pass=$true})
        }

        if (-not $NodeArchive) { $NodeArchive=[IO.Path]::Combine($root,'.local\toolchains\downloads\node-v24.18.0-win-x64.zip') }
        $NodeArchive=[IO.Path]::GetFullPath($NodeArchive)
        Check ($NodeArchive.StartsWith($root + '\',[StringComparison]::OrdinalIgnoreCase)) 'Use a verified archive acquired within this checkout.'
        $pins=Get-Content -LiteralPath ([IO.Path]::Combine($root,'scripts\toolchains\windows-x64.json')) -Raw | ConvertFrom-Json
        $pin=$pins.tools | Where-Object {$_.id -ceq 'node'}
        Check ((Get-FileHash -LiteralPath $NodeArchive -Algorithm SHA256).Hash.ToLowerInvariant() -ceq $pin.checksum) 'Run prepare -Tool node to acquire the pinned official archive before this offline suite.'
        $positive=New-Fixture $root $base 'verified offline copy'
        $cache=[IO.Path]::Combine($positive,'.local\toolchains\downloads');$null=[IO.Directory]::CreateDirectory($cache)
        [IO.File]::Copy($NodeArchive,[IO.Path]::Combine($cache,$pin.fileName),$false)
        $run=Run-Launcher $positive 'prepare -Tool node -Offline -Json'
        Check ($run.code -eq 0 -and $run.data.tools[0].path.StartsWith($positive + '\') -and @($run.data.tools[0].probes).Count -eq 2) 'Pinned Node/npm must extract and execute inside the copy without PATH Node.'
        $results.Add(@{case='real verified archive extraction/Node/npm in own copy with no PATH Node';pass=$true;toolPath=$run.data.tools[0].path})

        $run=Run-Launcher $positive 'doctor -Json'
        Check ($run.code -eq 2 -and $run.data.project.settings -ceq 'missing' -and $run.data.project.dependencies -ceq 'missing') 'Missing own node_modules must not resolve parent packages.'
        Check ($run.data.project.nodePath.StartsWith($positive + '\') -and $run.data.project.loaderPath.StartsWith($positive + '\') -and $run.data.project.registryPath.StartsWith($positive + '\')) 'All inspected loaders and tools must belong to this copy.'
        $null=[IO.Directory]::CreateDirectory([IO.Path]::Combine($positive,'node_modules'))
        $run=Run-Launcher $positive 'doctor -Json'
        Check ($run.data.project.dependencies -ceq 'incomplete' -and @($run.data.project.dependencyPaths.PSObject.Properties).Count -eq 0) 'Empty own modules must not inherit real parent packages.'
        $results.Add(@{case='no parent module fallback with missing or empty own node_modules';pass=$true})

        $run=Run-Launcher $positive 'setup -InputFromStdin -Json' '{}'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'settings_input_invalid' -and -not (Test-Path -LiteralPath ([IO.Path]::Combine($positive,'secrets\dev-secrets.json')))) 'Incomplete stdin settings must fail before creating the settings file.'
        $results.Add(@{case='invalid first settings input refused';pass=$true})
        $fake=[ordered]@{TYPESER_DATABASE_URL='jdbc:postgresql://localhost:15432/typeser_dev';TYPESER_DATABASE_USER='synthetic_user';TYPESER_DATABASE_PASSWORD='synthetic-only-"-password'}
        $run=Run-Launcher $positive 'setup -InputFromStdin -Json' ($fake | ConvertTo-Json -Compress)
        Check ($run.code -eq 0 -and $run.data.status -ceq 'created' -and $run.output -notlike '*synthetic-only*' -and $run.stderr -notlike '*synthetic-only*') 'Settings must be created via stdin without value disclosure.'
        $secret=[IO.Path]::Combine($positive,'secrets\dev-secrets.json')
        $bytes=[IO.File]::ReadAllBytes($secret);Check (-not ($bytes[0] -eq 239 -and $bytes[1] -eq 187 -and $bytes[2] -eq 191)) 'Settings must be UTF-8 without BOM.'
        $settings=Get-Content -LiteralPath $secret -Raw | ConvertFrom-Json
        Check (@($settings.PSObject.Properties).Count -eq 4 -and $settings.TYPESER_DEPLOY_TOKEN -cmatch '^[a-f0-9]{64}$') 'Generate one random token with the existing four-key contract.'
        Check ($settings.TYPESER_DATABASE_PASSWORD -ceq $fake.TYPESER_DATABASE_PASSWORD) 'JSON password quoting must roundtrip.'
        Check ([IO.File]::GetAccessControl($secret).AreAccessRulesProtected) 'New private settings must not inherit broad file access.'
        $hash=(Get-FileHash -LiteralPath $secret).Hash;$stamp=[IO.File]::GetLastWriteTimeUtc($secret)
        $run=Run-Launcher $positive 'setup -InputFromStdin -Json' '{not valid, must not replace settings}'
        Check ($run.code -eq 0 -and $run.data.status -ceq 'reused' -and (Get-FileHash -LiteralPath $secret).Hash -ceq $hash -and [IO.File]::GetLastWriteTimeUtc($secret) -eq $stamp) 'A valid file must be reused byte-for-byte, without regeneration or overwrite.'
        $results.Add(@{case='hidden-channel setup, ordinary loader, random token, private ACL, exact reuse';pass=$true})

        $registryPath=[IO.Path]::Combine($positive,'common-resources\typeser-demo-apps.json');$registry=Get-Content -LiteralPath $registryPath -Raw | ConvertFrom-Json
        $listener=[Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback,0);$listener.Start()
        try {
            $port=([Net.IPEndPoint]$listener.LocalEndpoint).Port;$registry.environments.dev.authoringPort=$port
            [IO.File]::WriteAllText($registryPath,($registry | ConvertTo-Json -Depth 20),[Text.UTF8Encoding]::new($false))
            $run=Run-Launcher $positive 'doctor -Json'
            Check (@($run.data.ports | Where-Object {$_.port -eq $port -and $_.occupied}).Count -eq 1 -and -not $run.data.preparationChecksPass) 'Doctor must detect an occupied registry port.'
            $client=[Net.Sockets.TcpClient]::new();try {$client.Connect([Net.IPAddress]::Loopback,$port)}finally{$client.Dispose()}
        } finally { $listener.Stop() }
        $results.Add(@{case='occupied port diagnosed, listener retained';pass=$true})
        [IO.File]::WriteAllText($secret,'{"TYPESER_DATABASE_PASSWORD":"SYNTHETIC-LEAK-SENTINEL",',[Text.UTF8Encoding]::new($false))
        $hash=(Get-FileHash -LiteralPath $secret).Hash
        $run=Run-Launcher $positive 'setup -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'settings_invalid' -and $run.output -notlike '*SYNTHETIC-LEAK-SENTINEL*' -and $run.stderr -notlike '*SYNTHETIC-LEAK-SENTINEL*' -and (Get-FileHash -LiteralPath $secret).Hash -ceq $hash) 'Malformed private input must be refused without disclosure or overwrite.'
        $results.Add(@{case='invalid private settings sanitized and retained';pass=$true})
        $modified=[IO.Path]::Combine($positive,'.local\toolchains\node-24.18.0\node_modules\npm\package.json')
        [IO.File]::AppendAllText($modified,' ')
        $hash=(Get-FileHash -LiteralPath $modified).Hash
        $run=Run-Launcher $positive 'prepare -Tool node -Offline -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'installation_modified' -and (Get-FileHash -LiteralPath $modified).Hash -ceq $hash) 'Changed tool files must be refused without reinstalling over them.'
        $results.Add(@{case='prepared tool tampering refused and retained';pass=$true})
        $report=@{status='PASS';startedAt=$start.ToString('o');finishedAt=[DateTime]::UtcNow.ToString('o');cases=@($results);fixtureRoot=$base;nodeOnChildPath=$false;parentModulesUsed=$false;onlineUnavailableCase=[bool]$OnlineChecks;realDatabaseConnections=$false;runtimeServicesStarted=$false;limitations='Prepared/offline archive and fake-settings checks only; not clean installation, project npm-ci/Maven dependency build, publication or interactive terminal acceptance.'}
        [IO.File]::WriteAllText([IO.Path]::Combine($base,'results.json'),($report | ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))
        [Console]::Out.WriteLine(('PASS: {0} autonomous preparation cases. Evidence: {1}' -f $results.Count,[IO.Path]::Combine($base,'results.json')))
    } catch {
        $report=@{status='FAIL';passed=@($results);message=$_.Exception.Message;fixtureRoot=$base}
        [IO.File]::WriteAllText([IO.Path]::Combine($base,'results.json'),($report | ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))
        throw
    }
} @args
