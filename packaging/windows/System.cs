// The parts of Windows the setup changes: service, firewall, scheduled tasks, rights. The test build replaces them by
// the same program without the service manager, and writes down the commands it would have given.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Security.AccessControl;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using Microsoft.Win32;

namespace CypherRisk
{
    static class Sys
    {
        static readonly SecurityIdentifier Admins = new SecurityIdentifier("S-1-5-32-544"), Windows = new SecurityIdentifier("S-1-5-18"), Users = new SecurityIdentifier("S-1-5-32-545");
        // Administrators and Windows: everything. People signed in at this computer: see the state and start it.
        const string ServiceRights = "D:(A;;CCLCSWRPWPDTLOCRRC;;;SY)(A;;CCDCLCSWRPWPDTLOCRSDRCWDWO;;;BA)(A;;CCLCSWRPLOCRRC;;;IU)(A;;CCLCSWLORC;;;SU)";

        static Ran Cmd(string exe, params string[] args) { return Cmd(false, exe, args); }
        static Ran Cmd(bool must, string exe, params string[] args)
        {
            string line = Run.Line(args);
#if TESTHOOKS
            File.AppendAllText(Path.Combine(Places.TestRoot, "commands.txt"), exe + " " + line + "\r\n");
            return new Ran { Code = 0, Out = "" };
#else
            Ran r = Run.Exe(Places.System32(exe), line, null, null, 60);
            if (must && r.Code != 0) throw new SetupError(511, L.T("The service could not be set up: ", "Le service n’a pas pu être mis en place : ") + r.Out, "", "");
            return r;
#endif
        }

        // ---------- service ----------
        public static void CreateService(string exe, string about)
        {
            // An account of its own, made by Windows, without password: it can only use what "Rights" gives it.
            Cmd(true, "sc.exe", "create", Places.Name, "binPath=", "\"" + exe + "\"", "start=", "auto", "obj=", "NT SERVICE\\" + Places.Name, "DisplayName=", Places.Name);
#if TESTHOOKS
            File.WriteAllText(Path.Combine(Places.TestRoot, "service.txt"), exe);
#endif
            Cmd(true, "sc.exe", "description", Places.Name, about);
            Behaviour();
        }
        static void Behaviour()
        {
            Cmd(true, "sc.exe", "sdset", Places.Name, ServiceRights);
            // The service itself starts CYPHER-Risk again; this is for when the service itself is gone.
            Cmd("sc.exe", "failure", Places.Name, "reset=", "86400", "actions=", "restart/10000/restart/60000/restart/600000");
        }
        /// <summary>With Windows, or not at all: after a return to Linux nothing may open the data left here.</summary>
        public static void Automatic(bool on) { Cmd(true, "sc.exe", "config", Places.Name, "start=", on ? "auto" : "disabled"); }
#if TESTHOOKS
        static string Svc { get { return Path.Combine(Places.TestRoot, "service.txt"); } }
        static string Pid { get { return Path.Combine(Places.TestRoot, "service.pid"); } }
        static Process Proc()
        {
            try { Process p = Process.GetProcessById(int.Parse(File.ReadAllText(Pid))); return p.ProcessName == "cypher-risk-service" && !p.HasExited ? p : null; } catch (Exception) { return null; }
        }
        public static bool ServiceExists() { return File.Exists(Svc); }
        public static bool ServiceRunning() { return ServiceExists() && Proc() != null; }
        public static void SetService(string exe) { File.WriteAllText(Svc, exe); Automatic(true); Behaviour(); }
        public static bool StartService()
        {
            if (Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_FAIL") == "service") return false;
            if (Proc() != null) return true;
            File.Delete(Path.Combine(Places.TestRoot, "service.stop"));
            Process p = Process.Start(new ProcessStartInfo(File.ReadAllText(Svc), "/console") { UseShellExecute = false, CreateNoWindow = true });
            File.WriteAllText(Pid, p.Id.ToString());
            return true;
        }
        public static bool StopService()
        {
            Process p = Proc();
            File.WriteAllText(Path.Combine(Places.TestRoot, "service.stop"), "");
            return p == null || p.WaitForExit(20000);
        }
        public static void DeleteService() { Cmd("sc.exe", "delete", Places.Name); File.Delete(Svc); File.Delete(Pid); }
#else
        static T With<T>(Func<ServiceController, T> f, T otherwise)
        {
            try { using (ServiceController s = new ServiceController(Places.Name)) return f(s); }
            catch (InvalidOperationException) { return otherwise; }
        }
        public static bool ServiceExists() { return With(delegate(ServiceController s) { ServiceControllerStatus x = s.Status; return true; }, false); }
        public static bool ServiceRunning() { return With(delegate(ServiceController s) { return s.Status != ServiceControllerStatus.Stopped && s.Status != ServiceControllerStatus.StopPending; }, false); }
        public static void SetService(string exe) { Cmd(true, "sc.exe", "config", Places.Name, "binPath=", "\"" + exe + "\""); Automatic(true); Behaviour(); }
        public static bool StartService()
        {
            try
            {
                return With(delegate(ServiceController s)
                {
                    if (s.Status == ServiceControllerStatus.Stopped) s.Start();
                    s.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(30));
                    return true;
                }, false);
            }
            catch (System.ServiceProcess.TimeoutException) { return false; }
        }
        public static bool StopService()
        {
            if (!ServiceExists()) return true;
            try
            {
                return With(delegate(ServiceController s)
                {
                    if (s.Status != ServiceControllerStatus.Stopped && s.Status != ServiceControllerStatus.StopPending) s.Stop();
                    s.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(40));
                    Thread.Sleep(300);
                    return true;
                }, false);
            }
            catch (System.ServiceProcess.TimeoutException) { return false; }
        }
        public static void DeleteService()
        {
            if (!ServiceExists()) return;
            Cmd("sc.exe", "delete", Places.Name);
            for (int i = 0; i < 40 && ServiceExists(); i++) Thread.Sleep(250);
        }
#endif

