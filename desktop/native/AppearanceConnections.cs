using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly Dictionary<string,string> appNames=new Dictionary<string,string>{
            {"chatgpt","ChatGPT"},{"codex","Codex"},{"claude-desktop","Claude Desktop"},{"deepseek-harness","DeepSeek Harness"},
            {"deepseek","DeepSeek"},{"gemini-desktop","Gemini Desktop"},{"opencode","OpenCode"},{"work","ChatGPT Work"},{"zcode","ZCode"},{"antigravity","Antigravity"}
        };
        static readonly string[] clientStates={"connected","error","disconnected","unobserved"};
        static readonly string[] clientLabels={"已连接","连接异常","未连接","尚未连接"};
        static readonly string[,] permissionLabels={{"memory_read","记忆读取"},{"art_write","艺术读写"},{"music_write","音乐读写"},{"file_write","文件读写"},{"finance_write","财务读写"}};
        FrameworkElement ClientSettings() {
            var list=Col();var status=T("",13,false,"Muted");
            var panel=Col();var header=Bar();var refresh=B(L("刷新"),()=>{});bool busy=false;
            Func<Task> load=async ()=>{
                if(busy)return;
                busy=true;refresh.IsEnabled=false;
                try{
                    var data=await service.Get("client-connections",D(),CancellationToken.None);
                    var items=data.Rows();list.Children.Clear();
                    status.Text=L("已连接")+" "+items.Count(i=>i.S("status")=="connected")+" / "+items.Count;
                    if(items.Count==0)Add(list,T(L("尚无已授权客户端"),13,false,"Muted"));
                    foreach(var row in items.OrderBy(i=>Array.IndexOf(clientStates,i.S("status")))){
                        int state=Array.IndexOf(clientStates,row.S("status"));if(state<0)state=1;
                        string name;if(!appNames.TryGetValue(row.S("client"),out name))name=row.S("client");
                        var summary=new DockPanel{LastChildFill=true};
                        var badge=T(L(clientLabels[state]),12,false,state==0?"Accent":"Muted");DockPanel.SetDock(badge,Dock.Right);Add(summary,badge,T(name,15,true));
                        var sessions=row.Rows("sessions");var active=sessions.Where(x=>On(x,"connected")).ToList();
                        var models=(active.Count>0?active:sessions.Take(1)).Select(i=>i.S("model_name")).Where(n=>n!="").Distinct().ToList();
                        var grants=new List<string>();for(int i=0;i<permissionLabels.GetLength(0);i++)if(On(row,permissionLabels[i,0]))grants.Add(L(permissionLabels[i,1]));
                        var card=Col();Add(card,summary,T(L("模型")+" · "+(models.Count>0?String.Join("、",models):L("未提供")),13,false,"Muted"));
                        if(grants.Count>0)Add(card,T(String.Join(" · ",grants),13,false,"Muted"));
                        string recent=sessions.Count>0?sessions[0].S("last_activity"):"";DateTimeOffset when;
                        if(DateTimeOffset.TryParse(recent,CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal,out when))
                            recent=when.ToLocalTime().ToString("g",UiCulture);
                        Add(card,T(recent.Length==0?L("暂无活动记录"):L("最近活动")+" · "+recent,12,false,"Muted"));
                        var box=Box(card,"Soft",10);box.Margin=new Thickness(0,2,0,5);Add(list,box);
                    }
                }catch(Exception error){status.Text=L("连接信息读取失败，请刷新重试。")+" "+error.Message;}
                finally{busy=false;refresh.IsEnabled=true;}
            };
            refresh.Click+=async(s,e)=>await load();Add(header,refresh,status);Add(panel,header,list);
            var expander=new Expander{Header=L("Agent 连接"),Content=panel,FontSize=16,Padding=new Thickness(2),IsExpanded=false};
            expander.SetResourceReference(Control.ForegroundProperty,"Ink");expander.Expanded+=async(s,e)=>await load();return expander;
        }
        static readonly string[] modeIds={"off","manual","local_ai"};
        static readonly string[] modeLabels={"关闭","规则审核，需审交给我","本地 Gemma 自动审核"};
        FrameworkElement PrivacyReviewSettings() {
            var section=Col();Add(section,Heading(L("内容隐私审核")));var content=Col();var status=T("",13,false,"Muted");
            var retry=B(L("重新读取"),()=>{});retry.HorizontalAlignment=HorizontalAlignment.Left;retry.Visibility=Visibility.Collapsed;
            Row state=null;bool reading=false;
            Action render=null;render=()=>{
                content.Children.Clear();
                foreach(string lib in new[]{"art","memory"}){
                    string key=lib;var record=state.Child("libraries").Child(key);
                    var label=key=="art"?"艺术库内容审核":"一般记忆库内容审核";
                    var line=new DockPanel{Margin=new Thickness(0,2,0,8),LastChildFill=false};
                    var caption=T(L(label),14,true);caption.MinWidth=160;caption.VerticalAlignment=VerticalAlignment.Center;Add(line,caption);
                    var picker=new ComboBox{MinWidth=190,Padding=new Thickness(4,3,4,3),IsEnabled=On(state,"can_admin")};
                    NameControl(picker,L(label));foreach(var display in modeLabels)picker.Items.Add(L(display));
                    picker.SelectedIndex=Array.IndexOf(modeIds,record.S("mode"));Add(line,picker);Add(content,line);
                    picker.SelectionChanged+=async(s,e)=>{
                        int next=picker.SelectedIndex;if(!content.IsEnabled||next<0)return;
                        content.IsEnabled=false;
                        try {
                            state=await service.Get("content-review/set-mode",D("library",key,"mode",modeIds[next],"revision",state.Child("libraries").Child(key).N("revision")),CancellationToken.None);
                            status.Text=L("已保存。已有待审项保持待审。");
                            render();
                        }catch(Exception error){
                            picker.SelectedIndex=Array.IndexOf(modeIds,state.Child("libraries").Child(key).S("mode"));
                            status.Text=L("保存失败，请重新读取。")+" "+error.Message;retry.Visibility=Visibility.Visible;
                        }finally{content.IsEnabled=true;}
                    };
                }
            };
            Func<Task> load=async ()=>{
                if(reading)return;reading=true;retry.IsEnabled=false;
                try{
                    state=await service.Get("content-review/settings",D(),CancellationToken.None);render();status.Text="";
                    retry.Visibility=Visibility.Collapsed;
                }catch(Exception error){status.Text=L("内容审核设置暂不可用。")+" "+error.Message;retry.Visibility=Visibility.Visible;}
                finally{reading=false;retry.IsEnabled=true;}
            };
            retry.Click+=async(s,e)=>await load();
            section.Loaded+=async(s,e)=>{if(state==null)await load();};
            Add(section,content,status,retry);return section;
        }
    }
}
