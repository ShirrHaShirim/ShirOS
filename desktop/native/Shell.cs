using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Reflection;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed class Route {
        public string Page, Kind, Id, Query, Filter, Day, Name;
        public int Offset;
        public double Scroll;
        public Route(string page,string kind="",string id="",string name=""){Page=page;Kind=kind;Id=id;Name=name;Query=Filter=Day="";}
        public Route Copy(){return (Route)MemberwiseClone();}
    }
    sealed partial class Shell:Window {
        readonly string root;
        readonly Service service;
        readonly ContentControl body=new ContentControl();
        readonly DockPanel rail=new DockPanel();
        readonly Grid frame=new Grid();
        readonly StackPanel menu=new StackPanel();
        
        readonly Stack<Route> back=new Stack<Route>(),forward=new Stack<Route>();
        readonly Dictionary<string,Button> nav=new Dictionary<string,Button>();
        Route route=new Route("memory");
        CancellationTokenSource pending;
        Button prev,next;
        bool connected;
        System.Globalization.CultureInfo locale { get {return UiCulture;} }
        public static Row D(params object[] fields){return Data.Fields(fields);}
        static SolidColorBrush Brush(string color){var b=(SolidColorBrush)new BrushConverter().ConvertFromString(color);b.Freeze();return b;}
        static TextBlock T(string value,double size=14,bool bold=false,string color="Ink"){
            var t=new TextBlock{Text=value,FontSize=size,FontWeight=bold?FontWeights.SemiBold:FontWeights.Normal,TextWrapping=TextWrapping.Wrap};
            t.SetResourceReference(TextBlock.ForegroundProperty,color);return t;
        }
        static Button B(string label,Action click,bool primary=false) {
            var b=new Button{Content=label,VerticalContentAlignment=VerticalAlignment.Center};
            if(primary){b.SetResourceReference(Button.BackgroundProperty,"Accent");b.SetResourceReference(Button.ForegroundProperty,"AccentInk");}
            b.Click+=(s,e)=>click();return b;
        }
        static void Add(Panel p,params UIElement[] kids){foreach(var child in kids)p.Children.Add(child);}
        static StackPanel Col(){return new StackPanel();}
        static WrapPanel Bar(){return new WrapPanel{Margin=new Thickness(0,4,0,10)};}
        static Border Box(UIElement child,string fill="Paper",double padding=16) {
            var box=new Border{Child=child,Padding=new Thickness(padding),BorderThickness=new Thickness(1),CornerRadius=new CornerRadius(5)};
            box.SetResourceReference(Border.BackgroundProperty,fill);box.SetResourceReference(Border.BorderBrushProperty,"Line");return box;
        }
        static TextBlock Heading(string s){var t=T(s,21,true);t.Margin=new Thickness(0,12,0,12);return t;}
        string Asset(string name){return Path.Combine(root,"src","shiros","apps","web",name);}
        BitmapImage Bitmap(string file){
            var image=new BitmapImage();
            using(var embedded=Assembly.GetExecutingAssembly().GetManifestResourceStream(Path.GetFileName(file))){
                image.BeginInit();image.CacheOption=BitmapCacheOption.OnLoad;
                if(embedded==null)image.UriSource=new Uri(file);else image.StreamSource=embedded;
                image.EndInit();image.Freeze();
            }
            return image;
        }
        FrameworkElement Banner(string title,string note,string photo=null,bool dark=false){
            var c=Col();var titleBlock=T(title,32,true);if(dark)titleBlock.Foreground=Brush("#ffffff");Add(c,titleBlock);
            if(note!=""){var detail=T(note,13,false,"Muted");detail.Margin=new Thickness(0,9,0,0);if(dark)detail.Foreground=Brush("#e6eaf0");Add(c,detail);}
            var box=Box(c,"Tint",24);box.MinHeight=106;box.Margin=new Thickness(0,0,0,18);
            if(photo!=null){box.Background=new ImageBrush(Bitmap(Asset(photo))){Stretch=Stretch.UniformToFill};box.MinHeight=154;
                if(!dark){titleBlock.Foreground=Brush("#202933");if(c.Children.Count>1)((TextBlock)c.Children[1]).Foreground=Brush("#364452");}}
            return box;
        }
        static void NameControl(FrameworkElement e,string name){AutomationProperties.SetName(e,name);}
        public Shell(string root) {
            this.root=root;InitLocale();service=new Service(root);Title="ShirOS";Width=1360;Height=870;MinWidth=770;MinHeight=530;
            WindowStartupLocation=WindowStartupLocation.CenterScreen;
            using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("Theme.xaml"))
                Resources.MergedDictionaries.Add((ResourceDictionary)XamlReader.Load(stream));
            ScrollBarActivity.Initialize();
            ReadAppearance();ApplyColors();
            SetResourceReference(BackgroundProperty,"Canvas");FontFamily=new FontFamily("Segoe UI, Microsoft YaHei UI");
            Icon=Bitmap(Path.Combine(root,"desktop","shiros-icon.png"));
            ConfigureChrome();frame.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(226)});
            frame.ColumnDefinitions.Add(new ColumnDefinition());
            rail.Background=Brush("#192230");rail.LastChildFill=true;rail.Margin=new Thickness(0);
            var brand=new StackPanel{Orientation=Orientation.Horizontal,Margin=new Thickness(22,26,12,22)};
            var wordmark=new TextBlock{Margin=new Thickness(10,0,0,0),FontSize=28,Foreground=Brush("#ffffff"),VerticalAlignment=VerticalAlignment.Center};
            wordmark.Inlines.Add(new System.Windows.Documents.Run("Shir"){FontWeight=FontWeights.SemiBold});
            wordmark.Inlines.Add(new System.Windows.Documents.Run("OS"){FontWeight=FontWeights.Light});Add(brand,new Image{Source=Icon,Width=35,Height=35},wordmark);
            var home=B("",()=>Go(new Route("memory")));home.Content=brand;home.Padding=new Thickness(0);home.Margin=new Thickness(0);home.BorderThickness=new Thickness(0);home.HorizontalContentAlignment=HorizontalAlignment.Left;home.Background=Brush("Transparent");NameControl(home,"ShirOS");
            DockPanel.SetDock(home,Dock.Top);rail.Children.Add(home);
            var footer=Col();var settings=RailButton("settings","设置","\uE713");Add(footer,settings);
            var status=T(L("●  仅本机"),12);BindUi(status,TextBlock.TextProperty,"●  仅本机");status.Foreground=Brush("#b1d0c9");status.Margin=new Thickness(19,8,0,13);var metadata=new DockPanel();var version=T("",11);version.Foreground=Brush("#b0bbcc");version.Margin=new Thickness(6,8,18,13);DockPanel.SetDock(version,Dock.Right);
            string projectFile=Path.Combine(root,"pyproject.toml");
            if(File.Exists(projectFile)){var line=File.ReadLines(projectFile).FirstOrDefault(value=>value.StartsWith("version = "));if(line!=null)version.Text="v"+line.Substring(10).Trim((char)34);}
            Add(metadata,version,status);Add(footer,metadata);
            DockPanel.SetDock(footer,Dock.Bottom);rail.Children.Add(footer);
            Section("个人工作区");
            var chat=RailButton("chat","对话","\uE8BD");
            BindUi(chat,ToolTipProperty,"在浏览器中打开对话、检索与 ShirCode");
            Add(menu,chat,RailButton("memory","记忆","\uE82D"),RailButton("art","艺术","\uEB9F"),RailButton("personal","个人","\uE77B"),RailButton("files","文件库","\uE8B7"));
            Section("管理");Add(menu,RailButton("review","待审","\uE73E"),RailButton("knowledge","维护","\uE9E9"));
            rail.Children.Add(new ScrollViewer{Content=menu,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled});frame.Children.Add(rail);
            var main=new DockPanel();Grid.SetColumn(main,1);frame.Children.Add(main);
            Header(main);
            body.HorizontalContentAlignment=HorizontalAlignment.Stretch;
            pageScroll.Content=body;pageScroll.VerticalScrollBarVisibility=ScrollBarVisibility.Auto;
            pageScroll.HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled;pageScroll.Padding=new Thickness(36,16,36,22);
            SizeChanged+=(s,e)=>{if(e.WidthChanged){double inset=e.NewSize.Width<970?18:36;pageScroll.Padding=new Thickness(inset,16,inset,22);}};
            main.Children.Add(pageScroll);Content=frame;InitializeFileSync();
            PreviewMouseDown+=(s,e)=>{
                if(e.ChangedButton==MouseButton.XButton1){History(back,forward);e.Handled=true;}
                else if(e.ChangedButton==MouseButton.XButton2){History(forward,back);e.Handled=true;}
            };
            PreviewKeyDown+=(s,e)=>{
                if(pageSearch!=null&&pageSearch.IsVisible&&((Keyboard.Modifiers==ModifierKeys.Control&&e.Key==Key.F)||(Keyboard.Modifiers==ModifierKeys.None&&e.Key==Key.OemQuestion&&!(Keyboard.FocusedElement is TextBoxBase)))){
                    pageSearch.Focus();pageSearch.SelectAll();e.Handled=true;return;
                }
                if(Keyboard.Modifiers==ModifierKeys.Alt && (e.SystemKey==Key.Left||e.SystemKey==Key.Right)){if(e.SystemKey==Key.Left)History(back,forward);else History(forward,back);e.Handled=true;}};
            Closed+=(s,e)=>{if(pending!=null){pending.Cancel();pending.Dispose();pending=null;}service.Dispose();};Loaded+=(s,e)=>Reload();
        }
        void ToggleRail(){railOverride=rail.Visibility!=Visibility.Visible;UpdateRail();}
        void Section(string s){var t=T(s,11);BindUi(t,TextBlock.TextProperty,s);t.Foreground=Brush("#a6b0c0");t.Margin=new Thickness(20,20,0,8);Add(menu,t);}
        Button RailButton(string key,string label,string icon) {
            var row=new DockPanel();var i=Glyph(key,19,"#d8e1ed");i.Margin=new Thickness(0,0,12,0);DockPanel.SetDock(i,Dock.Left);row.Children.Add(i);
            if(key=="memory"||key=="review"){var count=T("",12);count.Foreground=Brush("#b6c4d6");count.VerticalAlignment=VerticalAlignment.Center;DockPanel.SetDock(count,Dock.Right);row.Children.Add(count);counters.Add(key,count);}
            var title=T(label,14);BindUi(title,TextBlock.TextProperty,label);title.Foreground=Brush("#f0f3f7");row.Children.Add(title);
            var button=B("",()=>{if(key=="settings")OpenDesktopSettings();else if(key=="chat")Run(service.OpenConversation);else Go(new Route(key));});button.Content=row;button.HorizontalContentAlignment=HorizontalAlignment.Stretch;button.Margin=new Thickness(8,1,8,1);button.Padding=new Thickness(12,10,12,10);button.BorderThickness=new Thickness(0);button.Tag=label;BindUi(button,AutomationProperties.NameProperty,label);nav.Add(key,button);return button;
        }
        void History(Stack<Route> from,Stack<Route> to){if(from.Count==0)return;route.Scroll=pageScroll.VerticalOffset;to.Push(route);route=from.Pop();Reload();}
        void Go(Route dest){route.Scroll=pageScroll.VerticalOffset;back.Push(route);forward.Clear();route=dest;Reload();}
        void Replace(Route dest){dest.Scroll=0;route=dest;Reload();}
        string SectionKey(Route r){if(r.Page=="archive"||r.Page=="finance")return "personal";if(r.Page=="artlist"||r.Page=="artdetail")return "art";if(r.Page=="record")return r.Filter==""?"memory":r.Filter;return r.Page;}
        async void Reload(){
            if(pending!=null){pending.Cancel();pending.Dispose();pending=null;}
            var ctrl=new CancellationTokenSource();pending=ctrl;var r=route;string key=SectionKey(r);
            foreach(var pair in nav)pair.Value.Background=Brush(pair.Key==key?"#435164":"#192230");
            prev.IsEnabled=back.Count>0;next.IsEnabled=forward.Count>0;
            string label=nav.ContainsKey(key)?(string)nav[key].Tag:"ShirOS";SetCrumbs(r,key,label);
            body.Content=T(L("正在读取…"),14,false,"Muted");
            try {
                if(!connected){await service.Connect();connected=true;SyncInitialAppearance();}
                if(key=="memory"||key=="review"||counters["memory"].Text=="")await LoadCounts(ctrl.Token);
                ctrl.Token.ThrowIfCancellationRequested();
                var page=await Page(r,ctrl.Token);
                if(!ctrl.IsCancellationRequested){body.Content=page;pageScroll.UpdateLayout();pageScroll.ScrollToVerticalOffset(r.Scroll);}
            } catch(OperationCanceledException){if(!ctrl.IsCancellationRequested)ErrorBody(L("请求超时。"));}
              catch(Exception ex){if(!ctrl.IsCancellationRequested){ErrorBody(ex.Message);connected=false;}}
        }
        void ErrorBody(string message){var panel=Col();Add(panel,Heading(L("无法加载")),T(message),B(L("重试"),Reload));body.Content=panel;}
        async Task<FrameworkElement> Page(Route r,CancellationToken ct){
            switch(r.Page){
                case "memory":return await Library(r,ct);
                case "record":return await Record(r,ct);
                case "archive":case "personal":return await Journal(r,ct);
                case "art":return await HomeGallery(r,ct);
                case "artlist":case "artdetail":
                    switch(r.Kind){
                        case "shelf":case "wishlist":return await HomeGallery(r,ct);
                        case "listening":case "music":return await Music(r,ct);
                        case "people":return await ArtPeople(r,ct);
                        case "literature":return await Literature(r,ct);
                        case "film":return await Cinema(r,ct);
                        default:if(arts.Contains(r.Kind))return await VisualArt(r,ct);throw new InvalidOperationException(L("未知艺术领域。"));
                    }
                case "files":return await NativeFiles(r,ct);
                case "review":return await Review(r,ct);
                case "finance":return await Ledger(r,ct);
                case "knowledge":return await Maintenance(r,ct);
                case "settings":return SettingsPage();
                default:throw new InvalidOperationException(L("未知页面。"));
            }
        }
        async void Run(Func<Task> action){try{await action();}catch(OperationCanceledException){}catch(Exception ex){MessageBox.Show(this,ex.Message,"ShirOS",MessageBoxButton.OK,MessageBoxImage.Warning);}}
        TextBox pageSearch;
        WrapPanel Search(Route r,string placeholder){
            var bar=Bar();var box=new Grid{Width=290,Margin=new Thickness(0,0,6,4)};var input=new TextBox{Text=r.Query,ToolTip=placeholder};NameControl(input,placeholder);
            var hint=T(placeholder,13,false,"Muted");hint.Margin=new Thickness(10,0,0,0);hint.VerticalAlignment=VerticalAlignment.Center;hint.IsHitTestVisible=false;
            Action refresh=()=>hint.Visibility=input.Text.Length==0?Visibility.Visible:Visibility.Collapsed;input.TextChanged+=(s,e)=>refresh();refresh();
            Add(box,input,hint);pageSearch=input;
            Action submit=()=>{var n=r.Copy();n.Query=input.Text.Trim();n.Offset=0;Replace(n);};input.KeyDown+=(s,e)=>{if(e.Key==Key.Enter){e.Handled=true;submit();}};
            Add(bar,box,B(L("搜索"),submit));return bar;
        }
        void Pager(StackPanel panel,Route r,int total,int size){
            if(total<=size&&r.Offset==0)return;var bar=Bar();
            var l=B(L("上一页"),()=>{var n=r.Copy();n.Offset=Math.Max(0,r.Offset-size);Replace(n);});l.IsEnabled=r.Offset>0;
            var rr=B(L("下一页"),()=>{var n=r.Copy();n.Offset+=size;Replace(n);});rr.IsEnabled=r.Offset+size<total;
            Add(bar,l,T((r.Offset/size+1)+" / "+Math.Max(1,(total+size-1)/size)),rr);Add(panel,bar);}
        Button Tile(string title,string subtitle,Action open){
            var p=Col();var t=T(title,15,true);t.MaxHeight=46;t.TextTrimming=TextTrimming.CharacterEllipsis;Add(p,t);
            if(!String.IsNullOrWhiteSpace(subtitle)){var sub=T(subtitle,12,false,"Muted");sub.MaxHeight=55;sub.Margin=new Thickness(0,6,0,0);sub.TextTrimming=TextTrimming.CharacterEllipsis;Add(p,sub);}
            var b=B("",open);b.Content=p;b.HorizontalContentAlignment=HorizontalAlignment.Stretch;b.Padding=new Thickness(14);b.Margin=new Thickness(0,0,8,8);NameControl(b,title);return b;
        }
        UniformGrid Cards(StackPanel p,double min=300){var g=new UniformGrid{Columns=2};g.SizeChanged+=(s,e)=>{int c=Math.Max(1,Math.Min(4,(int)(e.NewSize.Width/min)));if(g.Columns!=c)g.Columns=c;};Add(p,g);return g;}
    }

    static class Program {
        [STAThread] static void Main(string[] args) {
            NativeHost.Run(args);
        }
    }
}
