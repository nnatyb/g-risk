// What the setup program does, without its windows: checks, installation, update, repair, removal. Every change adds a
// step to "undo"; when something fails, the steps run backwards and the computer is as it was.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Xml;
using Microsoft.Win32;

namespace CypherRisk
{
    /// <summary>A failure as people read it: what happened, is the data safe, what next.</summary>
    class SetupError : Exception
    {
        public readonly int Code;
        public string Data2, Next;
        public SetupError(int code, string what, string data, string next) : base(what) { Code = code; Data2 = data; Next = next; }
        public static string Safe { get { return L.T("Your data is safe: nothing was changed.", "Vos données sont intactes : rien n’a été modifié."); } }
    }

    class Options
    {
        public string Action = "install"; // install (also updates and repairs) | uninstall | back (to Linux)
        public string Dir, Name = "", Https = "selfsigned", Pfx = "", PfxPassword = "", Import = "", Linux = "", LogFile;
        public string Mode; // personal | shared | null: keep the present settings
        public int Port;    // 0: 4380 (443 when shared), or the next free one
        public bool Silent, Desktop, Open = true, DeleteData, Trust;
    }

    class Earlier { public string Version, Dir; }
    class OldTask { public string Name, Folder; public bool Running; }

    class Engine
    {
        public static readonly string Version = Info("Version");
        public static readonly string Arch = Info("Arch");
        const int NeedMb = 420;
        readonly Options o;
        readonly Stack<KeyValuePair<string, Action>> undo = new Stack<KeyValuePair<string, Action>>();
        public Action<int, string> Progress = delegate { };
        public volatile bool Cancelled;
        public string Url, SetupCode, Moved, MovedNote;
        public bool CanTrust; // the temporary certificate is used, and this computer does not trust it yet
        public Engine(Options options) { o = options; }

        static string Info(string key)
        {
            foreach (AssemblyMetadataAttribute a in Assembly.GetExecutingAssembly().GetCustomAttributes(typeof(AssemblyMetadataAttribute), false)) if (a.Key == key) return a.Value;
            return "";
        }

        // ---------- log ----------
        static readonly object logLock = new object();
        public string LogFile { get { return o.LogFile ?? earlyLog; } }
        string earlyLog = Path.Combine(Path.GetTempPath(), "CYPHER-Risk-setup.log");
        public void Log(string text)
        {
            text = Regex.Replace(text ?? "", @"(?i)(password|passphrase|secret|token)(\S*\s*[=:]\s*)\S+", "$1$2<hidden>");
            if (o.PfxPassword.Length > 0) text = text.Replace(o.PfxPassword, "<hidden>");
            lock (logLock) try { File.AppendAllText(LogFile, DateTime.UtcNow.ToString("s") + "Z " + text + "\r\n", new UTF8Encoding(false)); } catch (Exception) { }
        }
        void Step(int percent, string en, string fr) { Log("-- " + en); Progress(percent, L.T(en, fr)); if (Cancelled) throw new SetupError(515, L.T("The installation was cancelled.", "L’installation a été annulée."), SetupError.Safe, L.T("Run the setup again whenever you want.", "Relancez l’installation quand vous voulez.")); }

