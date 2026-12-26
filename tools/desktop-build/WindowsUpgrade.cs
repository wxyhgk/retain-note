// Runs from NSIS's private plugin directory. Never launch code from the
// target directory. Only the explicitly confirmed desktop may be terminated.
using System;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Net;
using System.Runtime.InteropServices;
using System.Runtime.Serialization.Json;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

public class AgentRecord {
    public int pid { get; set; }
    public string url { get; set; }
    public string token { get; set; }
}
public class Health {
    public int pid { get; set; }
    public int mainPid { get; set; }
    public bool? canQuit { get; set; }
    public int? live { get; set; }
}
public class Session {
    public string state { get; set; }
    public object pendingModel { get; set; }
    public object[] queuedPrompts { get; set; }
}
public class Live {
    public Session[] conversations { get; set; }
}
public class Reply<T> {
    public T value { get; set; }
}

static class WindowsUpgrade {
    const int Ready = 0, Editor = 1, Background = 2, Locked = 3, Denied = 4;
    const int Confirm = 5, Unsaved = 6, InUse = 7;
    // The two helper invocations share only NSIS's per-run private directory.
    static readonly string Ticket = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "confirmed-target");

    static T Read<T>(Stream stream) {
        return (T)new DataContractJsonSerializer(typeof(T)).ReadObject(stream);
    }

    static T Call<T>(AgentRecord agent, string method, string args) {
        var req = (HttpWebRequest)WebRequest.Create(agent.url + "rpc/" + method);
        req.Proxy = null;
        req.AllowAutoRedirect = false;
        req.Timeout = req.ReadWriteTimeout = 2500;
        req.Method = "POST";
        req.ContentType = "application/json";
        req.Headers["x-retainnote-rpc"] = agent.token;
        var payload = Encoding.UTF8.GetBytes("{\"args\":[" + args + "]}");
        req.ContentLength = payload.Length;
        using (var body = req.GetRequestStream()) body.Write(payload, 0, payload.Length);
        using (var response = (HttpWebResponse)req.GetResponse()) {
            if (response.StatusCode != HttpStatusCode.OK) throw new IOException();
            using (var stream = response.GetResponseStream()) return Read<Reply<T>>(stream).value;
        }
    }

    static AgentRecord ReadAgent() {
        string notes = Environment.GetEnvironmentVariable("RETAINNOTE_NOTES_DIR");
        if (String.IsNullOrEmpty(notes))
            notes = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "RetainNote");
        AgentRecord agent;
        using (var file = File.OpenRead(Path.Combine(notes, ".retainnote-cache", "agent-host.json"))) {
            if (file.Length > 8192) throw new InvalidDataException();
            agent = Read<AgentRecord>(file);
        }
        if (agent.pid <= 0 || !Regex.IsMatch(agent.url, @"\Ahttp://127\.0\.0\.1:[0-9]{1,5}/\z") ||
            !Regex.IsMatch(agent.token, @"\A[a-zA-Z0-9_-]{16,128}\z")) throw new InvalidDataException();
        return agent;
    }

    // Older Windows builds could leave the detached host alive after menu
    // exit. Only its own atomic idle check can authorize a graceful shutdown.
    static void ReleaseOrphan(string runtime) {
        var agent = ReadAgent();
        using (var child = Process.GetProcessById(agent.pid)) {
            if (!String.Equals(Path.GetFullPath(child.MainModule.FileName), runtime, StringComparison.OrdinalIgnoreCase)) return;
            var status = Call<Health>(agent, "health", "");
            if (status.pid != child.Id || status.mainPid <= 0 || child.HasExited) return;
            try {
                using (Process.GetProcessById(status.mainPid)) return;
            } catch (ArgumentException) { /* its server has exited */ }
            if (Call<bool>(agent, "shutdownIfIdle", status.mainPid.ToString())) child.WaitForExit(5000);
        }
    }

    // Preflight is read-only. Never ask a running server's agent to stop.
    static bool Idle(string cache, string runtime) {
        if (Probe(runtime) == Ready) return true;
        try {
            var agent = ReadAgent();
            using (var child = Process.GetProcessById(agent.pid)) {
                if (!SamePath(child, runtime)) return false;
                var status = Call<Health>(agent, "health", "");
                if (status.pid != child.Id || status.mainPid <= 0 || child.HasExited) return false;
                using (var file = File.OpenRead(Path.Combine(cache, "server.json"))) {
                    if (file.Length > 8192 || Read<Health>(file).pid != status.mainPid) return false;
                }
                using (var owner = Process.GetProcessById(status.mainPid)) {
                    if (!SamePath(owner, runtime)) return false;
                }
                if (status.canQuit.HasValue) return status.canQuit.Value;
                // Older releases count open chats as live, even when idle.
                if (status.live == 0) return true;
                var req = (HttpWebRequest)WebRequest.Create(agent.url + "api/retainnote/conversations/live");
                req.Proxy = null;
                req.AllowAutoRedirect = false;
                req.Timeout = req.ReadWriteTimeout = 2500;
                req.Headers["x-retainnote-rpc"] = agent.token;
                using (var response = req.GetResponse())
                using (var stream = response.GetResponseStream()) {
                    var sessions = Read<Live>(stream).conversations;
                    return sessions.Length == status.live && Array.TrueForAll(sessions, s =>
                        (s.state == "idle" || s.state == "saved" || s.state == "closed" || s.state == "failed")
                        && s.pendingModel == null && (s.queuedPrompts == null || s.queuedPrompts.Length == 0));
                }
            }
        } catch { return false; }
    }

    static bool SamePath(Process p, string path) {
        return String.Equals(Path.GetFullPath(p.MainModule.FileName), path, StringComparison.OrdinalIgnoreCase);
    }

    delegate bool WindowCallback(IntPtr window, IntPtr state);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowCallback callback, IntPtr state);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr window, StringBuilder name, int size);

    // Process.MainWindowHandle skips hidden windows. Match the Electron
    // window owner, never renderer/GPU children or another copy with the same name.
    static bool IsDesktop(Process p, string app, int session) {
        if (p.SessionId != session || !SamePath(p, app) ||
            p.MainModule.FileVersionInfo.ProductName != "RetainNote") return false;
        bool found = false;
        EnumWindows(delegate(IntPtr window, IntPtr state) {
            int pid;
            GetWindowThreadProcessId(window, out pid);
            if (pid != p.Id) return true;
            var name = new StringBuilder(128);
            GetClassName(window, name, name.Capacity);
            found = name.ToString() == "Chrome_WidgetWin_1";
            return !found;
        }, IntPtr.Zero);
        return found && !p.HasExited;
    }

    static int RequestExit(Process p, string cache, string runtime) {
        string record = Path.Combine(cache, "upgrade-" + p.Id);
        if (!File.Exists(record)) return Confirm;
        try {
            if (new FileInfo(record).Length > 128) return Editor;
            string name = File.ReadAllText(record);
            if (!Regex.IsMatch(name, @"\ARetainNote-[0-9a-f]{48}\z")) return Editor;
            using (var pipe = new NamedPipeClientStream(".", name, PipeDirection.InOut,
                    PipeOptions.Asynchronous, TokenImpersonationLevel.Anonymous)) {
                pipe.Connect(1000);
                pipe.WriteByte((byte)'S');
                byte[] reply = new byte[1];
                var read = pipe.ReadAsync(reply, 0, 1);
                if (!read.Wait(10500)) return Confirm;
                if (read.Result != 1 || reply[0] != 'R') return Unsaved;
                if (!Idle(cache, runtime)) return InUse;
                pipe.WriteByte((byte)'Q');
            }
            return p.WaitForExit(6000) ? Ready : Confirm;
        } catch (TimeoutException) { return Confirm; }
        catch { return p.HasExited ? Ready : Editor; }
    }

    static int CloseEditor(string app, string runtime, bool force) {
        string approved = force && File.Exists(Ticket) ? File.ReadAllText(Ticket) : null;
        File.Delete(Ticket);
        if ((File.GetAttributes(app) & FileAttributes.ReadOnly) != 0) return Denied;
        string cache = Path.Combine(Path.GetDirectoryName(runtime), "retainnote", ".retainnote-cache");
        int session;
        using (var self = Process.GetCurrentProcess()) session = self.SessionId;
        Process target = null;
        var candidates = Process.GetProcessesByName("RetainNote");
        try {
            foreach (var p in candidates) {
                try {
                    if (!IsDesktop(p, app, session)) continue;
                    if (target != null) return Editor;
                    target = p;
                } catch { /* inaccessible or already gone */ }
            }
            if (target == null) return Check(app, Editor);
            // Pin the process handle across all checks, including the idle RPC.
            if (target.Handle == IntPtr.Zero) return Editor;
            string identity = app + "\n" + target.Id + "\n" + target.StartTime.ToFileTimeUtc();
            if (force && approved != identity) return Editor;
            if (!Idle(cache, runtime)) return InUse;
            if (force) {
                if (!IsDesktop(target, app, session)) return Editor;
                target.Kill();
                return target.WaitForExit(6000) ? Ready : Editor;
            }
            int result = RequestExit(target, cache, runtime);
            if (result == Confirm) File.WriteAllText(Ticket, identity);
            return result;
        } finally {
            foreach (var p in candidates) p.Dispose();
        }
    }

    static int Probe(string path) {
        try {
            using (File.Open(path, FileMode.Open, FileAccess.Write, FileShare.Read)) return Ready;
        } catch (FileNotFoundException) { return Ready; }
        catch (DirectoryNotFoundException) { return Ready; }
        catch (UnauthorizedAccessException) { return Denied; }
        catch (IOException) { return Locked; }
    }

    static int Check(string path, int kind) {
        int result = Probe(path);
        if (result == Ready) return Ready;
        // Allow a regular shutdown to finish before examining an old host.
        for (int i = 0; i < 8; i++) {
            Thread.Sleep(250);
            if (Probe(path) == Ready) return Ready;
        }
        if (kind == Background) {
            try { ReleaseOrphan(path); } catch { /* leave ambiguous or busy processes alone */ }
            result = Probe(path);
            if (result == Ready) return Ready;
        }
        foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(path))) {
            using (process) {
                try {
                    if (String.Equals(Path.GetFullPath(process.MainModule.FileName), path, StringComparison.OrdinalIgnoreCase)) return kind;
                } catch { /* exited or inaccessible */ }
            }
        }
        return Probe(path);
    }

    static int Main(string[] args) {
        try {
            string root = Path.GetFullPath(args[0]);
            string app = Path.Combine(root, "RetainNote.exe");
            string node = Path.Combine(root, "resources", "node.exe");
            if (args.Length == 2 && (args[1] == "--upgrade" || args[1] == "--force") && Probe(app) != Ready) {
                int closed = CloseEditor(app, node, args[1] == "--force");
                if (closed != Ready) return closed;
            }
            int editor = Check(app, Editor);
            if (editor != Ready) return editor;
            int runtime = Check(node, Background);
            // The editor could have been reopened while we waited for the host.
            return runtime == Ready ? Check(app, Editor) : runtime;
        } catch { return Locked; }
    }
}
