# Run a Windows test command without Administrator privileges so postgres.exe
# can run on elevated CI runners (e.g., GitHub Actions windows-latest).
Set-StrictMode -Version 3
$ErrorActionPreference = 'Stop'

$CommandArgs = @($args)
if ($CommandArgs.Count -eq 0) {
    throw 'Usage: run-without-admin.ps1 <command> [args...]'
}

$exe = (Get-Command $CommandArgs[0] -ErrorAction Stop).Source
$rest = if ($CommandArgs.Count -gt 1) { @($CommandArgs[1..($CommandArgs.Count - 1)]) } else { @() }

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$isAdmin = [Security.Principal.WindowsPrincipal]::new($identity).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$force = $env:TYPESER_FORCE_RESTRICTED_TOKEN -eq '1'

if (-not $isAdmin -and -not $force) {
    & $exe @rest
    exit $LASTEXITCODE
}

function Quote-Win32Arg([string]$Value) {
    if ($Value.Length -eq 0) { return '""' }
    if ($Value -notmatch '[\s"]') { return $Value }
    $sb = [Text.StringBuilder]::new('"')
    $slashes = 0
    foreach ($ch in $Value.ToCharArray()) {
        if ($ch -eq '\') {
            $slashes++
        } elseif ($ch -eq '"') {
            $null = $sb.Append('\', $slashes * 2 + 1)
            $null = $sb.Append('"')
            $slashes = 0
        } else {
            if ($slashes -gt 0) { $null = $sb.Append('\', $slashes); $slashes = 0 }
            $null = $sb.Append($ch)
        }
    }
    if ($slashes -gt 0) { $null = $sb.Append('\', $slashes * 2) }
    $null = $sb.Append('"')
    return $sb.ToString()
}

$cmdLine = (@($exe) + $rest | ForEach-Object { Quote-Win32Arg $_ }) -join ' '

Add-Type -TypeDefinition @"
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Principal;

public static class TypeSerRestrictedRunner {
    [StructLayout(LayoutKind.Sequential)]
    struct SID_AND_ATTRIBUTES { public IntPtr Sid; public uint Attributes; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO {
        public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

    [DllImport("kernel32.dll")] static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")] static extern IntPtr GetConsoleWindow();
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int nStdHandle);
    [DllImport("kernel32.dll", SetLastError = true)] static extern uint WaitForSingleObject(IntPtr hHandle, uint dwMilliseconds);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool GetExitCodeProcess(IntPtr hProcess, out uint lpExitCode);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr hObject);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr ProcessHandle, uint DesiredAccess, out IntPtr TokenHandle);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool CreateRestrictedToken(IntPtr ExistingTokenHandle, uint Flags, uint DisableSidCount, SID_AND_ATTRIBUTES[] SidsToDisable, uint DeletePrivilegeCount, IntPtr PrivilegesToDelete, uint RestrictedSidCount, IntPtr SidsToRestrict, out IntPtr NewTokenHandle);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessAsUser(IntPtr hToken, string lpApplicationName, string lpCommandLine, IntPtr lpProcessAttributes, IntPtr lpThreadAttributes, bool bInheritHandles, uint dwCreationFlags, IntPtr lpEnvironment, string lpCurrentDirectory, ref STARTUPINFO lpStartupInfo, out PROCESS_INFORMATION lpProcessInformation);

    public static int Run(string exe, string cmdLine, string cwd) {
        IntPtr token = IntPtr.Zero;
        IntPtr restricted = IntPtr.Zero;
        // TOKEN_ASSIGN_PRIMARY (0x1) | TOKEN_DUPLICATE (0x2) | TOKEN_QUERY (0x8)
        if (!OpenProcessToken(GetCurrentProcess(), 0x0000000B, out token))
            throw new Win32Exception(Marshal.GetLastWin32Error());
        var admin = new SecurityIdentifier(WellKnownSidType.BuiltinAdministratorsSid, null);
        var power = new SecurityIdentifier(WellKnownSidType.BuiltinPowerUsersSid, null);
        byte[] aBytes = new byte[admin.BinaryLength]; admin.GetBinaryForm(aBytes, 0);
        byte[] pBytes = new byte[power.BinaryLength]; power.GetBinaryForm(pBytes, 0);
        IntPtr aPtr = Marshal.AllocHGlobal(aBytes.Length);
        IntPtr pPtr = Marshal.AllocHGlobal(pBytes.Length);
        try {
            Marshal.Copy(aBytes, 0, aPtr, aBytes.Length);
            Marshal.Copy(pBytes, 0, pPtr, pBytes.Length);
            var sids = new[] {
                new SID_AND_ATTRIBUTES { Sid = aPtr, Attributes = 0 },
                new SID_AND_ATTRIBUTES { Sid = pPtr, Attributes = 0 },
            };
            // DISABLE_MAX_PRIVILEGE (0x1) mirrors PostgreSQL's restricted token creation.
            if (!CreateRestrictedToken(token, 1, (uint)sids.Length, sids, 0, IntPtr.Zero, 0, IntPtr.Zero, out restricted))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            var si = new STARTUPINFO();
            si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
            bool headless = GetConsoleWindow() == IntPtr.Zero;
            uint flags = headless ? 0x00000010u : 0u; // CREATE_NEW_CONSOLE when runner has no console
            si.dwFlags = headless ? 0x00000101 : 0x00000100; // STARTF_USESTDHANDLES (+ STARTF_USESHOWWINDOW)
            si.wShowWindow = 0; // SW_HIDE
            si.hStdInput = GetStdHandle(-10);
            si.hStdOutput = GetStdHandle(-11);
            si.hStdError = GetStdHandle(-12);
            PROCESS_INFORMATION pi;
            if (!CreateProcessAsUser(restricted, exe, cmdLine, IntPtr.Zero, IntPtr.Zero, true, flags, IntPtr.Zero, cwd, ref si, out pi))
                throw new Win32Exception(Marshal.GetLastWin32Error());
            try {
                WaitForSingleObject(pi.hProcess, 0xFFFFFFFF);
                uint code;
                if (!GetExitCodeProcess(pi.hProcess, out code))
                    throw new Win32Exception(Marshal.GetLastWin32Error());
                return unchecked((int)code);
            } finally {
                CloseHandle(pi.hThread);
                CloseHandle(pi.hProcess);
            }
        } finally {
            Marshal.FreeHGlobal(aPtr);
            Marshal.FreeHGlobal(pPtr);
            if (restricted != IntPtr.Zero) CloseHandle(restricted);
            if (token != IntPtr.Zero) CloseHandle(token);
        }
    }
}
"@

exit ([TypeSerRestrictedRunner]::Run($exe, $cmdLine, (Get-Location).Path))
