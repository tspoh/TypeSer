# Autonomous real-entry checks. No downloads, tool execution, PostgreSQL or services.
& {
    Set-StrictMode -Version 3
    $ErrorActionPreference = 'Stop'
    function Check([bool]$Condition, [string]$Message) {
        if (-not $Condition) { throw $Message }
    }
    function Assert-FixturePath([string]$Root, [string]$Path) {
        $full = [IO.Path]::GetFullPath($Path)
        Check ($full -ceq $Path -and ($full -ieq $Root -or
            $full.StartsWith($Root + '\', [StringComparison]::OrdinalIgnoreCase))) 'Fixture path must stay inside this physical checkout.'
        $cursor = [IO.Path]::GetPathRoot($full)
        foreach ($part in $full.Substring($cursor.Length).Split('\')) {
            if (-not $part) { continue }
            $cursor = [IO.Path]::Combine($cursor, $part)
            try {
                $attributes = [IO.File]::GetAttributes($cursor)
                Check (($attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0) 'Fixture path contains a link or junction.'
            } catch [IO.FileNotFoundException] { continue }
              catch [IO.DirectoryNotFoundException] { continue }
        }
        return $full
    }
    function New-FixtureDirectory([string]$Root, [string]$Path) {
        $null = Assert-FixturePath $Root $Path
        $null = [IO.Directory]::CreateDirectory($Path)
        $null = Assert-FixturePath $Root $Path
    }
    function Inventory([string]$Root, [string]$Directory, $Items) {
        foreach ($entry in [IO.Directory]::EnumerateFileSystemEntries($Directory)) {
            $name = [IO.Path]::GetFileName($entry)
            $relative = $entry.Substring($Root.Length)
            $attributes = [IO.File]::GetAttributes($entry)
            if (($attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { $Items.Add('link:' + $relative); continue }
            if (($attributes -band [IO.FileAttributes]::Directory) -ne 0) {
                $Items.Add('directory:' + $relative); Inventory $Root $entry $Items
            } else { $Items.Add('file:' + $relative + ':' + (Get-FileHash -LiteralPath $entry -Algorithm SHA256).Hash) }
        }
    }
    function Snapshot([string]$Root) {
        $items = [Collections.Generic.List[string]]::new()
        Inventory $Root $Root $items
        return (@($items | Sort-Object) -join '|')
    }
    function Run-Plan([string]$Fixture, [string]$InputText, [string]$Options = 'plan -InputFromStdin -Json', [bool]$InteractiveCancel = $false) {
        $before = Snapshot $Fixture
        $info = [Diagnostics.ProcessStartInfo]::new()
        $info.FileName = [IO.Path]::Combine($env:SystemRoot,'System32\WindowsPowerShell\v1.0\powershell.exe')
        $file = [IO.Path]::Combine($Fixture,'scripts\toolchains\checkout.ps1').Replace("'","''")
        # The interactive case supplies a terminal answer at the Read-Host boundary.
        # The real entry, parser, branch selection and plan implementation still run.
        $prefix = if ($InteractiveCancel) { "function Read-Host { param([string]"+'$Prompt'+") return 'cancel' }; " } else { '' }
        $code = "if (Get-Command node -ErrorAction SilentlyContinue) { exit 93 }; " + $prefix + "& '$file' $Options" + '; exit $LASTEXITCODE'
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
        $info.EnvironmentVariables['NODE_OPTIONS'] = '--require C:/must-not-be-used.cjs'
        $info.EnvironmentVariables['JAVA_TOOL_OPTIONS'] = '-Dmust.not.be.used=true'
        $child = [Diagnostics.Process]::Start($info)
        try {
            $outTask = $child.StandardOutput.ReadToEndAsync(); $errTask = $child.StandardError.ReadToEndAsync()
            $child.StandardInput.Write($InputText); $child.StandardInput.Close()
            Check ($child.WaitForExit(30000)) 'Plan child timed out; no force kill was attempted.'
            $output = $outTask.GetAwaiter().GetResult(); $errorText = $errTask.GetAwaiter().GetResult()
            Check ($child.ExitCode -ne 93) 'Node unexpectedly existed on the child PATH.'
            Check ($output -notlike '*SYNTHETIC-SECRET*' -and $errorText -notlike '*SYNTHETIC-SECRET*') 'Private input escaped into diagnostic output.'
            # JSON mode is pure stdout except for the intentionally interactive introduction.
            $json = if ($InteractiveCancel) { $output.Substring($output.IndexOf('{')) } else { $output }
            $data = ConvertFrom-Json -InputObject $json -ErrorAction Stop
            Check ((Snapshot $Fixture) -ceq $before) 'A planning invocation modified its checkout or selected tool fixture.'
            return [pscustomobject]@{code=$child.ExitCode; data=$data; output=$output; stderr=$errorText}
        } finally { $child.Dispose() }
    }
    function Input-Plan([string[]]$Actions = @('check'), [string[]]$Configurations = @('empty_template')) {
        return [ordered]@{actions=$Actions; configurations=$Configurations;
            tools=[ordered]@{node=$null; java=$null; maven=$null}; database=$null}
    }
    function Invoke-Input([string]$Fixture, $Value) {
        return Run-Plan $Fixture ($Value | ConvertTo-Json -Depth 8 -Compress)
    }

    $root = [IO.Path]::GetFullPath([IO.Path]::Combine($PSScriptRoot,'../../..')).TrimEnd('\')
    $null = Assert-FixturePath $root $root
    Check ([IO.Directory]::Exists($root)) 'Checkout root must be an existing physical directory.'
    $base = [IO.Path]::Combine($root,'.local\verification','startup-plan-checks-' + [Guid]::NewGuid().ToString('N'))
    $fixture = [IO.Path]::Combine($base,'checkout with spaces')
    New-FixtureDirectory $root $fixture
    foreach ($relative in @('scripts\toolchains\checkout.ps1','pom.xml','common-resources\typeser-demo-apps.json','scripts\toolchains\windows-x64.json')) {
        $source = [IO.Path]::Combine($root,$relative)
        $null = Assert-FixturePath $root $source
        $destination = [IO.Path]::Combine($fixture,$relative)
        New-FixtureDirectory $root ([IO.Path]::GetDirectoryName($destination))
        $null = Assert-FixturePath $root $destination
        [IO.File]::Copy($source,$destination,$false)
    }
    $results = [Collections.Generic.List[object]]::new()
    try {
        $tokens=$null; $errors=$null
        $ast=[Management.Automation.Language.Parser]::ParseFile([IO.Path]::Combine($fixture,'scripts\toolchains\checkout.ps1'),[ref]$tokens,[ref]$errors)
        Check (@($errors).Count -eq 0) 'Launcher must parse in Windows PowerShell 5.1.'
        Check (@($ast.EndBlock.Statements).Count -eq 1 -and $ast.EndBlock.Statements[0] -is [Management.Automation.Language.PipelineAst]) 'Launcher state must remain invocation-local.'
        $results.Add(@{case='PowerShell 5.1 parser and invocation-local state';pass=$true})

        foreach ($inputText in @('', 'null')) {
            $run=Run-Plan $fixture $inputText '-InputFromStdin -Json'
            Check ($run.code -eq 0 -and $run.data.command -ceq 'plan' -and $run.data.status -ceq 'cancelled') 'Default entry must cancel before any side effect when no selection is supplied.'
        }
        $run=Run-Plan $fixture '' '-Json' $true
        Check ($run.code -eq 0 -and $run.data.status -ceq 'cancelled') 'Interactive cancellation must stop before prerequisite checks or setup.'
        $results.Add(@{case='default entry, empty/null selection and interactive cancellation';pass=$true})
        $cancelledApply = Run-Plan $fixture 'null' 'apply -InputFromStdin -Json'
        Check ($cancelledApply.code -eq 0 -and $cancelledApply.data.command -ceq 'apply' -and $cancelledApply.data.status -ceq 'cancelled') 'Apply cancellation must precede tools, settings and the control key.'
        foreach ($unsupported in @(@('start'),@('build','start'),@('settings'),@('first-publication'))) {
            $choice = Input-Plan $unsupported @('empty_template')
            $refusedApply = Run-Plan $fixture ($choice | ConvertTo-Json -Depth 8 -Compress) 'apply -InputFromStdin -Json'
            Check ($refusedApply.code -eq 1 -and $refusedApply.data.code -ceq 'selected_actions_not_implemented') 'Unsupported/mixed apply must refuse without requiring a Node installation or changing the fixture.'
        }
        $results.Add(@{case='apply cancellation and unsupported/mixed actions have no side effects';pass=$true})

        $inputValue=Input-Plan
        $run=Invoke-Input $fixture $inputValue
        Check ($run.code -eq 2 -and $run.data.status -ceq 'planned' -and $run.data.missing.Count -eq 4) 'Missing tools/database must be reported, without preparing them.'
        Check ($run.data.configurations.Count -eq 1 -and $run.data.configurations[0] -ceq 'empty_template') 'Empty selection must stay explicit.'
        Check (@($run.data.applications | Where-Object { $_ -notlike 'empty_template.*' }).Count -eq 0) 'Unselected demo entries must not enter the plan.'
        Check (-not $run.data.quickStartReady -and -not $run.data.toolsExecuted -and $run.data.settings -ceq 'not_read') 'Plan must not claim execution or readiness.'
        $results.Add(@{case='no Node, Java or database; empty only; no installation or hidden settings reads';pass=$true})

        $toolDirectory=[IO.Path]::Combine($fixture,'selected tools'); New-FixtureDirectory $root $toolDirectory
        foreach ($id in @('node','java','maven')) {
            # These files would create a sentinel if executed. Their contents are not a version proof.
            [IO.File]::WriteAllText([IO.Path]::Combine($toolDirectory,$id+'.cmd'),'@echo EXECUTED> "'+[IO.Path]::Combine($fixture,'tool-executed.txt')+'"')
        }
        $inputValue=Input-Plan @('build') @('demo_typeser')
        foreach ($id in @('node','java','maven')) { $inputValue.tools[$id]=[IO.Path]::Combine($toolDirectory,$id+'.cmd') }
        $run=Invoke-Input $fixture $inputValue
        Check ($run.code -eq 0 -and $run.data.missing.Count -eq 0 -and -not $run.data.database.required) 'Build planning must not require a PostgreSQL installation/database.'
        Check (@($run.data.tools | Where-Object { $_.state -cne 'present_unverified' -or $_.versionCheck -cne 'not_run' }).Count -eq 0) 'File presence must not imply a compatible tool version.'
        Check (@($run.data.applications | Where-Object { $_ -notlike 'demo_typeser.*' }).Count -eq 0 -and $run.data.steps.Count -eq 1 -and $run.data.steps[0].action -ceq 'build') 'Plan must preserve the demo-only action scope.'
        $again=Invoke-Input $fixture $inputValue
        Check ($again.output -ceq $run.output) 'Repeated planning must preserve the same result and all files.'
        $results.Add(@{case='demo-only build; dependency-aware plan; selected executables never run; repeat';pass=$true})

        $inputValue=Input-Plan @('settings','first-publication') @('empty_template','demo_typeser')
        $inputValue.tools.node=[IO.Path]::Combine($toolDirectory,'node.cmd')
        $inputValue.tools.java=[IO.Path]::Combine($toolDirectory,'java.cmd')
        $inputValue.database=[ordered]@{host='127.0.0.1';port=15439;name='typeser_dev'}
        $run=Invoke-Input $fixture $inputValue
        Check ($run.code -eq 0 -and $run.data.configurations.Count -eq 2) 'Both configurations must remain selected without another implicit action.'
        $selectedRegistry = ConvertFrom-Json -InputObject ([IO.File]::ReadAllText((Assert-FixturePath $root ([IO.Path]::Combine($fixture,'common-resources\typeser-demo-apps.json')))))
        $expectedApplications = @($selectedRegistry.applications.PSObject.Properties | Where-Object { $inputValue.configurations -ccontains $_.Value.schema } | ForEach-Object { $_.Name } | Sort-Object)
        Check (($expectedApplications -join '|') -ceq (@($run.data.applications | Sort-Object) -join '|')) 'The plan must contain exactly the registered applications of the selected configurations.'
        Check (($run.data.tools | Where-Object {$_.id -ceq 'maven'}).state -ceq 'not_required') 'First-publication planning must not require Maven.'
        Check ($run.data.database.state -ceq 'selected_unverified' -and $run.data.database.connectionCheck -ceq 'not_run') 'Selecting a database must not imply that it exists or accepts a connection.'
        Check (@($run.data.steps | Where-Object {$_.status -cne 'not_run'}).Count -eq 0) 'A plan must not publish a configuration.'
        $results.Add(@{case='both configurations; explicit first-publication; database selected but never contacted';pass=$true})

        $secretDirectory=[IO.Path]::Combine($fixture,'secrets'); New-FixtureDirectory $root $secretDirectory
        [IO.File]::WriteAllText([IO.Path]::Combine($secretDirectory,'dev-secrets.json'),'{invalid SYNTHETIC-SECRET')
        $run=Invoke-Input $fixture $inputValue
        Check ($run.code -eq 0 -and $run.data.settings -ceq 'not_read') 'Even malformed existing settings must be irrelevant to planning.'
        $results.Add(@{case='existing private settings untouched and not needed';pass=$true})

        foreach ($case in @(
            @{field='actions';value=@('install');code='plan_selection_invalid'},
            @{field='actions';value=@('check','check');code='plan_selection_invalid'},
            @{field='actions';value=@();code='plan_selection_required'},
            @{field='configurations';value=@('show');code='plan_selection_invalid'},
            @{field='configurations';value=@('demo_typeser','demo_typeser');code='plan_selection_invalid'},
            @{field='configurations';value='empty_template';code='plan_selection_required'}
        )) {
            $inputValue=Input-Plan;$inputValue[$case.field]=$case.value
            $run=Invoke-Input $fixture $inputValue
            Check ($run.code -eq 1 -and $run.data.code -ceq $case.code) 'Unknown, repeated or implicit choices must be refused.'
            $results.Add(@{case=('invalid selection: '+$case.field+' '+$case.code);pass=$true})
        }
        foreach ($text in @('{"password":"SYNTHETIC-SECRET"}','{invalid SYNTHETIC-SECRET')) {
            $run=Run-Plan $fixture $text
            Check ($run.code -eq 1 -and $run.data.code -ceq 'plan_input_invalid') 'Malformed or credential-bearing inputs must be refused without echo.'
        }
        $results.Add(@{case='strict input fields and sanitized parse errors';pass=$true})

        foreach ($db in @(
            @{host='server.example';port=5432;name='typeser_dev'},
            @{host='localhost';port='5432';name='typeser_dev'},
            @{host='localhost';port=0;name='typeser_dev'},
            @{host='localhost';port=5432;name='typeser_dev?password=SYNTHETIC-SECRET'}
        )) {
            $inputValue=Input-Plan;$inputValue.database=$db
            $run=Invoke-Input $fixture $inputValue
            Check ($run.code -eq 1 -and $run.data.code -ceq 'plan_database_invalid') 'Database selection must be local, explicit and credential-free.'
        }
        $results.Add(@{case='database host/port/name validation without network';pass=$true})

        $inputValue=Input-Plan;$inputValue.tools.node='node'
        $run=Invoke-Input $fixture $inputValue
        Check ($run.code -eq 1 -and $run.data.code -ceq 'plan_tool_path_invalid') 'No PATH fallback is permitted.'
        $inputValue.tools.node=[IO.Path]::Combine($fixture,'absent','node.exe')
        $run=Invoke-Input $fixture $inputValue
        Check ($run.code -eq 2 -and ($run.data.tools | Where-Object {$_.id -ceq 'node'}).state -ceq 'missing') 'An absent selected executable must remain absent.'
        $inputValue.tools.node=[IO.Path]::Combine($fixture,'.nvm-windows','node.exe')
        $run=Invoke-Input $fixture $inputValue
        Check ($run.code -eq 2 -and ($run.data.tools | Where-Object {$_.id -ceq 'node'}).state -ceq 'missing') 'A tool manager directory is a valid location.'
        $results.Add(@{case='explicit tool paths, absent file and tool manager directory';pass=$true})

        $run=Run-Plan $fixture 'null' 'plan -PreparedTarget -InputFromStdin -Json'
        Check ($run.code -eq 1 -and $run.data.code -ceq 'usage') 'Planning must not enable the prepared-target mutation route.'
        $results.Add(@{case='no prepared-target or installer handoff';pass=$true})
        $report=@{status='PASS';cases=@($results);fixtureRoot=$fixture;nodeOnChildPath=$false;
            toolExecutablesRun=$false;databaseConnections=$false;runtimeServicesStarted=$false;executionPolicyChanged=$false;
            limitations='Real PowerShell entry with synthetic paths. Interactive cancel uses a Read-Host answer fixture. No tool version, database existence, selected-plan execution or end-to-end startup acceptance.'}
        [IO.File]::WriteAllText([IO.Path]::Combine($base,'results.json'),($report | ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
        [Console]::Out.WriteLine(('PASS: {0} startup-plan cases. Evidence: {1}' -f $results.Count,[IO.Path]::Combine($base,'results.json')))
    } catch {
        $report=@{status='FAIL';passed=@($results);message=$_.Exception.Message;fixtureRoot=$fixture}
        [IO.File]::WriteAllText([IO.Path]::Combine($base,'results.json'),($report | ConvertTo-Json -Depth 8),[Text.UTF8Encoding]::new($false))
        throw
    }
} @args
