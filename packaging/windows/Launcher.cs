// "CYPHER-Risk" in the Start menu: opens the application in the browser. When it is not running, starts it; when that
// does not work, says why and what to do.
using System;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.ServiceProcess;
using System.Threading;
using System.Windows.Forms;

namespace CypherRisk
{
    static class Launcher
    {
        static string Folder { get { return AppDomain.CurrentDomain.BaseDirectory; } }

        [STAThread]
        static int Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            string a = args.Length > 0 ? args[0].ToLowerInvariant() : "";
            if (a == "/support") return Support();
            if (a == "/support-write" && args.Length > 1) return Write(args[1]);
            if (a == "/recover-write") return RecoverNow();
#if TESTHOOKS
            if (a == "/screen") { using (Trouble t = new Trouble(Known.Problem())) { t.Show(); Bitmap b = new Bitmap(t.Width, t.Height); t.DrawToBitmap(b, new Rectangle(0, 0, t.Width, t.Height)); b.Save(args[1]); } return 0; }
            if (a == "/check") return Health.Version(Known.Port, Known.Secure) == null ? 1 : 0;
#endif
            while (true)
            {
                if (Health.Version(Known.Port, Known.Secure) != null || Start()) { Process.Start(new ProcessStartInfo(Known.Url) { UseShellExecute = true }); return 0; }
                using (Trouble t = new Trouble(Known.Problem())) if (t.ShowDialog() != DialogResult.Retry) return 1;
            }
        }

        /// <summary>Starts the service and waits until it answers.</summary>
        static bool Start()
        {
            using (Form f = new Form())
            {
                bool up = false;
                f.Text = Places.Name;
                f.Font = SystemFonts.MessageBoxFont;
                f.AutoScaleMode = AutoScaleMode.Font;
                f.FormBorderStyle = FormBorderStyle.FixedDialog;
                f.MinimizeBox = f.MaximizeBox = false;
                f.StartPosition = FormStartPosition.CenterScreen;
                f.ClientSize = new Size(380, 90);
                f.Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                f.Controls.Add(new Label { Text = L.T("Starting CYPHER-Risk…", "Démarrage de CYPHER-Risk…"), Location = new Point(20, 18), AutoSize = true });
                f.Controls.Add(new ProgressBar { Style = ProgressBarStyle.Marquee, Location = new Point(20, 46), Size = new Size(340, 18) });
                BackgroundWorker w = new BackgroundWorker();
                w.DoWork += delegate
                {
                    try
                    {
                        using (ServiceController s = new ServiceController(Places.Name))
                        {
                            if (s.Status == ServiceControllerStatus.Stopped) s.Start();
                            else if (s.Status == ServiceControllerStatus.Running) s.ExecuteCommand(200); // it may be waiting before its next try
                            for (int i = 0; i < 60 && !up; i++)
                            {
                                Thread.Sleep(500);
                                up = Health.Version(Known.Port, Known.Secure) != null;
                                s.Refresh();
                                if (!up && i > 2 && s.Status == ServiceControllerStatus.Stopped) break;
                            }
                        }
                    }
                    catch (Exception) { }
                };
                w.RunWorkerCompleted += delegate { f.Close(); };
                f.Shown += delegate { w.RunWorkerAsync(); };
                f.ShowDialog();
                return up;
            }
        }

