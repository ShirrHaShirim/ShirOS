using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        sealed class MemoryDraft {
            public string Text,Sent,Request;public int Revision;
        }
        readonly Dictionary<string,MemoryDraft> memoryDrafts=new Dictionary<string,MemoryDraft>();
        async Task<FrameworkElement> Record(Route r,CancellationToken ct) {
            var data=await service.Get("memory-preview",D("id",r.Id),ct);
            var item=data.Child("memory");var evidence=item.Child("evidence");var provenance=item.Child("provenance");
            int revision=item.N("revision");var p=Col();
            Add(p,Banner(item.S("title",r.Name),MemoJoin(MemoDate(item.S("created_at")),evidence.S("ev"),evidence.S("label"),"版本 "+revision)));
            var commands=Bar();Add(commands,B(memoryDrafts.ContainsKey(r.Id)?L("继续编辑"):L("编辑正文"),()=>Run(()=>EditRecord(r.Id)),true),
                B(L("导出 Markdown"),()=>Run(async()=>SaveBytes(await service.Bytes("export-md",D("id",r.Id),CancellationToken.None),"shiros-memory.md"))));
            var reader=MemoReader(MemoBody(item));NameControl(reader,L("记忆正文"));Add(p,commands);
            var top=B("↑",()=>reader.ScrollToHome());top.ToolTip=L("正文回到顶部");NameControl(top,L("正文回到顶部"));
            top.Visibility=Visibility.Collapsed;top.HorizontalAlignment=HorizontalAlignment.Right;top.VerticalAlignment=VerticalAlignment.Bottom;top.Margin=new Thickness(0,0,16,6);
            var layer=new Grid();layer.Children.Add(reader);layer.Children.Add(top);Add(p,layer);
            reader.AddHandler(ScrollViewer.ScrollChangedEvent,new ScrollChangedEventHandler((s,e)=>{top.Visibility=e.VerticalOffset>240?Visibility.Visible:Visibility.Collapsed;}));
            int offset=data.N("next_offset");var more=B(L("加载后续正文"),()=>{});more.Visibility=MemoFlag(data,"has_more")?Visibility.Visible:Visibility.Collapsed;
            more.Click+=async(s,e)=>{
                more.IsEnabled=false;try{
                    var chunk=await service.Get("memory-text",D("id",r.Id,"revision",revision,"text_offset",offset),ct);ct.ThrowIfCancellationRequested();
                    reader.AppendText(chunk.S("text"));offset=chunk.N("next_offset");more.Visibility=MemoFlag(chunk,"has_more")?Visibility.Visible:Visibility.Collapsed;
                }catch(OperationCanceledException){}catch(Exception ex){Info(ex.Message);}finally{more.IsEnabled=true;}
            };Add(p,more);
            var tagBar=Bar();foreach(var tag in item.Rows("tags")){string tagId=tag.S("id");Add(tagBar,B(tag.S("name"),()=>Go(new Route("memory"){Filter=tagId})));}
            Add(tagBar,B(L("编辑标签"),()=>Run(()=>MemoAssignTags(r.Id))));Add(p,Heading(L("标签")),tagBar);
            var evidenceBox=Col();Add(evidenceBox,T(MemoJoin(evidence.S("ev"),evidence.S("label"),evidence.S("fresh"),evidence.S("stability",item.S("stability"))),14,true));
            string score=provenance.S("confidence");if(score!="")Add(evidenceBox,T(L("置信分值  ")+(provenance.S("level")=="model_guess"&&score=="0"?L("未评定"):L("原记录值 ")+score+L(" · 未校准")),13,false,"Muted"));
            if(evidence.S("ev")!="E5")Add(evidenceBox,B(L("确认为已核实（E5）"),()=>Run(async()=>{
                if(!Confirm(L("将这条记忆的证据等级确认为 E5？"),L("确认核实")))return;
                await service.Get("evidence-confirm",D("id",r.Id,"target_code","E5"),ct);Reload();
            })));
            Add(p,MemoFold(L("证据与核验"),evidenceBox));
            var sources=Col();var fold=MemoFold(L("查看原始来源"),sources);Add(p,fold);bool loading=false,loaded=false;
            Func<Task> loadSource=null;loadSource=async()=>{
                if(loaded||loading||ct.IsCancellationRequested)return;loading=true;sources.Children.Clear();Add(sources,T(L("加载中…"),13,false,"Muted"));
                try{var src=await service.Get("memory-sources",D("id",r.Id,"revision",revision),ct);ct.ThrowIfCancellationRequested();sources.Children.Clear();
                    var original=src.Child("source");Add(sources,T(MemoJoin(original.S("title"),provenance.S("source_id"),MemoDate(provenance.S("observed_at")),provenance.S("created_by")),13,false,"Muted"));
                    foreach(var row in src.Rows("source_records")){
                        Add(sources,T(row.S("title",row.S("kind","来源")),15,true),T(MemoJoin(row.S("kind"),row.S("locator"),MemoDate(row.S("observed_at")),row.S("id")),12,false,"Muted"),MemoReader(row.S("text")));
                    }
                    var body=original.S("safe_text",original.S("text"));if(body!="")Add(sources,MemoReader(body));loaded=true;
                }catch(OperationCanceledException){}catch(Exception ex){sources.Children.Clear();Add(sources,T(ex.Message),B(L("重试"),()=>Run(loadSource)));}
                finally{loading=false;}
            };fold.Expanded+=(s,e)=>Run(loadSource);
            Add(p,await CaptureLinkedFiles(r.Id,ct));
            var admin=Bar();bool hidden=MemoFlag(item,"hidden");
            Add(admin,B(hidden?L("恢复显示"):L("隐藏记忆"),()=>Run(async()=>{
                if(!Confirm(hidden?L("恢复显示这条记忆？"):L("从记忆库隐藏这条记忆？"),L("记忆可见性")))return;
                await service.Get("hide",D("id",r.Id,"hidden",!hidden),ct);MemoReturn(r);
            })),B(L("撤销记忆"),()=>Run(async()=>{
                if(!Confirm(L("撤销这条记忆？"),L("撤销记忆")))return;await service.Get("revoke",D("id",r.Id,"kind","memory"),ct);memoryDrafts.Remove(r.Id);MemoReturn(r);
            })));Add(p,MemoFold(L("管理记忆"),admin));
            if(r.Filter==""||r.Filter=="memory")return await MemoWithDirectory(r,p,ct);
            return p;
        }
        void MemoReturn(Route r){if(back.Count>0)History(back,forward);else Go(new Route(r.Filter=="personal"?"personal":"memory"));}
        async Task EditRecord(string id) {
            var item=(await service.Get("memory-editor",D("id",id),CancellationToken.None)).Child("memory");
            int revision=item.N("revision");MemoryDraft draft;
            if(!memoryDrafts.TryGetValue(id,out draft))draft=new MemoryDraft{Text=MemoBody(item),Revision=revision};
            var p=Col();var window=Modal(L("编辑记忆"),p,760,640);var edit=Field(p,L("正文"),draft.Text,true);edit.Height=350;
            var status=T("",13,false,"Muted");var buttons=Bar();
            bool conflict=draft.Revision!=revision;
            if(conflict)status.Text="已保存的记忆已更新。可先查看最新正文，再决定是否将当前草稿存为新版本。";
            if(conflict){Add(p,MemoFold(L("查看最新正文 · 版本 ")+revision,MemoReader(MemoBody(item))));}
            edit.TextChanged+=(s,e)=>{draft.Text=edit.Text;memoryDrafts[id]=draft;};
            var save=MemoCommit(window,p,status,L("保存修改"),async()=>{
                if(String.IsNullOrWhiteSpace(edit.Text))throw new InvalidOperationException(L("请输入正文。"));
                if(conflict&&!Confirm(L("已查看最新正文，并按当前草稿保存？"),L("确认更新")))throw new InvalidOperationException(L("草稿已保留。"));
                if(draft.Sent!=edit.Text||draft.Request==null||draft.Revision!=revision){draft.Sent=edit.Text;draft.Request=Guid.NewGuid().ToString();draft.Revision=revision;}
                memoryDrafts[id]=draft;
                var result=await service.Get("memory-edit",D("id",id,"revision",revision,"text",edit.Text,"request_id",draft.Request),CancellationToken.None);
                memoryDrafts.Remove(id);if(!MemoFlag(result,"edited")&&result.S("status")=="pending")Info("修改已提交审核。");
            },true);
            Action enabled=()=>save.IsEnabled=edit.Text!=MemoBody(item)&&!String.IsNullOrWhiteSpace(edit.Text);edit.TextChanged+=(s,e)=>enabled();enabled();
            Add(buttons,save,B(L("关闭"),()=>window.Close()));Add(p,buttons,status);window.ShowDialog();if(edit.Text==MemoBody(item))memoryDrafts.Remove(id);Reload();
        }
        async Task Import() {
            var p=Col();var w=Modal(L("添加记忆"),p,730,680);var title=Field(p,L("标题"));var content=Field(p,L("正文"),"",true);content.Height=228;string kind="text";
            var actions=Bar();var status=T("",13,false,"Muted");var previewPanel=Col();var buttons=Bar();string previewId=null;bool staged=false,requesting=false;
            w.Closing+=(s,e)=>{if(requesting)e.Cancel=true;};
            var stage=MemoCommit(w,p,status,L("提交记忆"),async()=>{
                if(String.IsNullOrEmpty(previewId))throw new InvalidOperationException(L("请先预览当前正文。"));
                var result=await service.Get("stage",D("id",previewId),CancellationToken.None);staged=true;Info(result.S("status")=="approved"?"记忆已保存。":"已提交审核。");
            },true);stage.IsEnabled=false;
            Action invalidate=()=>{previewId=null;stage.IsEnabled=false;status.Text="";previewPanel.Children.Clear();};title.TextChanged+=(s,e)=>invalidate();content.TextChanged+=(s,e)=>invalidate();
            Add(actions,B(L("选择文本文件"),()=>{
                var select=new OpenFileDialog{Filter="文本、Markdown、JSON 或 CSV|*.txt;*.md;*.json;*.csv|所有文件|*.*"};
                if(select.ShowDialog(w)!=true)return;
                try{var f=new FileInfo(select.FileName);var raw=File.ReadAllText(f.FullName);
                    content.Text=raw;title.Text=Path.GetFileNameWithoutExtension(f.Name);
                    string ext=f.Extension.ToLowerInvariant();kind=ext==".md"?"markdown":ext==".json"?"json":ext==".csv"?"csv":"text";
                }catch(Exception ex){status.Text=ex.Message;}
            }),B(L("预览"),async()=>{
                if(requesting)return;invalidate();if(String.IsNullOrWhiteSpace(content.Text)){status.Text="请输入正文。";return;}
                requesting=true;p.IsEnabled=false;status.Text="正在生成预览…";
                try{var preview=await service.Get("preview",D("title",title.Text.Trim(),"text",content.Text,"kind",kind),CancellationToken.None);
                    var privacy=preview.Child("privacy");bool allowed=!privacy.ContainsKey("persistence_allowed")||MemoFlag(privacy,"persistence_allowed");
                    string safe=privacy.S("safe_text",preview.S("safe_text",preview.S("normalized_text")));
                    Add(previewPanel,Heading(L("预览")),MemoReader(safe,240));if(allowed)previewId=preview.S("id");stage.IsEnabled=!String.IsNullOrEmpty(previewId);
                    status.Text=allowed?"可保存 · "+safe.Length+" 字符":"该内容未通过隐私检查。";
                }catch(Exception ex){status.Text=ex.Message;}finally{requesting=false;p.IsEnabled=true;}
            }));Add(buttons,stage,B(L("关闭"),()=>w.Close()));Add(p,actions,previewPanel,status,buttons);
            w.ShowDialog();if(staged)Reload();await Task.FromResult(0);
        }
    }
}