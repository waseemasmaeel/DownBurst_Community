Dim objShell, fso, strDir, pyPath, strScript

Set objShell = CreateObject("WScript.Shell")
Set fso      = CreateObject("Scripting.FileSystemObject")

strDir    = fso.GetParentFolderName(WScript.ScriptFullName)
strScript = strDir & "\downburst_tray.py"

' ── [1] Bundled pythonw — always preferred ───────────────────────────────────
pyPath = strDir & "\bin\python\pythonw.exe"

' ── [2] Common user-install locations ────────────────────────────────────────
If Not fso.FileExists(pyPath) Then
    Dim versions(5), i, candidate
    versions(0) = "313" : versions(1) = "312" : versions(2) = "311"
    versions(3) = "310" : versions(4) = "39"  : versions(5) = "38"
    For i = 0 To 5
        candidate = objShell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & _
                    "\Programs\Python\Python" & versions(i) & "\pythonw.exe"
        If fso.FileExists(candidate) Then
            pyPath = candidate
            Exit For
        End If
    Next
End If

' ── [3] PATH fallback ─────────────────────────────────────────────────────────
If Not fso.FileExists(pyPath) Then
    On Error Resume Next
    Dim found
    found = Trim(objShell.Exec("cmd /c where pythonw 2>nul").StdOut.ReadLine())
    On Error GoTo 0
    If found <> "" Then pyPath = found
End If

' ── Launch or show error ──────────────────────────────────────────────────────
If fso.FileExists(pyPath) And fso.FileExists(strScript) Then
    objShell.Run """" & pyPath & """ """ & strScript & """", 0, False
Else
    MsgBox "DownBurst could not start." & vbCrLf & vbCrLf & _
           "pythonw.exe was not found." & vbCrLf & _
           "Please run setup.bat to install required tools.", _
           vbCritical, "DownBurst"
End If
