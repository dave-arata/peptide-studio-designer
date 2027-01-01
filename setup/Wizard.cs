// Classic, per-user WinForms wizard. Both front ends share the installer,
// release stamp, recovery path, file allowlist and per-account setup mutex.
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Threading;
using System.Windows.Forms;

namespace PeptideSetup {
internal sealed class Wizard : Form {
    enum Step { Welcome, Options, Ready, Working, Finish }
    readonly Install app;
    readonly bool rehearsal;
    readonly Panel book=new Panel(), sheet=new Panel(), art=new Panel(), header=new Panel();
    readonly Label big=new Label(), intro=new Label(), hint=new Label(), top=new Label(), sub=new Label();
    readonly Label info=new Label(), caption=new Label(), action=new Label(), state=new Label();
    readonly TextBox location=new TextBox();
    readonly ProgressBar bar=new ProgressBar();
    readonly CheckBox start=new CheckBox();
    readonly Button back=new Button(),next=new Button(),cancel=new Button();
    readonly RadioButton[] options=new RadioButton[5];
    readonly string[] commands={"install","check","verify","rollback","remove"};
    readonly string[] verbs={"Install","Check","Verify","Roll back","Uninstall"};
    Step page;
    int selected,last;
    bool success;
    string result;

    static void Put(Control parent,Control item,int x,int y,int w,int h) {
        item.SetBounds(x,y,w,h);
        if(item is Label)((Label)item).UseMnemonic=false;
        parent.Controls.Add(item);
    }
    static void Rule(Control parent,int y) {
        Put(parent,new Label {BorderStyle=BorderStyle.Fixed3D},0,y,550,2);
    }
    internal Wizard(string root) {
        rehearsal=root!=null;
        app=new Install(root,Progress);
        Text="Peptide Studio Setup Wizard";
        Font=new Font("Tahoma",9);
        AutoScaleDimensions=new SizeF(96,96);
        AutoScaleMode=AutoScaleMode.Dpi;
        Icon=Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        FormBorderStyle=FormBorderStyle.FixedDialog;
        MaximizeBox=false;
        StartPosition=FormStartPosition.CenterScreen;
        ClientSize=new Size(550,414);
        Put(this,book,0,0,550,359);
        book.BackColor=Color.White;book.ForeColor=Color.Black;
        Put(book,art,0,0,158,359);
        art.Paint+=Watermark;
        Put(book,big,180,25,353,74);
        big.Font=new Font("Tahoma",14,FontStyle.Bold);
        Put(book,intro,182,105,343,150);
        Put(book,start,182,258,344,26);
        start.Text="&Launch Peptide Studio";
        Put(book,hint,182,294,346,59);
        Put(this,sheet,0,0,550,359);
        Put(sheet,header,0,0,550,66);
        header.BackColor=Color.White;header.ForeColor=Color.Black;
        Put(header,top,21,11,440,21);
        top.Font=new Font(Font,FontStyle.Bold);
        Put(header,sub,37,33,448,29);
        Put(header,new PictureBox{Image=Icon.ToBitmap(),SizeMode=PictureBoxSizeMode.Zoom},491,11,43,43);
        Rule(sheet,66);
        for(int i=0;i<options.Length;i++){
            int n=i;
            var option=new RadioButton();
            Put(sheet,option,39,85+31*i,478,27);
            option.CheckedChanged+=delegate{if(option.Checked){selected=n; Describe();}};
            options[i]=option;
        }
        Put(sheet,info,42,254,466,97);
        Put(sheet,action,37,92,475,100);
        Put(sheet,caption,37,197,472,24);
        Put(sheet,location,37,222,477,54);
        location.ReadOnly=true;
        location.Multiline=true;
        location.ScrollBars=ScrollBars.Vertical;
        location.AccessibleName="Setup location";
        Put(sheet,bar,37,159,476,24);
        Put(sheet,state,37,288,478,65);
        state.AccessibleName="Setup status";
        Rule(this,359);
        Put(this,back,266,374,84,27);
        Put(this,next,350,374,84,27);
        Put(this,cancel,448,374,84,27);
        back.Text="< &Back"; cancel.Text="Cancel";
        back.Click+=delegate{ShowStep(page==Step.Options?Step.Welcome:Step.Options);};
        cancel.Click+=delegate{Close();};
        next.Click+=delegate{Advance();};
        FormClosing+=delegate(object s,FormClosingEventArgs e){e.Cancel=page==Step.Working;};
        CancelButton=cancel;AcceptButton=next;
        RefreshOptions();
        ShowStep(Step.Welcome);
    }