        // ---------- what is on this computer ----------
        const string UninstallKey = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\CYPHER-Risk";
        static RegistryKey machine;
        static RegistryKey Machine
        {
            get
            {
                if (machine != null) return machine;
#if TESTHOOKS
                IntPtr h;
                int e = RegLoadAppKey(Path.Combine(Places.TestRoot, "registry.hiv"), out h, 0xF003F, 0, 0);
                if (e != 0) throw new Exception("RegLoadAppKey " + e);
                return machine = RegistryKey.FromHandle(new Microsoft.Win32.SafeHandles.SafeRegistryHandle(h, true));
#else
                return machine = RegistryKey.OpenBaseKey(RegistryHive.LocalMachine, Environment.Is64BitOperatingSystem ? RegistryView.Registry64 : RegistryView.Registry32);
#endif
            }
        }
#if TESTHOOKS
        [DllImport("advapi32.dll", CharSet = CharSet.Unicode)] static extern int RegLoadAppKey(string file, out IntPtr key, int rights, int options, int reserved);
        static bool Fail(string where) { return Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_FAIL") == where; }
#endif
        public static Earlier Installed()
        {
            using (RegistryKey k = Machine.OpenSubKey(UninstallKey))
            {
                if (k == null) return null;
                string dir = k.GetValue("InstallLocation") as string, v = k.GetValue("DisplayVersion") as string;
                return dir == null || v == null ? null : new Earlier { Dir = dir.TrimEnd('\\'), Version = v };
            }
        }
        public static int Compare(string a, string b) { return new Version(a).CompareTo(new Version(b)); }

        /// <summary>An installation made with deploy\install-windows-service.ps1, before there was a setup program.</summary>
        public static OldTask FindTask()
        {
            foreach (string name in new[] { "CYPHER-Risk", "G-Risk" })
            {
                string xml = Sys.TaskXml(name);
                if (xml == null) continue;
                try
                {
                    XmlDocument d = new XmlDocument();
                    d.XmlResolver = null;
                    d.LoadXml(xml.Substring(xml.IndexOf('<')));
                    XmlNodeList w = d.GetElementsByTagName("WorkingDirectory");
                    if (w.Count > 0 && File.Exists(Path.Combine(w[0].InnerText, "server.js"))) return new OldTask { Name = name, Folder = w[0].InnerText.TrimEnd('\\') };
                }
                catch (Exception) { }
            }
            return null;
        }

        [DllImport("ntdll.dll")] static extern int RtlGetVersion(ref OsVersion v);
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct OsVersion { public int Size, Major, Minor, Build, Platform; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Pack; }
        [DllImport("kernel32.dll")] static extern bool IsWow64Process2(IntPtr process, out ushort emulated, out ushort native);
        static string NativeArch()
        {
#if TESTHOOKS
            if (Fail("arch")) return "arm64";
#endif
            try { ushort e, n; if (IsWow64Process2(Process.GetCurrentProcess().Handle, out e, out n)) return n == 0xAA64 ? "arm64" : n == 0x8664 ? "x64" : "x86"; } catch (Exception) { }
            return Environment.Is64BitOperatingSystem ? "x64" : "x86";
        }

        /// <summary>Everything that can be known before the first change. Throws a SetupError.</summary>
        public void Check()
        {
            Earlier now = Installed();
            if (now != null) o.Dir = now.Dir; // an update stays where it is
            else if (o.Dir == null) o.Dir = Path.Combine(Places.ProgramFiles, Places.Name);
#if TESTHOOKS
            if (Fail("rights"))
#else
            if (!new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator))
#endif
                throw new SetupError(501, L.T("The setup needs administrator rights.", "L’installation demande les droits d’administrateur."), SetupError.Safe, L.T("Right-click the setup file and choose \"Run as administrator\".", "Faites un clic droit sur le fichier d’installation, puis « Exécuter en tant qu’administrateur »."));
            OsVersion os = new OsVersion();
            os.Size = Marshal.SizeOf(typeof(OsVersion));
            RtlGetVersion(ref os);
#if TESTHOOKS
            if (Fail("os")) os.Build = 9600;
#endif
            bool returned;
            string from = MovedFrom(out returned);
            if (o.Action == "install" && returned && o.Linux == "") throw new SetupError(523, L.T("CYPHER-Risk is used in " + from + " at the moment.", "CYPHER-Risk est utilisé dans " + from + " en ce moment."), SetupError.Safe, L.T("To use it on Windows again, choose \"Move from " + from + " again\", or the option /from-linux=" + from + ".", "Pour l’utiliser de nouveau sous Windows, choisissez « Déplacer de nouveau depuis " + from + " », ou l’option /from-linux=" + from + "."));
            if (o.Action != "install") return;
            if (os.Major < 10 || os.Build < 14393)
                throw new SetupError(502, L.T("This version of Windows is too old.", "Cette version de Windows est trop ancienne."), SetupError.Safe, L.T("CYPHER-Risk needs Windows 10 version 1607, Windows Server 2016, or newer.", "CYPHER-Risk demande Windows 10 version 1607, Windows Server 2016, ou plus récent."));
            string cpu = NativeArch();
            if (cpu == "x86" || (Arch == "arm64" && cpu != "arm64"))
                throw new SetupError(503, L.T("This setup file is for another type of processor (" + Arch + "); this computer is " + cpu + ".", "Ce fichier d’installation est fait pour un autre type de processeur (" + Arch + ") ; cet ordinateur est " + cpu + "."), SetupError.Safe, L.T("Download the setup file whose name ends in \"x64\". CYPHER-Risk does not run on 32-bit Windows.", "Téléchargez le fichier dont le nom finit par « x64 ». CYPHER-Risk ne fonctionne pas sur un Windows 32 bits."));
            if (now != null && Compare(now.Version, Version) > 0)
                throw new SetupError(507, L.T("Version " + now.Version + " is installed, which is newer than " + Version + ".", "La version " + now.Version + " est installée, plus récente que " + Version + "."), SetupError.Safe, L.T("Keep the newer version. An earlier one could damage data it does not know.", "Gardez la version récente. Une version antérieure pourrait endommager des données qu’elle ne connaît pas."));
            CheckFolder(now);
            CheckSpace();
            if (o.Linux != "") o.Mode = null; // the settings come with the data
            else if (o.Mode == null && now == null && !File.Exists(Places.Env)) o.Mode = "personal";
            if (o.Mode != null && o.Import == "") CheckPort();
            if (o.Mode == "shared" && !Regex.IsMatch(o.Name, @"^(?=.{1,253}$)[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$"))
                throw new SetupError(516, L.T("A shared installation needs the name colleagues will type, for example risk.example.com.", "Une installation partagée demande le nom que taperont vos collègues, par exemple risques.exemple.fr."), SetupError.Safe, L.T("Give a name made of letters, digits, dots and hyphens (option /name=…).", "Donnez un nom fait de lettres, chiffres, points et tirets (option /name=…)."));
            if (o.Mode == "shared" && o.Https == "pfx" && !File.Exists(o.Pfx))
                throw new SetupError(516, L.T("The certificate file was not found: ", "Le fichier du certificat est introuvable : ") + o.Pfx, SetupError.Safe, L.T("Choose the .pfx file again.", "Choisissez de nouveau le fichier .pfx."));
            if (o.Trust && (o.Mode == "personal" || (o.Mode == "shared" && o.Https == "pfx")))
                throw new SetupError(516, L.T("There is no temporary certificate to trust.", "Il n’y a pas de certificat provisoire à approuver."), SetupError.Safe, L.T("Use /trust with /mode=shared /https=selfsigned only.", "N’utilisez /trust qu’avec /mode=shared /https=selfsigned."));
        }
        public void CheckFolder(Earlier now)
        {
            string bad = null;
            try
            {
                o.Dir = Path.GetFullPath(o.Dir).TrimEnd('\\');
                if (!Path.IsPathRooted(o.Dir) || o.Dir.StartsWith(@"\\") || o.Dir.Length < 4) bad = o.Dir;
                else if (o.Dir.StartsWith(Places.Home, StringComparison.OrdinalIgnoreCase)) bad = o.Dir;
                else if ((now == null || !now.Dir.Equals(o.Dir, StringComparison.OrdinalIgnoreCase)) && Directory.Exists(o.Dir) && Directory.GetFileSystemEntries(o.Dir).Length > 0) bad = o.Dir;
            }
            catch (Exception) { bad = o.Dir; }
            if (bad != null) throw new SetupError(517, L.T("CYPHER-Risk cannot be installed in ", "CYPHER-Risk ne peut pas être installé dans ") + bad, SetupError.Safe, L.T("Choose a new or empty folder on a disk of this computer.", "Choisissez un dossier nouveau ou vide, sur un disque de cet ordinateur."));
        }
        static long Mb(string dir) { long n = 0; if (Directory.Exists(dir)) foreach (string f in Directory.GetFiles(dir, "*", SearchOption.AllDirectories)) n += new FileInfo(f).Length; return n / 1048576; }
        void CheckSpace()
        {
            long need = NeedMb + 2 * Mb(Places.Data);
            foreach (string place in new[] { o.Dir, Places.Home })
            {
                long free = new DriveInfo(Path.GetPathRoot(place)).AvailableFreeSpace / 1048576;
#if TESTHOOKS
                if (Fail("disk")) free = 12;
#endif
                if (free < need) throw new SetupError(504, L.T("There is not enough free space on " + Path.GetPathRoot(place) + " " + need + " MB are needed, " + free + " MB are free.", "Il n’y a pas assez de place sur " + Path.GetPathRoot(place) + " Il faut " + need + " Mo, il en reste " + free + "."), SetupError.Safe, L.T("Free some space, or choose another disk, then try again.", "Libérez de la place, ou choisissez un autre disque, puis réessayez."));
            }
        }
        void CheckPort()
        {
            bool chosen = o.Port != 0;
            if (!chosen) o.Port = o.Mode == "shared" ? 443 : 4380;
            if (o.Port < 1 || o.Port > 65535) throw new SetupError(505, L.T("The port must be a number from 1 to 65535.", "Le port doit être un nombre de 1 à 65535."), SetupError.Safe, L.T("Choose another port.", "Choisissez un autre port."));
            if (Installed() != null && Known.Port == o.Port) return; // used by the CYPHER-Risk that is about to be updated
            if (Health.PortFree(o.Port)) return;
            int free = Health.NextFree(o.Port < 1024 ? 8443 : o.Port + 1);
            if (chosen || free == 0) throw new SetupError(505, L.T("Port " + o.Port + " is used by another program.", "Le port " + o.Port + " est utilisé par un autre programme."), SetupError.Safe, free == 0 ? L.T("Choose another port.", "Choisissez un autre port.") : L.T("Choose another port, for example " + free + ", which is free.", "Choisissez un autre port, par exemple le " + free + ", qui est libre."));
            Log("port " + o.Port + " is used, taking " + free);
            o.Port = free;
        }

