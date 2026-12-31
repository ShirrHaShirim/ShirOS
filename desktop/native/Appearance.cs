using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Effects;
using Row = System.Collections.Generic.Dictionary<string, object>;
using RGB = System.Drawing.Color;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] presetNames={"蓝色","绿色","红色","橙色","紫色","灰色"};
        // Light accent, flat canvas, relief canvas; then the three dark variants.
        static readonly string[,] palette={
            {"#315a99","#f8f8f6","#e8ebee","#95b6ed","#16181c","#24282e"},
            {"#2b6a52","#f4f7f5","#edf2ef","#58a889","#121816","#1a221f"},
            {"#963d4e","#f8f4f2","#f2ecea","#d47486","#191416","#231c1f"},
            {"#a86220","#f8f5ef","#f2ede5","#deb841","#181612","#221f1a"},
            {"#6d4c88","#f6f4f9","#efeef4","#a784c4","#16141b","#201c27"},
            {"#2f353d","#f5f6f8","#eff1f4","#d5dbe3","#141517","#1d1f23"}
        };
        bool dark,relief,customColors,hasSavedAppearance,checkedServerTheme;
        bool backgroundMode=true,fullScreen=true;
        int hue,themeVersion;
        string customAccent="",customCanvas="";
        Task themeWrite=Task.FromResult(0);
        string AppearanceFile { get { return Path.Combine(root,".local","native-appearance.json"); } }
        string AccentHex { get { return customColors ? customAccent : palette[hue,dark?3:0]; } }
        string DefaultCanvas { get { return palette[hue,(dark?3:0)+(relief?2:1)]; } }
        string CanvasHex { get { return customColors ? customCanvas : DefaultCanvas; } }

        static bool On(Row row,string key,bool fallback=false) {
            bool v;return bool.TryParse(row.S(key),out v)?v:fallback;
        }
        static bool ValidHex(string value) {
            int rgb;
            return value!=null && value.Length==7 && value[0]=='#' &&
                int.TryParse(value.Substring(1),NumberStyles.AllowHexSpecifier,CultureInfo.InvariantCulture,out rgb);
        }
        static Row ReadThemeFile(string path) {
            try{return new JavaScriptSerializer().Deserialize<Row>(File.ReadAllText(path))??new Row();}
            catch(IOException){return new Row();}
            catch(UnauthorizedAccessException){return new Row();}
            catch(ArgumentException){return new Row();}
            catch(InvalidOperationException){return new Row();}
        }
        void ReadAppearance() {
            var desktop=ReadThemeFile(Path.Combine(root,".local","desktop-settings.json"));
            var saved=ReadThemeFile(AppearanceFile);
            backgroundMode=On(saved,"background_mode",On(desktop,"background_mode",true));
            fullScreen=On(saved,"fullscreen",On(desktop,"fullscreen",true));
            if(saved.ContainsKey("mode")) {
                hasSavedAppearance=true;dark=saved.S("mode")=="dark";relief=saved.S("style")=="neumorphic";
                hue=Math.Max(0,Math.Min(5,saved.N("hue")));
                customAccent=saved.S("accent");customCanvas=saved.S("canvas");
                customColors=On(saved,"custom")&&ValidHex(customAccent)&&ValidHex(customCanvas);
            } else {
                var legacy=Path.Combine(root,".local","native-appearance.txt");
                try {
                    if(File.Exists(legacy)) {
                        var lines=File.ReadAllLines(legacy);int n;
                        if(lines.Length>=3&&int.TryParse(lines[2],out n)&&n>=0&&n<6) {
                            dark=lines[0]=="dark";relief=lines[1]=="relief";hue=n;hasSavedAppearance=true;
                        }
                    }
                }catch(IOException){}catch(UnauthorizedAccessException){}
            }
            RegisterDesktopBehavior();
        }
        void PersistAppearance() {
            Directory.CreateDirectory(Path.GetDirectoryName(AppearanceFile));
            var state=D("version",2,"mode",dark?"dark":"light","style",relief?"neumorphic":"flat",
                "hue",hue,"custom",customColors,"accent",AccentHex,"canvas",CanvasHex,
                "background_mode",backgroundMode,"fullscreen",fullScreen);
            var tmp=AppearanceFile+"."+Guid.NewGuid().ToString("N")+".tmp";
            try {
                File.WriteAllText(tmp,new JavaScriptSerializer().Serialize(state),new UTF8Encoding(false));
                if(File.Exists(AppearanceFile))File.Replace(tmp,AppearanceFile,null);
                else try{File.Move(tmp,AppearanceFile);}catch(IOException){if(!File.Exists(AppearanceFile))throw;File.Replace(tmp,AppearanceFile,null);}
            }finally{if(File.Exists(tmp))File.Delete(tmp);}
            hasSavedAppearance=true;
        }
        async void SyncInitialAppearance() {
            if(hasSavedAppearance||checkedServerTheme)return;
            checkedServerTheme=true;
            try {
                var remote=await service.Get("preferences/theme",D(),CancellationToken.None);
                if(!hasSavedAppearance&&themeVersion==0&&On(remote,"saved")){
                    string theme=remote.S("theme");dark=theme=="graphite";relief=theme=="neumorphic";ApplyColors();RefreshThemePanels();
                }
            }catch(Exception){checkedServerTheme=false;}
        }
        async Task SendThemePreference(Task previous,string value,int version) {
            try {await previous;}catch(Exception){}
            try {await service.Get("preferences/theme",D("theme",value),CancellationToken.None);}
            catch(Exception) {if(version==themeVersion)SetThemeNotice("主题已保存在本机，工作区同步失败。");}
        }
        void SaveAppearance(bool syncServer=true) {
            ApplyColors();RefreshThemePanels();
            try {PersistAppearance();SetThemeNotice("");}
            catch(Exception error){SetThemeNotice("无法保存外观设置 · "+error.Message);return;}
            if(syncServer) {
                themeVersion++;
                themeWrite=SendThemePreference(themeWrite,relief?"neumorphic":dark?"graphite":"white",themeVersion);
            }
        }
        static double Clamp01(double v){return Math.Max(0,Math.Min(1,v));}
        static RGB ReadRgb(string hex){return RGB.FromArgb(Convert.ToInt32(hex.Substring(1,2),16),Convert.ToInt32(hex.Substring(3,2),16),Convert.ToInt32(hex.Substring(5,2),16));}
        static string Css(RGB c){return string.Format("#{0:x2}{1:x2}{2:x2}",c.R,c.G,c.B);}
        static RGB MixRgb(RGB a,RGB b,double w){return RGB.FromArgb((int)Math.Round(a.R*(1-w)+b.R*w),(int)Math.Round(a.G*(1-w)+b.G*w),(int)Math.Round(a.B*(1-w)+b.B*w));}
        static RGB Hsl(double h,double s,double l) {
            double c=(1-Math.Abs(2*l-1))*s,n=h/60,x=c*(1-Math.Abs(n%2-1)),m=l-c/2;
            double r=0,g=0,b=0;
            if(n<1){r=c;g=x;}else if(n<2){r=x;g=c;}else if(n<3){g=c;b=x;}else if(n<4){g=x;b=c;}else if(n<5){r=x;b=c;}else{r=c;b=x;}
            return RGB.FromArgb((int)Math.Round(255*Clamp01(r+m)),(int)Math.Round(255*Clamp01(g+m)),(int)Math.Round(255*Clamp01(b+m)));
        }
        static double LinearByte(int channel){double k=channel/255d;return k<=.04045?k/12.92:Math.Pow((k+.055)/1.055,2.4);}
        static double Luminance(RGB c){return .2126*LinearByte(c.R)+.7152*LinearByte(c.G)+.0722*LinearByte(c.B);}
        void ApplyColors() {
            var a=ReadRgb(AccentHex);var baseColor=ReadRgb(CanvasHex);
            double h=baseColor.GetHue(),s=baseColor.GetSaturation(),l=baseColor.GetBrightness();
            double min=dark?(relief?.11:.06):(relief?.84:.88),max=dark?(relief?.24:.22):(relief?.94:1);
            l=Math.Max(min,Math.Min(max,l));
            var canvas=Hsl(h,s,l);
            var ink=Hsl(a.GetHue(),Math.Min(dark?.18:.24,a.GetSaturation()*(dark?.25:.35)),dark?.93:.16);
            var muted=Hsl(a.GetHue(),Math.Min(.15,a.GetSaturation()*.2),dark?.70:.41);
            var paper=dark?(relief?MixRgb(canvas,RGB.White,.025):Hsl(h,s,l+.042)):MixRgb(canvas,RGB.White,relief?.40:.82);
            var soft=dark?Hsl(h,s,l+.075):relief?Hsl(h,s,l-.04):MixRgb(canvas,a,.045);
            Resources["Canvas"]=Brush(Css(canvas));Resources["Paper"]=Brush(Css(paper));Resources["Soft"]=Brush(Css(soft));
            Resources["Ink"]=Brush(Css(ink));Resources["Muted"]=Brush(Css(muted));
            Resources["Line"]=Brush(Css(MixRgb(paper,ink,dark?.14:.12)));Resources["Accent"]=Brush(AccentHex);
            var darkInk=ReadRgb("#12161f");double lum=Luminance(a);
            Resources["AccentInk"]=Brush((lum+.05)/(Luminance(darkInk)+.05)>1.05/(lum+.05)?Css(darkInk):"#ffffff");
            Resources["Tint"]=Brush(Css(MixRgb(paper,a,dark?.20:.12)));
            Resources["Sidebar"]=Brush(Css(relief?canvas:(dark?Hsl(h,s,l+.022):MixRgb(canvas,RGB.White,.42))));
            if(relief){
                var shadow=new DropShadowEffect{Color=dark?Colors.Black:Color.FromRgb(66,75,89),Opacity=dark?.31:.20,BlurRadius=5,Direction=270,ShadowDepth=1.5};
                shadow.Freeze();Resources["ButtonRelief"]=shadow;
            }else Resources.Remove("ButtonRelief");
            RefreshThemeBadge();
        }
    }
}