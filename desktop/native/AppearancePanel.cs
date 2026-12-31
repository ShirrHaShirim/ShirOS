using System;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;

namespace ShirOS.Native {
    sealed partial class Shell {
        Popup appearancePopup;
        StackPanel popupAppearance,settingsAppearance;
        TextBlock popupNotice,settingsNotice;
        string themeNotice="";
        void SetThemeNotice(string text) {
            themeNotice=text;
            foreach(var notice in new[]{popupNotice,settingsNotice})if(notice!=null){
                notice.Text=L(text);notice.Visibility=String.IsNullOrEmpty(text)?Visibility.Collapsed:Visibility.Visible;
            }
        }
        void OpenAppearance(FrameworkElement anchor) {
            if(appearancePopup!=null&&appearancePopup.IsOpen){appearancePopup.IsOpen=false;return;}
            var host=Col();popupAppearance=host;RenderThemePanel(host,true);
            var scroll=new ScrollViewer{Content=host,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,
                HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled,MaxHeight=Math.Min(600,Math.Max(230,SystemParameters.WorkArea.Height-112))};
            var box=Box(scroll,"Paper",16);box.Width=336;box.CornerRadius=new CornerRadius(10);box.Resources=Resources;
            var popup=new Popup{Child=box,PlacementTarget=anchor,Placement=PlacementMode.Bottom,StaysOpen=false,AllowsTransparency=true,
                VerticalOffset=6,Focusable=true};
            appearancePopup=popup;
            popup.Closed+=(s,e)=>{if(appearancePopup==popup){appearancePopup=null;popupAppearance=null;popupNotice=null;}};
            box.PreviewKeyDown+=(s,e)=>{if(e.Key==Key.Escape){popup.IsOpen=false;anchor.Focus();e.Handled=true;}};
            popup.IsOpen=true;host.MoveFocus(new TraversalRequest(FocusNavigationDirection.First));
        }
        void RefreshThemePanels() {
            if(settingsAppearance!=null)RenderThemePanel(settingsAppearance,false);
            if(popupAppearance!=null)RenderThemePanel(popupAppearance,true);
        }
        Button ThemeChoice(string label,Action onClick,bool selected) {
            var button=B(L(label),onClick);
            button.Background=Brushes.Transparent;
            if(selected){button.SetResourceReference(Control.BorderBrushProperty,"Accent");button.SetResourceReference(Control.BackgroundProperty,"Tint");button.FontWeight=FontWeights.SemiBold;}
            NameControl(button,L(label));AutomationProperties.SetItemStatus(button,selected?L("已选择"):"");
            return button;
        }
        static Grid PairGrid() {
            var grid=new Grid();grid.ColumnDefinitions.Add(new ColumnDefinition());grid.ColumnDefinitions.Add(new ColumnDefinition());return grid;
        }
        static Border PreviewSurface(double width,double height,string fill) {
            var b=new Border{Width=width,Height=height,CornerRadius=new CornerRadius(4),VerticalAlignment=VerticalAlignment.Center,HorizontalAlignment=HorizontalAlignment.Center};
            b.SetResourceReference(Border.BackgroundProperty,fill);return b;
        }
        Button StyleTile(bool raised) {
            var label=raised?"新拟物":"扁平";
            var button=ThemeChoice(label,()=>{relief=raised;SaveAppearance();},relief==raised);
            var stack=Col();var sample=new Border{Height=44,Margin=new Thickness(0,0,0,6),CornerRadius=new CornerRadius(5),ClipToBounds=true};
            sample.SetResourceReference(Border.BackgroundProperty,raised?"Canvas":"Soft");
            if(raised) {
                var inner=PreviewSurface(64,23,"Paper");
                inner.Effect=new DropShadowEffect{BlurRadius=5,Opacity=.32,Direction=280,ShadowDepth=2,Color=Colors.Gray};sample.Child=inner;
            } else {
                var g=new Grid{Width=67,Height=26,HorizontalAlignment=HorizontalAlignment.Center,VerticalAlignment=VerticalAlignment.Center};
                g.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(14)});g.ColumnDefinitions.Add(new ColumnDefinition());
                var rail=PreviewSurface(14,26,"Accent");var leaf=PreviewSurface(50,26,"Paper");Grid.SetColumn(leaf,1);
                Add(g,rail,leaf);sample.Child=g;
            }
            Add(stack,sample,T(L(label),14,true));button.Content=stack;button.HorizontalContentAlignment=HorizontalAlignment.Stretch;
            button.Padding=new Thickness(9,7,9,7);return button;
        }
        TextBlock ThemeLabel(string text){var t=T(L(text),13,true,"Muted");t.Margin=new Thickness(0,10,0,6);return t;}
        Button ColorButton(string label,string hex,Action handler,bool selected,bool showHex=false) {
            var btn=ThemeChoice(label,handler,selected);
            var chip=new StackPanel{Orientation=Orientation.Horizontal};
            var dot=new Ellipse{Width=13,Height=13,Fill=Brush(hex),StrokeThickness=1,Margin=new Thickness(0,0,7,0)};
            dot.SetResourceReference(Shape.StrokeProperty,"Line");Add(chip,dot,T(L(label),13));
            if(showHex){var code=T(hex.ToUpperInvariant(),11,false,"Muted");code.VerticalAlignment=VerticalAlignment.Center;code.Margin=new Thickness(5,0,0,0);Add(chip,code);}
            btn.Content=chip;btn.Padding=new Thickness(9,5,9,5);NameControl(btn,L(label)+(showHex?" "+hex:""));return btn;
        }
        void RenderThemePanel(StackPanel target,bool compact) {
            target.Children.Clear();
            if(compact){var head=T(L("外观"),18,true);head.Margin=new Thickness(0,0,0,8);Add(target,head);}
            var styles=PairGrid();var flat=StyleTile(false);var raised=StyleTile(true);Grid.SetColumn(raised,1);Add(styles,flat,raised);Add(target,styles);
            var modes=Bar();modes.Margin=new Thickness(0);
            for(int i=0;i<2;i++){
                bool next=i==1;Add(modes,ThemeChoice(next?L("深色"):L("浅色"),()=>{
                    if(dark!=next){dark=next;if(customColors)customCanvas=DefaultCanvas;SaveAppearance();}
                },dark==next));
            }
            Add(target,ThemeLabel("显示模式"),modes);
            var swatches=Bar();swatches.Margin=new Thickness(0);
            for(int i=0;i<presetNames.Length;i++){
                int index=i;Add(swatches,ColorButton(presetNames[index],palette[index,dark?3:0],
                    ()=>{hue=index;customColors=false;SaveAppearance();},!customColors&&hue==index));
            }
            Add(target,ThemeLabel("配色"),swatches);
            var custom=Bar();custom.Margin=new Thickness(0);
            Add(custom,ColorButton(L("主题色"),AccentHex,()=>PickThemeColor(true),false,true),
                       ColorButton(L("背景色"),CanvasHex,()=>PickThemeColor(false),false,true));
            Add(target,ThemeLabel("自定义颜色"),custom);
            if(customColors){var reset=B(L("恢复默认配色"),()=>{customColors=false;SaveAppearance();});reset.HorizontalAlignment=HorizontalAlignment.Left;Add(target,reset);}
            var status=T(themeNotice,12,false,"Muted");status.Visibility=themeNotice==""?Visibility.Collapsed:Visibility.Visible;
            if(compact)popupNotice=status;else settingsNotice=status;Add(target,status);
        }
        void OpenDesktopSettings() {
            if(settingsWindow!=null){settingsWindow.Activate();return;}
            var window=new Window{Owner=this,Title=L("设置"),WindowStartupLocation=WindowStartupLocation.CenterOwner,
                Width=Math.Min(690,Math.Max(340,ActualWidth-32)),Height=Math.Min(810,Math.Max(260,ActualHeight-48)),
                MinWidth=340,MinHeight=260,MaxWidth=Math.Max(340,SystemParameters.WorkArea.Width),
                MaxHeight=Math.Max(260,SystemParameters.WorkArea.Height),ShowInTaskbar=false,Icon=Icon,FontFamily=FontFamily};
            settingsWindow=window;window.Resources=Resources;window.SetResourceReference(Window.BackgroundProperty,"Canvas");
            BindUi(window,Window.TitleProperty,"设置");
            var layout=new DockPanel();var footer=Bar();footer.HorizontalAlignment=HorizontalAlignment.Right;footer.Margin=new Thickness(14,8,12,8);
            var done=B(L("完成"),window.Close,true);BindUi(done,ContentControl.ContentProperty,"完成");done.IsCancel=true;Add(footer,done);
            DockPanel.SetDock(footer,Dock.Bottom);Add(layout,footer);
            settingsScroll=new ScrollViewer{Padding=new Thickness(16,14,16,0),HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled,
                VerticalScrollBarVisibility=ScrollBarVisibility.Auto,Content=SettingsSections(false)};
            Add(layout,settingsScroll);window.Content=layout;
            try{window.ShowDialog();}finally{settingsWindow=null;settingsScroll=null;}
        }
        void RefreshDesktopSettingsLocale() {
            if(settingsWindow==null||settingsScroll==null||!settingsWindow.IsVisible)return;
            // SelectionChanged is still routing through the old picker. Swap after that input event.
            var window=settingsWindow;
            Dispatcher.BeginInvoke(new Action(()=>{
                if(window!=settingsWindow||settingsScroll==null)return;
                double offset=settingsScroll.VerticalOffset;
                settingsScroll.Content=SettingsSections(false);
                settingsScroll.UpdateLayout();settingsScroll.ScrollToVerticalOffset(offset);
                var picker=FindSettingsLocale(settingsScroll);
                if(picker!=null&&window.IsActive)picker.Focus();
            }),System.Windows.Threading.DispatcherPriority.Loaded);
        }
        ComboBox FindSettingsLocale(DependencyObject element){
            var picker=element as ComboBox;
            if(picker!=null&&picker.Items.Contains("English")&&picker.Items.Contains("简体中文"))return picker;
            foreach(var child in LogicalTreeHelper.GetChildren(element)){
                var node=child as DependencyObject;if(node==null)continue;
                var found=FindSettingsLocale(node);if(found!=null)return found;
            }
            return null;
        }
        Window settingsWindow;
        ScrollViewer settingsScroll;
        FrameworkElement SettingsPage() {return SettingsSections(true);}
        FrameworkElement SettingsSections(bool withTitle) {
            var panel=Col();
            panel.MaxWidth=750;
            if(withTitle){var title=T(L("设置"),27,true);title.Margin=new Thickness(0,2,0,12);Add(panel,title);}
            settingsAppearance=Col();settingsAppearance.MaxWidth=477;settingsAppearance.HorizontalAlignment=HorizontalAlignment.Left;
            RenderThemePanel(settingsAppearance,false);
            var theme=Col();Add(theme,Heading(L("颜色主题")),settingsAppearance);
            foreach(var section in new FrameworkElement[]{ClientSettings(),theme,LocaleSelector(),CaptureSettings(),FileSyncSettings(),PrivacyReviewSettings(),DesktopBehaviorSettings()}){
                var box=Box(section,"Paper",16);box.Margin=new Thickness(0,0,0,12);Add(panel,box);
            }
            var original=settingsAppearance;
            panel.Unloaded+=(s,e)=>{if(original==settingsAppearance){settingsAppearance=null;settingsNotice=null;fullscreenSwitch=null;backgroundSwitch=null;}};
            return panel;
        }
    }
}