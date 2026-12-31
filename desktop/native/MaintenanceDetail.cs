using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Web.Script.Serialization;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string MaintenanceText(Row row,string key){
            object value;if(row==null||!row.TryGetValue(key,out value)||value==null)return "";
            return value as string??new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue}.Serialize(value);
        }
        static FrameworkElement MaintenanceTechnical(string label,object value){
            var detail=MaintenanceDisclosure(label,Col());
            detail.Expanded+=(s,e)=>{
                if(!ReferenceEquals(e.OriginalSource,detail)||detail.Content is TextBox)return;
                var text=new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue}.Serialize(value);
                var code=new TextBox{Text=text,IsReadOnly=true,TextWrapping=TextWrapping.Wrap,MaxHeight=280,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,Margin=new Thickness(0,6,0,0)};
                NameControl(code,label);detail.Content=code;
            };
            return detail;
        }
        static void MaintenanceBody(Panel container,Row data){
            foreach(var field in MaintenanceSections){
                if(!data.ContainsKey(field[0])||data[field[0]]==null)continue;
                var title=T(field[1],14,true);title.Margin=new Thickness(0,9,0,3);
                Add(container,title,T(MaintenanceText(data,field[0])));
            }
        }
        static FrameworkElement MaintenanceCompare(Row before,Row after,string oldLabel,string newLabel){
            var output=Col();
            if(before.Count==0||after.Count==0){
                Add(output,T(L("缺少可供对照的修订正文。"),13,false,"Muted"));return output;
            }
            foreach(var field in MaintenanceSections){
                string a=MaintenanceText(before,field[0]),b=MaintenanceText(after,field[0]);
                var section=Col();Add(section,T(field[1]+"　·　"+(a==b?L("内容相同"):L("有变化")),14,true));
                var pair=new Grid{Margin=new Thickness(0,6,0,0)};
                pair.ColumnDefinitions.Add(new ColumnDefinition());pair.ColumnDefinitions.Add(new ColumnDefinition());
                var left=Col();left.Margin=new Thickness(0,0,10,0);
                var right=Col();Add(left,T(oldLabel,12,false,"Muted"),T(a.Length==0?L("暂无"):a));
                Add(right,T(newLabel,12,false,"Muted"),T(b.Length==0?L("暂无"):b));
                Add(pair,left,right);Grid.SetColumn(right,1);Add(section,pair);
                var block=Box(section);block.Margin=new Thickness(0,0,0,5);Add(output,block);
            }
            return output;
        }
        static bool MaintenanceSameHead(Row packet,Row head){
            return packet.N("revision")==head.N("revision")&&MaintenanceFlag(packet,"stale")==MaintenanceFlag(head,"stale");
        }
        async Task<Row> MaintenanceReadVersions(Row head,int offset,int limit,CancellationToken ct){
            var packet=await MaintenanceRequest("versions",D("id",head.S("id"),"offset",offset,"limit",limit),ct);
            if(!MaintenanceSameHead(packet,head))throw new InvalidOperationException(L("修订已更新，请刷新后读取。"));
            return packet;
        }
        async Task<Row> MaintenanceRevision(Row head,int revision,CancellationToken ct){
            if(head==null||revision<=0||revision>head.N("revision"))return null;
            var found=head.Rows("versions").FirstOrDefault(v=>v.N("revision")==revision);
            if(found!=null)return found;
            var packet=await MaintenanceReadVersions(head,head.N("revision")-revision,1,ct);
            return packet.Rows().FirstOrDefault(v=>v.N("revision")==revision);
        }
        FrameworkElement MaintenancePageHeader(string label,string title){
            var p=Col();var actions=Bar();Add(actions,B(L("‹ 返回"),MaintenanceBack),B(L("刷新状态"),Reload));
            Add(p,actions,T(label,12,false,"Muted"),Heading(title));return p;
        }
        async Task<FrameworkElement> MaintenanceLayerPage(Route r,Row head,List<Row> domains,CancellationToken ct){
            string name=MaintenanceName(domains,head);int revision;
            if(!int.TryParse(r.Day,out revision))revision=head.N("revision");
            var versions=head.Rows("versions");
            if(versions.Count<2&&head.N("version_count")>versions.Count){
                versions=(await MaintenanceReadVersions(head,0,MaintenancePageSize,ct)).Rows();
            }
            var version=versions.FirstOrDefault(v=>v.N("revision")==revision)??await MaintenanceRevision(head,revision,ct);
            var p=Col();Add(p,MaintenancePageHeader(L("综述与修订"),name));
            string status=revision==head.N("revision")?MaintenanceStatus(head):"历史修订";
            if(version!=null)status+="　·　修订 "+revision+"　·　"+MaintenanceDate(version.S("created_at"));
            Add(p,T(status,13,true,"Accent"));
            var pendingJob=head.Child("pending");
            if(pendingJob.Count>0){
                var pendingLine=Bar();string state=MaintenanceFlag(pendingJob,"stale")?"候选已过期":MaintenanceLabel(pendingJob.S("state"));
                Add(pendingLine,T(state+"　",13,true),B(pendingJob.S("state")=="awaiting_review"?L("阅读并审核"):L("查看任务"),()=>Go(MaintenanceDetail("job",pendingJob.S("id"),name,head.S("id")))));
                Add(p,pendingLine);
            }
            var prose=Col();Add(prose,Heading(L("综述正文")));
            var body=version.Child("body");
            if(body.Count>0){
                if(MaintenanceFlag(version,"stale")||MaintenanceFlag(head,"stale"))Add(prose,T(L("依赖已变化，以下为当时发布的正文。"),13,false,"Muted"));
                MaintenanceBody(prose,body);
            }else Add(prose,T(head.N("revision")>0?L("正文暂不可用"):L("尚无已发布的")+(head.S("layer")=="L0"?L("核心原则"):L("领域总结")),14,false,"Muted"));
            if(head.N("revision")==0||MaintenanceFlag(head,"stale")){
                var actions=Bar();Add(actions,MaintenanceButton(head.N("revision")>0?L("建立更新任务"):head.S("layer")=="L0"?L("建立核心原则候选"):L("建立领域维护任务"),()=>MaintenanceEnqueue(head.S("layer"),head.S("domain_key")),this));Add(prose,actions);
            }
            Add(p,Box(prose),Heading(L("修订历史 · ")+head.N("version_count")));
            if(versions.Count==0){Add(p,T(L("暂无历史修订"),13,false,"Muted"));return p;}
            var history=Col();var compare=Col();var buttons=Bar();
            var older=new ComboBox{MinWidth=100};var newer=new ComboBox{MinWidth=100};
            NameControl(older,L("较早修订"));NameControl(newer,L("较新修订"));
            Action drawComparison=()=>{
                if(older.SelectedItem==null||newer.SelectedItem==null)return;
                int left=(int)((ComboBoxItem)older.SelectedItem).Tag,right=(int)((ComboBoxItem)newer.SelectedItem).Tag;
                compare.Children.Clear();Add(compare,MaintenanceCompare(versions.First(x=>x.N("revision")==left).Child("body"),versions.First(x=>x.N("revision")==right).Child("body"),"修订 "+left,"修订 "+right));
            };
            Action<Row> append=v=>{
                int number=v.N("revision");
                var next=MaintenanceDetail("layer",head.S("id"),name,"",number);
                Add(history,Tile(L("修订 ")+number,MaintenanceDate(v.S("created_at"))+"　·　"+(MaintenanceFlag(v,"stale")?L("依赖已变化"):number==head.N("revision")?L("当前已发布"):L("历史修订")),()=>Go(next)));
                foreach(var picker in new[]{older,newer})picker.Items.Add(new ComboBoxItem{Content=L("修订 ")+number,Tag=number});
            };
            foreach(var v in versions)append(v);
            older.SelectedIndex=versions.Count>1?1:0;newer.SelectedIndex=0;
            older.SelectionChanged+=(s,e)=>drawComparison();newer.SelectionChanged+=(s,e)=>drawComparison();
            var more=MaintenanceButton(L("加载更多修订"),async()=>{
                var packet=await MaintenanceReadVersions(head,versions.Count,MaintenancePageSize,CancellationToken.None);
                if(route!=r||!history.IsLoaded)return;
                var chunk=packet.Rows();
                foreach(var v in chunk){versions.Add(v);append(v);}
                buttons.Visibility=chunk.Count>0&&versions.Count<packet.N("total")?Visibility.Visible:Visibility.Collapsed;
            },this);
            Add(buttons,more);buttons.Visibility=versions.Count<head.N("version_count")?Visibility.Visible:Visibility.Collapsed;
            Add(p,history,buttons);
            if(versions.Count>=2){
                var choices=Bar();Add(choices,T(L("对照  ")),older,T(L("  与  ")),newer);
                var area=Col();Add(area,choices,compare);
                var comparison=MaintenanceDisclosure(L("修订对照"),area);
                comparison.Expanded+=(s,e)=>{if(ReferenceEquals(e.OriginalSource,comparison))drawComparison();};Add(p,comparison);
            }
            return p;
        }
        async Task<FrameworkElement> MaintenanceEvidence(Route r,Row head,List<Row> domains,CancellationToken ct){
            var data=await MaintenanceRequest("evidence",D("id",r.Id),ct);
            string state=data.S("state"),name=head==null?"维护任务":MaintenanceName(domains,head);
            var p=Col();Add(p,MaintenancePageHeader(L("维护任务"),name),T(MaintenanceLabel(state)+L("　·　基础修订 ")+data.N("base_revision"),14,true,"Accent"));
            if(MaintenanceFlag(data,"stale")){
                Add(p,Heading(L("候选已过期")),T(L("依赖已变化，请重新建立维护任务。")));
                if(head!=null)Add(p,MaintenanceButton(L("建立更新任务"),()=>MaintenanceEnqueue(head.S("layer"),head.S("domain_key")),this));
                return p;
            }
            var prose=Col();var draft=data.Child("draft");
            Add(prose,Heading(state=="published"?L("已发布任务的草稿"):L("综述草稿")));
            if(draft.Count==0)Add(prose,T(L("草稿尚未提交"),14,false,"Muted"));else MaintenanceBody(prose,draft);
            Add(p,Box(prose));
            if(draft.Count>0&&head!=null){
                var basis=await MaintenanceRevision(head,data.N("base_revision"),ct);
                Add(p,MaintenanceDisclosure(L("草稿与基础修订对照"),MaintenanceCompare(basis.Child("body"),draft,"基础修订 "+data.N("base_revision"),"综述草稿")));
            }
            Add(p,Heading(L("依据与来源 · ")+data.N("total")));var list=Col();Add(p,list);
            int loaded=0;
            Action<Row> append=packet=>{
                foreach(var source in packet.Rows()){
                    var sourceRow=source;
                    string label=source.S("title",source.S("layer")!=""?MaintenanceName(domains,source):source.S("name","来源记录"));
                    var detail=MaintenanceDisclosure(label,Col());
                    RoutedEventHandler expand=null;
                    expand=(s,e)=>{
                        if(!ReferenceEquals(e.OriginalSource,detail))return;
                        detail.Expanded-=expand;
                        var entry=Col();
                        if(sourceRow.S("text")!="")Add(entry,T(sourceRow.S("text")));
                        var first=sourceRow.Rows("versions").FirstOrDefault();MaintenanceBody(entry,first.Child("body"));
                        Add(entry,MaintenanceTechnical(L("来源详情"),sourceRow));detail.Content=entry;
                    };
                    detail.Expanded+=expand;Add(list,detail);loaded++;
                }
            };
            append(data);
            var controls=Bar();
            var more=MaintenanceButton(L("加载更多依据"),async()=>{
                var packet=await MaintenanceRequest("evidence",D("id",r.Id,"offset",loaded),CancellationToken.None);
                if(route!=r||!list.IsLoaded)return;
                if(MaintenanceFlag(packet,"stale")||packet.S("state")!=state||packet.S("fingerprint")!=data.S("fingerprint")){Reload();return;}
                append(packet);
                controls.Visibility=packet.Rows().Count>0&&loaded<packet.N("total")?Visibility.Visible:Visibility.Collapsed;
            },this);
            Add(controls,more);controls.Visibility=loaded<data.N("total")?Visibility.Visible:Visibility.Collapsed;Add(p,controls);
            Add(p,MaintenanceTechnical(L("整理进度与依赖详情"),D("progress",data.ContainsKey("progress")?data["progress"]:null,"dependencies",data.ContainsKey("dependencies")?data["dependencies"]:null)));
            if(state=="awaiting_review"&&MaintenanceFlag(data,"can_publish",true)){
                var footer=Bar();Add(footer,MaintenanceButton(L("审核并发布"),async()=>{
                    bool global=data.S("layer")=="L0";
                    if(!Confirm(global?L("确认更新核心原则？"):L("确认这份综述准确保留变化、例外与未完成事项，并发布新修订？"),L("审核并发布")))return;
                    try{await MaintenanceRequest("publish",D("id",r.Id,"layer",data.S("layer"),"expected_revision",data.N("base_revision"),"confirm",global),CancellationToken.None);}
                    finally{if(route==r)Reload();}
                },this,true));Add(p,footer);
            }
            return p;
        }
    }
}