        // ---------- trust in the temporary certificate, on this computer ----------
        // Browsers refuse it until then, and some give no way past: when another program uses the same computer name
        // and asks for strict HTTPS (HSTS). Only what the setup added is ever removed: the list is in this file, which
        // only administrators can write.
        static string TrustFile { get { return Path.Combine(Places.Home, "trusted-certificates.txt"); } }
        static List<string> Ours() { List<string> l = new List<string>(); if (File.Exists(TrustFile)) foreach (string s in File.ReadAllLines(TrustFile)) if (Regex.IsMatch(s, "^[0-9A-F]{40}$")) l.Add(s); return l; }
        X509Certificate2 Temporary()
        {
            if (!Known.Secure) return null;
            Ran r = Manage(o.Dir, "certificate", "--json");
#if TESTHOOKS
            if (Fail("certificate")) r.Code = 1;
#endif
            if (r.Code != 0) throw new Exception("the certificate could not be read"); // not the same as "there is none": trust stays
            string der = Known.Json(r.Out, "der");
            if (string.IsNullOrEmpty(der)) return null;
            X509Certificate2 c = new X509Certificate2(Convert.FromBase64String(der));
            // It must only be able to stand for this server, never to vouch for another certificate.
            bool end = false, server = false;
            foreach (X509Extension e in c.Extensions)
            {
                X509BasicConstraintsExtension b = e as X509BasicConstraintsExtension;
                X509EnhancedKeyUsageExtension u = e as X509EnhancedKeyUsageExtension;
                if (b != null) end = !b.CertificateAuthority;
                if (u != null) server = u.EnhancedKeyUsages.Count == 1 && u.EnhancedKeyUsages[0].Value == "1.3.6.1.5.5.7.3.1";
            }
            if (end && server) return c;
            Log("the certificate is not one to trust");
            return null;
        }
        /// <summary>This computer trusts the temporary certificate from now on. False when it could not be done.</summary>
        public bool Trust()
        {
            try
            {
                X509Certificate2 c = Temporary();
                if (c == null) return false;
                if (!Sys.Trusts(c))
                {
                    List<string> l = Ours();
                    if (!l.Contains(c.Thumbprint)) l.Add(c.Thumbprint);
                    File.WriteAllLines(TrustFile, l.ToArray()); // first, so that it can always be removed
                    Sys.Trust(c);
                    Log("trusted on this computer: " + c.Thumbprint);
                }
                Distrust(c.Thumbprint);
                CanTrust = false;
                return true;
            }
            catch (Exception e) { Log("the certificate could not be trusted: " + e); return false; }
        }
        /// <summary>Removes what the setup added, except this one.</summary>
        void Distrust(string except)
        {
            try
            {
                List<string> l = Ours();
                foreach (string t in l.ToArray()) if (t != except) { Sys.Distrust(t); l.Remove(t); Log("no longer trusted: " + t); }
                if (l.Count > 0) File.WriteAllLines(TrustFile, l.ToArray()); else if (File.Exists(TrustFile)) File.Delete(TrustFile);
            }
            catch (Exception e) { Log("trust could not be removed: " + e); }
        }
        /// <summary>After an update, repair or change: trust follows the certificate, when it was given before.</summary>
        void KeepTrust()
        {
            try
            {
                X509Certificate2 c = Temporary();
                CanTrust = c != null && !Sys.Trusts(c);
                if (c == null) Distrust(null);
                else if (o.Trust || Ours().Count > 0) Trust();
            }
            catch (Exception e) { Log(e.ToString()); }
        }

        // ---------- small tools ----------
        string Node(string tree) { return Path.Combine(tree, "runtime", "node.exe"); }
        Ran Manage(string tree, params string[] args)
        {
            bool linux = args[0].StartsWith("wsl-");
            List<string> a = new List<string>();
            a.Add(Path.Combine(tree, "app", "scripts", "manage.mjs"));
            a.AddRange(args);
            a.Add("--home");
            a.Add(Places.Home);
            if (linux) a.AddRange(new[] { "--distro", o.Linux, "--wsl", Sys.Wsl, "--json" });
            Dictionary<string, string> env = new Dictionary<string, string>();
            env["CYPHER_RISK_LANG"] = L.French ? "fr" : "en";
            Ran r = Run.Exe(Node(tree), Run.Line(a.ToArray()), tree, env, linux ? 3600 : 600);
            Log("manage " + args[0] + ": exit code " + r.Code + "\r\n" + r.Out);
            return r;
        }
        static void Retry(Action a)
        {
            // Antivirus programs often hold new files for a moment.
            for (int i = 0; ; i++)
                try { a(); return; }
                catch (IOException) { if (i == 20) throw; Thread.Sleep(250); }
                catch (UnauthorizedAccessException) { if (i == 20) throw; Thread.Sleep(250); }
        }
        static void Delete(string path)
        {
            if (File.Exists(path)) Retry(delegate { if (File.Exists(path)) { File.SetAttributes(path, FileAttributes.Normal); File.Delete(path); } });
            else if (Directory.Exists(path))
            {
                // A link is removed, never what it points to.
                if ((File.GetAttributes(path) & FileAttributes.ReparsePoint) == 0) foreach (string f in Directory.GetFileSystemEntries(path)) Delete(f);
                Retry(delegate { if (Directory.Exists(path)) Directory.Delete(path); });
            }
        }
        static void Move(string from, string to) { Retry(delegate { if (Directory.Exists(from)) Directory.Move(from, to); else File.Move(from, to); }); }
        void Undo(string what, Action a) { undo.Push(new KeyValuePair<string, Action>(what, a)); }
        static readonly string[] Parts = { "app", "runtime", "CYPHER-Risk.exe", "cypher-risk-service.exe", "LICENSE.txt", "THIRD-PARTY-NOTICES.txt", "manifest.txt" };

