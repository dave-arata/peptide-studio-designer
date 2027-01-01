// Windows .NET Framework 4.x per-user setup. The two embedded resources are
// generated from the same isolated file allowlist as the development installer.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace PeptideSetup {
internal sealed class Install {
    internal const string Product = "Peptide Studio - Designer";
    const string Program = Product + ".exe", Stamp = ".peptide-studio-release";
    readonly string home, destination;
    readonly string[] links;
    readonly Action<int,string> progress;
    readonly Dictionary<string,Item> files = new Dictionary<string,Item>(StringComparer.OrdinalIgnoreCase);
    internal long Bytes;
    static readonly StringComparer Ignore = StringComparer.OrdinalIgnoreCase;
    static readonly Regex VersionName = new Regex(@"^[0-9]+\.[0-9]+\.[0-9]+(-next)?$");
    internal string Executable { get { return Path.Combine(destination,Program); } }
    internal string DirectoryName { get { return destination; } }
    internal string Previous { get; private set; }
    internal string Active { get; private set; }
    internal int Count { get { return files.Count; } }
    internal bool Present { get { return Directory.Exists(destination); } }
    readonly bool rehearsal;
    readonly string lockName;
    internal string Simulate;
    internal string Recovery;
    static string Token() { return Guid.NewGuid().ToString("N").Substring(0,10); }
    sealed class Item {
        public string Hash;
        public long Length;
    }
    static void Require(bool ok,string message) { if(!ok) throw new InvalidDataException(message); }
    static Stream Resource(string id) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(id); }
    static string Digest(Stream source) {
        using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(source)).Replace("-","").ToLowerInvariant();
    }
    static bool Same(string a,string b) { return Ignore.Equals(a,b); }
    static void NoLink(string path) {
        try {
            Require((File.GetAttributes(path) & FileAttributes.ReparsePoint)==0,
                    "Setup cannot change a linked directory or file. Check "+path);
        } catch(FileNotFoundException) {} catch(DirectoryNotFoundException) {}
    }
    static void Direct(string path) {
        for(var p=Path.GetFullPath(path);!String.IsNullOrEmpty(p);p=Path.GetDirectoryName(p)) NoLink(p);
    }
    // All manifest paths are relative, with exactly one spelling per file.
    static string Under(string root,string relative) {
        var parts=relative.Split('/');
        Require(parts.All(p=>p.Length!=0 && p!="." && p!=".." && p.TrimEnd(' ','.')==p &&
            p.IndexOfAny(Path.GetInvalidFileNameChars())<0),"Invalid setup file name.");
        string target=Path.GetFullPath(Path.Combine(root,relative.Replace('/','\\')));
        Require(target.StartsWith(root+"\\",StringComparison.OrdinalIgnoreCase),"Unexpected path in setup.");
        return target;
    }
    static Version Number(string id) { return new Version(id.Replace("-next","")); }
    internal Install(string sandbox,Action<int,string> onProgress) {
        progress=onProgress;
        rehearsal=sandbox!=null;
        lockName=@"Local\PeptideStudio-Setup-"+(rehearsal?Path.GetFileName(sandbox):
            System.Security.Principal.WindowsIdentity.GetCurrent().User.Value);
        string local = rehearsal ? Path.Combine(sandbox,"LocalAppData") :
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        home=Path.GetFullPath(Path.Combine(local,"Programs","Peptide Studio Designer"));
        destination=Path.Combine(home,Build.Id);
        links=new[]{Environment.SpecialFolder.DesktopDirectory,Environment.SpecialFolder.Programs}
            .Select(x=>Path.Combine(rehearsal?Path.Combine(sandbox,x==Environment.SpecialFolder.Programs?"Programs":"Desktop"):
                    Environment.GetFolderPath(x),"Peptide Studio.lnk")).ToArray();
        Direct(home);
        using(var stream=Resource("manifest"))Require(Digest(stream)==Build.Digest,"Setup manifest checksum failed.");
        using(var reader=new StreamReader(Resource("manifest"),Encoding.ASCII)) {
            string line;
            while((line=reader.ReadLine())!=null) {
                string[] cols=line.Split('\t');
                Require(cols.Length==3 && Regex.IsMatch(cols[0],"^[0-9a-f]{64}$"),"Invalid setup manifest.");
                Under(destination,cols[2]);
                var entry=new Item {Hash=cols[0],Length=long.Parse(cols[1])};
                Require(entry.Length>=0,"Invalid file length.");
                files.Add(cols[2],entry);
                Bytes=checked(Bytes+entry.Length);
            }
        }
        Require(files.ContainsKey(Program)&&files.ContainsKey("resources/app/main.cjs")&&
                files.ContainsKey("resources/app/peptide.ico"),"Incomplete release.");
        Refresh();
    }
    bool Valid(string id) {
        try {
            if(String.IsNullOrEmpty(id)||!VersionName.IsMatch(id))return false;
            string root=Path.Combine(home,id);
            foreach(string file in new[]{Program,"resources.pak","icudtl.dat","v8_context_snapshot.bin","locales/en-US.pak",
                    "resources/app/main.cjs","resources/app/preload.cjs","resources/app/index.html",
                    "resources/app/app.js","resources/app/ui.css","resources/app/peptide.ico",
                    "resources/app/node_modules/three/build/three.module.js",
                    "resources/app/node_modules/three/build/three.core.js","resources/app/package.json"}) {
                string path=Under(root,file);
                Direct(path);
                if(!File.Exists(path)||new FileInfo(path).Length==0)return false;
            }
            var meta=new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(
                File.ReadAllText(Under(root,"resources/app/package.json")));
            return (string)meta["name"]=="peptide-studio-designer" && (string)meta["productName"]==Product &&
                (string)meta["main"]=="main.cjs" && (string)meta["version"]==id.Replace("-next","");
        } catch(Exception) { return false; }
    }
    static dynamic Shell() { return Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")); }
    string Target(string link) {
        NoLink(link);
        if(!File.Exists(link))return null;
        dynamic l=Shell().CreateShortcut(link);
        string path=l.TargetPath;
        Require(!String.IsNullOrWhiteSpace(path) && String.IsNullOrEmpty((string)l.Arguments),
            "Preserve the custom shortcut first. "+link);
        var folder=Path.GetDirectoryName(path);
        var id=Path.GetFileName(folder);
        Require(Same(Path.GetFileName(path),Program)&&Same(Path.GetDirectoryName(folder),home)&&VersionName.IsMatch(id)
            && (id==Build.Id||Valid(id)),"Unrecognized Peptide Studio shortcut. "+link);
        return id;
    }
    internal void Refresh() {
        Active=Target(links[0])??Target(links[1]);
        var ids=Directory.Exists(home)?Directory.GetDirectories(home).Select(path=>Path.GetFileName(path))
            .Where(id=>VersionName.IsMatch(id)&&Number(id)<Number(Build.Id)&&Valid(id)).ToList():new List<string>();
        Previous=ids.OrderByDescending(Number).ThenByDescending(id=>id.EndsWith("-next")).FirstOrDefault();
        string pin=Path.Combine(destination,".previous");
        NoLink(destination); NoLink(pin);
        if(File.Exists(pin)) {
            var prior=File.ReadAllText(pin).Trim();
            if(VersionName.IsMatch(prior))Previous=ids.Contains(prior)?prior:null;
        }
    }
    static bool Matches(string path,Item item) {
        NoLink(path);
        if(!File.Exists(path)||new FileInfo(path).Length!=item.Length)return false;
        using(var input=File.OpenRead(path))return Digest(input)==item.Hash;
    }
    void Report(long done,string what) { progress((int)Math.Min(100,done*100/Math.Max(1,Bytes)),what); }
    void Verify(string root,bool requireStamp=true) {
        string seal=Path.Combine(root,Stamp);
        Direct(seal);
        if(requireStamp)Require(File.Exists(seal)&&File.ReadAllText(seal)==Build.Digest,
            "Installation stamp is missing or differs from this setup. Run Repair with the matching installer.");
        long n=0;
        foreach(var row in files) {
            var path=Under(root,row.Key);
            Direct(path);
            Require(Matches(path,row.Value),"Missing or changed file. Run Repair.\n"+row.Key);
            n+=row.Value.Length;
            Report(n,"Checking installed files");
        }
    }
    void CheckTree(string root) {
        Direct(root);
        if(!Directory.Exists(root))return;
        foreach(var path in Directory.EnumerateFileSystemEntries(root)) {
            NoLink(path);
            if(Directory.Exists(path)) CheckTree(path);
        }
    }
    void Unpack(string stage) {
        var seen=new HashSet<string>(Ignore);
        long n=0;
        using(var zip=new ZipArchive(Resource("payload"),ZipArchiveMode.Read)) {
            foreach(var z in zip.Entries) {
                Require(files.ContainsKey(z.FullName)&&seen.Add(z.FullName),"Unexpected or duplicate file in setup.");
                var file=files[z.FullName];
                Require(file.Length==z.Length,"Incorrect size in setup. "+z.FullName);
                if(stage==null) {
                    using(var s=z.Open()) Require(Digest(s)==file.Hash,"Setup integrity check failed. "+z.FullName);
                } else {
                    string path=Under(stage,z.FullName);
                    Directory.CreateDirectory(Path.GetDirectoryName(path));
                    using(var input=z.Open())
                    using(var output=new FileStream(path,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
                        input.CopyTo(output);
                        // The stream is closed before readback. Only force a drive flush
                        // for the large binaries and the commit records, never per icon.
                        if(file.Length>=8L*1024*1024)output.Flush(true);
                    }
                    Require(Matches(path,file),"Setup could not verify "+z.FullName);
                }
                n+=file.Length;
                Report(n,stage==null?"Checking setup contents":"Installing and verifying files");
            }
        }
        Require(seen.Count==files.Count,"Setup package has missing files.");
    }
    // Delete only known, byte-identical release files. Untracked and edited
    // content stays in the recovery directory. Never recurse through a link.
    void Retire(string folder) {
        Require(Same(Path.GetDirectoryName(folder),home)&&Path.GetFileName(folder).StartsWith(".ps-"+Build.Id+"-"),
            "Refusing to clean an unexpected location.");
        CheckTree(folder);
        var parents=new HashSet<string>(Ignore);
        foreach(var row in files) {
            string path=Under(folder,row.Key);
            if(Matches(path,row.Value))File.Delete(path);
            for(string dir=Path.GetDirectoryName(path);!Same(dir,folder);dir=Path.GetDirectoryName(dir))parents.Add(dir);
        }
        foreach(string dir in parents.OrderByDescending(s=>s.Length))
            if(Directory.Exists(dir)&&!Directory.EnumerateFileSystemEntries(dir).Any()) Directory.Delete(dir);
        string stamp=Path.Combine(folder,Stamp), prior=Path.Combine(folder,".previous");
        if(File.Exists(stamp)&&File.ReadAllText(stamp)==Build.Digest)File.Delete(stamp);
        if(File.Exists(prior)&&VersionName.IsMatch(File.ReadAllText(prior)))File.Delete(prior);
        if(!Directory.EnumerateFileSystemEntries(folder).Any())Directory.Delete(folder);
        else Recovery=folder;
    }
    void KeepOrRetire(string path) {
        try { Retire(path); }
        catch(IOException) { Recovery=path; }
        catch(UnauthorizedAccessException) { Recovery=path; }
    }
    static void Atomic(string path,byte[] bytes) {
        NoLink(path);
        if(bytes==null) { if(File.Exists(path))File.Delete(path);return; }
        string tmp=path+"."+Guid.NewGuid().ToString("N")+".tmp";
        try {
            using(var output=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                output.Write(bytes,0,bytes.Length); output.Flush(true);
            }
            if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
        } finally { if(File.Exists(tmp))File.Delete(tmp); }
    }
    void Switch(string id) {
        if(id!=null) Require(Valid(id),"The target build needs repair.");
        string[] prior=links.Select(Target).ToArray();
        byte[][] snapshot=links.Select(link=>File.Exists(link)?File.ReadAllBytes(link):null).ToArray();
        var changed=new List<int>();
        try {
            for(int i=0;i<links.Length;i++) {
                string link=links[i];
                if(id==null&&prior[i]!=Build.Id)continue;
                Directory.CreateDirectory(Path.GetDirectoryName(link));
                NoLink(link);
                if(id==null) { Atomic(link,null);changed.Add(i);continue; }
                var dir=Path.Combine(home,id);
                var temp=Path.Combine(Path.GetDirectoryName(link),"ps-"+Guid.NewGuid().ToString("N")+".lnk");
                try {
                    dynamic shortcut=Shell().CreateShortcut(temp);
                    shortcut.TargetPath=Path.Combine(dir,Program);
                    shortcut.WorkingDirectory=dir;
                    shortcut.Arguments="";
                    shortcut.IconLocation=Path.Combine(dir,@"resources\app\peptide.ico")+",0";
                    shortcut.Description="Designer, Investigator, Compute Scheduler and Research Campaigns";
                    shortcut.Save();
                    Atomic(link,File.ReadAllBytes(temp));
                    changed.Add(i);
                    Require(Target(link)==id,"Could not verify the new shortcut.");
                    if(i==0&&rehearsal&&Simulate=="link")throw new IOException("Simulated shortcut interruption.");
                } finally { if(File.Exists(temp))File.Delete(temp); }
            }
        } catch {
            foreach(int i in changed)Atomic(links[i],snapshot[i]);
            throw;
        }
    }
    void Idle() {
        foreach(var p in Process.GetProcessesByName(Product))using(p){
            try {
                Require(!Same(p.MainModule.FileName,Executable),"Close this version of Peptide Studio before repairing or removing it.");
            } catch(System.ComponentModel.Win32Exception) { /* other Windows accounts */ }
        }
    }
    string Slot(string kind) {return Path.Combine(home,".ps-"+Build.Id+"-"+kind);}
    void Owned(string folder) {
        CheckTree(folder);
        string stamp=Path.Combine(folder,Stamp);
        Require(File.Exists(stamp)&&Regex.IsMatch(File.ReadAllText(stamp),"^[0-9a-f]{64}$"),
                "Unmanaged build. Keep it intact and use its original installer. "+folder);
    }
    void Recover() {
        var old=Slot("prior");
        NoLink(old);
        if(Directory.Exists(old)) {
            Owned(old);
            if(Present) {
                CheckTree(destination);
                bool intact;
                try { Verify(destination); intact=true; }
                catch(InvalidDataException) { intact=false; }
                string save=Slot("saved-"+Token());
                if(intact)Directory.Move(old,save);
                else {
                    // A power loss can leave the published directory incomplete.
                    // Retain modified content and restore the previous owned tree.
                    Directory.Move(destination,save);
                    try { Directory.Move(old,destination); }
                    catch { Directory.Move(save,destination);throw; }
                }
                KeepOrRetire(save);
            } else Directory.Move(old,destination);
        }
        var stage=Slot("incoming");
        NoLink(stage);
        if(Directory.Exists(stage)) {
            CheckTree(stage);
            if(!Directory.EnumerateFileSystemEntries(stage).Any())Directory.Delete(stage);
            else {
                string save=Slot("partial-"+Token());
                if(!File.Exists(Path.Combine(stage,Stamp))) {
                    Directory.Move(stage,save);
                    Recovery=save;
                } else {
                    Owned(stage);
                    Directory.Move(stage,save);
                    KeepOrRetire(save);
                }
            }
        }
    }
    void Update() {
        Directory.CreateDirectory(home);
        Idle();
        Recover();
        string prior=Slot("prior"), stage=Slot("incoming");
        if(Present) {
            var mark=Path.Combine(destination,Stamp);
            Direct(mark);
            if(!File.Exists(mark)||!Regex.IsMatch(File.ReadAllText(mark),"^[0-9a-f]{64}$")) {
                // Do not claim or overwrite an unmanaged folder unless every
                // payload file agrees with the release.
                Verify(destination,false);
                Atomic(mark,Encoding.ASCII.GetBytes(Build.Digest));
            }
            Owned(destination);
            // Reject a locked install before unpacking hundreds of files.
            foreach(var file in files.Keys) {
                string path=Under(destination,file);
                if(File.Exists(path)) using(File.Open(path,FileMode.Open,FileAccess.Read,FileShare.ReadWrite|FileShare.Delete)) {}
            }
        }
        foreach(var link in links) {
            var id=Target(link);
            Require(id==null||Number(id)<=Number(Build.Id),"A newer build is active. Use its setup to roll back.");
        }
        var free=new DriveInfo(Path.GetPathRoot(home)).AvailableFreeSpace;
        Require(free>=Bytes+64L*1024*1024&&!(rehearsal&&Simulate=="space"),
            "Not enough free disk space. Free at least "+(Bytes/1048576+65)+" MiB and retry.");
        var prev=Active==null||Number(Active)>=Number(Build.Id)?Previous:Active;
        // Re-selecting an intact release after rollback only changes the launchers.
        if(Present && Simulate==null) {
            bool intact=false;
            try { Verify(destination); intact=true; } catch(InvalidDataException) {}
            if(intact) { Switch(Build.Id);return; }
        }
        Directory.CreateDirectory(stage);
        bool published=false;
        try {
            Atomic(Path.Combine(stage,Stamp),Encoding.ASCII.GetBytes(Build.Digest));
            if(prev!=null)Atomic(Path.Combine(stage,".previous"),Encoding.ASCII.GetBytes(prev));
            Unpack(stage);
            using(var commit=new FileStream(Path.Combine(stage,Stamp),FileMode.Open,FileAccess.Write,FileShare.None))commit.Flush(true);
            if(Present) Directory.Move(destination,prior);
            if(rehearsal&&Simulate=="stop")return;
            Directory.Move(stage,destination);
            published=true;
            Switch(Build.Id);
        } catch {
            if(published)Directory.Move(destination,stage);
            if(Directory.Exists(prior))Directory.Move(prior,destination);
            if(Directory.Exists(stage)) {
                string keep=Slot("partial-"+Token());
                Directory.Move(stage,keep);
                KeepOrRetire(keep);
            }
            throw;
        }
        if(Directory.Exists(prior)) {
            // Free the fixed recovery slot even if a modified file is preserved.
            string keep=Slot("saved-"+Token());
            Directory.Move(prior,keep);
            KeepOrRetire(keep);
        }
    }
    internal string Run(string action) {
        using(var mutex=new System.Threading.Mutex(false,lockName)) {
            try { Require(mutex.WaitOne(0),"Another setup operation is already running."); }
            catch(System.Threading.AbandonedMutexException) {}
            try {
                string message;
                Refresh();
                switch(action) {
                case "check":
                    Unpack(null);message=Count+" embedded files verified.";break;
                case "verify":
                    Verify(destination);
                    message="All "+Count+" installed files match this setup.";
                    if(!links.All(link=>Target(link)==Build.Id))message+=" Shortcuts currently point elsewhere.";
                    break;
                case "install":
                    Update();
                    message=Simulate=="stop"?"Simulated interruption after moving the old folder.":
                        "Peptide Studio "+Build.Id+" is ready. Close any earlier window before opening the desktop shortcut.";
                    break;
                case "rollback":
                    Require(Previous!=null&&Valid(Previous),"No usable earlier version was found.");
                    Require(Active==Build.Id,"Use rollback from the active version.");
                    Idle();
                    Switch(Previous);
                    message="Both shortcuts now open "+Previous+". Your data and other builds are unchanged.";
                    break;
                case "remove":
                    Idle();
                    Require(Present,"This release is not installed.");
                    Owned(destination);
                    var removed=Slot("removed-"+Token());
                    Directory.Move(destination,removed);
                    try { Switch(null); }
                    catch { Directory.Move(removed,destination);throw; }
                    KeepOrRetire(removed);
                    message="Removed "+Build.Id+". Personal files, compute tools and older releases were kept.";
                    break;
                default:throw new InvalidOperationException("Unknown action.");
                }
                Refresh();
                return message+(Recovery==null?"":"\nRetained files in "+Recovery);
            } finally { mutex.ReleaseMutex(); }
        }
    }
}
}
