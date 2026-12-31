using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using System.Windows.Threading;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        DateTime? journalCalendarMonth;
        string journalRecentKind = "diary";
        static readonly string[] journalLogKeys = {"","batch_report","import_report","continuation_report","maintenance_report","technical_report"};
        static readonly string[] journalLogNamesSources = {"全部报告","批次整理","资料导入","阶段续作","维护运维","技术变更"};
        static string[] journalLogNames { get { return UiLabels(journalLogNamesSources); } }

        async Task<FrameworkElement> Journal(Route r, CancellationToken ct) {
            if(r.Page=="personal") return await JournalHome(ct);
            if(r.Kind=="person_note" && r.Id!="") return await JournalPersonDetail(r,ct);
            return await JournalArchive(r,ct);
        }
        static Row JournalQuery(string kind,string day,string search,int offset,int limit,string filter="") {
            var args=D("limit",limit,"offset",offset,"query",search);
            if(kind=="diary") args["diary"]=true;
            if(kind=="ai_diary" || kind=="person_note") args["personal_archive"]=kind;
            if(day!="" && (kind=="diary" || kind=="ai_diary")) args["diary_day"]=day;
            if(filter!="" && kind=="person_note") args["person_relation"]=filter;
            if(filter!="" && kind=="logs") args["log_category"]=filter;
            return args;
        }
        static Button JournalButton(string name,UIElement content,Action action) {
            var button=B("",action);
            button.Content=content; button.HorizontalContentAlignment=HorizontalAlignment.Stretch;
            button.BorderThickness=new Thickness(0); button.Background=Brushes.Transparent;
            button.Margin=new Thickness(0); NameControl(button,name);
            return button;
        }
        static DockPanel JournalLine(UIElement left,UIElement right) {
            var line=new DockPanel{LastChildFill=true};
            DockPanel.SetDock(right,Dock.Right);Add(line,right,left);return line;
        }
        static string JournalTopic(string title) {
            var parts=title.Replace('|','｜').Split('｜');
            return parts.Length==3 ? parts[1].Trim() : title.Trim();
        }
        static string JournalPreview(string body) {
            var value=Regex.Replace(body??"",@"^(?:\s*【主题】[^\r\n]*\r?\n+)?\s*(?:\d{4}[./年-]\d{1,2}[./月-]\d{1,2}日?[^\S\r\n]*(?:\r?\n|$))?","");
            return Excerpt(value);
        }
        void JournalGoto(string kind,string day="") {
            Go(new Route("archive",kind,"",ArchiveName(kind)){Day=day});
        }
        void JournalOpen(Row row,string kind) {
            if(kind=="person_note") Go(new Route("archive",kind,row.Identity(),JournalTopic(row.S("title"))));
            else OpenMemory(row,"personal");
        }
        async Task<FrameworkElement> JournalHome(CancellationToken ct) {
            var now=DateTime.Today;
            var month=journalCalendarMonth??new DateTime(now.Year,now.Month,1);
            var recentTask=service.Get("library",JournalQuery(journalRecentKind,"","",0,4),ct);
            var monthTask=service.Get("diary-calendar",D("diary_month",month.ToString("yyyy-MM")),ct);
            await Task.WhenAll(recentTask,monthTask);
            var page=Col();Add(page,PersonalTabs());
            var sheet=Col();sheet.MaxWidth=1240;
            Add(page,sheet);Add(sheet,JournalCover(now));
            var list=Col();var switches=new WrapPanel();
            foreach(var kind in new[]{"diary","ai_diary"}) {
                string key=kind;
                Add(switches,B(key=="diary"?L("个人日记"):L("AI 日记"),()=>{journalRecentKind=key;Reload();},key==journalRecentKind));
            }
            Add(list,JournalLine(Heading(L("最近日记")),switches));
            var recent=recentTask.Result;
            foreach(var row in recent.Rows()) Add(list,JournalDiaryRow(row,journalRecentKind));
            if(recent.Rows().Count==0) Add(list,T(journalRecentKind=="diary"?L("还没有个人日记"):L("还没有 AI 日记"),14,false,"Muted"));
            var all=B((recent.N("total")>0?L("查看全部 {0} 篇",recent.N("total")):L(journalRecentKind=="diary"?"打开日记库":"打开 AI 日记库"))+"  ›",()=>JournalGoto(journalRecentKind));
            all.HorizontalAlignment=HorizontalAlignment.Left;all.Margin=new Thickness(0,10,0,0);Add(list,all);
            var cal=JournalCalendar(month,monthTask.Result);
            var grid=new Grid();grid.ColumnDefinitions.Add(new ColumnDefinition());grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            Action<double> arrange=width=>{
                bool wide=width>=690;
                grid.ColumnDefinitions[1].Width=new GridLength(wide?Math.Min(342,Math.Max(265,width*.29)):0);
                list.Margin=new Thickness(0,0,wide?Math.Min(48,width*.04):0,wide?0:20);
                Grid.SetRow(cal,wide?0:1);Grid.SetColumn(cal,wide?1:0);
            };
            arrange(900);grid.SizeChanged+=(s,e)=>arrange(e.NewSize.Width);
            Add(grid,list,cal);Add(sheet,grid);
            var clock=new DispatcherTimer{Interval=DateTime.Today.AddDays(1)-DateTime.Now+TimeSpan.FromSeconds(1)};
            clock.Tick+=(s,e)=>{clock.Stop();if(page.IsLoaded)Reload();};
            page.Loaded+=(s,e)=>clock.Start();page.Unloaded+=(s,e)=>clock.Stop();
            return page;
        }
        FrameworkElement JournalCover(DateTime now) {
            var backdrop=new Grid{MinHeight=192,ClipToBounds=true};
            backdrop.Background=new ImageBrush(Bitmap(Asset("personal-writing-desk.webp"))){Stretch=Stretch.UniformToFill};
            var canvas=TryFindResource("Canvas") as SolidColorBrush;
            bool night=canvas!=null && canvas.Color.R<95;
            if(night) Add(backdrop,new Border{Background=new LinearGradientBrush(Color.FromArgb(235,23,32,43),Color.FromArgb(40,23,32,43),0)});
            var text=Col();text.Margin=new Thickness(32,20,32,20);text.VerticalAlignment=VerticalAlignment.Center;
            var title=T(L("个人手记"),14,true);title.Foreground=Brush(night?"#e0e2e5":"#3f474e");
            var linedate=new WrapPanel();var date=T(now.ToString("M",UiCulture),45,true);
            date.FontFamily=new FontFamily("Georgia, SimSun");date.Foreground=Brush(night?"#f7f3ea":"#202933");
            var weekday=T(now.ToString("dddd",locale),15);weekday.Foreground=date.Foreground;
            weekday.VerticalAlignment=VerticalAlignment.Bottom;weekday.Margin=new Thickness(12,0,0,6);
            Add(linedate,date,weekday);
            var write=B(L("写日记"),()=>JournalCompose("diary",""));write.HorizontalAlignment=HorizontalAlignment.Left;
            write.Margin=new Thickness(0,10,0,0);write.Padding=new Thickness(15,6,15,6);
            write.Background=Brush(night?"#dce6ef":"#22334a");write.Foreground=Brush(night?"#172330":"#ffffff");
            Add(text,title,linedate,write);Add(backdrop,text);
            return new Border{Child=backdrop,Margin=new Thickness(0,4,0,24)};
        }
        FrameworkElement JournalDiaryRow(Row row,string kind) {
            var day=row.S("diary_date");DateTime parsed;
            var grid=new Grid();grid.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(82)});grid.ColumnDefinitions.Add(new ColumnDefinition());
            var stamp=Col();stamp.VerticalAlignment=VerticalAlignment.Center;
            if(DateTime.TryParseExact(day,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out parsed)) {
                var number=T(parsed.ToString("dd"),28,true);number.FontFamily=new FontFamily("Georgia, SimSun");
                Add(stamp,number,T(parsed.ToString("Y",UiCulture),11,false,"Muted"));
            } else Add(stamp,T(L("日期存疑"),13,false,"Muted"));
            var copy=Col();copy.VerticalAlignment=VerticalAlignment.Center;
            var title=JournalTopic(row.S("title"));if(day!="")title=title.Replace(day,"").Trim();
            if(title!="")Add(copy,T(title,16,true));
            var preview=JournalPreview(row.S("text"));
            if(preview!="" || title=="") {
                var snippet=T(preview==""?(kind=="diary"?L("个人日记"):L("AI 日记")):preview,14,false,"Muted");
                snippet.TextTrimming=TextTrimming.CharacterEllipsis;snippet.MaxHeight=45;Add(copy,snippet);
            }
            Grid.SetColumn(copy,1);Add(grid,stamp,copy);
            var b=JournalButton(row.S("title"),grid,()=>JournalOpen(row,kind));b.Padding=new Thickness(3,10,3,10);
            var rule=new Border{Child=b,BorderThickness=new Thickness(0,1,0,0)};rule.SetResourceReference(Border.BorderBrushProperty,"Line");
            return rule;
        }
        FrameworkElement JournalCalendar(DateTime month,Row markers) {
            var panel=Col();var nav=new WrapPanel();
            if(month.Year!=DateTime.Today.Year||month.Month!=DateTime.Today.Month)
                Add(nav,B(L("本月"),()=>{journalCalendarMonth=null;Reload();}));
            foreach(int step in new[]{-1,1}) {
                int offset=step;var b=B(offset<0?"‹":"›",()=>{journalCalendarMonth=month.AddMonths(offset);Reload();});
                b.IsEnabled=offset<0?month>new DateTime(100,1,1):month<new DateTime(9999,12,1);
                NameControl(b,offset<0?L("上个月"):L("下个月"));Add(nav,b);
            }
            Add(panel,JournalLine(Heading(month.ToString("Y",UiCulture)),nav));
            var cells=new UniformGrid{Columns=7};
            for(int i=0;i<7;i++) {var label=T(UiCulture.DateTimeFormat.GetShortestDayName((DayOfWeek)((i+1)%7)),12,false,"Muted");label.TextAlignment=TextAlignment.Center;Add(cells,label);}
            for(int i=0;i<((int)month.DayOfWeek+6)%7;i++)Add(cells,new Border());
            for(int i=0;i<DateTime.DaysInMonth(month.Year,month.Month);i++) {
                var d=month.AddDays(i);var key=d.ToString("yyyy-MM-dd");
                int own=markers.Child("days").N(key),ai=markers.Child("ai_days").N(key);bool today=d==DateTime.Today;
                var cell=Col();var number=T(d.Day.ToString(),13,today);number.TextAlignment=TextAlignment.Center;
                if(today)number.SetResourceReference(TextBlock.ForegroundProperty,"AccentInk");Add(cell,number);
                var dots=new StackPanel{Orientation=Orientation.Horizontal,HorizontalAlignment=HorizontalAlignment.Center,Height=5};
                if(own>0)Add(dots,JournalDot("Accent",today));if(ai>0)Add(dots,JournalDot("Muted",today));Add(cell,dots);
                var label=key+(own==0?"":" · "+L("{0} · {1} 篇",L("个人日记"),own))+(ai==0?"":" · "+L("{0} · {1} 篇",L("AI 日记"),ai));
                var b=JournalButton(label,cell,()=>{if(own>0&&ai>0)Run(()=>JournalDayChoice(key,own,ai));else JournalGoto(ai>0?"ai_diary":"diary",key);});
                b.Padding=new Thickness(0);b.ToolTip=label;b.Height=34;
                if(today){
                    b.Content=null;var marker=new Border{Child=cell,Width=32,Height=32,CornerRadius=new CornerRadius(16),HorizontalAlignment=HorizontalAlignment.Center,Padding=new Thickness(0,5,0,0)};
                    marker.SetResourceReference(Border.BackgroundProperty,"Accent");b.Content=marker;
                }
                Add(cells,b);
            }
            Add(panel,cells);var legend=Bar();legend.Margin=new Thickness(0,9,0,0);
            foreach(string kind in new[]{"diary","ai_diary"}) {
                string k=kind,label=k=="diary"?"个人日记":"AI 日记";var content=new StackPanel{Orientation=Orientation.Horizontal};
                Add(content,JournalDot(k=="diary"?"Accent":"Muted",false),T(" "+L(label),12));Add(legend,JournalButton(L(label),content,()=>JournalGoto(k)));
            }
            Add(panel,legend);return panel;
        }
        static Border JournalDot(string color,bool white) {
            var dot=new Border{Width=5,Height=5,Margin=new Thickness(1,0,1,0),CornerRadius=new CornerRadius(3),VerticalAlignment=VerticalAlignment.Center};
            if(white)dot.Background=Brushes.White;else dot.SetResourceReference(Border.BackgroundProperty,color);return dot;
        }
        async Task JournalDayChoice(string day,int own,int ai) {
            var current=route;
            var kinds=new[]{"diary","ai_diary"};
            var rows=await Task.WhenAll(kinds.Select(k=>service.Get("library",JournalQuery(k,day,"",0,4),CancellationToken.None)));
            if(current!=route)return;
            var p=Col();var w=Modal(day,p,500,460);
            for(int i=0;i<2;i++) {
                string k=kinds[i];string label=i==0?"个人日记":"AI 日记";
                Add(p,B(L("{0} · {1} 篇",L(label),i==0?own:ai),()=>{w.Close();JournalGoto(k,day);}));
                foreach(var row in rows[i].Rows())Add(p,Tile(JournalTopic(row.S("title")),JournalPreview(row.S("text")),()=>{w.Close();JournalOpen(row,k);}));
            }
            w.ShowDialog();
        }
    }
}