    void Watermark(object sender,PaintEventArgs e) {
        var g=e.Graphics;
        g.SmoothingMode=SmoothingMode.AntiAlias;
        g.ScaleTransform(art.Width/158f,art.Height/359f);
        using(var bg=new LinearGradientBrush(new Rectangle(0,0,158,359),Color.FromArgb(14,43,90),Color.FromArgb(0,117,129),75f))
            g.FillRectangle(bg,0,0,158,359);
        var pts=new[]{new Point(-10,218),new Point(39,183),new Point(103,213),new Point(121,275),
            new Point(65,317),new Point(7,290),new Point(153,174),new Point(182,304),new Point(74,377),
            new Point(28,122),new Point(91,80),new Point(147,108),new Point(85,10),new Point(-8,54)};
        int[] edges={0,1,1,2,2,3,3,4,4,5,5,0,2,6,3,7,4,8,1,9,9,10,10,11,11,6,10,12,9,13};
        using(var line=new Pen(Color.FromArgb(117,138,232,228),5f))
            for(int i=0;i<edges.Length;i+=2)g.DrawLine(line,pts[edges[i]],pts[edges[i+1]]);
        for(int i=0;i<pts.Length;i++){
            int r=i==2?20:(i==4?15:10);
            var p=pts[i];var box=new Rectangle(p.X-r,p.Y-r,r*2,r*2);
            using(var b=new LinearGradientBrush(box,Color.White,Color.FromArgb(10,128,144),62f))
                g.FillEllipse(b,box);
        }
        using(var mark=Icon.ToBitmap())g.DrawImage(mark,25,27,62,62);
    }
    void RefreshOptions() {
        app.Refresh();
        verbs[0]=app.Present?"Repair":"Install";
        options[0].Text=app.Present?"&Repair Peptide Studio "+Build.Id:"&Install Peptide Studio for this Windows account";
        options[1].Text="&Check this setup file without installing";
        options[2].Text="&Verify the installed files";
        options[3].Text="Roll &back to "+(app.Previous??"an earlier version");
        options[4].Text="&Uninstall Peptide Studio "+Build.Id;
        options[2].Enabled=options[4].Enabled=app.Present;
        options[3].Enabled=app.Present&&app.Previous!=null&&app.Active==Build.Id;
        if(!options[selected].Enabled)selected=0;
        options[selected].Checked=true;
        Describe();
    }
    void Describe() {
        info.Text=new[]{
            (app.Present?"Restore the files for this version and update both shortcuts.":"Add one shortcut to the desktop and one to the Start menu.")+
            " Setup needs "+(app.Bytes/1048576+65)+" MiB free. Your data and older versions stay in place.",
            "Check all "+app.Count+" files in this installer. This step makes no changes to your installation.",
            "Compare the installed files with the copy in this wizard. If a file is missing or damaged, choose Repair afterward.",
            "Point both shortcuts at the earlier version. Saved projects keep their current format.",
            "Remove this version and its active shortcuts. Keep personal projects, charts, settings, compute tools and other versions."
        }[selected];
    }
    void ShowStep(Step value) {
        page=value;
        bool welcome=page==Step.Welcome,finish=page==Step.Finish,choose=page==Step.Options,
             busy=page==Step.Working,ready=page==Step.Ready;
        book.Visible=welcome||finish;
        sheet.Visible=!welcome&&!finish;
        back.Enabled=choose||ready||(finish&&!success);
        cancel.Enabled=!busy&&!finish;
        next.Enabled=!busy;
        next.Text=finish?"&Finish":ready?"&"+verbs[selected]:"&Next >";
        start.Visible=finish&&success&&selected==0;
        start.Checked=false;
        if(welcome){
            big.Text="Welcome to the Peptide Studio Setup Wizard";
            intro.Text="This wizard will help you install or maintain Peptide Studio "+Build.Id+" for your Windows account.\r\n\r\nDesigner, Investigator, Campaigns and Compute Scheduler share one workspace.\r\n\r\nThis Windows release candidate is unsigned.";
            hint.Text="Click Next to continue, or Cancel to exit Setup.";
        } else if(finish) {
            big.Text=success?"Completing the Peptide Studio Setup Wizard":"Setup could not finish";
            intro.Text=result;
            hint.Text=success?"Click Finish to exit Setup.":"Click Back to choose another action, or Finish to exit.";
        } else {
            foreach(var opt in options)opt.Visible=choose;
            info.Visible=choose;
            caption.Visible=location.Visible=ready;
            state.Visible=action.Visible=!choose;
            bar.Visible=busy;
            action.Height=busy?48:100;
            if(choose){
                RefreshOptions();
                top.Text="Choose a setup action";
                sub.Text="Select what you would like the wizard to do.";
            } else if(ready) {
                top.Text="Ready to "+verbs[selected].ToLowerInvariant()+" Peptide Studio";
                sub.Text="Review your choices before continuing.";
                action.Text=options[selected].Text.Replace("&","")+"\r\n\r\n"+info.Text;
                caption.Text=selected==1?"Setup file":"Installation folder";
                location.Text=selected==1?Application.ExecutablePath:app.DirectoryName;
                location.SelectionLength=0;
                state.Text="Click "+verbs[selected]+" to continue or Back to change your selection.";
                if(selected==0)state.Text+=" Optional compute environments are installed separately.";
            } else {
                top.Text=new[]{"Setting up Peptide Studio","Checking setup contents","Verifying installed files","Restoring shortcuts","Removing Peptide Studio"}[selected];
                sub.Text="Please wait while the wizard completes this step.";
                action.Text="Peptide Studio "+Build.Id;
                state.Text="Preparing files…";
                bar.Value=0;
            }
        }
        if(!busy)ActiveControl=choose?(Control)options[selected]:next;
    }
    void Advance() {
        switch(page) {
        case Step.Welcome: ShowStep(Step.Options);break;
        case Step.Options: ShowStep(Step.Ready);break;
        case Step.Ready:
            if(selected==4&&MessageBox.Show(this,"Remove Peptide Studio "+Build.Id+" for this account?","Confirm removal",
                MessageBoxButtons.YesNo,MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
            RunSelected();
            break;
        case Step.Finish:
            if(success&&selected==0&&start.Checked&&!rehearsal){
                try{ Process.Start(new ProcessStartInfo(app.Executable){WorkingDirectory=app.DirectoryName}); }
                catch(Exception e){MessageBox.Show(this,e.Message,"Peptide Studio",MessageBoxButtons.OK,MessageBoxIcon.Warning);return;}
            }
            Close();break;
        }
    }
    void Progress(int percent,string text) {
        if(percent==last)return;
        last=percent;
        BeginInvoke((Action)delegate{bar.Value=percent;state.Text=text+"   "+percent+"%";});
    }
    void RunSelected() {
        string command=commands[selected];
        ShowStep(Step.Working);last=-1;
        var worker=new Thread(new ThreadStart(delegate{
            string message;
            bool ok=false;
            try{message=app.Run(command);ok=true;}
            catch(Exception e){message=e.Message;}
            BeginInvoke((Action)delegate{
                success=ok;result=message;
                ShowStep(Step.Finish);
                if(message.Length>220&&!rehearsal)
                    MessageBox.Show(this,message,"Peptide Studio",MessageBoxButtons.OK,ok?MessageBoxIcon.Information:MessageBoxIcon.Warning);
            });
        }));
        worker.SetApartmentState(ApartmentState.STA);
        worker.Start();
    }
    void Snapshot(string root,string name,Step expected) {
        if(page!=expected)throw new InvalidOperationException("Unexpected wizard step.");
        Update();
        using(var bmp=new Bitmap(Width,Height)){
            DrawToBitmap(bmp,new Rectangle(0,0,Width,Height));
            bmp.Save(Path.Combine(root,name+".png"),System.Drawing.Imaging.ImageFormat.Png);
        }
    }
    internal void Exercise(string root,bool install) {
        if(!rehearsal)throw new InvalidOperationException("Isolated profile required.");
        ShowInTaskbar=false;Opacity=0;Show();
        Snapshot(root,"preview",Step.Welcome);
        if(!install)return;
        next.PerformClick();
        Snapshot(root,"options",Step.Options);
        if(!options[0].Checked||options[4].Enabled)throw new InvalidDataException("Expected a new installation.");
        options[1].Checked=true;
        next.PerformClick();
        if(!next.Text.Contains("Check"))throw new InvalidDataException("Missing setup choice.");
        back.PerformClick();
        if(!options[1].Checked)throw new InvalidDataException("Last action was lost.");
        back.PerformClick();
        next.PerformClick();options[0].Checked=true;
        next.PerformClick();
        Snapshot(root,"ready",Step.Ready);
        next.PerformClick();
        if(page!=Step.Working||back.Enabled||cancel.Enabled||next.Enabled)throw new InvalidOperationException("Wizard did not disable navigation.");
        while(page==Step.Working){ Application.DoEvents();Thread.Sleep(30); }
        if(!success||!start.Visible||start.Checked)throw new InvalidDataException(result);
        Snapshot(root,"finish",Step.Finish);
        next.PerformClick();
        if(Visible)throw new InvalidOperationException("Finish did not close the wizard.");
    }
}
}
