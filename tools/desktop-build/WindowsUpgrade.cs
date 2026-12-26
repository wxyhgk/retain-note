// Runs as the current user from NSIS's private plugin directory. Never launch
// code from an existing installation, kill a process or write to the notebook.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Runtime.Serialization.Json;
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
}
public class Reply<T> {
    public T value { get; set; }
}

static class WindowsUpgrade {
    const int Ready = 0, Editor = 1, Background = 2, Locked = 3, Denied = 4;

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

    // Older Windows builds could leave the detached host alive after menu
    // exit. Only its own atomic idle check can authorize a graceful shutdown.
    static void ReleaseOrphan(string runtime) {
        string notes = Environment.GetEnvironmentVariable("RETAINNOTE_NOTES_DIR");
        if (String.IsNullOrEmpty(notes))
            notes = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "RetainNote");
        AgentRecord agent;
        using (var file = File.OpenRead(Path.Combine(notes, ".retainnote-cache", "agent-host.json"))) {
            if (file.Length > 8192) return;
            agent = Read<AgentRecord>(file);
        }
        if (agent.pid <= 0 || !Regex.IsMatch(agent.url, @"\Ahttp://127\.0\.0\.1:[0-9]{1,5}/\z") ||
            !Regex.IsMatch(agent.token, @"\A[a-zA-Z0-9_-]{16,128}\z")) return;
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
            int editor = Check(app, Editor);
            if (editor != Ready) return editor;
            int runtime = Check(Path.Combine(root, "resources", "node.exe"), Background);
            // The editor could have been reopened while we waited for the host.
            return runtime == Ready ? Check(app, Editor) : runtime;
        } catch { return Locked; }
    }
}
