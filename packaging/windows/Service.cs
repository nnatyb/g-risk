// The Windows service: runs the bundled Node.js with CYPHER-Risk, stops it cleanly, and starts it again when it
// fails: five times quickly, then every ten minutes for a day (a full disk or a taken port often goes away by
// itself). Causes that starting again cannot cure stop it at once.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
using System.Text;
using System.Threading;

namespace CypherRisk
{
    class Worker
    {
        static readonly HashSet<int> Permanent = new HashSet<int>(new[] { @PERMANENT_LIST@ });
        const int Tries = 5;
#if TESTHOOKS
        const int SlowTries = 2, SlowPause = 2;
#else
        const int SlowTries = 144, SlowPause = 600;
#endif
        readonly AutoResetEvent now = new AutoResetEvent(false);
        static readonly TimeSpan Window = TimeSpan.FromMinutes(5);
        readonly ManualResetEvent stop = new ManualResetEvent(false);
        readonly Action<string, bool> tell;
        readonly int pause;
        Process node;
        public Worker(Action<string, bool> tell, int pauseSeconds) { this.tell = tell; pause = pauseSeconds; }

        /// <summary>Runs until Stop. The result: 0, or the exit code after which it gave up.</summary>
        public int Go()
        {
            Queue<DateTime> starts = new Queue<DateTime>();
            int slow = 0;
            while (!stop.WaitOne(0))
            {
                starts.Enqueue(DateTime.UtcNow);
                while (starts.Peek() < DateTime.UtcNow - Window) starts.Dequeue();
                DateTime began = DateTime.UtcNow;
                int code = Once();
                if (DateTime.UtcNow - began > Window) slow = 0; // it ran well in between
                if (stop.WaitOne(0)) return 0;
                Share();
                string[] p = Known.Problem();
                string why = p == null ? "CYPHER-Risk stopped (exit code " + code + ")." : p[1] + "\r\n" + p[2] + "\r\n" + p[3] + "\r\n(" + p[0] + ")";
                if (Permanent.Contains(code)) { tell(why, true); return code; }
                int seconds = pause;
                if (slow > 0 || starts.Count >= Tries)
                {
                    if (slow++ >= SlowTries) { tell(why + "\r\nIt could not be started for a day: it stays stopped until someone starts it again.", true); return code == 0 ? 1 : code; }
                    seconds = SlowPause;
                    // Every try is in the log of CYPHER-Risk; the event log of Windows gets the first only.
                    if (slow == 1) tell(why + "\r\nIt was started " + Tries + " times in five minutes. It is now tried again every ten minutes, or at once when someone opens CYPHER-Risk.", true);
                }
                else tell(why + "\r\nIt is started again in " + pause + " seconds.", false);
                if (WaitHandle.WaitAny(new WaitHandle[] { stop, now }, seconds * 1000) == 1) { starts.Clear(); slow = 0; }
            }
            return 0;
        }

        /// <summary>Someone is waiting: no pause any more.</summary>
        public void Now() { lock (this) if (node == null) now.Set(); }

        int Once()
        {
            string program = AppDomain.CurrentDomain.BaseDirectory;
            string exe = Path.Combine(program, "runtime", "node.exe");
            ProcessStartInfo s = new ProcessStartInfo(exe, Run.Line("--env-file-if-exists=" + Places.Env, "server.js"));
            s.WorkingDirectory = Path.Combine(program, "app");
            s.UseShellExecute = false;
            s.CreateNoWindow = true;
            s.RedirectStandardInput = s.RedirectStandardOutput = s.RedirectStandardError = true;
            s.StandardOutputEncoding = s.StandardErrorEncoding = Encoding.UTF8;
            foreach (string k in new[] { "NODE_OPTIONS", "NODE_PATH" }) s.EnvironmentVariables.Remove(k);
            s.EnvironmentVariables["CYPHER_RISK_HOME"] = Places.Home;
            // CYPHER-Risk saves and stops when this process closes its input, or disappears.
            s.EnvironmentVariables["CYPHER_RISK_STOP_ON_INPUT_END"] = "1";
            try
            {
                Discard(Path.Combine(Places.Data, "last-problem.json"));
                Discard(Path.Combine(Places.Public, "last-problem.json"));
                using (Log log = new Log())
                using (Process p = new Process())
                {
                    p.StartInfo = s;
                    DataReceivedEventHandler write = delegate(object x, DataReceivedEventArgs d) { if (d.Data != null) log.Line(d.Data); };
                    p.OutputDataReceived += write;
                    p.ErrorDataReceived += write;
                    p.Start();
                    p.BeginOutputReadLine();
                    p.BeginErrorReadLine();
                    lock (this) { node = p; now.Reset(); }
                    if (stop.WaitOne(0)) CloseInput();
                    p.WaitForExit();
                    lock (this) node = null;
                    return p.ExitCode;
                }
            }
            catch (Exception e)
            {
                tell("CYPHER-Risk could not be started: " + e.Message, true);
                return 70;
            }
        }

