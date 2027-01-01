// Shared by the setup program, the service and the "Open CYPHER-Risk" program. C# 5, for the compiler of every Windows.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace CypherRisk
{
    static class L
    {
        static bool french = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "fr";
        public static bool French { get { return french; } set { french = value; } }
        public static string T(string en, string fr) { return french ? fr : en; }
    }

    static class Places
    {
        public const string Name = "CYPHER-Risk";
        public static readonly string TestRoot = GetTestRoot();
        static string GetTestRoot()
        {
#if TESTHOOKS
            return Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_ROOT");
#else
            return null;
#endif
        }
        static string Special(Environment.SpecialFolder folder, string test)
        {
            return TestRoot == null ? Environment.GetFolderPath(folder) : Path.Combine(TestRoot, test);
        }
        public static string ProgramFiles
        {
            get
            {
                // The 64-bit folder, also when a 32-bit program asks.
                string w = Environment.GetEnvironmentVariable("ProgramW6432");
                return TestRoot == null && !string.IsNullOrEmpty(w) ? w : Special(Environment.SpecialFolder.ProgramFiles, "Program Files");
            }
        }
        public static string Home { get { return Path.Combine(Special(Environment.SpecialFolder.CommonApplicationData, "ProgramData"), Name); } }
        public static string Public { get { return Path.Combine(Home, "public"); } }
        public static string Data { get { return Path.Combine(Home, "data"); } }
        public static string Logs { get { return Path.Combine(Home, "logs"); } }
        public static string Backups { get { return Path.Combine(Home, "backups"); } }
        public static string InstallLog { get { return Path.Combine(Logs, "install.log"); } }
        public static string Env { get { return Path.Combine(Home, "cypher-risk.env"); } }
        public static string StartMenu { get { return Path.Combine(Special(Environment.SpecialFolder.CommonPrograms, "Start Menu"), Name); } }
        public static string Desktop { get { return Special(Environment.SpecialFolder.CommonDesktopDirectory, "Desktop"); } }
        public static string System32(string exe) { return Path.Combine(Environment.SystemDirectory, exe); }
    }

    class Ran { public int Code; public string Out; }

    static class Run
    {
        /// <summary>Quotes one argument the way Windows programs read it.</summary>
        public static string Quote(string a)
        {
            if (a.Length > 0 && a.IndexOfAny(new[] { ' ', '\t', '"' }) < 0) return a;
            StringBuilder b = new StringBuilder("\"");
            int slashes = 0;
            foreach (char c in a)
            {
                if (c == '\\') { slashes++; continue; }
                if (c == '"') b.Append('\\', slashes * 2 + 1);
                else b.Append('\\', slashes);
                slashes = 0;
                b.Append(c);
            }
            return b.Append('\\', slashes * 2).Append('"').ToString();
        }
        public static string Line(params string[] args) { return string.Join(" ", Array.ConvertAll(args, Quote)); }

        public static Ran Exe(string file, string args, string folder, IDictionary<string, string> env, int seconds)
        {
            ProcessStartInfo s = new ProcessStartInfo(file, args);
            s.UseShellExecute = false;
            s.CreateNoWindow = true;
            s.RedirectStandardOutput = s.RedirectStandardError = s.RedirectStandardInput = true;
            s.StandardOutputEncoding = s.StandardErrorEncoding = Encoding.UTF8;
            if (folder != null) s.WorkingDirectory = folder;
            // Nothing the person has set for Node.js may change what the bundled one does.
            foreach (string k in new[] { "NODE_OPTIONS", "NODE_PATH", "NODE_EXTRA_CA_CERTS" }) s.EnvironmentVariables.Remove(k);
            if (env != null) foreach (KeyValuePair<string, string> e in env) s.EnvironmentVariables[e.Key] = e.Value;
            StringBuilder o = new StringBuilder();
            using (Process p = new Process())
            {
                p.StartInfo = s;
                DataReceivedEventHandler add = delegate(object x, DataReceivedEventArgs d) { if (d.Data != null) lock (o) o.AppendLine(d.Data); };
                p.OutputDataReceived += add;
                p.ErrorDataReceived += add;
                p.Start();
                p.StandardInput.Close();
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                if (!p.WaitForExit(seconds * 1000))
                {
                    try { p.Kill(); } catch (Exception) { }
                    return new Ran { Code = -1, Out = o + "(stopped after " + seconds + " s)" };
                }
                p.WaitForExit();
                return new Ran { Code = p.ExitCode, Out = o.ToString().Trim() };
            }
        }
    }

    static class Health
    {
        static Health()
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            ServicePointManager.Expect100Continue = false;
        }
        /// <summary>The version that answers on this port of this computer, or null.</summary>
        public static string Version(int port, bool secure) { return Ask(port, secure, "/api/health", "\"name\":\"(?:CYPHER-Risk|G-Risk)\",\"version\":\"([^\"]+)\""); }
        /// <summary>It answers, and nobody has an account in it yet.</summary>
        public static bool Unused(int port, bool secure) { return Ask(port, secure, "/api/auth/status", "\"setupRequired\":(true)") != null; }
        static string Ask(int port, bool secure, string path, string answer)
        {
            try
            {
                HttpWebRequest r = (HttpWebRequest)WebRequest.Create((secure ? "https" : "http") + "://127.0.0.1:" + port + path);
                r.Timeout = r.ReadWriteTimeout = 3000;
                r.Proxy = null;
                r.KeepAlive = false;
                // Only "does it answer", on this computer: the certificate is made for the name people type, not for 127.0.0.1.
                r.ServerCertificateValidationCallback = delegate { return true; };
                using (WebResponse a = r.GetResponse())
                using (StreamReader s = new StreamReader(a.GetResponseStream(), Encoding.UTF8))
                {
                    Match m = Regex.Match(s.ReadToEnd(), answer);
                    return m.Success ? m.Groups[1].Value : null;
                }
            }
            catch (Exception) { return null; }
        }
        public static bool PortFree(int port)
        {
            foreach (IPAddress ip in new[] { IPAddress.Any, IPAddress.Loopback })
            {
                TcpListener l = new TcpListener(ip, port);
                try { l.ExclusiveAddressUse = true; l.Start(); }
                catch (SocketException) { return false; }
                finally { l.Stop(); }
            }
            return true;
        }
        public static int NextFree(int port)
        {
            for (int p = port; p < Math.Min(port + 50, 65536); p++) if (PortFree(p)) return p;
            return 0;
        }
    }

    /// <summary>What everyone on this computer may know: the address, and why it is not running. Written by setup and the service.</summary>
    static class Known
    {
        public static string Read(string file) { try { return File.ReadAllText(Path.Combine(Places.Public, file)).Trim(); } catch (Exception) { return null; } }
        public static string Url { get { return Read("address.txt") ?? "http://localhost:4380"; } }
        public static int Port { get { int p; return int.TryParse(Read("port.txt"), out p) ? p : 4380; } }
        public static bool Secure { get { return Read("secure.txt") == "yes"; } }
        public static bool Shared { get { return Read("shared.txt") == "yes"; } }
        /// <summary>code, what happened, is the data safe, what next; or null.</summary>
        public static string[] Problem()
        {
            string s = Read("last-problem.json");
            if (s == null) return null;
            string code = Json(s, "code");
            int at = s.IndexOf("\"" + (L.French ? "fr" : "en") + "\"", StringComparison.Ordinal);
            if (code == null || at < 0) return null;
            s = s.Substring(at);
            return new[] { code, Json(s, "what"), Json(s, "data"), Json(s, "fix") };
        }
        public static string Json(string s, string key)
        {
            Match m = Regex.Match(s, "\"" + key + "\"\\s*:\\s*(?:\"((?:[^\"\\\\]|\\\\.)*)\"|([\\w.-]+))");
            if (!m.Success) return null;
            if (!m.Groups[1].Success) return m.Groups[2].Value;
            return Regex.Replace(m.Groups[1].Value, @"\\(u([0-9a-fA-F]{4})|.)", delegate(Match e)
            {
                if (e.Groups[2].Success) return ((char)Convert.ToInt32(e.Groups[2].Value, 16)).ToString();
                char c = e.Groups[1].Value[0];
                return c == 'n' ? "\n" : c == 't' ? "\t" : c == 'r' ? "" : c.ToString();
            });
        }
    }
}
