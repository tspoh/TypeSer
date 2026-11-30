# OS identity probes and an explicit registered browser URL handler. Never adopt or stop a process.
& {
    param([int]$ProcessId = 0, [switch]$ListPorts, [string]$OpenUrl = '')
    Set-StrictMode -Version 3
    $ErrorActionPreference = 'Stop'
    if($OpenUrl) {
        if($ProcessId -ne 0 -or $ListPorts -or $OpenUrl -cnotmatch '^http://localhost:[0-9]{4,5}/\?token=1&first_start=[a-f0-9-]{36}$') {throw 'Invalid registered first-start URL'}
        # Interactive browser requested by the launcher; the helper itself has no visible window.
        Start-Process -FilePath $OpenUrl -WindowStyle Normal -ErrorAction Stop
        exit 0
    }
    if ($ListPorts) {
        if ($ProcessId -ne 0) { throw 'Use one read-only probe at a time' }
        $ports = @([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners() | ForEach-Object { [int]$_.Port } | Sort-Object -Unique)
        [Console]::Out.WriteLine((@{ports=$ports} | ConvertTo-Json -Compress))
        exit 0
    }
    if ($ProcessId -lt 1) { throw 'Invalid process identity' }
    $item = Get-CimInstance -ClassName Win32_Process -Filter ('ProcessId=' + $ProcessId)
    if (-not $item) { [Console]::Out.WriteLine('null'); exit 0 }
    $creation = $item.CreationDate.ToUniversalTime().Ticks.ToString([Globalization.CultureInfo]::InvariantCulture)
    [Console]::Out.WriteLine((@{pid=[int]$item.ProcessId; parentPid=[int]$item.ParentProcessId; created=$creation;
        executable=[string]$item.ExecutablePath; commandLine=[string]$item.CommandLine} | ConvertTo-Json -Compress))
} @args
