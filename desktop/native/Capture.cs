using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] CaptureKeys = { "gpt", "codex", "opencode", "deepseek", "deepseek-harness" };
        static readonly string[] CaptureNames = { "ChatGPT", "Codex", "OpenCode", "DeepSeek", "DeepSeek Harness" };

        static string CapturePlatform(string key) {
            int index = Array.IndexOf(CaptureKeys, key);
            return index < 0 ? key : CaptureNames[index];
        }
        static bool CaptureFlag(Row data, string key) {
            return String.Equals(data.S(key), "true", StringComparison.OrdinalIgnoreCase);
        }
        static bool CaptureError(Exception error, string code) {
            return error.Message.EndsWith(code, StringComparison.Ordinal);
        }
        static string CaptureMessage(Exception error) {
            if (CaptureError(error,"capture.invalid_conversation")) return L("请输入有效的对话地址或编号。");
            if (CaptureError(error,"capture.invalid_source")) return L("请选择本机的 JSON 或 JSONL 会话记录文件。");
            if (CaptureError(error,"capture.invalid_attachment_root")) return L("请选择有效的本机附件目录。");
            if (CaptureError(error,"capture.invalid_native_endpoint")) return L("请输入带端口的本机 HTTP 地址，或只选择会话记录文件。");
            if (CaptureError(error,"capture.source_too_large")) return L("会话记录文件过大。");
            if (CaptureError(error,"permission.denied")) return L("当前身份没有这项操作的权限。");
            if (CaptureError(error,"capture.revoke_first")) return L("请先撤销这项授权。");
            if (CaptureError(error,"capture.grant_changed")) return L("授权状态已变化。请从刷新后的列表中重新选择。");
            if (CaptureError(error,"capture.grant_not_found")) return L("找不到这项授权。");
            return error.Message;
        }

        FrameworkElement CaptureSettings() {
            var page = Col();
            var toolbar = Bar();
            var status = T("",13,false,"Muted");
            var list = Col();
            int sequence = 0;
            Action refresh = null;
            refresh = async () => {
                int revision = ++sequence;
                try {
                    var data = await service.Get("capture/list",null,CancellationToken.None);
                    if (revision != sequence || !page.IsLoaded) return;
                    list.Children.Clear();
                    var rows = data.Rows();
                    bool canDelete = CaptureFlag(data.Child("capabilities"),"permanent_delete");
                    status.Text = rows.Count == 0 ? L("暂无授权记录。") : "";
                    foreach (var grant in rows) Add(list, CaptureGrantRow(grant, canDelete, refresh));
                } catch (Exception error) {
                    if (revision == sequence && page.IsLoaded) status.Text = CaptureMessage(error);
                }
            };
            Add(toolbar,B(L("授权对话"),()=>CaptureGrantForm(Window.GetWindow(page), refresh),true),
                B(L("导入全部对话"),()=>CaptureImport(null,Window.GetWindow(page))),B(L("刷新连接"),refresh));
            Add(page,Heading(L("插件与对话同步")),T(L("对话正文存入记忆库，附件保存在文件库。"),13,false,"Muted"),toolbar,status,list);
            page.Loaded += (s,e)=>refresh();
            page.Unloaded += (s,e)=>{ ++sequence; };
            return page;
        }

        FrameworkElement CaptureGrantRow(Row grant,bool canDelete,Action refresh) {
            var panel = Col();
            var actions = Bar();
            var title = grant.S("title");
            bool active = CaptureFlag(grant,"enabled");
            string detail = CapturePlatform(grant.S("provider"))+" · "+(active ? L("已授权") : L("已撤销"));
            if (CaptureFlag(grant,"is_bulk")) detail += " · "+L("平台批量采集");
            if (CaptureFlag(grant,"include_files")) detail += " · "+L("包含附件");
            Add(panel,T(title,15,true),T(detail,13,false,"Muted"));
            if (grant.S("last_error") != "") Add(panel,T(L("上次同步未完成 · {0}",grant.S("last_error")),13));
            else if (grant.S("last_seen_at") != "") {
                DateTimeOffset stamp;
                string last = grant.S("last_seen_at");
                if (DateTimeOffset.TryParse(last,out stamp)) last = stamp.ToLocalTime().ToString("g",UiCulture);
                Add(panel,T(L("最近同步 {0}",last),13,false,"Muted"));
            }
            if (active) {
                Add(actions,B(L("重新配对"),()=>CaptureGrantChange("reissue",grant,Window.GetWindow(panel),refresh)),
                    B(L("撤销授权"),()=>CaptureGrantChange("revoke",grant,Window.GetWindow(panel),refresh)));
            } else {
                var remove=B(L("删除记录"),()=>CaptureGrantChange("delete",grant,Window.GetWindow(panel),refresh));
                remove.IsEnabled=canDelete;
                if (!canDelete) {
                    remove.ToolTip=L("当前服务暂不支持永久删除授权记录。");
                    ToolTipService.SetShowOnDisabled(remove,true);
                }
                Add(actions,remove);
            }
            Add(panel,actions);
            var row = Box(panel,"Paper",12);
            row.Margin=new Thickness(0,4,0,4);
            return row;
        }

        static void CapturePair(StackPanel panel,Window dialog,Row pairing,string origin) {
            pairing["endpoint"]=origin+"/capture/"+Uri.EscapeDataString(pairing.S("grant_id"));
            panel.Children.Clear();
            var field=new TextBox {
                Text=new JavaScriptSerializer().Serialize(pairing),IsReadOnly=true,TextWrapping=TextWrapping.Wrap,
                MaxHeight=210,MinHeight=84,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,Margin=new Thickness(0,10,0,10)
            };
            NameControl(field,L("插件配对信息"));
            var status=T("",13,false,"Muted");
            Add(panel,Heading(L("配对信息")),T(L("复制到对应的插件并保存。"),14),field,
                B(L("复制配对信息"),()=>{
                    try { Clipboard.SetText(field.Text); status.Text=L("已复制"); }
                    catch (System.Runtime.InteropServices.ExternalException) {
                        field.Focus();field.SelectAll();status.Text=L("已选中，可按 Ctrl+C 复制。");
                    }
                }),status,B(L("完成"),()=>dialog.Close()));
        }

        void CaptureGrantChange(string action,Row grant,Window owner,Action refresh) {
            bool reissue=action=="reissue";
            bool delete=action=="delete";
            string title=reissue?L("重新生成配对"):delete?L("删除授权记录"):L("撤销授权");
            var panel=Col();
            var dialog=Modal(title,panel,520,390);
            dialog.Owner=owner??this;
            var status=T("",13,false,"Muted");
            var buttons=Bar();
            Add(panel,Heading(grant.S("title")),T(reissue?L("生成新配对后，原配对立即失效。"):
                delete?L("永久删除这条授权记录及其凭证。已经导入的记忆和文件会保留。"):
                L("停止采集这个范围内的对话。已导入的记忆和文件会保留。")),status,buttons);
            bool busy=false;
            dialog.Closing+=(s,e)=>{e.Cancel=busy;};
            var request=D("id",grant.S("id"));
            if(delete) {
                request["permanent"]=true;request["confirm"]=true;request["request_id"]=Guid.NewGuid().ToString();
                request["expected_updated_at"]=grant.S("updated_at")==""?null:grant["updated_at"];
            }
            var submit=new Button{Content=reissue?L("生成新配对"):delete?L("确认删除"):L("撤销授权")};
            submit.Click+=async(s,e)=>{
                if(busy)return;
                busy=true;buttons.IsEnabled=false;
                try {
                    string origin=reissue?service.LocalOrigin:"";
                    var response=await service.Get("capture/"+action,request,CancellationToken.None);
                    busy=false;
                    if(reissue)CapturePair(panel,dialog,response,origin);
                    else dialog.Close();
                    refresh();
                } catch(Exception error) {
                    status.Text=CaptureMessage(error);
                    if(CaptureError(error,"capture.grant_changed")||CaptureError(error,"capture.grant_not_found")) {
                        submit.IsEnabled=false;refresh();
                    }
                } finally {busy=false;buttons.IsEnabled=true;}
            };
            Add(buttons,B(L("取消"),()=>dialog.Close()),submit);
            dialog.ShowDialog();
        }

        static string CaptureOptional(string value) {
            string trimmed=value.Trim();return trimmed.Length==0?null:trimmed;
        }
        static Row CaptureGrantRequest(string provider,bool bulk,string conversation,string title,string source,string endpoint,bool files,string attachmentRoot) {
            bulk=bulk && (provider=="gpt"||provider=="deepseek");
            if(!bulk && String.IsNullOrWhiteSpace(conversation)) throw new ArgumentException(L("请输入对话地址或编号。"));
            if(!bulk && CaptureOptional(source)!=null && CaptureOptional(endpoint)!=null)
                throw new ArgumentException(L("请选择会话记录文件或本机接口中的一种。"));
            return D("provider",provider,"all_conversations",bulk,"conversation_id",bulk?"":conversation.Trim(),"title",title.Trim(),
                "include_files",files,"source_path",bulk?null:CaptureOptional(source),"native_endpoint",bulk?null:CaptureOptional(endpoint),
                "attachment_root",!bulk&&files?CaptureOptional(attachmentRoot):null);
        }
        static string CaptureConversationId(string text) {
            Uri url;
            if (!Uri.TryCreate(text,UriKind.Absolute,out url) || (url.Scheme!="http" && url.Scheme!="https")) return text;
            foreach(string field in new[]{"session","sessionId"}) foreach(var query in url.Query.TrimStart('?').Split('&')) {
                var pair=query.Split(new[]{'='},2);
                if(pair.Length==2 && pair[0]==field) return Uri.UnescapeDataString(pair[1].Replace("+"," "));
            }
            return url.AbsolutePath.TrimEnd('/').Split('/').Last();
        }

        static string CaptureSelection(ComboBox combo) {
            object item=combo.SelectedItem;
            return item is KeyValuePair<string,string>?((KeyValuePair<string,string>)item).Key:"";
        }
        void CaptureGrantForm(Window owner,Action refresh) {
            var form=Col();
            var dialog=Modal(L("授权对话采集"),form,580,640);
            dialog.Owner=owner??this;
            var provider=Select(form,L("来源平台"),CaptureKeys,CaptureNames,"gpt");
            var scopeGroup=Col();Add(form,scopeGroup);
            var scope=Select(scopeGroup,L("采集范围"),new[]{"single","all"},new[]{L("仅一个对话"),L("此平台的批量采集")},"single");
            var name=Field(form,L("名称（可选）"));name.MaxLength=180;
            var single=Col();Add(form,single);
            var conversation=Field(single,L("对话地址或编号"));conversation.MaxLength=500;
            var source=Field(single,L("本机会话记录文件（可选）"));source.MaxLength=2000;
            Add(single,B(L("选择记录文件"),()=>{
                var pick=new OpenFileDialog{Filter=L("会话记录 (*.json;*.jsonl)")+"|*.json;*.jsonl",CheckFileExists=true};
                if(pick.ShowDialog(dialog)==true)source.Text=pick.FileName;
            }));
            var endpoint=Field(single,L("本机接口（可选，与会话记录文件二选一）"));endpoint.MaxLength=100;
            endpoint.ToolTip=L("例如 http://127.0.0.1:9222");
            var files=new CheckBox{Content=L("包含附件原件"),Margin=new Thickness(0,10,0,5)};
            var rootGroup=Col();Add(form,files,rootGroup);
            var attachments=Field(rootGroup,L("本机附件目录（可选）"));attachments.MaxLength=2000;
            var help=T("",13,false,"Muted");var status=T("",13,false,"Muted");
            var buttons=Bar();Add(form,help,status,buttons);
            var submit=new Button{Content=L("允许并生成配对信息"),IsDefault=true};
            var existingButton=new Button{Content=L("重新生成已有配对")};
            existingButton.Visibility=Visibility.Collapsed;
            Row existing=null;
            existingButton.Click+=(s,e)=>{ if(existing!=null) CaptureGrantChange("reissue",existing,dialog,refresh); };
            Add(buttons,submit,existingButton,B(L("取消"),()=>dialog.Close()));
            Action range=()=>{
                string platform=CaptureSelection(provider);
                bool allowBulk=platform=="gpt"||platform=="deepseek";
                if(!allowBulk)scope.SelectedIndex=0;
                bool bulk=allowBulk && CaptureSelection(scope)=="all";
                scopeGroup.Visibility=allowBulk?Visibility.Visible:Visibility.Collapsed;
                single.Visibility=bulk?Visibility.Collapsed:Visibility.Visible;
                rootGroup.Visibility=!bulk && files.IsChecked==true?Visibility.Visible:Visibility.Collapsed;
                help.Text=bulk?L("配对后可在插件中批量导入侧栏能加载的对话。"):L("配对后只采集指定对话。敏感内容会进入待审。");
                existingButton.Visibility=Visibility.Collapsed;
            };
            provider.SelectionChanged+=(s,e)=>range();scope.SelectionChanged+=(s,e)=>range();files.Checked+=(s,e)=>range();files.Unchecked+=(s,e)=>range();
            conversation.TextChanged+=(s,e)=>existingButton.Visibility=Visibility.Collapsed;
            range();
            bool busy=false;dialog.Closing+=(s,e)=>{e.Cancel=busy;};
            submit.Click+=async(s,e)=>{
                if(busy)return;
                busy=true;form.IsEnabled=false;status.Text="";existingButton.Visibility=Visibility.Collapsed;
                try {
                    Row input=null;
                    bool duplicate=false;
                    try {
                        input=CaptureGrantRequest(CaptureSelection(provider),CaptureSelection(scope)=="all",conversation.Text,
                            name.Text,source.Text,endpoint.Text,files.IsChecked==true,attachments.Text);
                        string origin=service.LocalOrigin;
                        var result=await service.Get("capture/grant",input,CancellationToken.None);
                        CapturePair(form,dialog,result,origin);refresh();
                    } catch(Exception error) {
                        duplicate=input!=null && CaptureError(error,"capture.already_authorized");
                        if(!duplicate)status.Text=CaptureMessage(error);
                    }
                    if(duplicate) {
                        status.Text=L("已有有效授权。可以沿用插件中的配对，也可以重新配对。");
                        var active=(await service.Get("capture/list",null,CancellationToken.None)).Rows()
                            .Where(g=>CaptureFlag(g,"enabled") && g.S("provider")==input.S("provider")).ToList();
                        string wanted=CaptureConversationId(input.S("conversation_id"));
                        existing=active.FirstOrDefault(g=>CaptureFlag(input,"all_conversations")?CaptureFlag(g,"is_bulk"):g.S("conversation_id")==wanted)
                            ??active.FirstOrDefault(g=>CaptureFlag(g,"is_bulk"));
                        if(existing!=null)existingButton.Visibility=Visibility.Visible;
                    }
                } catch(Exception listError) {
                    status.Text=CaptureMessage(listError);
                } finally {busy=false;form.IsEnabled=true;}
            };
            dialog.ShowDialog();
        }
    }
}