        // ---------- installation, update, repair ----------
        public void Install()
        {
            bool restarted = false;
            Earlier now = null;
            string backup = null;
            try
            {
                Step(2, "Checking this computer", "Vérification de l’ordinateur");
                Check();
                now = Installed();
                Log("setup " + Version + " " + Arch + ", " + Environment.OSVersion.Version + ", over " + (now == null ? "nothing" : now.Version) + ", mode " + (o.Mode ?? "unchanged") + ", port " + o.Port);
                OldTask task = now == null && !File.Exists(Places.Env) ? FindTask() : null;
                if (task != null && o.Import == "") o.Import = task.Folder;

                Step(6, "Copying the program", "Copie du programme");
                bool newDir = !Directory.Exists(o.Dir);
                Directory.CreateDirectory(o.Dir);
                if (newDir) Undo("folder", delegate { if (Directory.Exists(o.Dir) && Directory.GetFileSystemEntries(o.Dir).Length == 0) Directory.Delete(o.Dir); });
                Sys.ProgramRights(o.Dir);
                string fresh = Path.Combine(o.Dir, "new"), old = Path.Combine(o.Dir, "old");
                if (Directory.Exists(old) && !Directory.Exists(Path.Combine(o.Dir, "app"))) PutBack(old); // a setup that was interrupted by a power cut
                Delete(fresh);
                Delete(old);
                Undo("new files", delegate { Delete(fresh); });
                Unpack(fresh);
                Ran node = Run.Exe(Node(fresh), "-p 1", fresh, null, 60);
                if (node.Code != 0) throw new SetupError(502, L.T("The program cannot run on this computer: ", "Le programme ne peut pas fonctionner sur cet ordinateur : ") + node.Out, SetupError.Safe, L.T("If an antivirus blocked it, allow CYPHER-Risk and try again. Otherwise install the updates of Windows.", "Si un antivirus l’a bloqué, autorisez CYPHER-Risk et réessayez. Sinon, installez les mises à jour de Windows."));

                if (o.Linux != "")
                {
                    Step(36, "Looking for CYPHER-Risk in " + o.Linux, "Recherche de CYPHER-Risk dans " + o.Linux);
                    Ran look = Manage(fresh, "wsl-look");
                    if (look.Code != 0) throw new SetupError(521, LastLine(look.Out), SetupError.Safe, L.T("Open " + o.Linux + " once and check that CYPHER-Risk works there, then try again. To begin without that data, choose a new installation.", "Ouvrez " + o.Linux + " une fois et vérifiez que CYPHER-Risk y fonctionne, puis réessayez. Pour commencer sans ces données, choisissez une nouvelle installation."));
                }

                PrepareHome();
                wasShared = now != null && Known.Shared;
                wasPort = Known.Port;
                if (now != null || File.Exists(Places.Env))
                {
                    Step(40, "Stopping CYPHER-Risk", "Arrêt de CYPHER-Risk");
                    bool running = Sys.ServiceRunning();
                    Undo("start the earlier version", delegate { if (now != null && running) { Sys.StartService(); restarted = WaitUp(60); } });
                    StopService();
                    Step(48, "Making a backup of your data", "Sauvegarde de vos données");
                    backup = Path.Combine(Places.Backups, (now == null ? "data" : now.Version) + "-" + DateTime.UtcNow.ToString("yyyyMMdd-HHmmss"));
                    Ran r = Manage(fresh, "backup", "--to", backup, "--stopped");
#if TESTHOOKS
                    if (Fail("backup")) r.Code = 1;
#endif
                    if (r.Code != 0) throw new SetupError(509, L.T("The backup before the update could not be made. The update did not start.", "La sauvegarde avant la mise à jour a échoué. La mise à jour n’a pas commencé."), SetupError.Safe, r.Out);
                    string b = backup;
                    string[] known = { "address.txt", "port.txt", "secure.txt", "shared.txt" };
                    string[] was = Array.ConvertAll(known, delegate(string f) { f = Path.Combine(Places.Public, f); return File.Exists(f) ? File.ReadAllText(f) : null; });
                    Undo("address", delegate { for (int i = 0; i < known.Length; i++) if (was[i] != null) File.WriteAllText(Path.Combine(Places.Public, known[i]), was[i]); });
                    Undo("data and settings", delegate { StopService(); Ran back = Manage(File.Exists(Node(fresh)) ? fresh : o.Dir, "restore", "--from", b, "--stopped"); if (back.Code != 0) throw new Exception(back.Out); });
                }

                Step(60, "Installing the program", "Installation du programme");
                Undo("program", delegate { StopService(); PutBack(old); });
                Directory.CreateDirectory(old);
                foreach (string p in Parts) if (Exists(Path.Combine(o.Dir, p))) Move(Path.Combine(o.Dir, p), Path.Combine(old, p));
#if TESTHOOKS
                if (Fail("copy")) throw new IOException("test: the disk is not ready");
#endif
                foreach (string p in Parts) Move(Path.Combine(fresh, p), Path.Combine(o.Dir, p));

                Step(68, "Preparing the settings", "Préparation des paramètres");
                bool first = !File.Exists(Places.Env);
                if (first) Undo("new settings and data", delegate { Delete(Places.Env); Delete(Path.Combine(Places.Home, "certs")); Delete(Places.Data); Delete(Places.Public); });
                if (o.Linux != "") FromLinux();
                else if (o.Import != "") Import(task);
                else if (o.Mode != null) Configure();

                Step(76, "Setting up the service", "Mise en place du service");
                if (Sys.ServiceExists()) Sys.SetService(Path.Combine(o.Dir, "cypher-risk-service.exe"));
                else { Sys.CreateService(Path.Combine(o.Dir, "cypher-risk-service.exe"), L.T("Risk management in your browser. Stopping it closes CYPHER-Risk for everyone.", "Gestion des risques dans le navigateur. L’arrêter ferme CYPHER-Risk pour tout le monde.")); Undo("service", delegate { StopService(); Sys.DeleteService(); }); }
                ReadSettings();
                Protect();
                FirewallRule();

                Step(82, "Starting CYPHER-Risk", "Démarrage de CYPHER-Risk");
                bool started = Sys.StartService();
                if (!started || !WaitUp(60))
                {
                    string[] p = Known.Problem();
                    Manage(o.Dir, "status");
                    if (!started) throw new SetupError(511, L.T("The service could not be started.", "Le service n’a pas pu être démarré."), "", "");
                    throw new SetupError(512, L.T("The new version did not start.", "La nouvelle version n’a pas démarré.") + (p == null ? "" : " " + p[1] + " (" + p[0] + ")"), "", p == null ? "" : p[3]);
                }

                Step(92, "Adding CYPHER-Risk to the Start menu", "Ajout au menu Démarrer");
                Shortcuts();
                Register();
                CopySelf();
            }
            catch (Exception e)
            {
                throw Failed(e, now, backup, delegate { return restarted; });
            }
            // From here nothing can fail the installation.
            undo.Clear();
            if (o.Linux != "") Settle();
            Cleanup();
            KeepTrust();
            string code = Path.Combine(Places.Data, "setup-code.txt");
            try { if (File.Exists(code)) SetupCode = File.ReadAllText(code).Trim(); } catch (Exception) { }
            Url = Known.Url;
            Step2(100, "CYPHER-Risk is installed and running", "CYPHER-Risk est installé et fonctionne");
        }
        void Step2(int p, string en, string fr) { Log("-- " + en); Progress(p, L.T(en, fr)); }
        static bool Exists(string p) { return File.Exists(p) || Directory.Exists(p); }
        void PutBack(string old)
        {
            if (!Directory.Exists(old)) return;
            foreach (string p in Parts)
            {
                string there = Path.Combine(old, p), here = Path.Combine(o.Dir, p);
                if (Exists(there)) { Delete(here); Move(there, here); }
            }
            if (Directory.GetFileSystemEntries(old).Length == 0) Directory.Delete(old);
        }

