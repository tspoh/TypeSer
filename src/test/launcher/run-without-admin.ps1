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
using System.Security.AccessControl;
using System.Security.Principal;

public static class TypeSerRestrictedRunner {
    [StructLayout(LayoutKind.Sequential)]
    struct SID_AND_ATTRIBUTES { public IntPtr Sid; public uint Attributes; }

    [StructLayout(LayoutKind.Sequential)]
    struct TOKEN_OWNER { public IntPtr Owner; }

    [StructLayout(LayoutKind.Sequential)]
    struct TOKEN_DEFAULT_DACL { public IntPtr DefaultDacl; }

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
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, IntPtr TokenInformation, uint TokenInformationLength, out uint ReturnLength);
    [DllImport("advapi32.dll", SetLastError = true)] static extern bool SetTokenInformation(IntPtr TokenHandle, int TokenInformationClass, IntPtr TokenInformation, uint TokenInformationLength);
    [DllImport("advapi32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessAsUser(IntPtr hToken, string lpApplicationName, string lpCommandLine, IntPtr lpProcessAttributes, IntPtr lpThreadAttributes, bool bInheritHandles, uint dwCreationFlags, IntPtr lpEnvironment, string lpCurrentDirectory, ref STARTUPINFO lpStartupInfo, out PROCESS_INFORMATION lpProcessInformation);

    // Mirrors PostgreSQL's AddUserToTokenDacl: elevated Administrator tokens only grant
    // BUILTIN\Administrators and SYSTEM in TokenDefaultDacl (and own objects as Administrators),
    // so disabling BUILTIN\Administrators without adding the current user's SID causes child
    // processes to fail initialization with STATUS_DLL_INIT_FAILED (0xC0000142).
    static void GrantCurrentUserTokenDefaults(IntPtr restrictedToken) {
        SecurityIdentifier userSid = WindowsIdentity.GetCurrent().User;
        byte[] userBytes = new byte[userSid.BinaryLength];
        userSid.GetBinaryForm(userBytes, 0);

        IntPtr userPtr = Marshal.AllocHGlobal(userBytes.Length);
        IntPtr ownerBuf = IntPtr.Zero;
        IntPtr currentDaclBuf = IntPtr.Zero;
        IntPtr newAclPtr = IntPtr.Zero;
        IntPtr newDaclBuf = IntPtr.Zero;
        try {
            Marshal.Copy(userBytes, 0, userPtr, userBytes.Length);

            var owner = new TOKEN_OWNER { Owner = userPtr };
            int ownerSize = Marshal.SizeOf(typeof(TOKEN_OWNER));
            ownerBuf = Marshal.AllocHGlobal(ownerSize);
            Marshal.StructureToPtr(owner, ownerBuf, false);
            if (!SetTokenInformation(restrictedToken, 4 /* TokenOwner */, ownerBuf, (uint)ownerSize))
                throw new Win32Exception(Marshal.GetLastWin32Error());

            uint needed = 0;
            GetTokenInformation(restrictedToken, 6 /* TokenDefaultDacl */, IntPtr.Zero, 0, out needed);
            int queryErr = Marshal.GetLastWin32Error();
            if (needed == 0 || queryErr != 122 /* ERROR_INSUFFICIENT_BUFFER */)
                throw new Win32Exception(queryErr);

            currentDaclBuf = Marshal.AllocHGlobal((int)needed);
            if (!GetTokenInformation(restrictedToken, 6 /* TokenDefaultDacl */, currentDaclBuf, needed, out needed))
                throw new Win32Exception(Marshal.GetLastWin32Error());

            var currentDacl = (TOKEN_DEFAULT_DACL)Marshal.PtrToStructure(currentDaclBuf, typeof(TOKEN_DEFAULT_DACL));
            RawAcl acl;
            if (currentDacl.DefaultDacl != IntPtr.Zero) {
                int existingLen = (ushort)Marshal.ReadInt16(currentDacl.DefaultDacl, 2);
                byte[] existingBytes = new byte[existingLen];
                Marshal.Copy(currentDacl.DefaultDacl, existingBytes, 0, existingLen);
                acl = new RawAcl(existingBytes, 0);
            } else {
                acl = new RawAcl(2, 1);
            }

            const int GENERIC_ALL = 0x10000000;
            bool hasUserGrant = false;
            for (int i = 0; i < acl.Count; i++) {
                var ace = acl[i] as CommonAce;
                if (ace != null && ace.AceQualifier == AceQualifier.AccessAllowed &&
                    ace.SecurityIdentifier.Equals(userSid) && (ace.AccessMask & GENERIC_ALL) == GENERIC_ALL) {
                    hasUserGrant = true;
                    break;
                }
            }
            if (!hasUserGrant) {
                acl.InsertAce(acl.Count, new CommonAce(AceFlags.None, AceQualifier.AccessAllowed, GENERIC_ALL, userSid, false, null));
            }

            byte[] newAclBytes = new byte[acl.BinaryLength];
            acl.GetBinaryForm(newAclBytes, 0);
            newAclPtr = Marshal.AllocHGlobal(newAclBytes.Length);
            Marshal.Copy(newAclBytes, 0, newAclPtr, newAclBytes.Length);

            var newDacl = new TOKEN_DEFAULT_DACL { DefaultDacl = newAclPtr };
            int daclSize = Marshal.SizeOf(typeof(TOKEN_DEFAULT_DACL));
            newDaclBuf = Marshal.AllocHGlobal(daclSize);
            Marshal.StructureToPtr(newDacl, newDaclBuf, false);
            if (!SetTokenInformation(restrictedToken, 6 /* TokenDefaultDacl */, newDaclBuf, (uint)daclSize))
                throw new Win32Exception(Marshal.GetLastWin32Error());
        } finally {
            if (newDaclBuf != IntPtr.Zero) Marshal.FreeHGlobal(newDaclBuf);
            if (newAclPtr != IntPtr.Zero) Marshal.FreeHGlobal(newAclPtr);
            if (currentDaclBuf != IntPtr.Zero) Marshal.FreeHGlobal(currentDaclBuf);
            if (ownerBuf != IntPtr.Zero) Marshal.FreeHGlobal(ownerBuf);
            Marshal.FreeHGlobal(userPtr);
        }
    }

    public static int Run(string exe, string cmdLine, string cwd) {
        IntPtr token = IntPtr.Zero;
        IntPtr restricted = IntPtr.Zero;
        // TOKEN_ASSIGN_PRIMARY (0x1) | TOKEN_DUPLICATE (0x2) | TOKEN_QUERY (0x8) | TOKEN_ADJUST_DEFAULT (0x80)
        if (!OpenProcessToken(GetCurrentProcess(), 0x0000008B, out token))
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
            GrantCurrentUserTokenDefaults(restricted);
            var si = new STARTUPINFO();
            si.cb = Marshal.SizeOf(typeof(STARTUPINFO));
            bool headless = GetConsoleWindow() == IntPtr.Zero;
            uint flags = headless ? 0x08000000u : 0u; // CREATE_NO_WINDOW when runner has no console
            si.dwFlags = 0x00000100; // STARTF_USESTDHANDLES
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
                if (code >= 0x80000000u)
                    Console.Error.WriteLine("run-without-admin: child exited with 0x" + code.ToString("X8"));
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
