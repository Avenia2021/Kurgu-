# What only Windows itself can do for the app: its file dialogs, a shortcut, a window brought to the
# front, a message. Called by windows.mjs. This file must stay plain ASCII: PowerShell reads it in
# the code page of the computer. All texts and paths come in as arguments, answers go out as base64.
param([string]$What, [string]$A, [string]$B, [string]$C, [string]$D, [string]$E, [string]$F)
$ErrorActionPreference = 'Stop'
$code = @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Kurgu {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct Filter { [MarshalAs(UnmanagedType.LPWStr)] public string Name; [MarshalAs(UnmanagedType.LPWStr)] public string Spec; }

  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(IntPtr a, ref Guid b, ref Guid c, out IntPtr d);
    void GetParent(out IShellItem a);
    void GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [ComImport, Guid("B63EA76D-1F85-456F-A19C-48159EFA858B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItemArray {
    void BindToHandler(IntPtr a, ref Guid b, ref Guid c, out IntPtr d);
    void GetPropertyStore(int a, ref Guid b, out IntPtr c);
    void GetPropertyDescriptionList(IntPtr a, ref Guid b, out IntPtr c);
    void GetAttributes(int a, uint b, out uint c);
    void GetCount(out uint count);
    void GetItemAt(uint i, out IShellItem item);
  }
  [ComImport, Guid("D57C7288-D4AD-4768-BE02-9D969532D960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileOpenDialog {
    [PreserveSig] int Show(IntPtr owner);
    void SetFileTypes(uint n, [MarshalAs(UnmanagedType.LPArray, SizeParamIndex = 0)] Filter[] types);
    void SetFileTypeIndex(uint i);
    void GetFileTypeIndex(out uint i);
    void Advise(IntPtr a, out uint b);
    void Unadvise(uint a);
    void SetOptions(uint o);
    void GetOptions(out uint o);
    void SetDefaultFolder(IShellItem i);
    void SetFolder(IShellItem i);
    void GetFolder(out IShellItem i);
    void GetCurrentSelection(out IShellItem i);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string s);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string s);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetResult(out IShellItem i);
    void AddPlace(IShellItem i, int where);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string s);
    void Close(int hr);
    void SetClientGuid(ref Guid g);
    void ClearClientData();
    void SetFilter(IntPtr p);
    void GetResults(out IShellItemArray items);
  }
  [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] class FileOpenDialog { }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string path, IntPtr bind, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IShellItem item);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();

  // The chosen folder or files; none if it was cancelled. It belongs to the window in front, so it
  // opens above it and cannot get lost behind it.
  public static string[] Pick(bool folder, string title, string button, string start, string name, string spec) {
    IFileOpenDialog d = (IFileOpenDialog)new FileOpenDialog();
    uint o; d.GetOptions(out o);
    d.SetOptions(o | 0x40u | 0x8u | (folder ? 0x20u : 0x200u | 0x1000u));
    d.SetTitle(title);
    if (button.Length > 0) d.SetOkButtonLabel(button);
    if (!folder) d.SetFileTypes(1, new Filter[] { new Filter { Name = name, Spec = spec } });
    Guid iid = typeof(IShellItem).GUID;
    IShellItem at;
    if (start.Length > 0 && SHCreateItemFromParsingName(start, IntPtr.Zero, ref iid, out at) == 0) d.SetFolder(at);
    List<string> all = new List<string>();
    if (d.Show(GetForegroundWindow()) != 0) return all.ToArray();
    IShellItemArray items; d.GetResults(out items);
    uint n; items.GetCount(out n);
    for (uint i = 0; i < n; i++) { IShellItem item; items.GetItemAt(i, out item); string path; item.GetDisplayName(0x80058000u, out path); all.Add(path); }
    return all.ToArray();
  }

  [ComImport, Guid("000214F9-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellLinkW {
    void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, IntPtr a, uint b);
    void GetIDList(out IntPtr p);
    void SetIDList(IntPtr p);
    void GetDescription([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n);
    void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetWorkingDirectory([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n);
    void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n);
    void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string s);
    void GetHotkey(out short k);
    void SetHotkey(short k);
    void GetShowCmd(out int c);
    void SetShowCmd(int c);
    void GetIconLocation([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder s, int n, out int i);
    void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string s, int i);
    void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string s, uint a);
    void Resolve(IntPtr w, uint f);
    void SetPath([MarshalAs(UnmanagedType.LPWStr)] string s);
  }
  [ComImport, Guid("0000010b-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPersistFile {
    void GetClassID(out Guid g);
    [PreserveSig] int IsDirty();
    void Load([MarshalAs(UnmanagedType.LPWStr)] string file, uint mode);
    void Save([MarshalAs(UnmanagedType.LPWStr)] string file, [MarshalAs(UnmanagedType.Bool)] bool remember);
  }
  [ComImport, Guid("00021401-0000-0000-C000-000000000046")] class ShellLink { }

  // A shortcut that starts its program with a minimised window.
  public static void Link(string file, string target, string arguments, string folder, string icon, string about) {
    IShellLinkW l = (IShellLinkW)new ShellLink();
    l.SetPath(target); l.SetArguments(arguments); l.SetWorkingDirectory(folder); l.SetIconLocation(icon, 0); l.SetDescription(about); l.SetShowCmd(7);
    ((IPersistFile)l).Save(file, true);
  }

  delegate bool Each(IntPtr w, IntPtr x);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each f, IntPtr x);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr w, int how);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr w);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr w, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int MessageBoxW(IntPtr w, string text, string title, uint kind);

  // Brings the window of a process to the front. False if it has none.
  public static bool Front(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate(IntPtr w, IntPtr x) {
      uint of; GetWindowThreadProcessId(w, out of);
      StringBuilder s = new StringBuilder(200);
      if (of != pid || !IsWindowVisible(w) || GetWindowText(w, s, 200) == 0) return true;
      found = w;
      return false;
    }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    if (IsIconic(found)) ShowWindow(found, 9);
    if (!SetForegroundWindow(found) || GetForegroundWindow() != found) { ShowWindow(found, 6); ShowWindow(found, 9); }
    return true;
  }
  [ComImport, Guid("947AAB5F-0A5C-4C13-B4D6-4BF7836FC9F8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileOperation {
    void Advise(IFileOperationProgressSink a, out uint b);
    void Unadvise(uint a);
    void SetOperationFlags(uint how);
    void SetProgressMessage([MarshalAs(UnmanagedType.LPWStr)] string s);
    void SetProgressDialog(IntPtr a);
    void SetProperties(IntPtr a);
    void SetOwnerWindow(IntPtr w);
    void ApplyPropertiesToItem(IShellItem i);
    void ApplyPropertiesToItems(IntPtr a);
    void RenameItem(IShellItem i, [MarshalAs(UnmanagedType.LPWStr)] string s, IFileOperationProgressSink a);
    void RenameItems(IntPtr a, [MarshalAs(UnmanagedType.LPWStr)] string s);
    void MoveItem(IShellItem i, IShellItem to, [MarshalAs(UnmanagedType.LPWStr)] string s, IFileOperationProgressSink a);
    void MoveItems(IntPtr a, IShellItem to);
    void CopyItem(IShellItem i, IShellItem to, [MarshalAs(UnmanagedType.LPWStr)] string s, IFileOperationProgressSink a);
    void CopyItems(IntPtr a, IShellItem to);
    void DeleteItem(IShellItem i, IFileOperationProgressSink a);
    void DeleteItems(IntPtr a);
    void NewItem(IShellItem to, uint a, [MarshalAs(UnmanagedType.LPWStr)] string s, [MarshalAs(UnmanagedType.LPWStr)] string t, IFileOperationProgressSink b);
    [PreserveSig] int PerformOperations();
    void GetAnyOperationsAborted([MarshalAs(UnmanagedType.Bool)] out bool yes);
  }
  [ComImport, Guid("3AD05575-8857-4850-9277-11B85BDB8E09")] class FileOperation { }
  [ComImport, ComVisible(true), Guid("04B0F1A7-9490-44BC-96E1-4296A31252E2"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IFileOperationProgressSink {
    [PreserveSig] int StartOperations();
    [PreserveSig] int FinishOperations(int result);
    [PreserveSig] int PreRenameItem(uint how, IntPtr i, IntPtr s);
    [PreserveSig] int PostRenameItem(uint how, IntPtr i, IntPtr s, int result, IntPtr made);
    [PreserveSig] int PreMoveItem(uint how, IntPtr i, IntPtr to, IntPtr s);
    [PreserveSig] int PostMoveItem(uint how, IntPtr i, IntPtr to, IntPtr s, int result, IntPtr made);
    [PreserveSig] int PreCopyItem(uint how, IntPtr i, IntPtr to, IntPtr s);
    [PreserveSig] int PostCopyItem(uint how, IntPtr i, IntPtr to, IntPtr s, int result, IntPtr made);
    [PreserveSig] int PreDeleteItem(uint how, IntPtr i);
    [PreserveSig] int PostDeleteItem(uint how, IntPtr i, int result, IntPtr made);
    [PreserveSig] int PreNewItem(uint how, IntPtr to, IntPtr s);
    [PreserveSig] int PostNewItem(uint how, IntPtr to, IntPtr s, IntPtr t, uint a, int result, IntPtr made);
    [PreserveSig] int UpdateProgress(uint all, uint done);
    [PreserveSig] int ResetTimer();
    [PreserveSig] int PauseTimer();
    [PreserveSig] int ResumeTimer();
  }
  // Windows says of every file before it goes whether it goes into the recycle bin (0x80). What would be gone for good is held back:
  // the file is on a memory card or in the network, or it is larger than the bin.
  [ComVisible(true)]
  public class OnlyIntoTheBin : IFileOperationProgressSink {
    public bool Asked, Refused;
    public int StartOperations() { return 0; }
    public int FinishOperations(int result) { return 0; }
    public int PreRenameItem(uint how, IntPtr i, IntPtr s) { return 0; }
    public int PostRenameItem(uint how, IntPtr i, IntPtr s, int result, IntPtr made) { return 0; }
    public int PreMoveItem(uint how, IntPtr i, IntPtr to, IntPtr s) { return 0; }
    public int PostMoveItem(uint how, IntPtr i, IntPtr to, IntPtr s, int result, IntPtr made) { return 0; }
    public int PreCopyItem(uint how, IntPtr i, IntPtr to, IntPtr s) { return 0; }
    public int PostCopyItem(uint how, IntPtr i, IntPtr to, IntPtr s, int result, IntPtr made) { return 0; }
    public int PreDeleteItem(uint how, IntPtr i) { Asked = true; if ((how & 0x80u) != 0) return 0; Refused = true; return unchecked((int)0x80004004); }
    public int PostDeleteItem(uint how, IntPtr i, int result, IntPtr made) { return 0; }
    public int PreNewItem(uint how, IntPtr to, IntPtr s) { return 0; }
    public int PostNewItem(uint how, IntPtr to, IntPtr s, IntPtr t, uint a, int result, IntPtr made) { return 0; }
    public int UpdateProgress(uint all, uint done) { return 0; }
    public int ResetTimer() { return 0; }
    public int PauseTimer() { return 0; }
    public int ResumeTimer() { return 0; }
  }

  // Puts a file into the recycle bin: "yes". Nothing else ever happens to it: "never" where it cannot go there, "no" where it cannot
  // be moved now. One at a path of 260 letters or more
  // stays, too: nobody knows whether Windows could bring it back there. How: RECYCLEONDELETE, ALLOWUNDO, and nothing on the screen.
  public static string Recycle(string file) {
    if (file.Length >= 260) return "never";
    Guid iid = typeof(IShellItem).GUID;
    IShellItem item;
    if (SHCreateItemFromParsingName(file, IntPtr.Zero, ref iid, out item) != 0) return "no";
    OnlyIntoTheBin eye = new OnlyIntoTheBin();
    IFileOperation work = (IFileOperation)new FileOperation();
    work.SetOperationFlags(0x00080000u | 0x40u | 0x4u | 0x10u | 0x200u | 0x400u);
    work.DeleteItem(item, eye);
    int code = work.PerformOperations();
    bool stopped; work.GetAnyOperationsAborted(out stopped);
    if (eye.Refused) return "never";
    return code == 0 && !stopped && eye.Asked ? "yes" : "no";
  }
  // As long as the process lives that said so, the computer does not fall asleep by itself. No setting is changed.
  [DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);
  public static void Tell(string text, string title) { MessageBoxW(IntPtr.Zero, text, title, 0x10030u); }
}
'@
Add-Type -TypeDefinition $code
function Say([string]$text) { [Console]::Out.WriteLine([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text))) }
switch ($What) {
  'folder' { if (-not $C) { $C = [Environment]::GetFolderPath('MyVideos') }; foreach ($p in [Kurgu]::Pick($true, $A, $B, $C, '', '')) { Say $p } }
  'files' { foreach ($p in [Kurgu]::Pick($false, $A, $B, $C, $D, $E)) { Say $p } }
  'link' { [Kurgu]::Link($A, $B, $C, $D, $E, $F) }
  'front' { if ([Kurgu]::Front([uint32]$A)) { Say 'yes' } }
  'tell' { [Kurgu]::Tell($A, $B) }
  'recycle' { foreach ($f in [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($A)).Split([char]10)) { Say ([Kurgu]::Recycle($f)) } }
  'awake' { [void][Kurgu]::SetThreadExecutionState(0x80000001L); Say 'yes'; [void][Console]::In.ReadToEnd(); [void][Kurgu]::SetThreadExecutionState(0x80000000L) }
  'seal' { Add-Type -AssemblyName System.Security; Say ([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect([Convert]::FromBase64String([Console]::In.ReadToEnd()), $null, 'CurrentUser'))) }
  'unseal' { Add-Type -AssemblyName System.Security; Say ([Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect([Convert]::FromBase64String([Console]::In.ReadToEnd()), $null, 'CurrentUser'))) }
  'startup' { Say ([Environment]::GetFolderPath('Startup')) }
  'notify' {
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $n = New-Object System.Windows.Forms.NotifyIcon
    $n.Icon = New-Object System.Drawing.Icon $C
    $n.Text = $B
    $n.Visible = $true
    $n.ShowBalloonTip(10000, $B, $A, 'None')
    $end = (Get-Date).AddSeconds(12)
    while ((Get-Date) -lt $end) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 100 }
    $n.Dispose()
  }
  'codex' { $app = Get-AppxPackage -Name 'OpenAI.Codex' | Sort-Object Version -Descending | Select-Object -First 1; if ($app) { Say $app.InstallLocation } }
  'desktop' { Say ([Environment]::GetFolderPath('Desktop')) }
  default { throw "unknown: $What" }
}
