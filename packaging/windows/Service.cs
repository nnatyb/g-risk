// The Windows service: runs the bundled Node.js with CYPHER-Risk, stops it cleanly, and starts it again when it
// fails, but not for ever and not for causes that starting again cannot cure.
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
            while (!stop.WaitOne(0))
            {
                starts.Enqueue(DateTime.UtcNow);
                while (starts.Peek() < DateTime.UtcNow - Window) starts.Dequeue();
                int code = Once();
                if (stop.WaitOne(0)) return 0;
                Share();
                string[] p = Known.Problem();
                string why = p == null ? "CYPHER-Risk stopped (exit code " + code + ")." : p[1] + "\r\n" + p[2] + "\r\n" + p[3] + "\r\n(" + p[0] + ")";
                if (Permanent.Contains(code)) { tell(why, true); return code; }
                if (starts.Count >= Tries) { tell(why + "\r\nIt was started " + Tries + " times in five minutes: it stays stopped until someone starts it again.", true); return code == 0 ? 1 : code; }
                tell(why + "\r\nIt is started again in " + pause + " seconds.", false);
                stop.WaitOne(pause * 1000);
            }
            return 0;
        }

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
                using (StreamWriter log = OpenLog())
                using (Process p = new Process())
                {
                    p.StartInfo = s;
                    DataReceivedEventHandler write = delegate(object x, DataReceivedEventArgs d) { if (d.Data != null) lock (log) log.WriteLine(d.Data); };
                    p.OutputDataReceived += write;
                    p.ErrorDataReceived += write;
                    p.Start();
                    p.BeginOutputReadLine();
                    p.BeginErrorReadLine();
                    lock (this) node = p;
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
        /// <summary>What the program prints before it has opened its own log. Kept small.</summary>
        static StreamWriter OpenLog()
        {
            string f = Path.Combine(Places.Logs, "service.log");
            try
            {
                if (File.Exists(f) && new FileInfo(f).Length > 1048576) { File.Delete(f + ".old"); File.Move(f, f + ".old"); }
                StreamWriter w = new StreamWriter(new FileStream(f, FileMode.Append, FileAccess.Write, FileShare.ReadWrite | FileShare.Delete), new UTF8Encoding(false));
                w.AutoFlush = true;
                return w;
            }
            catch (Exception) { return StreamWriter.Null as StreamWriter ?? new StreamWriter(Stream.Null); }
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
