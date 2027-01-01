using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace PeptideSetup {
internal sealed class Window : Form {
    readonly Label status=new Label(), title=new Label(), detail=new Label(), installed=new Label();
    readonly ProgressBar progress=new ProgressBar();
    readonly Button next=new Button(), close=new Button(), folder=new Button();
    readonly ComboBox choice=new ComboBox();
    readonly Install app;
    bool working;
    int last=-1;
    readonly string[] commands={"install","verify","rollback","remove","check"};
    Color teal=Color.FromArgb(0,101,96);
    Window(string sandbox=null) {
        app=new Install(sandbox,ShowProgress);
        Text="Peptide Studio Setup";
        Font=new Font("Segoe UI",10);
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        StartPosition=FormStartPosition.CenterScreen;
        FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=false;
        BackColor=Color.White;
        ForeColor=Color.FromArgb(22,49,60);
        AutoScaleDimensions=new SizeF(96,96);
        AutoScaleMode=AutoScaleMode.Dpi;
        ClientSize=new Size(568,434);
        var head=new Panel{BackColor=ForeColor,Bounds=new Rectangle(0,0,568,74)};
        head.Controls.Add(new PictureBox{Image=Icon.ToBitmap(),Bounds=new Rectangle(23,19,36,36),SizeMode=PictureBoxSizeMode.Zoom});
        head.Controls.Add(new Label {Text="Peptide Studio",Bounds=new Rectangle(70,9,410,32),ForeColor=Color.White,Font=new Font("Segoe UI",16,FontStyle.Bold)});
        head.Controls.Add(new Label {Text="Release candidate   /   Designer "+Build.Id+"    ·    Investigator "+Build.Investigator,Bounds=new Rectangle(72,43,482,24),ForeColor=Color.FromArgb(199,223,224)});
        Controls.Add(head);
        installed.SetBounds(24,90,524,24);
        choice.SetBounds(24,121,520,29);
        choice.DropDownStyle=ComboBoxStyle.DropDownList;
        choice.AccessibleName="Setup action";
        title.SetBounds(24,166,520,26);
        title.Font=new Font("Segoe UI",11,FontStyle.Bold);
        detail.SetBounds(24,196,520,69);
        progress.SetBounds(24,270,520,9);
        status.SetBounds(24,293,520,75);
        status.AccessibleName="Setup status";
        status.AutoEllipsis=true;
        status.UseMnemonic=detail.UseMnemonic=false;
        folder.SetBounds(24,378,140,34);
        folder.Text="Open &tools folder";
        next.SetBounds(298,378,142,34);
        next.BackColor=teal;
        next.ForeColor=Color.White;
        next.FlatStyle=FlatStyle.Flat;
        close.SetBounds(450,378,95,34);
        close.Text="&Close";
        Controls.AddRange(new Control[]{installed,choice,title,detail,progress,status,folder,next,close});
        choice.SelectedIndexChanged+=delegate { if(choice.SelectedIndex>=0)Explain(); };
        close.Click+=delegate { Close(); };
        folder.Click+=delegate {
            var p=Path.Combine(app.DirectoryName,@"resources\compute-kit");
            if(Directory.Exists(p)) Process.Start("explorer.exe","\""+p+"\"");
        };
        next.Click+=delegate { Perform(); };
        FormClosing+=delegate(object s,FormClosingEventArgs e){ e.Cancel=working; };
        CancelButton=close;
        AcceptButton=next;
        Config();
    }
    void Config() {
        installed.Text=app.Active==null?"No active shortcut":"Current shortcut     "+app.Active;
        folder.Visible=Directory.Exists(Path.Combine(app.DirectoryName,@"resources\compute-kit"));
        choice.Items.Clear();
        choice.Items.AddRange(new object[]{app.Present?"Repair this version":"Install for this Windows account",
            "Verify installed files","Roll back to the previous build","Uninstall this version","Check this setup file"});
        choice.SelectedIndex=0;
    }
    void Explain() {
        int i=choice.SelectedIndex;
        title.Text=new[]{"One app, one desktop shortcut","Check every installed file","Return to "+(app.Previous??"an earlier build"),
            "Remove Peptide Studio "+Build.Id,"Verify the offline package"}[i];
        detail.Text=new[]{
            "Designer, Investigator, Compute Scheduler and Campaigns work in one window. Setup needs "+(app.Bytes/1048576+65)+" MiB free. Compute packages are optional and installed separately from the tools folder.",
            "Compare the installed app with the file list in this setup. This check leaves your projects and settings alone.",
            app.Previous==null?"No compatible earlier build is installed.":"Switch both shortcuts to the earlier version. Project formats stay as saved. Close this version before continuing.",
            "Remove this version and its active shortcuts. Keep projects, charts, settings, local compute packages and other builds.",
            "Check the size and SHA-256 of each file before installing. This checks file integrity. This local candidate is unsigned."
        }[i];
        next.Text=new[]{app.Present?"&Repair":"&Install","&Verify","&Roll back","&Uninstall","&Check"}[i];
        next.Enabled=i==0 || i==4 || (app.Present && (i!=2 || (app.Previous!=null && app.Active==Build.Id)));
        status.Text="";progress.Value=0;
    }
    void ShowProgress(int percent,string message) {
        if(percent==last)return;
        last=percent;
        BeginInvoke((Action)delegate{progress.Value=percent;status.Text=message+"   "+percent+"%";});
    }
    void Perform() {
        string command=commands[choice.SelectedIndex];
        if(command=="remove" && MessageBox.Show(this,"Remove just this version? Your research data and compute environments will be kept.",
            "Uninstall Peptide Studio",MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
        working=true;last=-1;
        choice.Enabled=close.Enabled=folder.Enabled=next.Enabled=false;
        progress.Value=0;status.Text="Checking the installation…";
        var thread=new Thread(new ThreadStart(delegate{
            string msg;
            bool ok=false;
            try { msg=app.Run(command);ok=true; }
            catch(Exception e) { msg=e.Message; }
            BeginInvoke((Action)delegate{
                working=false;
                choice.Enabled=close.Enabled=folder.Enabled=next.Enabled=true;
                if(ok)Config();
                progress.Value=ok?100:0;
                status.Text=msg;
                if(!ok || msg.Length>170)MessageBox.Show(this,msg,"Peptide Studio",MessageBoxButtons.OK,ok?MessageBoxIcon.Information:MessageBoxIcon.Warning);
                close.Focus();
            });
        }));
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    [STAThread]
    static int Main(string[] args) {
        string report=null;
        try {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            if(args.Length==0) {
#if CLASSIC_WIZARD
                Application.Run(new Wizard(null));
#else
                Application.Run(new Window());
#endif
                return 0;
            }
            bool isolated=args.Length==3&&args[0]=="--rehearse";
            string root=null, code=isolated?args[2]:args[0].TrimStart('-');
            if(isolated) {
                // A rehearsal can only operate on this account's fresh temp fixture.
                if(!Regex.IsMatch(args[1],@"^ps-setup-test-[a-f0-9]{32}$"))return 2;
                root=Path.Combine(Path.GetTempPath(),args[1]);
                if(!Directory.Exists(root)||(File.GetAttributes(root)&FileAttributes.ReparsePoint)!=0 ||
                    File.ReadAllText(Path.Combine(root,".fixture"))!=args[1])return 2;
                report=Path.Combine(root,"result.txt");
                if(File.Exists(report))File.Delete(report);
            } else if(args.Length!=1 || (code!="verify"&&code!="check"&&code!="install"))return 2;
#if CLASSIC_WIZARD
            if(isolated&&(code=="preview"||code=="wizard-test")) {
                using(var form=new Wizard(root)) form.Exercise(root,code=="wizard-test");
                File.WriteAllText(report,code=="wizard-test"?"WIZARD_OK":"Setup preview captured.");
                return 0;
            }
#else
            if(isolated&&code=="preview") {
                using(var form=new Window(root)) {
                    form.ShowInTaskbar=false;
                    form.Opacity=0;
                    form.Show();
                    form.Update();
                    using(var bmp=new Bitmap(form.Width,form.Height)) {
                        form.DrawToBitmap(bmp,new Rectangle(0,0,form.Width,form.Height));
                        if(bmp.GetPixel(15,52).GetBrightness()>0.65)throw new InvalidDataException("Setup window was not rendered.");
                        bmp.Save(Path.Combine(root,"preview.png"),System.Drawing.Imaging.ImageFormat.Png);
                    }
                }
                File.WriteAllText(report,"Setup preview captured.");
                return 0;
            }
#endif
            var app=new Install(root,(n,s)=>{});
            if(isolated && (code=="space"||code=="stop"||code=="link")) { app.Simulate=code;code="install"; }
            string result=app.Run(code);
            if(report!=null)File.WriteAllText(report,result);
            return 0;
        } catch(Exception e) {
            if(report!=null)File.WriteAllText(report,e.Message);
            else if(args.Length==0)MessageBox.Show(e.Message,"Peptide Studio Setup",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
}
