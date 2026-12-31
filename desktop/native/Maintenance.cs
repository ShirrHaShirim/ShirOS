using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Web.Script.Serialization;
using Row = System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        const int MaintenancePageSize=20;
        static readonly string[][] MaintenanceSections={
            new[]{"long_term","长期信息"},new[]{"current","当前状态"},new[]{"changes","变化记录"},
            new[]{"exceptions","例外与边界"},new[]{"unfinished","未完成事项"}
        };
        static readonly Dictionary<string,string> MaintenanceNames=new Dictionary<string,string>{
            {"queued","等待整理"},{"claimed","正在整理"},{"awaiting_review","等待审核"},{"published","已发布"},{"cancelled","已取消"},
            {"manual","手动整理"},{"daily","日常维护"},{"weekly","每周回顾"},{"music","音乐"},{"literature","文学"},{"film","影视"},
            {"painting","绘画"},{"sculpture","雕塑"},{"photography","摄影"},{"architecture","建筑"},{"stage","戏剧"}
        };
        static string MaintenanceLabel(string code){
            string name;return MaintenanceNames.TryGetValue(code,out name)?name:code;
        }
        static bool MaintenanceFlag(Row row,string key,bool whenMissing=false){
            bool value;return bool.TryParse(row.S(key),out value)?value:whenMissing;
        }
        static string MaintenanceDate(string value){
            DateTimeOffset date;return DateTimeOffset.TryParse(value,out date)?date.ToLocalTime().ToString("yyyy-MM-dd HH:mm"):value;
        }
        static string MaintenanceName(List<Row> domains,Row head){
            if(head.S("layer")=="L0")return "核心原则";
            var domain=domains.FirstOrDefault(x=>x.S("id")==head.S("domain_key"));return domain.S("name","领域总结");
        }
        static string MaintenanceStatus(Row head){
            return head.N("revision")==0?"尚未建立":MaintenanceFlag(head,"stale")?"已发布 · 需要更新":"当前已发布";
        }
        static string MaintenancePreview(Row value){
            string preview=String.Join(" ",MaintenanceSections.Select(s=>value.S(s[0])).Where(s=>s!=""));
            preview=System.Text.RegularExpressions.Regex.Replace(preview,@"\s+"," ").Trim();
            return preview.Length<=180?preview:preview.Substring(0,180)+"…";
        }
        static Expander MaintenanceDisclosure(string label,FrameworkElement content,bool open=false){
            var expander=new Expander{Header=label,Content=content,IsExpanded=open,Margin=new Thickness(0,5,0,5),Padding=new Thickness(5)};
            expander.SetResourceReference(Control.ForegroundProperty,"Ink");NameControl(expander,label);return expander;
        }
        static Button MaintenanceButton(string label,Func<Task> action,Shell owner,bool primary=false){
            Button button=null;
            button=B(label,()=>owner.Run(async()=>{
                if(!button.IsEnabled)return;
                button.IsEnabled=false;
                try{await action();}finally{button.IsEnabled=true;}
            }),primary);
            return button;
        }
        async Task<Row> MaintenanceRequest(string action,Row input,CancellationToken ct){
            return await service.Get("knowledge/"+action,input,ct);
        }
        static Route MaintenanceDetail(string kind,string id,string name,string headId="",int revision=0){
            return new Route("knowledge",kind,id,name){Filter=headId,Day=revision>0?revision.ToString():""};
        }
        void MaintenanceBack(){
            if(back.Count>0)History(back,forward);else Replace(new Route("knowledge"));
        }
        async Task<FrameworkElement> Maintenance(Route r,CancellationToken ct){
            var knowledge=MaintenanceRequest("domains",null,ct);
            if(r.Kind=="layer" || r.Kind=="job"){
                var state=await knowledge;
                var domainRows=state.Rows();
                var head=state.Rows("layers").FirstOrDefault(x=>x.S("id")==(r.Kind=="job"?r.Filter:r.Id));
                if(r.Kind=="job")return await MaintenanceEvidence(r,head,domainRows,ct);
                if(head!=null)return await MaintenanceLayerPage(r,head,domainRows,ct);
                var gone=Col();Add(gone,Heading(L("综述已不可用")),B(L("返回"),MaintenanceBack));return gone;
            }
            var taskList=MaintenanceRequest("jobs",D("offset",r.Offset,"limit",MaintenancePageSize),ct);
            var tagList=service.Get("tags",null,ct);
            await Task.WhenAll(knowledge,taskList,tagList);
            var domains=knowledge.Result.Rows();var heads=knowledge.Result.Rows("layers");
            var jobPacket=taskList.Result;var jobs=jobPacket.Rows();
            int total=jobPacket.ContainsKey("total")?jobPacket.N("total"):r.Offset+jobs.Count+(jobs.Count==MaintenancePageSize?1:0);
            if(r.Offset>0 && jobs.Count==0 && total<=r.Offset){
                r.Offset=Math.Max(0,(Math.Max(0,total-1)/MaintenancePageSize)*MaintenancePageSize);
                return await Maintenance(r,ct);
            }
            var p=Col();var top=Bar();Add(top,Heading(L("知识维护")),B(L("刷新状态"),Reload));Add(p,top);
            var stats=new UniformGrid{Rows=1,Margin=new Thickness(0,2,0,14)};
            foreach(var stat in new[]{new[]{domains.Count.ToString(),"已启用领域"},new[]{heads.Count(x=>x.N("revision")>0&&!MaintenanceFlag(x,"stale")).ToString(),"有效综述"},new[]{heads.Count(x=>MaintenanceFlag(x,"stale")).ToString(),"待建立 / 更新"},new[]{jobs.Count(x=>x.S("state")=="awaiting_review").ToString(),"本页待审核"}}){
                var block=Col();Add(block,T(stat[0],24,true),T(stat[1],12,false,"Muted"));
                var box=Box(block);box.Margin=new Thickness(0,0,6,0);Add(stats,box);
            }
            Add(p,stats);
            var content=Col();var controls=MaintenanceControls(knowledge.Result,domains,tagList.Result.Rows());
            var tabs=Bar();bool taskTab=r.Kind=="jobs";
            Add(tabs,B(L("综述与修订"),()=>Go(new Route("knowledge")),!taskTab),B(L("维护任务"),()=>Go(new Route("knowledge","jobs")),taskTab));
            Add(content,tabs);
            if(taskTab)MaintenanceJobs(content,r,domains,heads,jobs,total,MaintenanceFlag(jobPacket.Child("capabilities"),"delete_jobs"));
            else{
                foreach(var head in heads){
                    var current=head.Rows("versions").FirstOrDefault(x=>x.N("revision")==head.N("revision"));
                    var pendingJob=head.Child("pending");string status=MaintenanceStatus(head);
                    if(pendingJob.Count>0)status+="   ·   "+(MaintenanceFlag(pendingJob,"stale")?"候选已过期":MaintenanceLabel(pendingJob.S("state")));
                    string text=MaintenancePreview(current.Child("body"));string name=MaintenanceName(domains,head);
                    Add(content,Tile(name,status+(text==""?"":"\n"+text),()=>Go(MaintenanceDetail("layer",head.S("id"),name))));
                }
                if(heads.Count==0)Add(content,T(L("暂无综述。可在领域设置中启用顶层标签。")));
            }
            var grid=new Grid();grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});
            grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            Add(grid,content,controls);grid.SizeChanged+=(s,e)=>{
                bool wide=e.NewSize.Width>=760;Grid.SetColumn(controls,wide?1:0);Grid.SetRow(controls,wide?0:1);
                controls.Width=wide?260:double.NaN;controls.Margin=wide?new Thickness(12,0,0,0):new Thickness(0,10,0,0);
            };
            Add(p,grid);return p;
        }
        static bool MaintenanceFinished(Row job){
            string state=job.S("state");return state=="published"||state=="cancelled";
        }
        void MaintenanceJobs(StackPanel p,Route r,List<Row> domains,List<Row> heads,List<Row> jobs,int total,bool deleteAllowed){
            var controls=Bar();
            var filters=new[]{new[]{"","全部"},new[]{"active","进行中"},new[]{"awaiting_review","待审核"},new[]{"published","已发布"},new[]{"cancelled","已取消"}};
            var filter=new ComboBox{MinWidth=110};NameControl(filter,L("筛选维护任务"));
            foreach(var f in filters)filter.Items.Add(new ComboBoxItem{Content=f[1],Tag=f[0],IsSelected=r.Filter==f[0]});
            filter.SelectionChanged+=(s,e)=>{if(filter.SelectedItem==null)return;var change=r.Copy();change.Filter=(string)((ComboBoxItem)filter.SelectedItem).Tag;if(change.Filter!=r.Filter)Replace(change);};
            Add(controls,T(L("本页任务  ")),filter);
            var visible=jobs.Where(x=>r.Filter==""||(r.Filter=="active"?!MaintenanceFinished(x):r.Filter==x.S("state"))).ToList();
            var finished=visible.Where(x=>MaintenanceFinished(x)&&MaintenanceFlag(x,"can_delete",true)).ToList();
            if(deleteAllowed && finished.Count>0)Add(controls,MaintenanceButton(L("删除本页已结束任务"),()=>MaintenanceDelete(finished,r),this));
            Add(p,controls);
            foreach(var job in visible){
                var head=heads.FirstOrDefault(x=>x.S("id")==job.S("head_id"));string name=MaintenanceName(domains,head);
                var line=Col();Add(line,T(name,16,true),T(MaintenanceLabel(job.S("state"))+"   ·   "+MaintenanceLabel(job.S("reason"))+L("   ·   基础修订 ")+job.N("base_revision")+"   ·   "+MaintenanceDate(job.S("updated_at",job.S("created_at"))),12,false,"Muted"));
                var buttons=Bar();Add(buttons,B(job.S("state")=="awaiting_review"?L("阅读并审核"):L("查看详情"),()=>Go(MaintenanceDetail("job",job.S("id"),name,job.S("head_id")))));
                if(!MaintenanceFinished(job))Add(buttons,MaintenanceButton(L("取消任务"),()=>MaintenanceCancel(job,r),this));
                if(deleteAllowed && MaintenanceFlag(job,"can_delete",true) && job.S("state")!="claimed")Add(buttons,MaintenanceButton(MaintenanceFinished(job)?L("删除记录"):L("取消并删除"),()=>MaintenanceDelete(new List<Row>{job},r),this));
                if(job.S("state")=="claimed")Add(line,T(L("运行中，请先取消任务"),12,false,"Muted"));
                Add(line,buttons);var box=Box(line);box.Margin=new Thickness(0,0,0,6);Add(p,box);
            }
            if(visible.Count==0)Add(p,T(jobs.Count==0?L("暂无维护任务"):L("本页没有这类任务"),14,false,"Muted"));
            Pager(p,r,total,MaintenancePageSize);
        }
        async Task MaintenanceCancel(Row job,Route origin){
            if(!Confirm(L("取消此维护任务？已保存的记录和审计仍保留。"),L("取消维护任务")))return;
            await MaintenanceRequest("cancel",D("id",job.S("id")),CancellationToken.None);
            if(route==origin)Reload();
        }
        async Task MaintenanceDelete(List<Row> selected,Route origin){
            if(selected.Count==0 || selected.Any(x=>x.S("state")=="claimed"||!MaintenanceFlag(x,"can_delete",true)))return;
            bool active=selected.Any(x=>!MaintenanceFinished(x));
            string prompt=active?"取消并删除这条任务及未发布的草稿？":"删除所选的 "+selected.Count+" 条任务记录？已发布的综述和历史仍保留。";
            if(!Confirm(prompt,L("删除维护任务")))return;
            var expected=selected.Select(x=>D("id",x.S("id"),"state",x.S("state"),"updated_at",x.S("updated_at"))).ToArray();
            try{await MaintenanceRequest("delete",D("ids",selected.Select(x=>x.S("id")).ToArray(),"expected",expected,"cancel_active",active,"confirm",true,"request_id",Guid.NewGuid().ToString()),CancellationToken.None);}
            finally{if(route==origin)Reload();}
        }
        async Task MaintenanceEnqueue(string layer,string domain){
            var origin=route;
            var input=D("layer",layer,"request_id",Guid.NewGuid().ToString());
            if(layer=="L1")input["domain_id"]=domain;
            var result=await MaintenanceRequest("enqueue",input,CancellationToken.None);
            if(route==origin){Reload();Info(result.S("state")=="unchanged"?"没有变化，无需新修订。":"维护任务已建立。");}
        }
    }
}