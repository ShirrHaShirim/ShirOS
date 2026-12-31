using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string MemoDate(string value,bool monthOnly=false) {
            DateTimeOffset dt;
            if(DateTimeOffset.TryParse(value,out dt))return dt.ToLocalTime().ToString(monthOnly?"yyyy 年 M 月":"yyyy-MM-dd HH:mm");
            return value;
        }
        static string MemoJoin(params string[] values){return String.Join("  ·  ",values.Where(x=>!String.IsNullOrWhiteSpace(x)));}
        static bool MemoFlag(Row row,string key){bool b;return Boolean.TryParse(row.S(key),out b)&&b;}
        static bool MemoDateLine(string line) {
            // A bare timestamp often occupies a separate line after an import header.
            string t=Regex.Replace(line,@"^(?:[-*+]\s+|#{1,6}\s+|(?:日期|时间)\s*[:：]\s*)","");
            return Regex.IsMatch(t,@"^(?:\d{4}[-./年]\d{1,2}|\d{1,2}[:：]\d{2})[\d\s年月日时点分秒周星期一二三四五六天上下午夜至UTCZGMTt z，,（）()：:./+\-~—–]*$");
        }
        static string MemoExcerpt(string raw) {
            string sample=raw??"";if(sample.Length>2000)sample=sample.Substring(0,2000);
            var lines=Regex.Split(sample,@"\r?\n|(?=【[^【】\n]{1,12}】)").Select(s=>s.Trim()).Where(s=>s!="").ToArray();
            var prose=lines.Where(s=>!Regex.IsMatch(s,@"^#{1,6}\s|^【[^】]+】$")).ToArray();
            string selected=prose.FirstOrDefault(s=>!MemoDateLine(s)&&!Regex.IsMatch(s,@"^【(?:记录类型|主题|日期|时间范围|适用范围|环境|状态)】"))
                ??prose.FirstOrDefault(s=>s.StartsWith("【状态】"))??prose.FirstOrDefault(s=>!MemoDateLine(s))??prose.FirstOrDefault()??lines.FirstOrDefault()??"";
            selected=Regex.Replace(selected,@"^(?:#{1,6}|[-*+]|\d+[.)])\s+","");
            selected=Regex.Replace(selected,@"^【([^】]+)】\s*(?=\S)","$1 · ");
            selected=Regex.Replace(selected,@"\x60([^\x60\n]+)\x60","$1");
            return selected.Length>260?selected.Substring(0,259)+"…":selected;
        }
        static string[] MemoTitleParts(string title){
            var parts=Regex.Split(title,@"\s*｜\s*|\s+\|\s+").Select(s=>s.Trim()).ToArray();
            return parts.Length==3&&parts.All(s=>s!="")&&!Regex.IsMatch(parts[2],@"^\d{4}[-年/]")?parts:new string[0];
        }
        static string MemoBody(Row row){return row.S("text",row.S("content",row.S("normalized_text",row.S("body"))));}
        static TextBox MemoReader(string text,double maxHeight=430) {
            var field=new TextBox{Text=text??"",IsReadOnly=true,TextWrapping=TextWrapping.Wrap,AcceptsReturn=true,MaxHeight=maxHeight,
                BorderThickness=new Thickness(0),Padding=new Thickness(10),VerticalScrollBarVisibility=ScrollBarVisibility.Auto,FontSize=14};
            field.SetResourceReference(Control.BackgroundProperty,"Paper");field.SetResourceReference(Control.ForegroundProperty,"Ink");
            return field;
        }
        static Expander MemoFold(string title,UIElement content,bool open=false) {
            var box=new Expander{Header=title,Content=content,IsExpanded=open,Margin=new Thickness(0,8,0,5),Padding=new Thickness(5)};
            box.SetResourceReference(Control.ForegroundProperty,"Ink");return box;
        }
        Button MemoCard(Row item,string section) {
            string title=item.S("title","未命名内容");
            string[] parts=MemoTitleParts(title);
            var content=Col();
            string top=parts.Length>1?MemoJoin(parts[0],parts[2]):L(item.S("kind",item.S("source_kind","文本")));
            if(top!=""){var category=T(top,11,true,"Muted");category.TextTrimming=TextTrimming.CharacterEllipsis;category.MaxHeight=20;Add(content,category);}
            var name=T(parts.Length>1?parts[1]:title,18,true);name.Margin=new Thickness(0,4,0,6);name.MaxHeight=54;name.TextTrimming=TextTrimming.CharacterEllipsis;Add(content,name);
            var desc=T(MemoExcerpt(MemoBody(item)),13,false,"Muted");desc.LineHeight=20;desc.MaxHeight=40;desc.TextTrimming=TextTrimming.CharacterEllipsis;Add(content,desc);
            var ev=item.Child("evidence");
            var meta=new DockPanel{Margin=new Thickness(0,12,0,0)};
            var badge=T(MemoJoin(ev.S("ev"),ev.S("label")),11,false,"Muted");DockPanel.SetDock(badge,Dock.Right);
            var stamp=T(MemoDate(item.S("diary_date",item.S("added_at",item.S("created_at")))),11,false,"Muted");
            Add(meta,badge,stamp);
            var layout=new DockPanel{LastChildFill=true};DockPanel.SetDock(meta,Dock.Bottom);layout.Children.Add(meta);layout.Children.Add(content);
            var tile=B("",()=>OpenMemory(item,section));tile.Content=layout;tile.HorizontalContentAlignment=HorizontalAlignment.Stretch;tile.VerticalContentAlignment=VerticalAlignment.Stretch;
            tile.Padding=new Thickness(16,12,16,12);tile.Margin=new Thickness(0,0,8,8);NameControl(tile,title);return tile;
        }
        async Task<FrameworkElement> Library(Route r,CancellationToken ct) {
            bool conversations=r.Kind=="conversations";
            var data=await service.Get("library",MemoLibraryQuery(r),ct);
            var page=Col();var title=conversations?"对话档案":"记忆库";
            Add(page,CatalogBanner(title,L("共 ")+data.N("total")+L(" 条")));
            var controls=Search(r,L("搜索")+title);
            var commands=Bar();
            Add(commands,B(r.Filter==""?L("按标签筛选"):L("已筛选标签"),()=>Run(()=>ChooseTag(r))),
                B(conversations?L("全部记忆"):L("对话档案"),()=>Go(new Route("memory",conversations?"":"conversations"))),
                B(L("导出 Markdown"),()=>Run(async()=>SaveBytes(await service.Bytes("export-md",null,CancellationToken.None),"shiros-memories.md"))),
                B(L("添加记忆"),()=>Run(Import),true));
            var toolbar=new Grid();toolbar.ColumnDefinitions.Add(new ColumnDefinition());toolbar.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});
            toolbar.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});toolbar.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            Action<double> arrange=width=>{bool stacked=width<810;Grid.SetColumn(commands,stacked?0:1);Grid.SetRow(commands,stacked?1:0);commands.HorizontalAlignment=stacked?HorizontalAlignment.Left:HorizontalAlignment.Right;};
            arrange(1000);toolbar.SizeChanged+=(s,e)=>{if(e.WidthChanged)arrange(e.NewSize.Width);};Add(toolbar,controls,commands);Add(page,toolbar);
            var items=data.Rows();
            if(items.Count==0)Add(page,Box(T(r.Query==""?L("暂无记录"):L("没有符合条件的记录"),16,false,"Muted"),"Paper",24));
            {
                foreach(var group in items.GroupBy(x=>MemoDate(x.S("added_at",x.S("created_at")),true))){
                    if(group.Key!="")Add(page,Heading(group.Key));var cards=new System.Windows.Controls.Primitives.UniformGrid{Columns=1};
                    cards.SizeChanged+=(s,e)=>{int n=e.NewSize.Width>=1060?3:e.NewSize.Width>=620?2:1;if(cards.Columns!=n)cards.Columns=n;};Add(page,cards);
                    foreach(var item in group)Add(cards,MemoCard(item,"memory"));
                }
            }
            Pager(page,r,data.N("total"),PageSize);return page;
        }
    }
}