        SetupError Failed(Exception e, Earlier now, string backup, Func<bool> restarted)
        {
            Log("FAILED: " + e);
            SetupError s = e as SetupError ?? new SetupError(510, L.T("The files could not be put in place: ", "Les fichiers n’ont pas pu être mis en place : ") + e.Message, "", L.T("Restart the computer, then run the setup again. If an antivirus shows a message, allow CYPHER-Risk.", "Redémarrez l’ordinateur, puis relancez l’installation. Si un antivirus affiche un message, autorisez CYPHER-Risk."));
            bool changed = undo.Count > 0;
            bool fresh = now == null;
            string failed = null;
            if (changed) Progress(-1, L.T("Putting everything back as it was", "Remise en état"));
            while (undo.Count > 0)
            {
                KeyValuePair<string, Action> u = undo.Pop();
                try { Log("undo: " + u.Key); u.Value(); }
                catch (Exception x) { failed = u.Key; Log("undo failed: " + u.Key + ": " + x); }
            }
            // On a first installation the files of the program are simply removed again.
            if (fresh && changed) foreach (string p in Parts) try { Delete(Path.Combine(o.Dir, p)); } catch (Exception x) { Log(x.Message); }
            if (fresh && changed) try { if (Directory.Exists(o.Dir) && Directory.GetFileSystemEntries(o.Dir).Length == 0) Directory.Delete(o.Dir); } catch (Exception) { }
            if (failed != null)
                return new SetupError(520, s.Message + " " + L.T("Going back did not work completely (" + failed + ").", "Le retour en arrière n’a pas complètement abouti (" + failed + ")."), backup == null ? L.T("Your data was not changed.", "Vos données n’ont pas été modifiées.") : L.T("Your data is safe in ", "Vos données sont en sécurité dans ") + backup, L.T("Do not delete that folder. Follow \"Going back by hand\" in the installation guide, or send the log to the person who helps you.", "Ne supprimez pas ce dossier. Suivez « Revenir en arrière à la main » dans le guide d’installation, ou envoyez le journal à la personne qui vous aide."));
            if (string.IsNullOrEmpty(s.Data2) || (changed && now != null && s.Code != 515))
                s.Data2 = now == null ? L.T("Everything was put back as it was. No data was lost.", "Tout a été remis dans l’état d’avant. Aucune donnée n’est perdue.")
                    : L.T("Version " + now.Version + " was put back, with your data and settings as they were before" + (restarted() ? ", and it is running." : "."), "La version " + now.Version + " a été remise en place, avec vos données et vos paramètres d’avant" + (restarted() ? ", et elle fonctionne." : "."));
            if (string.IsNullOrEmpty(s.Next)) s.Next = L.T("Try again. If it fails again, send the log to the person who helps you.", "Réessayez. Si l’échec se répète, envoyez le journal à la personne qui vous aide.");
            return s;
        }