        static void Discard(string f) { try { File.Delete(f); } catch (Exception) { } }
        static void Share()
        {
            string from = Path.Combine(Places.Data, "last-problem.json");
            if (!File.Exists(from)) from = Path.Combine(Places.Home, "last-problem.json");
            try { if (File.Exists(from)) File.WriteAllText(Path.Combine(Places.Public, "last-problem.json"), File.ReadAllText(from)); } catch (Exception) { }
        }
        /// <summary>What the program prints, also before it has opened its own log. Kept small, however long it runs.</summary>
        class Log : IDisposable
        {
            static readonly string Name = Path.Combine(Places.Logs, "service.log");
            StreamWriter w;
            long size;
            public Log() { Open(); }
            void Open()
            {
                try
                {
                    if (File.Exists(Name) && new FileInfo(Name).Length > 1048576) { File.Delete(Name + ".old"); File.Move(Name, Name + ".old"); }
                    FileStream f = new FileStream(Name, FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete);
                    size = f.Length;
                    w = new StreamWriter(f, new UTF8Encoding(false)) { AutoFlush = true };
                }
                catch (Exception) { w = null; size = 0; }
            }
            public void Line(string text)
            {
                // A full disk must not end the service.
                lock (this) try { size += text.Length + 2; if (size > 1048576) { Dispose(); Open(); } if (w != null) w.WriteLine(text); } catch (Exception) { }
            }
            public void Dispose() { lock (this) try { if (w != null) w.Dispose(); } catch (Exception) { } finally { w = null; } }
        }
        void CloseInput() { try { node.StandardInput.Close(); } catch (Exception) { } }

        public void Stop()
        {
            stop.Set();
            Process p;
            lock (this) { p = node; if (p != null) CloseInput(); }
            if (p == null) return;
            try { if (!p.WaitForExit(15000)) p.Kill(); } catch (Exception) { }
        }
    }

    class Service : ServiceBase
    {
        Worker worker;
        Thread thread;
        public Service() { ServiceName = Places.Name; CanShutdown = true; AutoLog = false; }
        void Tell(string text, bool error) { try { EventLog.WriteEntry(Places.Name, text, error ? EventLogEntryType.Error : EventLogEntryType.Warning, 1); } catch (Exception) { } }
        protected override void OnStart(string[] args)
        {
            worker = new Worker(Tell, 5);
            thread = new Thread(delegate() { int code = worker.Go(); if (code != 0) { ExitCode = code; Stop(); } });
            thread.IsBackground = true;
            thread.Start();
        }
        protected override void OnStop()
        {
            RequestAdditionalTime(20000);
            worker.Stop();
        }
        /// <summary>200: someone opens CYPHER-Risk while the service waits before its next try.</summary>
        protected override void OnCustomCommand(int command) { if (command == TryNow && worker != null) worker.Now(); }
        public const int TryNow = 200;
        protected override void OnShutdown() { worker.Stop(); }

        static int Main(string[] args)
        {
#if TESTHOOKS
            // Tests run the same worker without the service manager: it stops when the file "stop" appears.
            if (args.Length > 0 && args[0] == "/console")
            {
                string sign = Path.Combine(Places.TestRoot, "service.stop"), log = Path.Combine(Places.TestRoot, "events.txt");
                L.French = false;
                Worker w = new Worker(delegate(string t, bool e) { File.AppendAllText(log, (e ? "ERROR " : "WARNING ") + t + "\r\n"); }, 1);
                Thread watch = new Thread(delegate() { while (!File.Exists(sign)) Thread.Sleep(50); w.Stop(); });
                watch.IsBackground = true;
                watch.Start();
                return w.Go();
            }
#endif
            ServiceBase.Run(new Service());
            return 0;
        }
    }
}
