using System;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        readonly ConditionalWeakTable<Route,Route> memoOrigins=new ConditionalWeakTable<Route,Route>();
        bool memoDirectoryCollapsed;
        void OpenIndexedMemory(Row item,Route origin) {
            var next=new Route("record","",item.Identity(),item.S("title","记忆")){Filter="memory"};
            memoOrigins.Add(next,origin.Copy());Go(next);
        }
        static Row MemoLibraryQuery(Route index) {
            var query=D("query",index.Query,"offset",index.Offset,"limit",PageSize);
            if(index.Kind=="conversations")query["conversations"]=true;
            if(index.Filter=="__none__")query["untagged"]=true;else if(index.Filter!="")query["tag_id"]=index.Filter;
            return query;
        }
        async Task<FrameworkElement> MemoWithDirectory(Route record,StackPanel reading,CancellationToken ct) {
            Route origin;if(!memoOrigins.TryGetValue(record,out origin))origin=back.FirstOrDefault(x=>x.Page=="memory")??new Route("memory");
            Route index=origin.Copy();var shell=Col();var commands=Bar();var grid=new Grid();var left=new ColumnDefinition();
            grid.ColumnDefinitions.Add(left);grid.ColumnDefinitions.Add(new ColumnDefinition());var directory=Col();directory.Margin=new Thickness(0,0,16,0);
            var search=new TextBox{Text=index.Query,MinHeight=31,Margin=new Thickness(0,0,4,8)};NameControl(search,L("搜索目录"));
            var nav=Bar();var list=Col();var resultLabel=T("",12,false,"Muted");var note=T("",13,false,"Muted");
            var scroll=new ScrollViewer{Content=list,MaxHeight=590,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,HorizontalScrollBarVisibility=ScrollBarVisibility.Disabled};
            Add(directory,search,resultLabel,scroll,nav,note);grid.Children.Add(directory);Grid.SetColumn(reading,1);grid.Children.Add(reading);
            int generation=0;bool fetched=false;
            Func<Task> load=null;load=async()=>{
                int current=++generation;note.Text="正在读取…";
                try {
                    var data=await service.Get("library",MemoLibraryQuery(index),ct);
                    if(current!=generation||ct.IsCancellationRequested||route!=record)return;
                    fetched=true;list.Children.Clear();nav.Children.Clear();note.Text="";var items=data.Rows();int total=data.N("total");
                    resultLabel.Text=total==0?"没有符合条件的记录":(index.Offset+1)+"–"+(index.Offset+items.Count)+" / "+total;
                    foreach(var item in items){
                        string title=item.S("title","记忆");var parts=MemoTitleParts(title);var label=Col();
                        var caption=T(parts.Length>1?parts[0].Trim():MemoDate(item.S("added_at")),11,false,"Muted");
                        var subject=T(parts.Length>1?parts[1].Trim():title,14,true);subject.MaxHeight=44;subject.TextTrimming=TextTrimming.CharacterEllipsis;Add(label,caption,subject);
                        var button=B("",()=>{if(item.Identity()!=record.Id)OpenIndexedMemory(item,index);});button.Content=label;button.HorizontalContentAlignment=HorizontalAlignment.Stretch;
                        button.Padding=new Thickness(8,7,8,8);button.Margin=new Thickness(0,2,2,2);button.ToolTip=title;NameControl(button,title);
                        if(item.Identity()==record.Id){button.SetResourceReference(Control.BackgroundProperty,"Tint");button.SetResourceReference(Control.BorderBrushProperty,"Accent");}
                        Add(list,button);
                    }
                    if(index.Offset>0)Add(nav,B(L("上一页"),()=>{index.Offset=Math.Max(0,index.Offset-PageSize);Run(load);}));
                    if(index.Offset+items.Count<total)Add(nav,B(L("下一页"),()=>{index.Offset+=PageSize;Run(load);}));
                    scroll.ScrollToTop();
                }catch(OperationCanceledException){}catch(Exception ex){if(current==generation){note.Text=ex.Message;nav.Children.Clear();Add(nav,B(L("重试"),()=>Run(load)));}}
            };
            search.KeyDown+=(s,e)=>{if(e.Key==Key.Enter){index.Query=search.Text.Trim();index.Offset=0;Run(load);e.Handled=true;}};
            bool collapsed=memoDirectoryCollapsed||ActualWidth<1080;
            Button toggle=null;Action paint=()=>{
                directory.Visibility=collapsed?Visibility.Collapsed:Visibility.Visible;left.Width=collapsed?new GridLength(0):new GridLength(248);
                toggle.Content=collapsed?L("展开目录"):L("收起目录");NameControl(toggle,toggle.Content.ToString());
            };
            toggle=B("",()=>{collapsed=!collapsed;memoDirectoryCollapsed=collapsed;paint();if(!collapsed&&!fetched)Run(load);});
            Add(commands,B(L("返回目录"),()=>Go(index.Copy())),toggle);paint();Add(shell,commands,grid);if(!collapsed)await load();return shell;
        }
    }
}