        /// <summary>Back to the latest daily copy that is complete, when the database is damaged. Asks first.</summary>
        public static void Recover()
        {
            if (MessageBox.Show(L.T("Go back to the latest complete daily copy?\n\nChanges made after that copy will be missing. The damaged file is kept, not deleted.", "Revenir à la dernière copie quotidienne complète ?\n\nLes changements faits après cette copie manqueront. Le fichier endommagé est conservé, pas supprimé."), Places.Name, MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
            try { using (Process p = Process.Start(new ProcessStartInfo(Application.ExecutablePath, "/recover-write") { UseShellExecute = true, Verb = "runas" })) { p.WaitForExit(); if (p.ExitCode == 0) return; } }
            catch (Exception) { }
            MessageBox.Show(L.T("The copy could not be put in place. Nothing was deleted. Make a support file and send it to the person who helps you.", "La copie n’a pas pu être mise en place. Rien n’a été supprimé. Créez un fichier d’assistance et envoyez-le à la personne qui vous aide."), Places.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        static int RecoverNow()
        {
            return Run.Exe(Path.Combine(Folder, "runtime", "node.exe"), Run.Line(Path.Combine(Folder, "app", "scripts", "manage.mjs"), "recover", "--home", Places.Home), Folder, null, 600).Code;
        }

        public static int Support()
        {
            string file = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "CYPHER-Risk-support-" + DateTime.Now.ToString("yyyyMMdd-HHmm") + ".txt");
            try
            {
                // The settings and the log can only be read by administrators: Windows asks for permission.
                using (Process p = Process.Start(new ProcessStartInfo(Application.ExecutablePath, Run.Line("/support-write", file)) { UseShellExecute = true, Verb = "runas" }))
                {
                    p.WaitForExit();
                    if (p.ExitCode != 0 || !File.Exists(file)) throw new Exception(L.T("The file was not written.", "Le fichier n’a pas été écrit."));
                }
            }
            catch (Exception e)
            {
                MessageBox.Show(L.T("The support file could not be made: ", "Le fichier d’assistance n’a pas pu être créé : ") + e.Message, Places.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
            MessageBox.Show(L.T("The support file is on your desktop:\n", "Le fichier d’assistance est sur votre bureau :\n") + Path.GetFileName(file) + L.T("\n\nIt holds no password, key, name or risk. Read it, then send it to the person who helps you. CYPHER-Risk sends nothing by itself.", "\n\nIl ne contient ni mot de passe, ni clé, ni nom, ni risque. Relisez-le, puis envoyez-le à la personne qui vous aide. CYPHER-Risk n’envoie rien de lui-même."), Places.Name, MessageBoxButtons.OK, MessageBoxIcon.Information);
            return 0;
        }
        static int Write(string file)
        {
            // Never replaces a file: the name comes from a process without administrator rights.
            if (File.Exists(file) || !file.EndsWith(".txt", StringComparison.OrdinalIgnoreCase)) return 1;
            Ran r = Run.Exe(Path.Combine(Folder, "runtime", "node.exe"), Run.Line(Path.Combine(Folder, "app", "scripts", "manage.mjs"), "support", "--home", Places.Home, "--out", file), Folder, null, 60);
            return r.Code;
        }
    }

    class Trouble : Form
    {
        public Trouble(string[] p)
        {
            string linux = Known.Read("returned.txt");
            if (!string.IsNullOrEmpty(linux)) p = new[] { "CR-523", L.T("CYPHER-Risk is used in " + linux + " at the moment, and it does not answer.", "CYPHER-Risk est utilisé dans " + linux + " en ce moment, et il ne répond pas."), L.T("Your data is not affected.", "Vos données ne sont pas en cause."), L.T("Open " + linux + " from the Start menu and try again. To use CYPHER-Risk without it, open \"CYPHER-Risk settings and repair\" and move it here again.", "Ouvrez " + linux + " depuis le menu Démarrer et réessayez. Pour utiliser CYPHER-Risk sans lui, ouvrez « Réglages et réparation de CYPHER-Risk » et déplacez-le ici de nouveau.") };
            if (p == null) p = new[] { "CR-512", L.T("CYPHER-Risk does not answer.", "CYPHER-Risk ne répond pas."), L.T("Your data is not affected.", "Vos données ne sont pas en cause."), L.T("Try again. If it still does not start, make a support file and send it to the person who helps you.", "Réessayez. S’il ne démarre toujours pas, créez un fichier d’assistance et envoyez-le à la personne qui vous aide.") };
            Text = Places.Name;
            Font = SystemFonts.MessageBoxFont;
            AutoScaleMode = AutoScaleMode.None; // scaled once, at the end
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MinimizeBox = MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            float k;
            using (Graphics g = CreateGraphics()) k = g.DpiX / 96f;
            int width = (int)(470 * k), left = (int)(68 * k), wide = (int)(570 * k), y = (int)(18 * k);
            Controls.Add(new PictureBox { Image = SystemIcons.Warning.ToBitmap(), Location = new Point((int)(20 * k), y), Size = new Size((int)(32 * k), (int)(32 * k)), SizeMode = PictureBoxSizeMode.StretchImage });
            Font bold = new Font(Font.FontFamily, 11f, FontStyle.Bold);
            string[] titles = { L.T("CYPHER-Risk could not start", "CYPHER-Risk n’a pas pu démarrer"), L.T("Your data", "Vos données"), L.T("What to do", "Que faire") };
            for (int i = 0; i < 3; i++)
            {
                Label h = new Label { Text = titles[i], Font = i == 0 ? bold : new Font(Font, FontStyle.Bold), UseMnemonic = false, Location = new Point(left, y), MaximumSize = new Size(width, 0), AutoSize = true };
                Controls.Add(h);
                y += h.GetPreferredSize(new Size(width, 0)).Height + 3;
                Label t = new Label { Text = p[i + 1], Font = Font, UseMnemonic = false, Location = new Point(left, y), MaximumSize = new Size(width, 0), AutoSize = true };
                Controls.Add(t);
                y += t.GetPreferredSize(new Size(width, 0)).Height + (int)(12 * k);
            }
            Controls.Add(new Label { Text = L.T("Error code: ", "Code d’erreur : ") + p[0], ForeColor = Color.FromArgb(90, 98, 110), Location = new Point(left, y), AutoSize = true });
            y += (int)(34 * k);
            Panel bar = new Panel { BackColor = Color.FromArgb(243, 245, 248), Location = new Point(0, y), Size = new Size(wide, (int)(56 * k)) };
            Button support = new Button { Text = L.T("Make a support file…", "Créer un fichier d’assistance…"), Location = new Point(left, (int)(13 * k)), Size = new Size((int)(200 * k), (int)(30 * k)), UseVisualStyleBackColor = true };
            bool damaged = p[0] == "CR-202";
            if (damaged) support.Text = L.T("Go back to a daily copy…", "Revenir à une copie…");
            support.Click += delegate { if (damaged) Launcher.Recover(); else Launcher.Support(); };
            Button again = new Button { Text = L.T("Try again", "Réessayer"), DialogResult = DialogResult.Retry, Size = new Size((int)(110 * k), (int)(30 * k)), Location = new Point((int)(334 * k), (int)(13 * k)), UseVisualStyleBackColor = true };
            Button close = new Button { Text = L.T("Close", "Fermer"), DialogResult = DialogResult.Cancel, Size = new Size((int)(96 * k), (int)(30 * k)), Location = new Point((int)(454 * k), (int)(13 * k)), UseVisualStyleBackColor = true };
            bar.Controls.AddRange(new Control[] { support, again, close });
            Controls.Add(bar);
            AcceptButton = again;
            CancelButton = close;
            ClientSize = new Size(wide, y + (int)(56 * k));
        }
    }
}
