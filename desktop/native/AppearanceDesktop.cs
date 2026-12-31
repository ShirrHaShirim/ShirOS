using System;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Interop;
using Forms=System.Windows.Forms;
using Drawing=System.Drawing;

namespace ShirOS.Native {
    sealed partial class Shell {
        Forms.NotifyIcon tray;
        Forms.ContextMenuStrip trayMenu;
        bool quitting,inFullscreen;
        System.Windows.Shell.WindowChrome priorChrome;
        WindowState priorState;
        WindowStyle priorStyle;
        ResizeMode priorResize;
        CheckBox fullscreenSwitch,backgroundSwitch;

        void RegisterDesktopBehavior() {
            Loaded+=(s,e)=>{
                if(!ShowInTaskbar||tray!=null)return;
                trayMenu=new Forms.ContextMenuStrip();
                var iconPath=Path.Combine(root,"desktop","shiros-icon.ico");
                var trayIcon=File.Exists(iconPath)?new Drawing.Icon(iconPath):Drawing.SystemIcons.Application;
                tray=new Forms.NotifyIcon{Text="ShirOS",Icon=trayIcon,ContextMenuStrip=trayMenu};
                tray.DoubleClick+=(sender,args)=>Dispatcher.Invoke((Action)ShowDesktop);
                trayMenu.Opening+=(sender,args)=>UpdateTrayMenu();
                tray.Visible=true;
                if(fullScreen)SetDesktopFullscreen(true,false);
            };
            PreviewKeyDown+=(s,e)=>{
                if(e.Key==Key.F11){if(!e.IsRepeat)SetDesktopFullscreen(!inFullscreen,true);e.Handled=true;}
            };
            Closing+=(s,e)=>{
                if(!quitting&&tray!=null&&tray.Visible&&backgroundMode){e.Cancel=true;Hide();}
            };
            Closed+=(s,e)=>{
                quitting=true;
                if(tray!=null){tray.Visible=false;var icon=tray.Icon;tray.Dispose();if(icon!=null)icon.Dispose();}
                if(trayMenu!=null)trayMenu.Dispose();
            };
            if(Application.Current!=null)Application.Current.SessionEnding+=(s,e)=>quitting=true;
        }
        void UpdateTrayMenu() {
            while(trayMenu.Items.Count>0){var old=trayMenu.Items[0];trayMenu.Items.RemoveAt(0);old.Dispose();}
            trayMenu.Items.Add(L("打开 ShirOS"),null,(s,e)=>Dispatcher.Invoke((Action)ShowDesktop));
            var background=new Forms.ToolStripMenuItem(L("关闭窗口后在后台运行")){Checked=backgroundMode};
            background.Click+=(s,e)=>Dispatcher.Invoke((Action)(()=>SetDesktopBackground(!backgroundMode)));
            trayMenu.Items.Add(background);
            trayMenu.Items.Add(new Forms.ToolStripSeparator());
            trayMenu.Items.Add(L("退出桌面程序"),null,(s,e)=>Dispatcher.Invoke((Action)QuitDesktop));
        }
        internal void ShowDesktop(){Show();if(WindowState==WindowState.Minimized)WindowState=inFullscreen?WindowState.Maximized:WindowState.Normal;if(settingsWindow!=null&&settingsWindow.IsVisible)settingsWindow.Activate();else Activate();}
        void QuitDesktop(){quitting=true;Close();}
        void SaveDesktopBehavior() {
            try{PersistAppearance();}
            catch(Exception error){MessageBox.Show(this,L("无法保存窗口设置")+" · "+error.Message,"ShirOS",MessageBoxButton.OK,MessageBoxImage.Warning);}
        }
        void SetDesktopBackground(bool value) {
            backgroundMode=value;if(backgroundSwitch!=null)backgroundSwitch.IsChecked=value;SaveDesktopBehavior();
        }
        void SetDesktopFullscreen(bool value,bool save) {
            if(value!=inFullscreen){
                if(value){
                    priorState=WindowState;priorStyle=WindowStyle;priorResize=ResizeMode;priorChrome=System.Windows.Shell.WindowChrome.GetWindowChrome(this);System.Windows.Shell.WindowChrome.SetWindowChrome(this,null);
                    WindowState=WindowState.Normal;WindowStyle=WindowStyle.None;ResizeMode=ResizeMode.NoResize;WindowState=WindowState.Maximized;
                } else {
                    WindowState=WindowState.Normal;WindowStyle=priorStyle;ResizeMode=priorResize;System.Windows.Shell.WindowChrome.SetWindowChrome(this,priorChrome);WindowState=priorState;
                }
                inFullscreen=value;
            }
            fullScreen=value;if(fullscreenSwitch!=null)fullscreenSwitch.IsChecked=value;
            if(save)SaveDesktopBehavior();
        }
        FrameworkElement DesktopBehaviorSettings() {
            var list=Col();Add(list,Heading(L("窗口与后台")));
            fullscreenSwitch=new CheckBox{Content=L("全屏显示")+"   F11",IsChecked=fullScreen,Margin=new Thickness(0,7,0,10)};
            backgroundSwitch=new CheckBox{Content=L("关闭窗口后在后台运行"),IsChecked=backgroundMode,Margin=new Thickness(0,7,0,12)};
            fullscreenSwitch.SetResourceReference(Control.ForegroundProperty,"Ink");backgroundSwitch.SetResourceReference(Control.ForegroundProperty,"Ink");
            fullscreenSwitch.Click+=(s,e)=>SetDesktopFullscreen(fullscreenSwitch.IsChecked==true,true);
            backgroundSwitch.Click+=(s,e)=>SetDesktopBackground(backgroundSwitch.IsChecked==true);
            var exit=B(L("退出桌面程序"),()=>{if(Confirm(L("退出 ShirOS 桌面程序？"),"ShirOS"))QuitDesktop();});
            exit.HorizontalAlignment=HorizontalAlignment.Left;Add(list,fullscreenSwitch,backgroundSwitch,exit);return list;
        }
        sealed class NativeOwner:Forms.IWin32Window {
            public IntPtr Handle{get;private set;}
            public NativeOwner(Window owner){Handle=new WindowInteropHelper(owner).Handle;}
        }
        void PickThemeColor(bool accent) {
            using(var picker=new Forms.ColorDialog{Color=ReadRgb(accent?AccentHex:CanvasHex),FullOpen=true,AnyColor=true}){
                if(picker.ShowDialog(new NativeOwner(settingsWindow??this))!=Forms.DialogResult.OK)return;
                string oldAccent=AccentHex,oldCanvas=CanvasHex;
                customAccent=accent?Css(picker.Color):oldAccent;customCanvas=accent?oldCanvas:Css(picker.Color);
                customColors=true;SaveAppearance();
            }
        }
    }
}