        void Unpack(string to)
        {
            SetupError damaged = new SetupError(508, L.T("The setup file is damaged or incomplete.", "Le fichier d’installation est endommagé ou incomplet."), SetupError.Safe, L.T("Download it again and compare its SHA-256 with the published one.", "Téléchargez-le de nouveau et comparez son SHA-256 à celui qui est publié."));
            Directory.CreateDirectory(to);
            string root = Path.GetFullPath(to) + "\\";
            HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            try
            {
                using (Stream s = Payload())
                using (ZipArchive z = new ZipArchive(s, ZipArchiveMode.Read))
                {
                    int n = 0;
                    foreach (ZipArchiveEntry e in z.Entries)
                    {
                        string f = Path.GetFullPath(Path.Combine(to, e.FullName.Replace('/', '\\')));
                        if (!f.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw damaged;
                        Directory.CreateDirectory(Path.GetDirectoryName(f));
                        e.ExtractToFile(f, true);
                        seen.Add(f);
                        if (++n % 15 == 0) Progress(6 + 24 * n / z.Entries.Count, null);
                        if (Cancelled) Step(0, "Cancelled", "Annulé");
                    }
                }
            }
            catch (InvalidDataException) { throw damaged; }
#if TESTHOOKS
            if (Fail("damaged")) File.AppendAllText(Path.Combine(to, "app", "server.js"), "x");
#endif
            Step(32, "Checking the files", "Vérification des fichiers");
            string list = Path.Combine(to, "manifest.txt");
            if (!File.Exists(list)) throw damaged;
            string[] lines = File.ReadAllLines(list);
            if (lines.Length != seen.Count - 1) throw damaged;
            using (SHA256 sha = SHA256.Create())
                foreach (string line in lines)
                {
                    string f = Path.Combine(to, line.Substring(66));
                    if (!File.Exists(f)) throw damaged;
                    using (FileStream s = File.OpenRead(f)) if (BitConverter.ToString(sha.ComputeHash(s)).Replace("-", "").ToLowerInvariant() != line.Substring(0, 64)) { Log("not as expected: " + f); throw damaged; }
                }
        }
        static Stream Payload()
        {
            Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip");
            if (s == null) throw new InvalidDataException("no payload");
            return s;
        }

        void Import(OldTask task)
        {
            string from = Path.GetFullPath(o.Import);
            if (task != null)
            {
                bool running = Sys.TaskRunning(task.Name);
                Undo("earlier installation", delegate { Sys.EnableTask(task.Name, true); if (running) Sys.StartTask(task.Name); });
                Sys.StopTask(task.Name);
                Sys.EnableTask(task.Name, false);
            }
            Ran r = Manage(o.Dir, "import", "--from", from, "--log", "./logs/cypher-risk.log");
            if (r.Code != 0) throw new SetupError(513, L.T("The data of ", "Les données de ") + from + L.T(" could not be taken over. ", " n’ont pas pu être reprises. ") + r.Out, L.T("That folder was not changed.", "Ce dossier n’a pas été modifié."), L.T("If CYPHER-Risk or G-Risk runs in a window, close that window, then try again.", "Si CYPHER-Risk ou G-Risk fonctionne dans une fenêtre, fermez-la, puis réessayez."));
        }

        // ---------- the move from Linux inside Windows (WSL) ----------
        static string LastLine(string s) { string[] l = (s ?? "").Trim().Split('\n'); foreach (string x in l) if (x.Trim().Length > 0 && !x.TrimStart().StartsWith("{")) return x.Trim(); return ""; }
        static string MoveFile { get { return Path.Combine(Places.Home, "from-linux.json"); } }
        /// <summary>The Linux the data came from, or null. returned: the person went back to it.</summary>
        public static string MovedFrom(out bool returned)
        {
            returned = false;
            try { string s = File.ReadAllText(MoveFile); returned = Known.Json(s, "returned") == "true"; return Known.Json(s, "distro"); } catch (Exception) { return null; }
        }
        static string ReturnedFile { get { return Path.Combine(Places.Public, "returned.txt"); } }
        static void Record(string distro, bool returned)
        {
            // For the Start menu: nothing is started here while Linux is used again.
            if (returned) File.WriteAllText(ReturnedFile, distro); else File.Delete(ReturnedFile);
            File.WriteAllText(MoveFile, "{\"distro\":\"" + distro.Replace("\\", "").Replace("\"", "") + "\",\"at\":\"" + DateTime.UtcNow.ToString("s") + "Z\",\"returned\":" + (returned ? "true" : "false") + "}");
        }

        void FromLinux()
        {
            string stage = Path.Combine(Places.Home, "from-linux");
            bool returned;
            MovedFrom(out returned);
            if (returned) Undo("service off", delegate { Sys.Automatic(false); });
            Delete(stage);
            Undo("copy from " + o.Linux, delegate { Delete(stage); });
            // What ran there runs again, after the service here has let go of the port.
            Undo("start CYPHER-Risk in " + o.Linux, delegate { StopService(); Ran r = Manage(o.Dir, "wsl-start"); if (r.Code != 0) throw new Exception(r.Out); });
            Step(70, "Copying your data from " + o.Linux + ". CYPHER-Risk is stopped for a moment", "Copie de vos données depuis " + o.Linux + ". CYPHER-Risk est arrêté un instant");
            Ran c = Manage(o.Dir, "wsl-copy", "--to", stage);
            SetupError failed = new SetupError(522, L.T("The data could not be moved from " + o.Linux + ". ", "Les données n’ont pas pu être déplacées depuis " + o.Linux + ". ") + (c.Code == 0 ? "" : LastLine(c.Out)), L.T("Nothing was changed or deleted there: CYPHER-Risk in " + o.Linux + " is used again as before.", "Rien n’y a été modifié ni supprimé : CYPHER-Risk dans " + o.Linux + " est de nouveau utilisé comme avant."), L.T("Correct the cause, then try again. The details are in the log.", "Corrigez la cause, puis réessayez. Les détails sont dans le journal."));
#if TESTHOOKS
            if (Fail("linux")) c.Code = 1;
#endif
            if (c.Code != 0) throw failed;
            int port;
            if (int.TryParse(Known.Json(c.Out, "port"), out port))
            {
                // Windows passes the port on for Linux, and lets go of it a moment after the service there has stopped.
                for (int i = 0; i < 80 && !Health.PortFree(port); i++) Thread.Sleep(250);
                if (!Health.PortFree(port)) throw new SetupError(505, L.T("Port " + port + " is still used by another program.", "Le port " + port + " est encore utilisé par un autre programme."), failed.Data2, L.T("Close the windows of " + o.Linux + ", or the program that uses this port, then try again.", "Fermez les fenêtres de " + o.Linux + ", ou le programme qui utilise ce port, puis réessayez."));
            }
            Step(73, "Checking every table and file", "Vérification de chaque table et de chaque fichier");
            Ran r2 = Manage(o.Dir, "import", "--from", stage, "--replace", "--local", "--log", "./logs/cypher-risk.log", "--json");
            if (r2.Code != 0) { failed = new SetupError(522, L.T("The data could not be moved from " + o.Linux + ". ", "Les données n’ont pas pu être déplacées depuis " + o.Linux + ". ") + LastLine(r2.Out), failed.Data2, failed.Next); throw failed; }
            Delete(stage);
            Moved = L.T(Known.Json(c.Out, "tableCount") + " tables, " + Known.Json(c.Out, "rowCount") + " rows and " + Known.Json(c.Out, "files") + " files were copied from " + o.Linux + " and compared: all identical.", Known.Json(c.Out, "tableCount") + " tables, " + Known.Json(c.Out, "rowCount") + " lignes et " + Known.Json(c.Out, "files") + " fichiers ont été copiés depuis " + o.Linux + " et comparés : tout est identique.");
            Log(Moved);
        }
        /// <summary>After everything works here: the service in Linux is switched off. Its files stay.</summary>
        void Settle()
        {
            try { Record(o.Linux, false); } catch (Exception e) { Log(e.Message); }
            Ran r = Manage(o.Dir, "wsl-retire");
            MovedNote = r.Code == 0 ? L.T("CYPHER-Risk in " + o.Linux + " is switched off; its files stay there. You no longer need to keep " + o.Linux + " open. To return: \"CYPHER-Risk settings and repair\".", "CYPHER-Risk dans " + o.Linux + " est désactivé ; ses fichiers y restent. Vous n’avez plus besoin de garder " + o.Linux + " ouvert. Pour y revenir : « Réglages et réparation de CYPHER-Risk ».")
                : L.T("CYPHER-Risk works here, but its service in " + o.Linux + " could not be switched off. Do it there with: sudo systemctl disable --now cypher-risk", "CYPHER-Risk fonctionne ici, mais son service dans " + o.Linux + " n’a pas pu être désactivé. Faites-le là-bas : sudo systemctl disable --now cypher-risk");
        }

        /// <summary>Back to the installation in Linux, as it was when its data was moved.</summary>
        public void Back()
        {
            Step(5, "Checking this computer", "Vérification de l’ordinateur");
            Check();
            bool returned;
            Earlier now = Installed();
            string from = MovedFrom(out returned);
            if (now == null || from == null) throw new SetupError(521, L.T("This installation was not moved from Linux.", "Cette installation ne vient pas de Linux."), SetupError.Safe, L.T("There is nothing to go back to.", "Il n’y a rien à quoi revenir."));
            o.Dir = now.Dir;
            o.Linux = from;
            o.LogFile = o.LogFile ?? Places.InstallLog;
            try
            {
                Step(20, "Stopping CYPHER-Risk", "Arrêt de CYPHER-Risk");
                StopService();
                Sys.Automatic(false);
                Step2(45, "Starting CYPHER-Risk in " + from, "Démarrage de CYPHER-Risk dans " + from);
                Ran r = Manage(o.Dir, "wsl-start");
                if (r.Code != 0) throw new Exception(LastLine(r.Out));
                int port;
                if (!int.TryParse(Known.Json(r.Out, "port"), out port)) port = Known.Port;
                bool secure = Known.Json(r.Out, "secure") == "true", up = false;
                for (int i = 0; i < 90 && !up; i++) { up = Health.Version(port, secure) != null; if (!up) Thread.Sleep(300); }
                if (!up) throw new Exception(L.T("it does not answer.", "il ne répond pas."));
                Record(from, true);
            }
            catch (Exception e)
            {
                Log("FAILED: " + e);
                try { Manage(o.Dir, "wsl-retire"); } catch (Exception x) { Log(x.Message); }
                Sys.Automatic(true);
                bool again = Sys.StartService() && WaitUp(60);
                throw new SetupError(522, L.T("CYPHER-Risk could not be started in " + from + ": ", "CYPHER-Risk n’a pas pu être démarré dans " + from + " : ") + e.Message, again ? L.T("Your data is safe: CYPHER-Risk runs on Windows as before.", "Vos données sont intactes : CYPHER-Risk fonctionne sous Windows comme avant.") : L.T("Your data is safe in ", "Vos données sont intactes dans ") + Places.Data, L.T("Open " + from + " once, then try again.", "Ouvrez " + from + " une fois, puis réessayez."));
            }
            Url = Known.Url;
            Step2(100, "CYPHER-Risk runs in " + from + " again", "CYPHER-Risk fonctionne de nouveau dans " + from);
        }

        void Configure()
        {
            List<string> a = new List<string>(new[] { Path.Combine(o.Dir, "app", "scripts", "setup.mjs"), "--mode", o.Mode, "--port", o.Port.ToString(), "--data", "./data", "--log", "./logs/cypher-risk.log", "--yes" });
            Dictionary<string, string> env = new Dictionary<string, string>();
            env["CYPHER_RISK_HOME"] = Places.Home;
            env["CYPHER_RISK_LANG"] = L.French ? "fr" : "en";
            if (o.Mode == "shared")
            {
                a.AddRange(new[] { "--name", o.Name, "--https", o.Https });
                if (o.Https == "pfx")
                {
                    string certs = Path.Combine(Places.Home, "certs");
                    Directory.CreateDirectory(certs);
                    File.Copy(o.Pfx, Path.Combine(certs, "server.pfx"), true);
                    a.AddRange(new[] { "--pfx", "./certs/server.pfx" });
                    env["CYPHER_RISK_SETUP_PFX_PASSWORD"] = o.PfxPassword; // not on the command line, which other programs can read
                }
            }
            Ran r = Run.Exe(Node(o.Dir), Run.Line(a.ToArray()), o.Dir, env, 60);
            Log("settings: exit code " + r.Code + "\r\n" + r.Out);
            if (!File.Exists(Places.Env) || r.Code != 0) throw new SetupError(516, L.T("The settings are not accepted. ", "Les paramètres ne sont pas acceptés. ") + Problems(r.Out), "", L.T("Correct them, then try again.", "Corrigez-les, puis réessayez."));
        }
        static string Problems(string o) { List<string> l = new List<string>(); foreach (Match m in Regex.Matches(o, @"FIX\s+(.+)")) l.Add(m.Groups[1].Value.Trim()); return string.Join(" ", l); }

        /// <summary>The address and port, from the settings file, for everyone on this computer.</summary>
        void ReadSettings()
        {
            Ran r = Manage(o.Dir, "inspect", "--from", Places.Home, "--json");
            Directory.CreateDirectory(Places.Public);
            Directory.CreateDirectory(Places.Data);
            File.WriteAllText(Path.Combine(Places.Public, "address.txt"), Known.Json(r.Out, "url") ?? "http://localhost:4380");
            File.WriteAllText(Path.Combine(Places.Public, "port.txt"), Known.Json(r.Out, "port") ?? "4380");
            File.WriteAllText(Path.Combine(Places.Public, "secure.txt"), Known.Json(r.Out, "secure") == "true" ? "yes" : "no");
            shared = Known.Json(r.Out, "shared") == "true";
            File.WriteAllText(Path.Combine(Places.Public, "shared.txt"), shared ? "yes" : "no");
        }
        bool shared, wasShared;
        int wasPort;
        void FirewallRule()
        {
            bool was = wasShared;
            int port = wasPort;
            Undo("firewall rule", delegate { Sys.RemoveFirewall(); if (was) Sys.AddFirewall(Node(o.Dir), port); });
            Sys.RemoveFirewall();
            if (shared) Sys.AddFirewall(Node(o.Dir), Known.Port);
        }

        /// <summary>The folder of the data, owned by the administrators whoever made it first.</summary>
        void PrepareHome()
        {
            bool existed = Directory.Exists(Places.Home);
            if (existed && (File.GetAttributes(Places.Home) & FileAttributes.ReparsePoint) != 0) throw new SetupError(518, Places.Home + L.T(" is a link to another place.", " est un lien vers un autre endroit."), SetupError.Safe, L.T("Remove that link, then try again.", "Supprimez ce lien, puis réessayez."));
            Directory.CreateDirectory(Places.Home);
            Sys.Rights(Places.Home, false);
            Directory.CreateDirectory(Places.Logs);
            if (!existed) Undo("data folder", delegate { Delete(Places.Backups); Delete(Places.Public); Delete(Places.Data); string keep = Places.InstallLog; if (File.Exists(keep)) { File.Copy(keep, earlyLog, true); o.LogFile = null; } Delete(Places.Logs); if (Directory.GetFileSystemEntries(Places.Home).Length == 0) Directory.Delete(Places.Home); });
            if (o.LogFile == null)
            {
                try { if (File.Exists(earlyLog)) { File.AppendAllText(Places.InstallLog, File.ReadAllText(earlyLog)); File.Delete(earlyLog); } } catch (Exception) { }
                o.LogFile = Places.InstallLog;
            }
        }
        void Protect() { Directory.CreateDirectory(Places.Logs); Sys.Rights(Places.Home, true); }

        void StopService()
        {
            if (!Sys.ServiceExists()) return;
#if TESTHOOKS
            if (Fail("stop") || !Sys.StopService())
#else
            if (!Sys.StopService())
#endif
                throw new SetupError(506, L.T("CYPHER-Risk is running and could not be stopped.", "CYPHER-Risk fonctionne et n’a pas pu être arrêté."), SetupError.Safe, L.T("Restart the computer, then run the setup again.", "Redémarrez l’ordinateur, puis relancez l’installation."));
        }
        bool WaitUp(int seconds)
        {
#if TESTHOOKS
            seconds = 12;
#endif
            DateTime end = DateTime.UtcNow.AddSeconds(seconds);
            while (DateTime.UtcNow < end)
            {
                if (Health.Version(Known.Port, Known.Secure) != null) return true;
                if (!Sys.ServiceRunning()) { Thread.Sleep(300); if (!Sys.ServiceRunning()) return false; }
                Thread.Sleep(300);
            }
            return false;
        }

        void Shortcuts()
        {
            string menu = Places.StartMenu, exe = Path.Combine(o.Dir, "CYPHER-Risk.exe"), setup = Path.Combine(o.Dir, "setup.exe");
            bool had = Directory.Exists(menu), desk = File.Exists(Path.Combine(Places.Desktop, "CYPHER-Risk.lnk"));
            Undo("shortcuts", delegate { if (!had) Delete(menu); if (!desk) Delete(Path.Combine(Places.Desktop, "CYPHER-Risk.lnk")); });
            Delete(menu);
            Directory.CreateDirectory(menu);
            Link(Path.Combine(menu, "CYPHER-Risk.lnk"), exe, "", L.T("Open CYPHER-Risk in the browser", "Ouvrir CYPHER-Risk dans le navigateur"));
            Link(Path.Combine(menu, L.T("CYPHER-Risk settings and repair.lnk", "Réglages et réparation de CYPHER-Risk.lnk")), setup, "", L.T("Change, repair or remove CYPHER-Risk", "Modifier, réparer ou désinstaller CYPHER-Risk"));
            Link(Path.Combine(menu, L.T("CYPHER-Risk support file.lnk", "Fichier d’assistance de CYPHER-Risk.lnk")), exe, "/support", L.T("Make a file for the person who helps you", "Créer un fichier pour la personne qui vous aide"));
            if (o.Desktop) Directory.CreateDirectory(Places.Desktop);
            if (o.Desktop) Link(Path.Combine(Places.Desktop, "CYPHER-Risk.lnk"), exe, "", "");
        }
        static void Link(string file, string target, string args, string about)
        {
            Type t = Type.GetTypeFromProgID("WScript.Shell");
            dynamic shell = Activator.CreateInstance(t);
            dynamic l = shell.CreateShortcut(file);
            l.TargetPath = target;
            l.Arguments = args;
            l.WorkingDirectory = Path.GetDirectoryName(target);
            l.IconLocation = Path.Combine(Path.GetDirectoryName(target), "CYPHER-Risk.exe") + ",0";
            l.Description = about;
            l.Save();
        }

        void Register()
        {
            string setup = Path.Combine(o.Dir, "setup.exe");
            Dictionary<string, object> before = null;
            using (RegistryKey k = Machine.OpenSubKey(UninstallKey)) if (k != null) { before = new Dictionary<string, object>(); foreach (string n in k.GetValueNames()) before[n] = k.GetValue(n); }
            Undo("Installed apps", delegate
            {
                Machine.DeleteSubKeyTree(UninstallKey, false);
                if (before != null) using (RegistryKey k = Machine.CreateSubKey(UninstallKey)) foreach (KeyValuePair<string, object> v in before) k.SetValue(v.Key, v.Value);
            });
            using (RegistryKey k = Machine.CreateSubKey(UninstallKey))
            {
                k.SetValue("DisplayName", Places.Name);
                k.SetValue("DisplayVersion", Version);
                k.SetValue("Publisher", "CYPHER-Risk project");
                k.SetValue("DisplayIcon", Path.Combine(o.Dir, "CYPHER-Risk.exe"));
                k.SetValue("InstallLocation", o.Dir);
                k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                k.SetValue("URLInfoAbout", "https://github.com/nnatyb/g-risk");
                k.SetValue("ModifyPath", "\"" + setup + "\"");
                k.SetValue("UninstallString", "\"" + setup + "\" /uninstall");
                k.SetValue("QuietUninstallString", "\"" + setup + "\" /uninstall /silent");
                k.SetValue("EstimatedSize", (int)(Mb(o.Dir) * 1024), RegistryValueKind.DWord);
            }
            using (RegistryKey k = Machine.CreateSubKey(@"SYSTEM\CurrentControlSet\Services\EventLog\Application\CYPHER-Risk"))
                k.SetValue("EventMessageFile", Path.Combine(RuntimeEnvironment.GetRuntimeDirectory(), "EventLogMessages.dll"));
        }
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern int GetLongPathName(string path, StringBuilder full, int size);
        static string Full(string path) { StringBuilder b = new StringBuilder(1024); int n = GetLongPathName(path, b, b.Capacity); return n > 0 && n < b.Capacity ? b.ToString() : path; }
        /// <summary>Also when one is written with short names, such as C:\PROGRA~1.</summary>
        static bool SameFile(string a, string b) { return Full(a).Equals(Full(b), StringComparison.OrdinalIgnoreCase); }
        /// <summary>The setup stays with the program, for "Modify" and "Uninstall" in Installed apps.</summary>
        void CopySelf()
        {
            string me = Assembly.GetExecutingAssembly().Location, to = Path.Combine(o.Dir, "setup.exe");
            if (SameFile(me, to)) return;
            string prev = to + ".old";
            Delete(prev);
            if (File.Exists(to)) Move(to, prev);
            Undo("setup file", delegate { Delete(to); if (File.Exists(prev)) Move(prev, to); });
            File.Copy(me, to);
        }
        void Cleanup()
        {
            foreach (string n in new[] { "new", "old", "setup.exe.old" }) try { Delete(Path.Combine(o.Dir, n)); } catch (Exception e) { Log("later: " + e.Message); }
            try
            {
                if (!Directory.Exists(Places.Backups)) return;
                List<string> b = new List<string>(Directory.GetDirectories(Places.Backups));
                b.Sort(delegate(string x, string y) { return Directory.GetCreationTimeUtc(y).CompareTo(Directory.GetCreationTimeUtc(x)); });
                for (int i = 5; i < b.Count; i++) if (File.Exists(Path.Combine(b[i], "backup.json"))) Delete(b[i]);
            }
            catch (Exception e) { Log(e.Message); }
        }

        // ---------- removal ----------
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool MoveFileEx(string from, string to, int flags);
        public void Uninstall()
        {
            Step(5, "Checking this computer", "Vérification de l’ordinateur");
            Check();
            Earlier now = Installed();
            if (now == null) throw new SetupError(519, L.T("CYPHER-Risk is not installed on this computer.", "CYPHER-Risk n’est pas installé sur cet ordinateur."), SetupError.Safe, L.T("There is nothing to remove.", "Il n’y a rien à désinstaller."));
            o.Dir = now.Dir;
            if (o.LogFile == null && !o.DeleteData && Directory.Exists(Places.Logs)) o.LogFile = Places.InstallLog;
            Log("removing " + now.Version + (o.DeleteData ? " with its data" : ", keeping the data"));
            try
            {
                Step(15, "Stopping CYPHER-Risk", "Arrêt de CYPHER-Risk");
                StopService();
                Sys.DeleteService();
                Sys.RemoveFirewall();
                Distrust(null);
                Step2(40, "Removing the program", "Suppression du programme");
                Delete(Places.StartMenu);
                Delete(Path.Combine(Places.Desktop, "CYPHER-Risk.lnk"));
                foreach (string p in Parts) Delete(Path.Combine(o.Dir, p));
                Delete(Path.Combine(o.Dir, "new"));
                Delete(Path.Combine(o.Dir, "old"));
                RemoveSelf(Path.Combine(o.Dir, "setup.exe"));
                // Files someone else put in the folder stay.
                if (Directory.Exists(o.Dir) && Directory.GetFileSystemEntries(o.Dir).Length == 0) Directory.Delete(o.Dir);
                if (o.DeleteData) { Step2(75, "Deleting the data", "Suppression des données"); Delete(Places.Home); }
                Machine.DeleteSubKeyTree(UninstallKey, false);
                Machine.DeleteSubKeyTree(@"SYSTEM\CurrentControlSet\Services\EventLog\Application\CYPHER-Risk", false);
            }
            catch (SetupError) { throw; }
            catch (Exception e)
            {
                Log("FAILED: " + e);
                throw new SetupError(510, L.T("Not everything could be removed: ", "Tout n’a pas pu être supprimé : ") + e.Message, o.DeleteData ? L.T("Part of the data may be left in ", "Une partie des données peut rester dans ") + Places.Home : L.T("Your data is still in ", "Vos données sont toujours dans ") + Places.Home, L.T("Restart the computer, then uninstall again.", "Redémarrez l’ordinateur, puis recommencez la désinstallation."));
            }
            Step2(100, "CYPHER-Risk was removed", "CYPHER-Risk est désinstallé");
        }
        void RemoveSelf(string f)
        {
            if (!File.Exists(f)) return;
            if (!SameFile(f, Assembly.GetExecutingAssembly().Location)) { Delete(f); return; }
            // A running program cannot be deleted, but it can be moved: Windows deletes it at the next start.
            string temp = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Temp");
#if TESTHOOKS
            temp = Places.TestRoot;
#endif
            string to = Path.Combine(temp, "CYPHER-Risk-" + Guid.NewGuid().ToString("N") + ".tmp");
            if (!MoveFileEx(f, to, 0)) to = f; // another disk
#if !TESTHOOKS
            MoveFileEx(to, null, 4);
            if (to == f) MoveFileEx(o.Dir, null, 4);
#endif
        }
    }
}
