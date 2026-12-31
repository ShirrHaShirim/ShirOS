using System;
using System.Diagnostics;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Documents;
using System.Windows.Media;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] hgDomainCopySources={"作品、录音与发行","原文与译文","电影与剧集","图像与创作","雕塑与现代装置艺术","影像与被摄对象","照片、设计图与平面图","作品、制作与演出"};
        static string[] hgDomainCopy { get { return UiLabels(hgDomainCopySources); } }
        static readonly string[] hgSources={"174","5321","5428","23684"};
        static readonly string[] hgQuoteEn={"All art is quite useless.","Colour is a power which directly influences the soul.","Poets are the unacknowledged legislators of the world.","Beauty is truth, truth beauty"};
        static readonly string[] hgCiteEn={"Oscar Wilde · The Picture of Dorian Gray · Preface","Wassily Kandinsky · Concerning the Spiritual in Art · V","Percy Bysshe Shelley · A Defence of Poetry","John Keats · Ode on a Grecian Urn · excerpt"};
        readonly Random hgRandom=new Random();

        Task<FrameworkElement> HomeGallery(Route r,CancellationToken ct){
            if(r.Kind=="wishlist")return Task.FromResult<FrameworkElement>(HgWishlist());
            var page=Col();page.SetResourceReference(Panel.BackgroundProperty,"Canvas");
            var lifetime=CancellationTokenSource.CreateLinkedTokenSource(ct);
            var token=lifetime.Token;
            bool closed=false;
            page.Unloaded+=(s,e)=>{if(!closed){closed=true;lifetime.Cancel();lifetime.Dispose();}};
            if(r.Kind=="shelf")HgCollectionPage(page,r.Filter,token);
            else {
                NameControl(page,L("艺术首页"));Add(page,HgHero(),HgDomains());
                var daily=Col();var links=HgDaily();Add(daily,HgHeading(L("艺术日常"),null,null),links);
                var aside=Box(daily,"Canvas",0);aside.CornerRadius=new CornerRadius(0);
                var body=HgSplit(HgShelf("works",token),aside,970,.18,(wide,w)=>{
                    links.Columns=wide?1:2;
                    aside.BorderThickness=new Thickness(wide?1:0,0,0,0);
                    aside.Padding=new Thickness(wide?Math.Min(32,w*.017):0,0,0,0);
                });
                var lower=Box(HgSplit(HgShelf("featured",token),HgShelf("frequent",token),650,.5,null),"Canvas",0);
                lower.BorderThickness=new Thickness(0,1,0,0);lower.CornerRadius=new CornerRadius(0);
                lower.Padding=new Thickness(0,22,0,0);lower.Margin=new Thickness(0,24,0,0);
                Add(page,body,lower);
            }
            return Task.FromResult<FrameworkElement>(page);
        }

        static Grid HgSplit(FrameworkElement left,FrameworkElement right,double breakpoint,double fraction,Action<bool,double> reflow){
            var grid=new Grid();
            grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            grid.ColumnDefinitions.Add(new ColumnDefinition());var last=new ColumnDefinition();grid.ColumnDefinitions.Add(last);
            Add(grid,left,right);
            Action<double> resize=w=>{
                bool wide=w>=breakpoint;last.Width=wide?new GridLength(fraction/(1-fraction),GridUnitType.Star):new GridLength(0);
                Grid.SetColumn(right,wide?1:0);Grid.SetRow(right,wide?0:1);
                left.Margin=new Thickness(0,0,wide?(fraction==.5?16:22):0,0);
                right.Margin=new Thickness(wide&&fraction==.5?16:0,wide?0:22,0,0);
                if(reflow!=null)reflow(wide,w);
            };
            resize(980);grid.SizeChanged+=(s,e)=>{if(e.WidthChanged)resize(e.NewSize.Width);};return grid;
        }

        FrameworkElement HgHero(){
            var hero=new Grid{MinHeight=228,ClipToBounds=true,Background=Brush("#0b1217")};
            var picture=new Image{Height=256,Stretch=Stretch.Uniform,IsHitTestVisible=false};
            var art=new Canvas{ClipToBounds=true,IsHitTestVisible=false};art.Children.Add(picture);
            Canvas.SetRight(picture,0);Canvas.SetTop(picture,-14);
            try {picture.Source=Bitmap(Asset("art-library-still-life.webp"));}catch(System.IO.IOException){}catch(NotSupportedException){}
            var shade=new LinearGradientBrush{StartPoint=new Point(0,.5),EndPoint=new Point(1,.5)};
            shade.GradientStops.Add(new GradientStop(Color.FromArgb(232,12,20,27),0));
            shade.GradientStops.Add(new GradientStop(Color.FromArgb(186,12,20,27),.45));
            shade.GradientStops.Add(new GradientStop(Color.FromArgb(18,12,20,27),.85));
            var copy=Col();copy.VerticalAlignment=VerticalAlignment.Center;copy.HorizontalAlignment=HorizontalAlignment.Left;copy.Margin=new Thickness(32,22,28,22);
            var eyebrow=T("ART LIBRARY",10,true);eyebrow.Foreground=Brush("#e2e6eb");
            var quote=T("",26);quote.FontFamily=new FontFamily("Georgia, Microsoft YaHei UI");quote.Foreground=Brush("#f5f5f3");quote.Margin=new Thickness(0,10,0,5);
            var cite=T("",12);var run=new Run();var link=new Hyperlink(run){Foreground=Brush("#e2e6eb"),TextDecorations=null};cite.Inlines.Add(link);AutomationProperties.SetName(link,L("查看出处"));
            link.Click+=(s,e)=>{string id=hgSources[quoteIndex];try{Process.Start(new ProcessStartInfo("https://www.gutenberg.org/cache/epub/"+id+"/pg"+id+"-images.html"){UseShellExecute=true});}catch(System.ComponentModel.Win32Exception ex){Info(ex.Message);}};
            Action draw=()=>{bool en=UiCulture.TwoLetterISOLanguageName=="en";quote.Text=en?hgQuoteEn[quoteIndex]:quotes[quoteIndex];run.Text="— "+(en?hgCiteEn[quoteIndex]:authors[quoteIndex]+(quoteIndex==3?"节选":""));};draw();
            var actions=new StackPanel{Orientation=Orientation.Horizontal,Margin=new Thickness(0,15,0,0)};
            foreach(var b in new[]{B(L("进入人物 / 组织"),()=>Go(ArtList("people"))),B(L("换一句"),()=>{quoteIndex=(quoteIndex+1+hgRandom.Next(quotes.Length-1))%quotes.Length;draw();})}){
                b.Background=Brush("#aa131c25");b.Foreground=Brush("#f4f6fa");b.BorderBrush=Brush("#50ffffff");b.Margin=new Thickness(0,0,8,0);b.Padding=new Thickness(11,5,11,5);b.MinHeight=32;actions.Children.Add(b);
            }
            Add(copy,eyebrow,quote,cite,actions);Add(hero,art,new Border{Background=shade,IsHitTestVisible=false},copy);
            hero.SizeChanged+=(s,e)=>{hero.Clip=new RectangleGeometry(new Rect(e.NewSize),5,5);if(e.WidthChanged)copy.MaxWidth=Math.Max(250,e.NewSize.Width*.83);};
            hero.Margin=new Thickness(0,0,0,16);return hero;
        }

        static Button HgButton(string name,UIElement content,Action click){
            var b=B("",click);NameControl(b,L(name));b.Content=content;b.Margin=new Thickness(0);b.Padding=new Thickness(1);b.Background=Brush("Transparent");b.BorderBrush=Brush("Transparent");b.HorizontalContentAlignment=HorizontalAlignment.Stretch;return b;
        }
        static TextBlock HgText(string s,double size,bool bold,string ink="Ink",bool verbatim=false){
            var t=T(verbatim?s:L(s),size,bold,ink);t.VerticalAlignment=VerticalAlignment.Center;t.TextWrapping=TextWrapping.NoWrap;t.TextTrimming=TextTrimming.CharacterEllipsis;return t;
        }
        static Grid HgLabel(string glyph,string label,bool bold,bool arrow){
            var g=new Grid();g.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(17)});g.ColumnDefinitions.Add(new ColumnDefinition());
            var icon=HgIcon(glyph,17);icon.Margin=new Thickness(0,1,0,0);
            var text=HgText(label,14,bold);text.Margin=new Thickness(7,0,0,0);Grid.SetColumn(text,1);Add(g,icon,text);
            if(arrow){g.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});var next=HgText("›",18,false,"Muted");next.Margin=new Thickness(6,0,3,0);Grid.SetColumn(next,2);Add(g,next);}
            return g;
        }

        FrameworkElement HgDomains(){
            var g=new Grid();g.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});g.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            g.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});g.ColumnDefinitions.Add(new ColumnDefinition());
            var title=new Border{Height=38,Child=HgText("艺术领域",14,true,"Muted"),Margin=new Thickness(0,0,21,0),VerticalAlignment=VerticalAlignment.Top};
            var entries=new UniformGrid{Columns=8,HorizontalAlignment=HorizontalAlignment.Left};
            for(int i=0;i<arts.Length;i++){
                string k=arts[i];var b=HgButton(artNames[i],HgLabel(k,artNames[i],true,false),()=>Go(ArtList(k)));b.ToolTip=L(hgDomainCopy[i]);b.Height=38;b.Padding=new Thickness(8,0,8,0);Add(entries,b);
            }
            Add(g,title,entries);
            Action<double> resize=w=>{bool english=UiCulture.TwoLetterISOLanguageName=="en";bool small=w<=(english?1170:780);Grid.SetRow(entries,small?1:0);Grid.SetColumn(entries,small?0:1);Grid.SetColumnSpan(entries,small?2:1);entries.Columns=small?(english&&w<550?2:4):8;entries.HorizontalAlignment=small?HorizontalAlignment.Stretch:HorizontalAlignment.Left;};
            resize(980);g.SizeChanged+=(s,e)=>{if(e.WidthChanged)resize(e.NewSize.Width);};
            var divider=Box(g,"Canvas",0);divider.BorderThickness=new Thickness(0,0,0,1);divider.CornerRadius=new CornerRadius(0);divider.Padding=new Thickness(0,0,0,7);divider.Margin=new Thickness(0,0,0,20);return divider;
        }

        UniformGrid HgDaily(){
            var list=new UniformGrid{Columns=1};
            string[] icons={"history","literature","read","heart"},names={"聆听史","正在阅读","已读","Wishlist"};
            Route[] routes={new Route("artlist","listening","","聆听史"),ArtList("literature","reading"),ArtList("literature","read"),new Route("artlist","wishlist","","Wishlist")};
            for(int i=0;i<names.Length;i++){
                var dest=routes[i];var b=HgButton(L(names[i]),HgLabel(icons[i],L(names[i]),false,true),()=>Go(dest));b.MinHeight=44;b.Padding=new Thickness(3,2,3,2);
                var line=Box(b,"Canvas",0);line.BorderThickness=new Thickness(0,0,0,1);line.CornerRadius=new CornerRadius(0);Add(list,line);
            }
            return list;
        }
        static Grid HgHeading(string title,TextBlock count,Action open){
            var grid=new Grid{Margin=new Thickness(0,0,0,12)};
            grid.ColumnDefinitions.Add(new ColumnDefinition());grid.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});
            var text=HgText(title,21,true);
            if(open==null)Add(grid,text);else{var b=HgButton(title,text,open);b.Padding=new Thickness(0);b.HorizontalAlignment=HorizontalAlignment.Left;text.Inlines.Add(new Run("  ›"){FontWeight=FontWeights.Normal});Add(grid,b);}
            if(count!=null){Grid.SetColumn(count,1);count.Margin=new Thickness(10,0,0,0);Add(grid,count);}return grid;
        }
        static string HgName(string key){return L(key=="frequent"?"常驻":key=="featured"?"珍藏":"最近加入的作品");}
        Route HgCollectionRoute(string key){return new Route("artlist","shelf","",HgName(key)){Filter=key};}

        FrameworkElement HgWishlist(){
            var page=Col();page.MaxWidth=940;
            var head=new StackPanel{Orientation=Orientation.Horizontal,Margin=new Thickness(0,8,0,25)};
            var badge=Box(HgIcon("heart",25),"Tint",13);badge.CornerRadius=new CornerRadius(12);badge.BorderThickness=new Thickness(0);
            var title=Col();title.VerticalAlignment=VerticalAlignment.Center;title.Margin=new Thickness(15,0,0,0);Add(title,T("Wishlist",26,true),T(L("想听、想读、想看"),12,false,"Muted"));
            Add(head,badge,title);Add(page,head);
            var list=new UniformGrid{Columns=2};Add(page,list);
            string[] domains={"music","literature","film","stage"},labels={"音乐想听","文学想读","电影想看","戏剧想看"},details={"专辑与发行","原文与译文","电影与剧集","作品、制作与演出"};
            for(int i=0;i<domains.Length;i++){
                string k=domains[i];var line=new Grid();line.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(46)});line.ColumnDefinitions.Add(new ColumnDefinition());line.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});
                var copy=Col();copy.VerticalAlignment=VerticalAlignment.Center;Add(copy,HgText(L(labels[i]),15,true),HgText(L(details[i]),12,false,"Muted"));var arrow=HgText("→",17,false,"Muted");
                Grid.SetColumn(copy,1);Grid.SetColumn(arrow,2);Add(line,HgIcon(k,23),copy,arrow);
                var b=HgButton(L(labels[i]),line,()=>Go(ArtList(k,"wish")));b.SetResourceReference(Button.BackgroundProperty,"Paper");b.SetResourceReference(Button.BorderBrushProperty,"Line");b.MinHeight=96;b.Margin=new Thickness(0,0,10,10);b.Padding=new Thickness(12,10,16,10);Add(list,b);
            }
            page.SizeChanged+=(s,e)=>{if(e.WidthChanged)list.Columns=e.NewSize.Width<550?1:2;};return page;
        }
    }
}