        const string Rule = "CYPHER-Risk (setup)"; // not the name of the rule of install-windows-service.ps1
        // ---------- firewall: shared use only, never on public networks ----------
        public static void AddFirewall(string program, int port)
        {
            Cmd("netsh.exe", "advfirewall", "firewall", "add", "rule", "name=" + Rule, "dir=in", "action=allow", "protocol=TCP", "localport=" + port, "program=" + program, "profile=domain,private");
        }
        public static bool RemoveFirewall() { return Cmd("netsh.exe", "advfirewall", "firewall", "delete", "rule", "name=" + Rule).Code == 0; }

        // ---------- certificates this computer trusts ----------
#if TESTHOOKS
        static string Root(string thumbprint) { return Path.Combine(Places.TestRoot, "trusted", thumbprint + ".cer"); }
        public static bool Trusts(X509Certificate2 c) { return File.Exists(Root(c.Thumbprint)); }
        public static void Trust(X509Certificate2 c)
        {
            if (Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_FAIL") == "trust") throw new UnauthorizedAccessException("test: not allowed");
            Directory.CreateDirectory(Path.GetDirectoryName(Root("")));
            File.WriteAllBytes(Root(c.Thumbprint), c.RawData);
        }
        public static void Distrust(string thumbprint) { if (File.Exists(Root(thumbprint))) File.Delete(Root(thumbprint)); }
#else
        static T Roots<T>(OpenFlags how, Func<X509Store, T> f)
        {
            X509Store s = new X509Store(StoreName.Root, StoreLocation.LocalMachine);
            s.Open(how | OpenFlags.OpenExistingOnly);
            try { return f(s); } finally { s.Close(); }
        }
        public static bool Trusts(X509Certificate2 c) { return Roots(OpenFlags.ReadOnly, delegate(X509Store s) { return s.Certificates.Find(X509FindType.FindByThumbprint, c.Thumbprint, false).Count > 0; }); }
        public static void Trust(X509Certificate2 c) { Roots(OpenFlags.ReadWrite, delegate(X509Store s) { s.Add(c); return true; }); }
        public static void Distrust(string thumbprint) { Roots(OpenFlags.ReadWrite, delegate(X509Store s) { foreach (X509Certificate2 c in s.Certificates.Find(X509FindType.FindByThumbprint, thumbprint, false)) s.Remove(c); return true; }); }
#endif

        // ---------- scheduled task of an earlier installation ----------
        public static string TaskXml(string name)
        {
#if TESTHOOKS
            string f = Path.Combine(Places.TestRoot, "task-" + name + ".xml");
            return File.Exists(f) ? File.ReadAllText(f) : null;
#else
            Ran r = Run.Exe(Places.System32("schtasks.exe"), Run.Line("/query", "/tn", name, "/xml"), null, null, 30);
            return r.Code == 0 && r.Out.IndexOf('<') >= 0 ? r.Out : null;
#endif
        }
        public static bool TaskRunning(string name)
        {
#if TESTHOOKS
            return true;
#else
            string xml = TaskXml(name);
            // The state is given in the language of Windows; whether it answers is what counts.
            foreach (Process p in Process.GetProcessesByName("node")) using (p) return xml != null;
            return false;
#endif
        }
        public static void StopTask(string name) { Cmd("schtasks.exe", "/end", "/tn", name); Thread.Sleep(1500); }
        public static void StartTask(string name) { Cmd("schtasks.exe", "/run", "/tn", name); }
        public static void EnableTask(string name, bool on) { Cmd("schtasks.exe", "/change", "/tn", name, on ? "/enable" : "/disable"); }

        // ---------- Linux inside Windows (WSL) ----------
        /// <summary>The Linux systems of the person who runs the setup, without those that only serve another program. Starts none.</summary>
        public static string[] Linuxes()
        {
            List<string> l = new List<string>();
#if TESTHOOKS
            foreach (string n in (Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_LINUX") ?? "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)) l.Add(n);
#else
            try
            {
                using (RegistryKey k = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Lxss"))
                    if (k != null) foreach (string s in k.GetSubKeyNames()) using (RegistryKey d = k.OpenSubKey(s))
                    {
                        string n = d.GetValue("DistributionName") as string;
                        if (!string.IsNullOrEmpty(n) && !n.StartsWith("docker-desktop", StringComparison.OrdinalIgnoreCase) && !n.StartsWith("rancher-desktop", StringComparison.OrdinalIgnoreCase) && File.Exists(Wsl)) l.Add(n);
                    }
            }
            catch (Exception) { }
#endif
            l.Sort(StringComparer.OrdinalIgnoreCase);
            return l.ToArray();
        }
        /// <summary>The first of these Linux systems with a CYPHER-Risk service, or null. Starts them: whether CYPHER-Risk
        /// answers at this moment says nothing, because it stops as soon as its Linux is closed.</summary>
        public static string LinuxInUse(string[] names)
        {
#if TESTHOOKS
            string found = Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_LINUX_IN_USE");
            return Array.IndexOf(names, found) >= 0 ? found : null;
#else
            foreach (string n in names)
                try
                {
                    Ran r = Run.Exe(Wsl, Run.Line("-d", n, "-u", "root", "--exec", "find", "/etc/systemd/system", "/usr/lib/systemd/system", "/lib/systemd/system", "-maxdepth", "1", "(", "-name", "cypher-risk.service", "-o", "-name", "g-risk.service", ")"), null, null, 40);
                    if (r.Out.Contains("-risk.service")) return n;
                }
                catch (Exception) { }
            return null;
#endif
        }
        public static string Wsl
        {
            get
            {
#if TESTHOOKS
                return Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_WSL");
#else
                return Places.System32("wsl.exe");
#endif
            }
        }

        // ---------- rights ----------
        /// <summary>The program can be read by everyone and changed by administrators only, also outside "Program Files".</summary>
        public static void ProgramRights(string dir)
        {
#if TESTHOOKS
            Cmd("rights", dir, "program");
#else
            InheritanceFlags all = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
            DirectorySecurity s = new DirectorySecurity();
            s.SetOwner(Admins);
            s.SetAccessRuleProtection(true, false);
            s.AddAccessRule(new FileSystemAccessRule(Admins, FileSystemRights.FullControl, all, PropagationFlags.None, AccessControlType.Allow));
            s.AddAccessRule(new FileSystemAccessRule(Windows, FileSystemRights.FullControl, all, PropagationFlags.None, AccessControlType.Allow));
            s.AddAccessRule(new FileSystemAccessRule(Users, FileSystemRights.ReadAndExecute, all, PropagationFlags.None, AccessControlType.Allow));
            Directory.SetAccessControl(dir, s);
#endif
        }
        /// <summary>Administrators and Windows own the folder. The service reads its settings and writes data and logs. Other people read only "public".</summary>
        public static void Rights(string home, bool service)
        {
#if TESTHOOKS
            Cmd("rights", home, service ? "with the service" : "administrators only");
#else
            InheritanceFlags all = InheritanceFlags.ContainerInherit | InheritanceFlags.ObjectInherit;
            Action<string, bool, Action<DirectorySecurity>> set = delegate(string dir, bool inherit, Action<DirectorySecurity> more)
            {
                DirectorySecurity s = new DirectorySecurity();
                s.SetOwner(Admins);
                s.SetAccessRuleProtection(!inherit, false);
                if (!inherit)
                {
                    s.AddAccessRule(new FileSystemAccessRule(Admins, FileSystemRights.FullControl, all, PropagationFlags.None, AccessControlType.Allow));
                    s.AddAccessRule(new FileSystemAccessRule(Windows, FileSystemRights.FullControl, all, PropagationFlags.None, AccessControlType.Allow));
                    // To reach "public"; this right does not go down to the other files.
                    s.AddAccessRule(new FileSystemAccessRule(Users, FileSystemRights.Traverse | FileSystemRights.ReadAttributes, AccessControlType.Allow));
                }
                if (more != null) more(s);
                Directory.SetAccessControl(dir, s);
            };
            set(home, false, null);
            // What is inside gets its rights from the folder again, whoever made it.
            Run.Exe(Places.System32("icacls.exe"), Run.Line(home + "\\*", "/setowner", "*S-1-5-32-544", "/T", "/C", "/Q"), null, null, 300);
            Run.Exe(Places.System32("icacls.exe"), Run.Line(home + "\\*", "/reset", "/T", "/C", "/Q"), null, null, 300);
            if (!service) return;
            SecurityIdentifier account = (SecurityIdentifier)new NTAccount("NT SERVICE", Places.Name).Translate(typeof(SecurityIdentifier));
            Func<FileSystemRights, FileSystemAccessRule> may = delegate(FileSystemRights r) { return new FileSystemAccessRule(account, r, all, PropagationFlags.None, AccessControlType.Allow); };
            DirectorySecurity h = Directory.GetAccessControl(home);
            h.AddAccessRule(new FileSystemAccessRule(account, FileSystemRights.ReadAndExecute, AccessControlType.Allow));
            Directory.SetAccessControl(home, h);
            FileSecurity f = File.GetAccessControl(Places.Env);
            f.AddAccessRule(new FileSystemAccessRule(account, FileSystemRights.Read, AccessControlType.Allow));
            File.SetAccessControl(Places.Env, f);
            string certs = Path.Combine(home, "certs");
            if (Directory.Exists(certs)) set(certs, true, delegate(DirectorySecurity s) { s.AddAccessRule(may(FileSystemRights.ReadAndExecute)); });
            foreach (string d in new[] { Places.Data, Places.Logs, Places.Public })
            {
                Directory.CreateDirectory(d);
                bool open = d == Places.Public;
                set(d, true, delegate(DirectorySecurity s) { s.AddAccessRule(may(FileSystemRights.Modify)); if (open) s.AddAccessRule(new FileSystemAccessRule(Users, FileSystemRights.ReadAndExecute, all, PropagationFlags.None, AccessControlType.Allow)); });
            }
#endif
        }
    }
}
