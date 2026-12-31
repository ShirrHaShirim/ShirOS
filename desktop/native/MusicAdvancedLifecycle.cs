using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string MusicTransferLabel(string key) {
            return MusicMap(key,new[]{"relations_out","relations_in","relation_duplicates","tracks","tracks_renumbered","reviews","memberships","listening","playback_sources","tags","genres","identities","child_recordings","images"},
                new[]{"对外关联","被引用关联","重复关联","曲目","需重新编号的曲目","评价","收藏","聆听记录","音源","标签","风格","身份","子录音","图片"});
        }
        static string MusicConflictValue(Row conflict,string field) {
            object data;if(!conflict.TryGetValue(field,out data)||data==null)return "空";
            string value=data is string?(string)data:MusicJson().Serialize(data);
            return String.IsNullOrWhiteSpace(value)?"空":value;
        }
        async Task MusicLifecycle(Row item,CancellationToken ct) {
            var p=Col();var w=Modal(L("档案管理 · ")+item.S("title"),p,700,590);
            var mode=new ComboBox{ItemsSource=new[]{"合并到其他档案","归档","删除"},SelectedIndex=0,MinWidth=180,HorizontalAlignment=HorizontalAlignment.Left};
            NameControl(mode,L("档案操作"));Add(p,mode);
            var explanation=T("",13,false,"Muted");explanation.Margin=new Thickness(0,12,0,10);Add(p,explanation);
            var picker=Bar();var targetLabel=T(L("尚未选择"),14);var preview=Col();
            var reason=Field(p,L("操作原因"));reason.MaxLength=2000;
            var confirmationBox=Col();var confirmation=Field(confirmationBox,L("输入“删除”确认"));Add(p,confirmationBox,picker,preview);
            var bar=Bar();Add(p,bar);
            Row target=null,approved=null,revisions=null;string mergeToken="",action="";
            var commit=MusicDialogAction(w,L("确认合并"),async delegate {
                string why=MusicRequired(reason.Text,L("操作原因"));string id=item.S("id");string op;
                var args=D("object_ids",new[]{id},"source_revisions",D(id,item.N("revision")),"confirm",true,"reason",why);
                if(mode.SelectedIndex==0) {
                    if(approved==null||target!=approved||mergeToken=="")throw new InvalidOperationException(L("请先预览此次合并。"));
                    MusicAssign(args,D("id",approved.S("id"),"token",mergeToken,"renumber_tracks",false,"source_revisions",revisions));op="merge-commit";
                } else if(mode.SelectedIndex==1)op="archive";
                else {
                    if(confirmation.Text.Trim()!="删除")throw new InvalidOperationException(L("请输入“删除”以确认。"));
                    op="delete";
                }
                await MusicGet(op,args,ct);action=op;w.DialogResult=true;
            },true);
            Action invalidate=delegate {
                approved=null;mergeToken="";revisions=null;preview.Children.Clear();commit.IsEnabled=mode.SelectedIndex!=0;
            };
            var examine=MusicDialogAction(w,L("预览合并"),async delegate {
                if(target==null)throw new InvalidOperationException(L("请选择要保留的档案。"));
                invalidate();
                var result=await MusicGet("merge-preview",D("id",target.S("id"),"object_ids",new[]{item.S("id")},"renumber_tracks",false),ct);
                var plan=result.Child("preview");var conflicts=plan.Rows("conflicts");var sourceRows=plan.Rows("sources");
                var token=result.S("token",plan.S("token"));
                Add(preview,Heading(L("合并预览")),T(L("保留　")+plan.Child("target").S("title",target.S("title")),16,true));
                foreach(var source in sourceRows)Add(preview,T(L("并入　")+source.S("title")+L("　·　版本 ")+source.S("revision")));
                var transfer=plan.Child("transfer");foreach(var entry in transfer)if(transfer.N(entry.Key)>0)Add(preview,T(MusicTransferLabel(entry.Key)+"　"+entry.Value));
                foreach(var c in conflicts)Add(preview,T((MusicFlag(c,"blocking")?L("阻止合并"):L("提示"))+"　"+MusicFieldTitle(c.S("field"))+L("　·　保留侧 ")+MusicConflictValue(c,"target")+L("　·　并入侧 ")+MusicConflictValue(c,"source")+"　"+c.S("code")));
                bool blocked=MusicFlag(result,"blocking")||MusicFlag(plan,"blocking")||conflicts.Any(x=>MusicFlag(x,"blocking"));
                Add(preview,T(blocked?L("存在冲突，请先处理后再合并。"):L("可以合并。"),14,true));
                var sourceRecord=sourceRows.SingleOrDefault(x=>x.S("id")==item.S("id"));
                if(!blocked&&token!=""&&sourceRecord!=null&&sourceRecord.N("revision")>0) {
                    approved=target;mergeToken=token;revisions=D(item.S("id"),sourceRecord.N("revision"));commit.IsEnabled=true;
                }
            });
            Add(picker,MusicDialogAction(w,L("选择保留档案"),async delegate {
                var pick=await MusicPickObject(w,L("选择合并后保留的")+MusicKind(item.S("kind")),new[]{item.S("kind")},"",ct);
                if(pick==null)return;
                if(pick.S("id")==item.S("id"))throw new InvalidOperationException(L("请选择其他档案。"));
                target=pick;targetLabel.Text=pick.S("title");invalidate();
            }),targetLabel,examine);
            Action update=delegate {
                bool merge=mode.SelectedIndex==0;picker.Visibility=merge?Visibility.Visible:Visibility.Collapsed;
                confirmationBox.Visibility=mode.SelectedIndex==2?Visibility.Visible:Visibility.Collapsed;
                explanation.Text=merge?"当前档案的关联与历史将并入选定档案。":mode.SelectedIndex==1?"归档后，此档案会从资料库隐藏，历史记录会保留。":"删除后，此档案将标记为已删除，系统会保留审计记录。";
                commit.Content=merge?L("确认合并"):mode.SelectedIndex==1?L("确认归档"):L("确认删除");
                NameControl(commit,Convert.ToString(commit.Content));invalidate();
            };
            mode.SelectionChanged+=(s,e)=>update();update();
            Add(bar,commit,B(L("取消"),()=>w.DialogResult=false));
            if(w.ShowDialog()!=true)return;
            if(action=="merge-commit"){MusicNavigate(target.S("id"),target.S("title"));return;}
            if(action=="archive") {
                var result=Col();var recovery=Modal(L("已归档"),result,500,310);Add(result,T(item.S("title"),18,true));
                var choices=Bar();Add(result,choices);Add(choices,B(L("完成"),()=>recovery.DialogResult=false,true),B(L("恢复归档"),()=>recovery.DialogResult=true));
                if(recovery.ShowDialog()==true) {
                    var vals=Form(L("恢复归档 · ")+item.S("title"),new[]{L("恢复原因")},new[]{""},-1,L("确认恢复"));
                    if(vals!=null) {
                        var why=MusicRequired(vals[0],L("恢复原因"));
                        await MusicGet("unarchive",D("object_ids",new[]{item.S("id")},"reason",why,"confirm",true),ct);
                        Reload();return;
                    }
                }
            }
            Go(ArtList("music","",MusicProfiles(item.S("kind"))?"people":item.S("kind")));
        }
    }
}