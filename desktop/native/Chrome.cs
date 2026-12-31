using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Shell;
using Shape=System.Windows.Shapes.Path;

namespace ShirOS.Native {
    sealed partial class Shell {
        readonly Dictionary<string,TextBlock> counters=new Dictionary<string,TextBlock>();
        readonly StackPanel crumbs=new StackPanel{Orientation=Orientation.Horizontal,VerticalAlignment=VerticalAlignment.Center};
        readonly ScrollViewer pageScroll=new ScrollViewer();
        Button themeButton, railToggle;
        bool? railOverride;
        bool compact;
        static readonly Dictionary<string,string> paths=new Dictionary<string,string>{
            {"chat","M5,4 L19,4 Q21,4 21,6 L21,15 Q21,17 19,17 L11,17 6,21 6,17 5,17 Q3,17 3,15 L3,6 Q3,4 5,4 Z M7,9 L17,9 M7,12 L14,12"},
            {"memory","M4,5 L10,5 Q11,5 12,6 Q13,5 15,5 L20,5 20,19 15,19 Q13,19 12,20 Q11,19 9,19 L4,19 Z M12,6 L12,19"},
            {"art","M4,4 L20,4 20,20 4,20 Z M4,17 L10,11 14,15 17,12 20,15 M8,8 L8.5,8"},
            {"personal","M15.5,8 A3.5,3.5 0 1 1 8.5,8 A3.5,3.5 0 1 1 15.5,8 M5,20 L5,19 A7,7 0 0 1 19,19 L19,20"},
            {"files","M3,7 Q3,5 5,5 L10,5 12,8 19,8 Q21,8 21,10 L21,18 Q21,20 19,20 L5,20 Q3,20 3,18 Z"},
            {"review","M5,5 L19,5 19,19 5,19 Z M8,12 L11,15 16,9"},
            {"knowledge","M4,7 L10,7 M15,7 L20,7 M4,17 L7,17 M12,17 L20,17 M15,7 A2.5,2.5 0 1 1 10,7 A2.5,2.5 0 1 1 15,7 M12,17 A2.5,2.5 0 1 1 7,17 A2.5,2.5 0 1 1 12,17"},
            {"settings","M9,3 L15,3 16,6 19,6 21,10 19,12 21,15 19,18 16,18 14,21 10,21 8,18 5,18 3,15 5,12 3,9 5,6 8,6 Z M15,12 A3,3 0 1 1 9,12 A3,3 0 1 1 15,12"},
            {"rail","M3,5 L21,5 21,19 3,19 Z M10,5 L10,19"},
            {"back","M15,5 L8,12 15,19"},{"forward","M9,5 L16,12 9,19"},
            {"min","M4,15 L20,15"},{"max","M5,5 L19,5 19,19 5,19 Z"},{"close","M5,5 L19,19 M19,5 L5,19"}
        };
        static Viewbox Glyph(string key,double size,string color) {
            var path=new Shape{Data=Geometry.Parse(paths[key]),StrokeThickness=1.65,StrokeLineJoin=PenLineJoin.Round,StrokeStartLineCap=PenLineCap.Round,StrokeEndLineCap=PenLineCap.Round};
            if(color.StartsWith("#")) path.Stroke=Brush(color);else path.SetResourceReference(Shape.StrokeProperty,color);
            var drawing=new Canvas{Width=24,Height=24};drawing.Children.Add(path);return new Viewbox{Width=size,Height=size,Child=drawing,VerticalAlignment=VerticalAlignment.Center};
        }
        Button Tool(string key,string label,Action action){
            var b=B("",action);b.Content=Glyph(key,15,"Ink");BindUi(b,FrameworkElement.ToolTipProperty,label);BindUi(b,System.Windows.Automation.AutomationProperties.NameProperty,label);b.MinWidth=30;b.Height=30;b.Margin=new Thickness(1,0,1,0);b.Padding=new Thickness(6);b.Background=Brush("Transparent");b.BorderThickness=new Thickness(0);return b;
        }
        void ConfigureChrome(){
            WindowStyle=WindowStyle.None;
            WindowChrome.SetWindowChrome(this,new WindowChrome{CaptionHeight=0,GlassFrameThickness=new Thickness(0),CornerRadius=new CornerRadius(0),ResizeBorderThickness=new Thickness(6),UseAeroCaptionButtons=false});
            frame.SetResourceReference(Grid.BackgroundProperty,"Canvas");
            SizeChanged+=(s,e)=>{bool narrow=e.NewSize.Width<970;if(narrow!=compact){compact=narrow;railOverride=null;UpdateRail();}};
        }
        void UpdateRail(){bool hide=!(railOverride??!compact);rail.Visibility=hide?Visibility.Collapsed:Visibility.Visible;frame.ColumnDefinitions[0].Width=new GridLength(hide?0:226);}
        void Header(DockPanel main){
            var tools=new DockPanel{Margin=new Thickness(12,4,8,4),MinHeight=39};
            var left=new StackPanel{Orientation=Orientation.Horizontal};
            prev=Tool("back","后退 (Alt+←)",()=>History(back,forward));next=Tool("forward","前进 (Alt+→)",()=>History(forward,back));
            railToggle=Tool("rail","切换侧栏",ToggleRail);Add(left,railToggle,prev,next);
            var separator=new Border{Width=1,Height=16,Margin=new Thickness(8,0,10,0)};separator.SetResourceReference(Border.BackgroundProperty,"Line");Add(left,separator);
            DockPanel.SetDock(left,Dock.Left);tools.Children.Add(left);
            var right=new StackPanel{Orientation=Orientation.Horizontal,VerticalAlignment=VerticalAlignment.Center};themeButton=B(L("外观"),()=>OpenAppearance(themeButton));RefreshThemeBadge();themeButton.FontSize=12;themeButton.Margin=new Thickness(0,0,3,0);
            Add(right,themeButton,Tool("settings","设置",OpenDesktopSettings),Tool("min","最小化窗口",()=>SystemCommands.MinimizeWindow(this)),Tool("max","最大化或还原窗口",MaxRestore),Tool("close","关闭窗口",Close));
            DockPanel.SetDock(right,Dock.Right);tools.Children.Add(right);
            var pathView=new ScrollViewer{Content=crumbs,HorizontalScrollBarVisibility=ScrollBarVisibility.Auto,VerticalScrollBarVisibility=ScrollBarVisibility.Disabled,VerticalAlignment=VerticalAlignment.Center};
            pathView.ScrollChanged+=(s,e)=>{if(e.ExtentWidthChange!=0||e.ViewportWidthChange!=0)pathView.ScrollToRightEnd();};
            pathView.PreviewMouseWheel+=(s,e)=>{if(pathView.ScrollableWidth>0){pathView.ScrollToHorizontalOffset(pathView.HorizontalOffset-Math.Sign(e.Delta)*95);e.Handled=true;}};
            tools.Children.Add(pathView);
            var top=Box(tools,"Paper",0);top.CornerRadius=new CornerRadius(0);top.BorderThickness=new Thickness(0,0,0,1);
            top.MouseLeftButtonDown+=(s,e)=>{var element=e.OriginalSource as DependencyObject;
                while(element!=null && element!=top){if(element is Button || element is System.Windows.Controls.Primitives.ScrollBar || element is System.Windows.Controls.Primitives.Thumb)return;var inline=element as FrameworkContentElement;element=inline==null?VisualTreeHelper.GetParent(element):inline.Parent;}
                if(e.ClickCount==2)MaxRestore();else if(e.LeftButton==MouseButtonState.Pressed){if(inFullscreen)SetDesktopFullscreen(false,true);if(WindowState==WindowState.Maximized)WindowState=WindowState.Normal;DragMove();}};
            DockPanel.SetDock(top,Dock.Top);main.Children.Add(top);
        }
        void RefreshThemeBadge(){
            if(themeButton==null)return;
            var row=new StackPanel{Orientation=Orientation.Horizontal,VerticalAlignment=VerticalAlignment.Center};
            var dot=new System.Windows.Shapes.Ellipse{Width=10,Height=10,Margin=new Thickness(0,0,6,0),VerticalAlignment=VerticalAlignment.Center};
            dot.SetResourceReference(System.Windows.Shapes.Shape.FillProperty,"Accent");
            var label=T("",12);BindUi(label,TextBlock.TextProperty,relief?"新拟物":"扁平");Add(row,dot,label);
            themeButton.Content=row;BindUi(themeButton,ToolTipProperty,"外观与主题");NameControl(themeButton,L("外观与主题"));
        }
        void MaxRestore(){if(inFullscreen){SetDesktopFullscreen(false,true);SystemCommands.MaximizeWindow(this);return;}if(WindowState==WindowState.Maximized)SystemCommands.RestoreWindow(this);else SystemCommands.MaximizeWindow(this);}
        void SetCrumbs(Route current,string key,string label){
            DrawRouteTrail(current,key,label,null);
        }
        FrameworkElement CatalogBanner(string title,string subtitle){
            var grid=new Grid{Height=134,ClipToBounds=true};
            var caption=Col();caption.VerticalAlignment=VerticalAlignment.Center;caption.Margin=new Thickness(28,0,0,0);
            var note=T(subtitle,12,false,"Muted");note.Margin=new Thickness(0,8,0,0);
            Add(caption,T(title,40,true),note);
            var shelf=new StackPanel{Orientation=Orientation.Horizontal,VerticalAlignment=VerticalAlignment.Bottom,HorizontalAlignment=HorizontalAlignment.Right,Margin=new Thickness(0,0,32,-1),IsHitTestVisible=false};
            int[] widths={22,33,14,31,16,22,33},heights={89,107,81,97,102,88,96};
            for(int i=0;i<widths.Length;i++){
                var ink=new Canvas{Width=widths[i]-2,Height=heights[i]-2};bool striped=i==1||i==6;
                var book=new Border{Width=widths[i],Height=heights[i],Child=ink,BorderThickness=new Thickness(i==3?2:1),Margin=new Thickness(i==6?26:3,0,0,0),VerticalAlignment=VerticalAlignment.Bottom};
                book.SetResourceReference(Border.BorderBrushProperty,"Accent");
                if(!striped&&i!=3)book.SetResourceReference(Border.BackgroundProperty,"Accent");
                if(i==4)book.Opacity=.48;
                if(striped)for(int n=3;n<(i==1?ink.Width:ink.Height);n+=5){
                    var stripe=new Border{Width=i==1?1:ink.Width,Height=i==1?ink.Height:1};stripe.SetResourceReference(Border.BackgroundProperty,"Accent");
                    Canvas.SetLeft(stripe,i==1?n:0);Canvas.SetTop(stripe,i==1?0:n);ink.Children.Add(stripe);
                }
                var mark=new Border{Width=widths[i]*.6,Height=i==3?heights[i]*.45:4,BorderThickness=new Thickness(0,1,0,1)};
                mark.SetResourceReference(Border.BorderBrushProperty,i==3?"Accent":"Tint");Canvas.SetTop(mark,heights[i]*.12);Canvas.SetLeft(mark,widths[i]*.16);ink.Children.Add(mark);
                if(i==6){book.RenderTransformOrigin=new Point(1,1);book.RenderTransform=new RotateTransform(-16);}
                shelf.Children.Add(book);
            }
            Add(grid,shelf,caption);var banner=Box(grid,"Tint",0);banner.CornerRadius=new CornerRadius(0);
            banner.BorderThickness=new Thickness(0,1,0,1);banner.Margin=new Thickness(0,0,0,18);return banner;
        }
        async Task LoadCounts(CancellationToken ct){
            var data=await service.Get("session",null,ct);var stats=data.Child("stats");ct.ThrowIfCancellationRequested();
            counters["memory"].Text=stats.S("memories");counters["review"].Text=stats.S("candidates");
        }
    }
}