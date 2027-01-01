// The setup program: its options, and its windows.
//
//   setup.exe                 with windows
//   setup.exe /silent [...]   without; the exit code is 0, or the number of the error (see docs/INSTALL.md)
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace CypherRisk
{
    static class Program
    {
        [DllImport("kernel32.dll")] static extern bool AttachConsole(int process);
        [DllImport("kernel32.dll")] static extern bool SetDefaultDllDirectories(int flags);

        public static string Help
        {
            get
            {
                return L.T(
@"/silent                 no windows; the exit code is 0, or the number of the error
/mode=personal          only this computer opens CYPHER-Risk (default)
/mode=shared /name=…    colleagues open it at this name
/port=…                 default: 4380, or 443 when shared
/https=selfsigned|pfx   certificate of a shared installation; with /pfx=FILE /pfxpasswordfile=FILE
/trust                  with the temporary certificate: browsers on this computer accept it
/dir=…                  folder of the program
/import=…               take over the data of an earlier folder
/from-linux=…           move from a Linux inside Windows (WSL), for example Ubuntu
/back-to-linux          return to that Linux, as it was before the move
/desktop                add a shortcut to the desktop
/noopen                 do not open CYPHER-Risk at the end
/uninstall              remove the program; the data stays
/deletedata             with /uninstall: also delete the data, for good
/log=FILE   /lang=en|fr",
@"/silent                 sans fenêtre ; le code de sortie est 0, ou le numéro de l’erreur
/mode=personal          seul cet ordinateur ouvre CYPHER-Risk (par défaut)
/mode=shared /name=…    vos collègues l’ouvrent à ce nom
/port=…                 par défaut : 4380, ou 443 en usage partagé
/https=selfsigned|pfx   certificat d’une installation partagée ; avec /pfx=FICHIER /pfxpasswordfile=FICHIER
/trust                  avec le certificat provisoire : les navigateurs de cet ordinateur l’acceptent
/dir=…                  dossier du programme
/import=…               reprendre les données d’un dossier antérieur
/from-linux=…           déplacer depuis un Linux dans Windows (WSL), par exemple Ubuntu
/back-to-linux          revenir à ce Linux, tel qu’il était avant le déplacement
/desktop                ajouter un raccourci sur le bureau
/noopen                 ne pas ouvrir CYPHER-Risk à la fin
/uninstall              retirer le programme ; les données restent
/deletedata             avec /uninstall : supprimer aussi les données, définitivement
/log=FICHIER   /lang=en|fr");
            }
        }

        static Options Parse(string[] args)
        {
            Options o = new Options();
            foreach (string a in args) if (a.StartsWith("/lang=", StringComparison.OrdinalIgnoreCase)) L.French = a.Substring(6).ToLowerInvariant() == "fr";
            foreach (string raw in args)
            {
                string a = raw.StartsWith("--") ? "/" + raw.Substring(2) : raw;
                int at = a.IndexOf('=');
                string k = (at < 0 ? a : a.Substring(0, at)).ToLowerInvariant(), v = at < 0 ? "" : a.Substring(at + 1).Trim('"');
                switch (k)
                {
                    case "/silent": case "/quiet": case "/s": o.Silent = true; break;
                    case "/uninstall": o.Action = "uninstall"; break;
                    case "/deletedata": o.DeleteData = true; break;
                    case "/repair": break; // installing the same version again repairs it
                    case "/mode": o.Mode = v.ToLowerInvariant(); if (o.Mode != "personal" && o.Mode != "shared") return null; break;
                    case "/port": if (!int.TryParse(v, out o.Port)) return null; break;
                    case "/name": o.Name = v; break;
                    case "/https": o.Https = v.ToLowerInvariant(); if (o.Https != "selfsigned" && o.Https != "pfx") return null; break;
                    case "/pfx": o.Pfx = Path.GetFullPath(v); o.Https = "pfx"; break;
                    case "/pfxpasswordfile": o.PfxPassword = File.ReadAllText(v).Trim(); break;
                    case "/trust": o.Trust = true; break;
                    case "/dir": o.Dir = v; break;
                    case "/import": o.Import = v; break;
                    case "/from-linux": if (!System.Text.RegularExpressions.Regex.IsMatch(v, @"^[\w.][\w. -]*$")) return null; o.Linux = v; break;
                    case "/back-to-linux": o.Action = "back"; break;
                    case "/desktop": o.Desktop = true; break;
                    case "/noopen": o.Open = false; break;
                    case "/log": o.LogFile = Path.GetFullPath(v); break;
                    case "/lang": break;
#if TESTHOOKS
                    case "/screens": Screens = v; break;
#endif
                    default: return null;
                }
            }
            if (o.DeleteData && o.Action != "uninstall") return null;
            if (o.Linux != "" && (o.Import != "" || o.Mode != null || o.Port != 0 || o.Action != "install")) return null; // the settings come with the data
            return o;
        }
        public static string Screens;

        [STAThread]
        static int Main(string[] args)
        {
            try { SetDefaultDllDirectories(0x800); } catch (Exception) { } // only libraries of Windows, never from the download folder
#if TESTHOOKS
            if (Places.TestRoot == null) return 99;
#endif
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Options o;
            try { o = Parse(args); } catch (Exception) { o = null; }
            if (o == null)
            {
                if (Array.Exists(args, delegate(string a) { return a.ToLowerInvariant() == "/silent"; })) return 516;
                MessageBox.Show(Help, L.T("CYPHER-Risk setup options", "Options d’installation de CYPHER-Risk"));
                return 516;
            }
            bool alone;
#if TESTHOOKS
            string mutex = "CYPHER-Risk-setup-" + Math.Abs(Places.TestRoot.ToLowerInvariant().GetHashCode());
#else
            string mutex = @"Global\CYPHER-Risk-setup";
#endif
            using (Mutex one = new Mutex(true, mutex, out alone))
            {
                Engine e = new Engine(o);
                if (!alone)
                {
                    SetupError busy = new SetupError(514, L.T("Another CYPHER-Risk setup is already open.", "Une autre installation de CYPHER-Risk est déjà ouverte."), SetupError.Safe, L.T("Finish or close it, then try again.", "Terminez-la ou fermez-la, puis réessayez."));
                    e.Log("CR-514 " + busy.Message);
                    if (!o.Silent) MessageBox.Show(busy.Message + "\n\n" + busy.Data2 + "\n" + busy.Next + "\n\n(CR-514)", Places.Name, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    return 514;
                }
                if (o.Silent) return Silent(o, e);
                using (Wizard w = new Wizard(o, e))
                {
#if TESTHOOKS
                    if (Screens != null) { w.SaveScreens(Screens); return 0; }
#endif
                    Application.Run(w);
                    return w.Result;
                }
            }
        }

        static int Silent(Options o, Engine e)
        {
            try
            {
                if (o.Action == "uninstall") e.Uninstall();
                else if (o.Action == "back") e.Back();
                else
                {
                    e.Install();
                    if (o.Trust && e.CanTrust) { e.Log("CR-524"); return 524; }
                }
                return 0;
            }
            catch (SetupError x)
            {
                e.Log("CR-" + x.Code + " " + x.Message + "\r\n" + x.Data2 + "\r\n" + x.Next);
                return x.Code;
            }
            catch (Exception x) { e.Log("CR-510 " + x); return 510; }
        }
    }

    class Wizard : Form
    {
        static readonly Color Navy = Color.FromArgb(31, 58, 95), Blue = Color.FromArgb(47, 111, 219), Grey = Color.FromArgb(90, 98, 110), Pale = Color.FromArgb(243, 245, 248);
        readonly Options o;
        readonly Engine engine;
        readonly Panel side = new Panel(), body = new Panel(), bar = new Panel();
        readonly Label title = new Label(), about = new Label();
        readonly Button back = new Button(), next = new Button(), cancel = new Button();
        readonly Stack<Action> history = new Stack<Action>();
        Action current, onNext;
        Func<bool> valid;
        bool working, done;
        public int Result = 515;
        Earlier now;
        OldTask task;
        bool change, returned;
        string[] linuxes = new string[0];
        string movedFrom;
        int step;

        public Wizard(Options options, Engine e)
        {
            o = options;
            engine = e;
            SuspendLayout();
            AutoScaleMode = AutoScaleMode.None; // sizes are for 96 dots per inch and scaled by k
            using (Graphics g = CreateGraphics()) k = g.DpiX / 96f;
#if TESTHOOKS
            string zoom = Environment.GetEnvironmentVariable("CYPHER_RISK_TEST_ZOOM"); // the layout of another screen, with letters to match
            float real = k;
            if (zoom != null) k = float.Parse(zoom, System.Globalization.CultureInfo.InvariantCulture);
            Font = new Font("Segoe UI", 9f * k / real);
#else
            Font = SystemFonts.MessageBoxFont;
#endif
            Text = L.T("CYPHER-Risk setup", "Installation de CYPHER-Risk");
            ClientSize = new Size((int)(720 * k), (int)(480 * k));
            FormBorderStyle = FormBorderStyle.FixedSingle;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.White;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Set(side, 0, 0, 190, 424);
            side.Paint += PaintSide;
            Set(title, 214, 20, 482, 30);
            title.Font = new Font(Font.FontFamily, Font.Size * 1.55f, FontStyle.Bold);
            title.ForeColor = Navy;
            title.UseMnemonic = about.UseMnemonic = false;
            Set(about, 214, 52, 482, 40);
            about.ForeColor = Grey;
            Set(body, 216, 100, 480, 318);
            Set(bar, 0, 424, 720, 56);
            bar.BackColor = Pale;
            Set(back, 376, 13, 100, 30);
            Set(next, 484, 13, 110, 30);
            Set(cancel, 602, 13, 94, 30);
            foreach (Button b in new[] { back, next, cancel }) b.UseVisualStyleBackColor = true;
            back.TabIndex = 2;
            bar.Controls.AddRange(new Control[] { next, back, cancel });
            back.Click += delegate { history.Pop(); Action a = history.Pop(); a(); };
            next.Click += delegate { if (valid == null || valid()) onNext(); };
            cancel.Click += delegate { Close(); };
            Controls.AddRange(new Control[] { body, bar, side, title, about });
            CancelButton = cancel;
            AcceptButton = next;
            ResumeLayout();
            try { now = Engine.Installed(); if (now == null) task = Engine.FindTask(); } catch (Exception x) { engine.Log(x.ToString()); }
            linuxes = Sys.Linuxes();
            movedFrom = Engine.MovedFrom(out returned);
            if (o.Action == "uninstall") { step = 3; Remove(); }
            else if (o.Action == "back") Return();
            else if (Program.Screens == null && linuxes.Length > 0 && movedFrom == null) Looking();
            else First();
        }
        void First() { if (now != null) Maintain(); else Welcome(); }
        string linuxInUse; // where CYPHER-Risk is, and its data

        /// <summary>A few seconds, only on a computer with Linux inside Windows.</summary>
        void Looking()
        {
            Page(Looking, 0, L.T("Checking this computer", "Vérification de l’ordinateur"), L.T("Looking for a CYPHER-Risk you already use.", "Recherche d’un CYPHER-Risk que vous utilisez déjà."), L.T("Next >", "Suivant >"), null);
            back.Enabled = next.Enabled = false;
            ProgressBar p = Put(new ProgressBar { Style = ProgressBarStyle.Marquee }, 0, 480, 18);
            Shown += delegate
            {
                ThreadPool.QueueUserWorkItem(delegate
                {
                    string found = Sys.LinuxInUse(linuxes);
                    try { BeginInvoke((Action)delegate { linuxInUse = found; history.Clear(); next.Enabled = true; First(); }); } catch (InvalidOperationException) { } // closed meanwhile
                });
            };
        }

        // ---------- frame ----------
        void PaintSide(object s, PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            using (LinearGradientBrush b = new LinearGradientBrush(side.ClientRectangle, Navy, Color.FromArgb(20, 38, 64), 90f)) g.FillRectangle(b, side.ClientRectangle);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.ScaleTransform(k, k);
            using (GraphicsPath tile = new GraphicsPath()) { tile.AddArc(22, 22, 16, 16, 180, 90); tile.AddArc(66, 22, 16, 16, 270, 90); tile.AddArc(66, 66, 16, 16, 0, 90); tile.AddArc(22, 66, 16, 16, 90, 90); tile.CloseFigure(); g.FillPath(Brushes.White, tile); }
            using (Bitmap i = new Icon(Icon, 256, 256).ToBitmap()) g.DrawImage(i, 29, 29, 46, 46);
            using (Font f = Px(17.3f, true)) g.DrawString("CYPHER-Risk", f, Brushes.White, 20, 84);
            using (Font f = Px(12f, false)) using (Brush b = new SolidBrush(Color.FromArgb(178, 196, 222))) g.DrawString("Version " + Engine.Version, f, b, 22, 112);
            string[] steps = { L.T("Welcome", "Bienvenue"), L.T("Licence", "Licence"), L.T("Your choices", "Vos choix"), L.T("Installation", "Installation"), L.T("Finished", "Terminé") };
            if (o.Action == "uninstall") return;
            using (Font f = Px(13f, false)) using (Font bold = Px(13f, true))
                for (int n = 0; n < steps.Length; n++)
                {
                    float y = 168 + n * 32;
                    using (Brush b = new SolidBrush(n == step ? Color.White : n < step ? Color.FromArgb(150, 190, 245) : Color.FromArgb(120, 140, 170)))
                    {
                        g.FillEllipse(b, 26, y + 5, 8, 8);
                        g.DrawString(steps[n], n == step ? bold : f, b, 42, y);
                    }
                }
        }
        static Font Px(float size, bool bold) { return new Font("Segoe UI", size, bold ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel); }
        void Page(Action me, int at, string head, string text, string nextText, Action then)
        {
            current = me;
            history.Push(me);
            step = at;
            while (body.Controls.Count > 0) body.Controls[0].Dispose();
            title.Text = head;
            about.Text = text;
            Text = L.T("CYPHER-Risk setup", "Installation de CYPHER-Risk");
            back.Text = L.T("< Back", "< Précédent");
            next.Text = nextText;
            cancel.Text = L.T("Cancel", "Annuler");
            back.Visible = next.Visible = cancel.Visible = true;
            back.Enabled = history.Count > 1;
            next.Enabled = cancel.Enabled = true;
            onNext = then;
            valid = null;
            y = 0;
            Set(next, 484, 13, 110, 30);
            side.Invalidate();
            next.Select();
        }
        int y;
        readonly float k;
        void Set(Control c, int x, int top, int width, int height) { c.SetBounds((int)(x * k), (int)(top * k), (int)(width * k), (int)(height * k)); }
        // Sizes are written for 96 dots per inch; controls added later are scaled here.
        T Put<T>(T c, int x, int width, int height) where T : Control
        {
            c.SetBounds((int)(x * k), (int)(y * k), (int)(width * k), (int)(height * k));
            body.Controls.Add(c);
            y += height;
            return c;
        }
        Label Say(string text, int x, bool grey, bool bold)
        {
            Label l = new Label { Text = text, Font = Font, UseMnemonic = false, ForeColor = grey ? Grey : Color.Black };
            if (bold) l.Font = new Font(Font, FontStyle.Bold);
            int h = (int)Math.Ceiling(TextRenderer.MeasureText(text, l.Font, new Size((int)((480 - x) * k) - 8, 2000), TextFormatFlags.WordBreak).Height / k) + 3;
            return Put(l, x, 480 - x, h);
        }

        // ---------- pages ----------
        void Welcome()
        {
            Page(Welcome, 0, L.T("Welcome", "Bienvenue"), L.T("Risk management that runs on your own computer or server.", "La gestion des risques sur votre ordinateur ou votre serveur."), L.T("Next >", "Suivant >"), Licence);
            Say(L.T("This setup installs everything CYPHER-Risk needs. There is nothing else to download, and nothing is sent anywhere: your data stays on this computer.", "Ce programme installe tout ce dont CYPHER-Risk a besoin. Il n’y a rien d’autre à télécharger et rien n’est envoyé : vos données restent sur cet ordinateur."), 0, false, false);
            y += 16;
            if (task != null)
            {
                Say(L.T("An earlier installation was found in " + task.Folder + ". Its data, accounts, settings and certificate are taken over. The earlier folder is not changed.", "Une installation antérieure a été trouvée dans " + task.Folder + ". Ses données, comptes, paramètres et certificat sont repris. L’ancien dossier n’est pas modifié."), 0, false, true);
                y += 16;
            }
            Say(L.T("If something goes wrong, the setup puts everything back as it was and tells you why.", "En cas de problème, le programme remet tout dans l’état d’avant et vous dit pourquoi."), 0, false, false);
            y = 262;
            Say(L.T("Language", "Langue"), 0, true, false);
            ComboBox lang = Put(new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList }, 0, 160, 26);
            lang.AccessibleName = "Language / Langue";
            lang.Items.AddRange(new object[] { "English", "Français" });
            lang.SelectedIndex = L.French ? 1 : 0;
            lang.SelectedIndexChanged += delegate { L.French = lang.SelectedIndex == 1; BeginInvoke(new Action(delegate { history.Pop(); Welcome(); })); };
        }

        void Licence()
        {
            Page(Licence, 1, L.T("Licence", "Licence"), L.T("CYPHER-Risk is free software. You may use, study, change and share it under this licence.", "CYPHER-Risk est un logiciel libre. Vous pouvez l’utiliser, l’étudier, le modifier et le partager selon cette licence."), L.T("Next >", "Suivant >"), linuxes.Length > 0 && now == null && task == null && !File.Exists(Places.Env) ? new Action(Source) : Use);
            string text;
            using (StreamReader r = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("LICENSE"), Encoding.UTF8)) text = r.ReadToEnd().Replace("\r\n", "\n").Replace("\n", "\r\n");
            TextBox t = Put(new TextBox { Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, Text = text, BackColor = Color.White, Font = new Font("Consolas", Font.Size * 0.93f), TabStop = true }, 0, 480, 274);
            t.AccessibleName = L.T("Licence text", "Texte de la licence");
            y += 12;
            CheckBox ok = Put(new CheckBox { Text = L.T("I &accept the licence", "J’&accepte la licence"), Checked = licence }, 0, 480, 24);
            next.Enabled = ok.Checked;
            ok.CheckedChanged += delegate { licence = next.Enabled = ok.Checked; };
            ok.Select();
        }
        static string Home { get { return Program.Screens != null ? @"C:\ProgramData\CYPHER-Risk" : Places.Home; } }
        bool licence;

        /// <summary>Only on a computer that has a Linux inside Windows.</summary>
        void Source()
        {
            bool there = linuxInUse != null || o.Linux != "";
            Page(Source, 2, L.T("Do you already use CYPHER-Risk?", "Utilisez-vous déjà CYPHER-Risk ?"), L.T(there ? "Yes: it is installed in " + (linuxInUse ?? o.Linux) + ", a Linux inside Windows." : "It was not found in the Linux systems of this computer.", there ? "Oui : il est installé dans " + (linuxInUse ?? o.Linux) + ", un Linux dans Windows." : "Il n’a pas été trouvé dans les Linux de cet ordinateur."), L.T("Next >", "Suivant >"), null);
            RadioButton move = Put(new RadioButton { Checked = there, Font = new Font(Font, FontStyle.Bold), Text = L.T("&Move it here from Linux", "Le &déplacer ici depuis Linux") }, 0, 480, 24);
            int row = y;
            Say(L.T("It then starts with Windows, and no Linux window has to stay open. Registers, accounts, settings, files and certificate are copied and compared. The address stays the same.", "Il démarre alors avec Windows, sans fenêtre Linux à garder ouverte. Registres, comptes, paramètres, fichiers et certificat sont copiés et comparés. L’adresse reste la même."), 20, true, false);
            y += 6;
            ComboBox which = Put(new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, AccessibleName = "Linux" }, 20, 220, 26);
            which.Items.AddRange(linuxes);
            int at = Array.IndexOf(linuxes, o.Linux != "" ? o.Linux : linuxInUse);
            if (at < 0) at = Math.Max(0, Array.FindIndex(linuxes, delegate(string s) { return s.StartsWith("Ubuntu"); }));
            which.SelectedIndex = at;
            y += 8;
            Say(L.T("In Linux nothing is deleted. Its CYPHER-Risk is switched off only once everything works here, and you can go back.", "Dans Linux, rien n’est supprimé. Son CYPHER-Risk n’est désactivé qu’une fois que tout fonctionne ici, et vous pouvez revenir en arrière."), 20, true, false);
            y += 14;
            RadioButton fresh = Put(new RadioButton { Checked = !there, Font = new Font(Font, FontStyle.Bold), Text = L.T("&Begin a new installation", "&Commencer une nouvelle installation") }, 0, 480, 24);
            EventHandler h = delegate { which.Enabled = move.Checked; };
            move.CheckedChanged += h;
            h(null, null);
            onNext = delegate
            {
                // The mistake to avoid: an empty installation beside the one with the data.
                if (fresh.Checked && linuxInUse != null && MessageBox.Show(this, L.T("Begin without your data?\n\nYour registers and accounts are in " + linuxInUse + ". The new installation will be empty.", "Commencer sans vos données ?\n\nVos registres et vos comptes sont dans " + linuxInUse + ". La nouvelle installation sera vide."), Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
                o.Linux = move.Checked ? (string)which.SelectedItem : "";
                if (move.Checked) { o.Mode = null; o.Port = 0; o.Import = ""; Where(); } else Use();
            };
        }

        void Use()
        {
            bool keep = change || (now == null && task == null && !File.Exists(Places.Env));
            if (!keep) { Where(); return; } // the present settings stay
            Page(Use, 2, L.T("Who will use CYPHER-Risk?", "Qui utilisera CYPHER-Risk ?"), L.T("You can change this later in \"CYPHER-Risk settings and repair\".", "Vous pourrez changer ce choix dans « Réglages et réparation de CYPHER-Risk »."), L.T("Next >", "Suivant >"), Where);
            RadioButton me = Put(new RadioButton { Text = L.T("&Only this computer (recommended to begin)", "Cet ordinateur &seulement (conseillé pour commencer)"), Checked = o.Mode != "shared", Font = new Font(Font, FontStyle.Bold) }, 0, 480, 24);
            Say(L.T("Nobody else can connect. No certificate and no network setting is needed.", "Personne d’autre ne peut se connecter. Ni certificat ni réglage du réseau."), 20, true, false);
            y += 10;
            RadioButton us = Put(new RadioButton { Text = L.T("&Colleagues, through the network", "Des &collègues, par le réseau"), Checked = o.Mode == "shared", Font = new Font(Font, FontStyle.Bold) }, 0, 480, 24);
            Say(L.T("This computer becomes the server. It is opened in the firewall for work and home networks, never for public ones.", "Cet ordinateur devient le serveur. Le pare-feu l’ouvre aux réseaux d’entreprise et privés, jamais aux réseaux publics."), 20, true, false);
            y += 8;
            int top = y;
            Say(L.T("Name they will type in the browser", "Nom qu’ils taperont dans le navigateur"), 20, false, false);
            TextBox name = Put(new TextBox { Text = o.Name == "" ? Environment.MachineName.ToLowerInvariant() : o.Name }, 20, 300, 24);
            y = top;
            Say("Port", 340, false, false);
            TextBox port = Put(new TextBox { Text = (o.Port == 0 ? (me.Checked ? 4380 : 443) : o.Port).ToString(), MaxLength = 5 }, 340, 80, 24);
            y += 10;
            ComboBox tls = Put(new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList }, 20, 400, 26);
            tls.Items.AddRange(new object[] { L.T("Make a temporary certificate (browsers show a warning)", "Créer un certificat provisoire (les navigateurs avertissent)"), L.T("Use our certificate (.pfx file)…", "Utiliser notre certificat (fichier .pfx)…") });
            tls.SelectedIndex = o.Https == "pfx" ? 1 : 0;
            y += 6;
            int row = y;
            Label l1 = Say(L.T("Certificate file", "Fichier du certificat"), 20, false, false);
            y = row;
            Label l2 = Say(L.T("Its password", "Son mot de passe"), 254, false, false);
            row = y;
            TextBox pfx = Put(new TextBox { Text = o.Pfx, ReadOnly = true }, 20, 190, 24);
            y = row;
            Button pick = Put(new Button { Text = "…", UseVisualStyleBackColor = true }, 214, 32, 24);
            y = row;
            TextBox pass = Put(new TextBox { UseSystemPasswordChar = true, Text = o.PfxPassword }, 254, 166, 24);
            name.AccessibleName = L.T("Name", "Nom");
            port.AccessibleName = "Port";
            tls.AccessibleName = L.T("Certificate", "Certificat");
            pfx.AccessibleName = L.T("Certificate file", "Fichier du certificat");
            pick.AccessibleName = L.T("Choose the certificate file", "Choisir le fichier du certificat");
            pass.AccessibleName = L.T("Password of the certificate", "Mot de passe du certificat");
            Label error = Say(" ", 0, false, false);
            error.ForeColor = Color.FromArgb(176, 32, 32);
            error.Height *= 2;
            Action show = delegate { name.Enabled = tls.Enabled = us.Checked; l1.Visible = l2.Visible = pfx.Visible = pick.Visible = pass.Visible = us.Checked && tls.SelectedIndex == 1; };
            us.CheckedChanged += delegate { if (port.Text == (us.Checked ? "4380" : "443")) port.Text = us.Checked ? "443" : "4380"; show(); };
            tls.SelectedIndexChanged += delegate { show(); };
            pick.Click += delegate { using (OpenFileDialog d = new OpenFileDialog { Filter = "PFX (*.pfx;*.p12)|*.pfx;*.p12" }) if (d.ShowDialog(this) == DialogResult.OK) pfx.Text = d.FileName; };
            show();
            valid = delegate
            {
                o.Mode = us.Checked ? "shared" : "personal";
                o.Name = name.Text.Trim();
                o.Https = tls.SelectedIndex == 1 ? "pfx" : "selfsigned";
                o.Pfx = pfx.Text;
                o.PfxPassword = pass.Text;
                if (!int.TryParse(port.Text, out o.Port) || o.Port == 0) o.Port = -1;
                try { engine.Check(); return true; }
                catch (SetupError x)
                {
                    if (x.Code == 504 || x.Code == 517) return true; // about the folder: the next page
                    if (x.Code < 505 || x.Code == 507) { Failure(x); return false; }
                    error.Text = x.Message + " " + x.Next;
                    return false;
                }
            };
        }

        void Where()
        {
            string dir = o.Dir ?? (now != null ? now.Dir : Path.Combine(Places.ProgramFiles, Places.Name));
            Page(Where, 2, L.T("Folder and shortcuts", "Dossier et raccourcis"), L.T("The suggested choices suit most people.", "Les choix proposés conviennent le plus souvent."), L.T("Install", "Installer"), Work);
            Say(L.T("Program folder", "Dossier du programme"), 0, false, true);
            y += 2;
            int row = y;
            TextBox t = Put(new TextBox { Text = dir, ReadOnly = now != null }, 0, 384, 24);
            t.AccessibleName = L.T("Program folder", "Dossier du programme");
            y = row;
            Button pick = Put(new Button { Text = L.T("&Browse…", "&Parcourir…"), Enabled = now == null, UseVisualStyleBackColor = true }, 392, 88, 25);
            pick.Click += delegate { using (FolderBrowserDialog d = new FolderBrowserDialog()) if (d.ShowDialog(this) == DialogResult.OK) t.Text = Path.Combine(d.SelectedPath, Places.Name); };
            y += 8;
            Say(L.T("Your data", "Vos données"), 0, false, true);
            Say(Home + "\n" + L.T("Updates and removal never touch it unless you ask.", "Les mises à jour et la désinstallation n’y touchent pas, sauf si vous le demandez."), 0, true, false);
            y += 12;
            CheckBox desk = Put(new CheckBox { Text = L.T("Add a shortcut to the &desktop", "Ajouter un raccourci sur le &bureau"), Checked = o.Desktop }, 0, 480, 24);
            CheckBox imp = null;
            TextBox from = null;
            if (now == null && task == null && o.Linux == "" && !File.Exists(Places.Env))
            {
                y += 6;
                imp = Put(new CheckBox { Text = L.T("&Take over the data of an earlier CYPHER-Risk or G-Risk folder", "&Reprendre les données d’un ancien dossier CYPHER-Risk ou G-Risk"), Checked = o.Import != "" }, 0, 480, 24);
                row = y;
                from = Put(new TextBox { Text = o.Import, ReadOnly = true, Enabled = imp.Checked }, 20, 364, 24);
                from.AccessibleName = L.T("Earlier folder", "Ancien dossier");
                y = row;
                Button b = Put(new Button { Text = L.T("B&rowse…", "Par&courir…"), Enabled = imp.Checked, UseVisualStyleBackColor = true }, 392, 88, 25);
                TextBox f = from;
                b.Click += delegate { using (FolderBrowserDialog d = new FolderBrowserDialog()) if (d.ShowDialog(this) == DialogResult.OK) f.Text = d.SelectedPath; };
                CheckBox i = imp;
                imp.CheckedChanged += delegate { f.Enabled = b.Enabled = i.Checked; };
            }
            y += 6;
            Label error = Say(" ", 0, false, false);
            error.ForeColor = Color.FromArgb(176, 32, 32);
            error.Height *= 3;
            valid = delegate
            {
                o.Dir = t.Text.Trim();
                o.Desktop = desk.Checked;
                o.Import = imp != null && imp.Checked ? from.Text : "";
                if (imp != null && imp.Checked && !File.Exists(Path.Combine(o.Import, "server.js"))) { error.Text = L.T("Choose the folder that holds the earlier CYPHER-Risk or G-Risk (the one with start.bat).", "Choisissez le dossier de l’ancien CYPHER-Risk ou G-Risk (celui qui contient start.bat)."); return false; }
                try { engine.Check(); return true; }
                catch (SetupError x) { if (x.Code < 504) { Failure(x); return false; } error.Text = x.Message + " " + x.Next; return false; }
            };
        }

        void Maintain()
        {
            int c = Engine.Compare(now.Version, Engine.Version);
            if (c > 0) { try { engine.Check(); } catch (SetupError x) { Failure(x); return; } }
            Page(Maintain, 0, c == 0 ? L.T("CYPHER-Risk is installed", "CYPHER-Risk est installé") : L.T("Update CYPHER-Risk", "Mettre à jour CYPHER-Risk"),
                c == 0 ? L.T("Version " + now.Version + ". What do you want to do?", "Version " + now.Version + ". Que voulez-vous faire ?") : L.T("From version " + now.Version + " to version " + Engine.Version + ".", "De la version " + now.Version + " à la version " + Engine.Version + "."),
                L.T("Next >", "Suivant >"), null);
            bool again = returned && movedFrom != null; // CYPHER-Risk is used in Linux at the moment
            // An empty installation was made by mistake: the move is then what is wanted.
            bool bring = movedFrom == null && linuxInUse != null && c <= 0;
            bool empty = bring && Program.Screens == null && Health.Unused(Known.Port, Known.Secure);
            RadioButton l = null;
            Action linux = delegate
            {
                if (bring)
                {
                    y += 12;
                    l = Put(new RadioButton { Checked = empty, Font = new Font(Font, FontStyle.Bold), Text = L.T("Move my data here from " + linuxInUse + (empty ? " (recommended)" : ""), "Déplacer mes données ici depuis " + linuxInUse + (empty ? " (conseillé)" : "")) }, 0, 480, 24);
                    Say(empty ? L.T("CYPHER-Risk is still empty here. Everything comes from " + linuxInUse + ", with its address.", "CYPHER-Risk est encore vide ici. Tout vient de " + linuxInUse + ", avec son adresse.") : L.T("It replaces the data of CYPHER-Risk on Windows, which is set aside, not deleted.", "Elles remplacent les données de CYPHER-Risk sous Windows, qui sont mises de côté, pas supprimées."), 20, true, false);
                }
                if (movedFrom == null) return;
                y += 12;
                l = Put(new RadioButton { Checked = again, Font = new Font(Font, FontStyle.Bold), Text = again ? L.T("Move from " + movedFrom + " a&gain", "Déplacer de &nouveau depuis " + movedFrom) : L.T("&Go back to " + movedFrom, "Re&venir à " + movedFrom) }, 0, 480, 24);
                Say(again ? L.T("You went back to " + movedFrom + ". Its present data is copied here; the data kept here is set aside.", "Vous êtes revenu à " + movedFrom + ". Ses données actuelles sont copiées ici ; celles d’ici sont mises de côté.") : L.T("CYPHER-Risk runs there again with the data it had before the move. What you changed since then stays here.", "CYPHER-Risk y fonctionne de nouveau avec ses données d’avant le déplacement. Ce que vous avez changé depuis reste ici."), 20, true, false);
            };
            RadioButton a = Put(new RadioButton { Checked = !again && !empty, Enabled = !again, Font = new Font(Font, FontStyle.Bold), Text = c == 0 ? L.T("&Repair", "&Réparer") : L.T("&Update (recommended)", "&Mettre à jour (conseillé)") }, 0, 480, 24);
            Say(c == 0 ? L.T("Puts the program files, the service and the shortcuts back in order.", "Remet en ordre les fichiers du programme, le service et les raccourcis.") : L.T("Your data, accounts, settings and certificate stay. A backup is made first; if the new version does not start, the present one comes back by itself.", "Vos données, comptes, paramètres et certificat restent. Une sauvegarde est faite avant ; si la nouvelle version ne démarre pas, l’actuelle revient d’elle-même."), 20, true, false);
            y += 12;
            RadioButton b = Put(new RadioButton { Enabled = !again, Font = new Font(Font, FontStyle.Bold), Text = L.T("&Change who uses it, the port or the certificate", "&Changer l’usage, le port ou le certificat") }, 0, 480, 24);
            Say(L.T("Your data and accounts stay. A backup is made first.", "Vos données et comptes restent. Une sauvegarde est faite avant."), 20, true, false);
            linux();
            y += 12;
            RadioButton r = Put(new RadioButton { Font = new Font(Font, FontStyle.Bold), Text = L.T("Re&move CYPHER-Risk", "&Désinstaller CYPHER-Risk") }, 0, 480, 24);
            Say(L.T("Your data is kept unless you ask to delete it.", "Vos données sont conservées, sauf si vous demandez leur suppression."), 20, true, false);
            onNext = delegate
            {
                change = b.Checked;
                if (l != null && l.Checked)
                {
                    o.Desktop = File.Exists(Path.Combine(Places.Desktop, "CYPHER-Risk.lnk"));
                    if (bring) { o.Linux = linuxInUse; o.Mode = null; Work(); } else if (again) { o.Linux = movedFrom; Work(); } else { o.Action = "back"; Return(); }
                    return;
                }
                if (r.Checked) { o.Action = "uninstall"; Remove(); return; }
                if (change) { o.Mode = Known.Shared ? "shared" : "personal"; o.Port = Known.Port; try { if (Known.Shared) o.Name = new Uri(Known.Url).Host; } catch (Exception) { } Use(); return; }
                o.Desktop = File.Exists(Path.Combine(Places.Desktop, "CYPHER-Risk.lnk"));
                Work();
            };
        }

        void Return()
        {
            Page(Return, 3, L.T("Go back to " + movedFrom, "Revenir à " + movedFrom), L.T("CYPHER-Risk runs in Linux again, as before the move.", "CYPHER-Risk fonctionne de nouveau dans Linux, comme avant le déplacement."), L.T("Go back", "Revenir"), Work);
            Say(L.T("What you added or changed on Windows since the move will not be there.", "Ce que vous avez ajouté ou changé sous Windows depuis le déplacement n’y sera pas."), 0, false, true);
            y += 10;
            Say(L.T("It is not lost: it stays in this folder.", "Ce n’est pas perdu : tout reste dans ce dossier."), 0, false, false);
            Say(Home, 0, true, false);
            y += 10;
            Say(L.T("CYPHER-Risk will again work only while " + movedFrom + " is open.", "CYPHER-Risk ne fonctionnera de nouveau que lorsque " + movedFrom + " est ouvert."), 0, false, false);
        }

        void Remove()
        {
            Page(Remove, 3, L.T("Remove CYPHER-Risk", "Désinstaller CYPHER-Risk"), L.T("The program, its service and its shortcuts are removed.", "Le programme, son service et ses raccourcis sont retirés."), L.T("Remove", "Désinstaller"), Work);
            back.Enabled = false;
            Say(L.T("Your registers, accounts, settings and backups are in:", "Vos registres, comptes, paramètres et sauvegardes sont dans :"), 0, false, false);
            Say(Home, 0, false, true);
            y += 14;
            RadioButton keep = Put(new RadioButton { Checked = true, Font = new Font(Font, FontStyle.Bold), Text = L.T("&Keep my data (recommended)", "&Conserver mes données (conseillé)") }, 0, 480, 24);
            Say(L.T("If you install CYPHER-Risk again, you find everything as it was.", "Si vous réinstallez CYPHER-Risk, vous retrouverez tout comme avant."), 20, true, false);
            y += 10;
            RadioButton all = Put(new RadioButton { Font = new Font(Font, FontStyle.Bold), Text = L.T("&Delete my data as well", "&Supprimer aussi mes données") }, 0, 480, 24);
            Say(L.T("Everything is deleted for good, including the backups in this folder. This cannot be undone.", "Tout est supprimé définitivement, y compris les sauvegardes de ce dossier. C’est irréversible."), 20, true, false);
            y += 6;
            CheckBox sure = Put(new CheckBox { Text = L.T("I understand that my data &will be lost", "J’ai compris que mes données seront &perdues"), Visible = false }, 20, 460, 24);
            EventHandler h = delegate { sure.Visible = all.Checked; o.DeleteData = all.Checked && sure.Checked; next.Enabled = keep.Checked || sure.Checked; };
            all.CheckedChanged += h;
            sure.CheckedChanged += h;
        }

        void Work()
        {
            bool removing = o.Action != "install";
            Page(Work, 3, o.Action == "back" ? L.T("Going back to " + movedFrom, "Retour à " + movedFrom) : removing ? L.T("Removing CYPHER-Risk", "Désinstallation de CYPHER-Risk") : L.T("Installing CYPHER-Risk", "Installation de CYPHER-Risk"), L.T("This usually takes less than a minute.", "Cela prend en général moins d’une minute."), L.T("Next >", "Suivant >"), null);
            back.Visible = next.Visible = false;
            cancel.Enabled = !removing;
            y = 30;
            Label what = Say(L.T("Getting ready", "Préparation"), 0, false, false);
            y += 6;
            ProgressBar p = Put(new ProgressBar { Maximum = 100 }, 0, 480, 20);
            engine.Cancelled = false;
            engine.Progress = delegate(int n, string t)
            {
                BeginInvoke(new Action(delegate
                {
                    if (what.IsDisposed) return;
                    if (t != null) what.Text = t;
                    if (n < 0) { p.Style = ProgressBarStyle.Marquee; cancel.Enabled = false; }
                    else p.Value = Math.Min(100, n);
                    if (n >= 60) cancel.Enabled = false;
                }));
            };
            if (Program.Screens != null) return;
            working = true;
            BackgroundWorker w = new BackgroundWorker();
            w.DoWork += delegate { if (o.Action == "back") engine.Back(); else if (removing) engine.Uninstall(); else engine.Install(); };
            w.RunWorkerCompleted += delegate(object s, RunWorkerCompletedEventArgs e)
            {
                working = false;
                SetupError x = e.Error as SetupError;
                if (e.Error != null) Failure(x ?? new SetupError(510, e.Error.Message, "", ""));
                else Finished();
            };
            w.RunWorkerAsync();
        }

        void Finished()
        {
            done = true;
            Result = 0;
            bool removed = o.Action == "uninstall";
            if (o.Action == "back")
            {
                Page(Finished, 4, L.T("CYPHER-Risk runs in " + movedFrom + " again", "CYPHER-Risk fonctionne de nouveau dans " + movedFrom), "", L.T("Finish", "Terminer"), Close);
                back.Visible = cancel.Visible = false;
                Set(next, 586, 13, 110, 30);
                Say(L.T("The address is the same: ", "L’adresse est la même : ") + engine.Url, 0, false, false);
                y += 10;
                Say(L.T("To move to Windows again, open \"CYPHER-Risk settings and repair\" in the Start menu.", "Pour repasser à Windows, ouvrez « Réglages et réparation de CYPHER-Risk » dans le menu Démarrer."), 0, false, false);
                return;
            }
            Page(Finished, 4, removed ? L.T("CYPHER-Risk was removed", "CYPHER-Risk est désinstallé") : L.T("CYPHER-Risk is ready", "CYPHER-Risk est prêt"),
                removed ? "" : L.T("It was started and it answers. It starts by itself with this computer.", "Il a été démarré et il répond. Il démarre tout seul avec cet ordinateur."), L.T("Finish", "Terminer"), Close);
            back.Visible = cancel.Visible = false;
            Set(next, 586, 13, 110, 30);
            if (removed)
            {
                Say(o.DeleteData ? L.T("The data was deleted as well.", "Les données ont aussi été supprimées.") : L.T("Your data is still in ", "Vos données sont toujours dans ") + Places.Home, 0, false, false);
                return;
            }
            Say(L.T("Address", "Adresse"), 0, true, false);
            Put(new TextBox { Text = engine.Url, ReadOnly = true, BorderStyle = BorderStyle.None, BackColor = Color.White, Font = new Font(Font.FontFamily, Font.Size * 1.33f, FontStyle.Bold), ForeColor = Blue }, 0, 480, 28);
            y += 8;
            if (engine.SetupCode != null)
            {
                Say(L.T("One-time code for the first page", "Code à usage unique pour la première page"), 0, true, false);
                Put(new TextBox { Text = engine.SetupCode, ReadOnly = true, BorderStyle = BorderStyle.None, BackColor = Color.White, Font = new Font("Consolas", Font.Size * 1.55f, FontStyle.Bold) }, 0, 480, 30);
                y += 8;
            }
            if (engine.Moved != null) { Say(engine.Moved, 0, false, true); y += 8; Say(engine.MovedNote, 0, false, false); }
            else Say(L.T("On the first page you create the administrator account. To learn the basics in a few minutes, open \"Learn\" in the menu.", "La première page crée le compte administrateur. Pour découvrir l’essentiel en quelques minutes, ouvrez « Apprendre » dans le menu."), 0, false, false);
            y += 14;
            CheckBox trust = null;
            if (engine.CanTrust)
            {
                trust = Put(new CheckBox { Text = L.T("&Trust its certificate on this computer (recommended)", "Faire &confiance à son certificat sur cet ordinateur (conseillé)"), Checked = true }, 0, 480, 24);
                Say(L.T("Without this, browsers here may refuse to open the page. Colleagues’ computers must trust it too, or use your organization’s certificate: see the guide.", "Sinon, les navigateurs d’ici peuvent refuser d’ouvrir la page. Les ordinateurs de vos collègues doivent aussi l’approuver, ou utilisez le certificat de votre organisation : voir le guide."), 20, true, false);
                y += 8;
            }
            CheckBox open = Put(new CheckBox { Text = L.T("&Open CYPHER-Risk now", "&Ouvrir CYPHER-Risk maintenant"), Checked = o.Open }, 0, 480, 24);
            onNext = delegate
            {
                if (trust != null && trust.Checked && !engine.Trust())
                    MessageBox.Show(this, L.T("CYPHER-Risk works, but Windows did not accept its certificate, so browsers may refuse the page. To try again, open \"CYPHER-Risk settings and repair\" and choose Repair.\n\n(CR-524)", "CYPHER-Risk fonctionne, mais Windows n’a pas accepté son certificat : les navigateurs peuvent refuser la page. Pour réessayer, ouvrez « Réglages et réparation de CYPHER-Risk » et choisissez Réparer.\n\n(CR-524)"), Text, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                // Through the desktop, so that the browser does not get the administrator rights of the setup.
                if (open.Checked) try { Process.Start(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), "\"" + Path.Combine(o.Dir, "CYPHER-Risk.exe") + "\""); } catch (Exception) { }
                Close();
            };
        }

        void Failure(SetupError x)
        {
            Result = x.Code;
            engine.Log("CR-" + x.Code + " " + x.Message + "\r\n" + x.Data2 + "\r\n" + x.Next);
            Page(delegate { }, 4, x.Code == 515 ? L.T("Cancelled", "Annulé") : o.Action == "back" ? L.T("CYPHER-Risk stays on Windows", "CYPHER-Risk reste sous Windows") : o.Action == "uninstall" ? L.T("Not removed completely", "Désinstallation incomplète") : L.T("CYPHER-Risk was not installed", "CYPHER-Risk n’a pas été installé"), "", L.T("Close", "Fermer"), Close);
            done = true;
            back.Visible = cancel.Visible = false;
            Set(next, 586, 13, 110, 30);
            string[] h = { L.T("What happened", "Ce qui s’est passé"), L.T("Your data", "Vos données"), L.T("What to do", "Que faire") }, t = { x.Message, x.Data2, x.Next };
            for (int i = 0; i < 3; i++) if (!string.IsNullOrEmpty(t[i])) { Say(h[i], 0, false, true); Say(t[i], 0, false, false); y += 10; }
            Say(L.T("Error code: CR-", "Code d’erreur : CR-") + x.Code, 0, true, false);
            y += 6;
            LinkLabel log = Put(new LinkLabel { Text = L.T("Open the installation log", "Ouvrir le journal d’installation"), LinkColor = Blue }, 0, 480, 22);
            log.LinkClicked += delegate { try { Process.Start(Path.Combine(Environment.SystemDirectory, "notepad.exe"), "\"" + engine.LogFile + "\""); } catch (Exception) { } };
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            base.OnFormClosing(e);
            if (done) return;
            if (working)
            {
                e.Cancel = true; // the setup stops at a safe point and puts everything back
                if (cancel.Enabled && MessageBox.Show(this, L.T("Stop the installation? Everything is put back as it was.", "Arrêter l’installation ? Tout est remis dans l’état d’avant."), Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes) { engine.Cancelled = true; cancel.Enabled = false; }
            }
            else if (e.CloseReason == CloseReason.UserClosing && MessageBox.Show(this, L.T("Close the setup? Nothing was changed.", "Fermer le programme d’installation ? Rien n’a été modifié."), Text, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.No) e.Cancel = true;
        }

#if TESTHOOKS
        /// <summary>A picture of each page, for tests and for the guides. Nothing is installed.</summary>
        public void SaveScreens(string folder)
        {
            Directory.CreateDirectory(folder);
            StartPosition = FormStartPosition.Manual;
            Location = new Point(-4000, 0);
            ShowInTaskbar = false;
            Show();
            int n = 0;
            Action<string> save = delegate(string name)
            {
                Application.DoEvents();
                using (Bitmap b = new Bitmap(Width, Height)) { DrawToBitmap(b, new Rectangle(0, 0, Width, Height)); b.Save(Path.Combine(folder, (++n).ToString("00") + "-" + name + ".png")); }
            };
            o.Dir = @"C:\Program Files\CYPHER-Risk";
            o.Name = "risk.example.com";
            Welcome(); save("welcome");
            Licence(); save("licence");
            linuxes = new[] { "Ubuntu", "Debian" };
            linuxInUse = "Ubuntu";
            Source(); save("source");
            linuxInUse = null;
            Source(); save("source-none");
            Use(); save("use");
            o.Mode = "shared"; o.Name = "risk.example.com"; o.Port = 443; o.Https = "pfx"; o.Pfx = @"C:\certs\risk.pfx";
            Use(); save("use-shared");
            Where(); save("folder");
            Work(); engine.Progress(82, L.T("Starting CYPHER-Risk", "Démarrage de CYPHER-Risk")); save("progress");
            engine.Url = "https://risk.example.com"; engine.SetupCode = "7KQ2-M9XA-4TRD"; engine.CanTrust = true;
            Finished(); save("finished");
            engine.CanTrust = false;
            engine.Url = "https://localhost:4380"; engine.SetupCode = null;
            engine.Moved = L.T("41 tables, 12,480 rows and 15 files were copied from Ubuntu and compared: all identical.", "41 tables, 12 480 lignes et 15 fichiers ont été copiés depuis Ubuntu et comparés : tout est identique.");
            engine.MovedNote = L.T("CYPHER-Risk in Ubuntu is switched off; its files stay there. You no longer need to keep Ubuntu open. To return: \"CYPHER-Risk settings and repair\".", "CYPHER-Risk dans Ubuntu est désactivé ; ses fichiers y restent. Vous n’avez plus besoin de garder Ubuntu ouvert. Pour y revenir : « Réglages et réparation de CYPHER-Risk ».");
            Finished(); save("finished-moved");
            Failure(new SetupError(512, L.T("The new version did not start. Port 443 is already in use, perhaps by another copy of CYPHER-Risk or a web server. (CR-101)", "La nouvelle version n’a pas démarré. Le port 443 est déjà utilisé, peut-être par une autre copie de CYPHER-Risk ou un serveur web. (CR-101)"), L.T("Version 0.2.0 was put back, with your data and settings as they were before, and it is running.", "La version 0.2.0 a été remise en place, avec vos données et vos paramètres d’avant, et elle fonctionne."), L.T("Close the other program, then try again.", "Fermez l’autre programme, puis réessayez."))); save("failure");
            now = new Earlier { Version = "0.1.0", Dir = o.Dir };
            Maintain(); save("update");
            now.Version = Engine.Version;
            linuxInUse = "Ubuntu";
            Maintain(); save("maintain-bring");
            movedFrom = "Ubuntu";
            Maintain(); save("maintain");
            o.Action = "back"; Return(); save("return"); o.Action = "install";
            o.Action = "uninstall"; Remove(); save("remove");
            done = true;
            Close();
        }
#endif
    }
}
