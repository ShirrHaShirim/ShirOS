using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        async Task<FrameworkElement> JournalPersonDetail(Route r,CancellationToken ct) {
            var result=await service.Get("memory",D("id",r.Id),ct);var record=result.Child("memory");
            if(record.Count==0)throw new InvalidOperationException(L("未找到这份人物档案。"));
            var bodyText=record.S("text");
            if(result.S("has_more")=="True") {
                var full=(await service.Get("memory-editor",D("id",r.Id),ct)).Child("memory");
                if(full.N("revision")!=record.N("revision"))throw new InvalidOperationException(L("档案已更新，请重新加载。"));
                bodyText=full.S("text");
            }
            var profile=JournalProfile.Parse(bodyText);
            var page=Col();Add(page,PersonalTabs());
            string name=JournalTopic(record.S("title",r.Name));
            var title=Col();Add(title,T(name,30,true),T(L(profile.Relation)+"  ·  "+L("往来 {0} 条",profile.Events.Count),13,false,"Muted"));
            if(profile.Aliases!="")Add(title,T(L("别名  ")+profile.Aliases,14,false,"Muted"));
            var actions=Bar();Add(actions,B(L("编辑档案"),()=>JournalPersonEditor(record,profile,false),true),B(L("记录详情"),()=>OpenMemory(record,"personal")));
            Add(page,Box(JournalLine(title,actions),"Tint",22));
            foreach(var pair in new[]{new[]{profile.Legacy?"原始记录":"人物简介",profile.Intro},new[]{"偏好与共同话题",profile.Interests},new[]{"相识日期",profile.Met}}) {
                if(String.IsNullOrEmpty(pair[1]))continue;Add(page,Heading(L(pair[0])),T(pair[1]));
            }
            Add(page,JournalLine(Heading(L("往来时间线")),B(L("添加往来"),()=>JournalPersonEditor(record,profile,true))));
            if(profile.Events.Count==0)Add(page,T(L("还没有往来记录"),14,false,"Muted"));
            foreach(var entry in profile.Events.OrderByDescending(x=>x.Date,StringComparer.Ordinal)) {
                var content=Col();Add(content,T(entry.Date+"  ·  "+L(entry.Kind),12,false,"Muted"),T(entry.Title,16,true),T(entry.Notes));
                if(entry.Source!="")Add(content,T(L("参考来源  ")+entry.Source,13,false,"Muted"));
                if(entry.Reflection!="")Add(content,T(L("个人复盘"),13,true),T(entry.Reflection,13));
                var card=Box(content);card.Margin=new Thickness(0,0,0,8);Add(page,card);
            }
            return page;
        }
        TextBox JournalProfileField(StackPanel p,string label,string value,int max,bool multi=false) {
            var field=Field(p,label,value,multi);
            field.MaxLength=Math.Max(max,value.Length);if(multi){field.MinHeight=70;field.Height=80;}
            return field;
        }
        sealed class JournalEventInput {
            public Expander Frame;
            public DatePicker Date;
            public ComboBox Kind;
            public TextBox Title,Notes,Source,Reflection;
            public JournalEvent Value() {
                var e=new JournalEvent{Date=JournalDate(Date.SelectedDate),Kind=(string)Kind.SelectedValue,Title=Title.Text.Trim(),Notes=Notes.Text.Trim(),Source=Source.Text.Trim(),Reflection=Reflection.Text.Trim()};
                if(e.Date=="" || e.Title=="" || e.Notes=="") {
                    Frame.IsExpanded=true;Frame.BringIntoView();
                    throw new InvalidOperationException("请为每条往来填写日期、标题和经过。");
                }
                return e;
            }
        }
        void JournalPersonEditor(Row record,JournalProfile source,bool addEvent) {
            var old=source??new JournalProfile();
            var form=Col();string caption=record==null?"新建人物档案":"编辑档案";
            Add(form,Heading(caption));
            var name=JournalProfileField(form,L("姓名或称呼"),record==null?"":JournalTopic(record.S("title")),180);
            var rel=Select(form,L("关系分类"),JournalProfile.Relations,UiLabels(JournalProfile.Relations),old.Relation);
            if(record==null) {
                bool manual=false,picking=false;
                rel.SelectionChanged+=(s,e)=>{if(!picking)manual=true;};
                name.TextChanged+=(s,e)=>{
                    if(manual)return;picking=true;rel.SelectedValue=JournalProfile.Family.Contains(name.Text.Trim())?"家人":"未分类";picking=false;
                };
            }
            var aliases=JournalProfileField(form,L("别名"),old.Aliases,130);
            var met=JournalPickDate(form,L("相识日期"),old.Met);
            var intro=JournalProfileField(form,L("人物简介"),old.Intro,30000,true);
            var interests=JournalProfileField(form,L("偏好与共同话题"),old.Interests,12000,true);
            var events=new List<JournalEventInput>();var records=Col();
            Func<JournalEvent,bool,JournalEventInput> add=(e,expanded)=>{
                var inner=Col();var group=new Expander{Header=e.Title==""?L("往来记录"):e.Date+"  "+e.Title,Content=inner,IsExpanded=expanded,Margin=new Thickness(0,6,0,6)};
                var input=new JournalEventInput{Frame=group};
                input.Date=JournalPickDate(inner,L("日期"),e.Date);
                input.Kind=Select(inner,L("类型"),JournalProfile.EventKinds,UiLabels(JournalProfile.EventKinds),e.Kind);
                input.Title=JournalProfileField(inner,L("标题"),e.Title,160);input.Notes=JournalProfileField(inner,L("发生的事"),e.Notes,12000,true);
                input.Source=JournalProfileField(inner,L("参考来源"),e.Source,4000,true);input.Reflection=JournalProfileField(inner,L("个人复盘"),e.Reflection,12000,true);
                Add(inner,B(L("移除此条"),()=>{events.Remove(input);records.Children.Remove(group);}));
                events.Add(input);Add(records,group);return input;
            };
            if(record!=null) {
                Add(form,JournalLine(Heading(L("往来时间线")),B(L("添加往来"),()=>{
                    var input=add(new JournalEvent{Date=JournalDate(DateTime.Today)},true);
                    input.Date.Focus();input.Frame.BringIntoView();
                })),records);
                foreach(var entry in old.Events)add(entry,false);
            }
            var status=T("",13,false,"Muted");var buttons=Bar();Add(form,status,buttons);
            var w=Modal(caption,form,650,Math.Max(380,Math.Min(780,SystemParameters.WorkArea.Height-70)));
            string lastTitle=null,lastText=null,requestId=null;
            Add(buttons,B(L("保存"),JournalCommit(w,form,status,async ()=>{
                string subject=name.Text.Trim();if(subject=="" || JournalBadTitle(subject))throw new InvalidOperationException(L("请填写姓名或称呼，并避免使用竖线或斜杠。"));
                var value=new JournalProfile{Relation=(string)rel.SelectedValue,Aliases=aliases.Text,Met=JournalDate(met.SelectedDate),Intro=intro.Text,Interests=interests.Text};
                value.Events.AddRange(events.Select(x=>x.Value()));
                string payload=value.Save();
                var args=D("personal_entry","person_note","title",subject,"text",payload);
                if(record!=null) {
                    if(subject!=lastTitle || payload!=lastText) {
                        requestId=Guid.NewGuid().ToString();lastTitle=subject;lastText=payload;
                    }
                    args["id"]=record.Identity();args["revision"]=record.N("revision");args["request_id"]=requestId;
                }
                return await service.Get("personal-entry-save",args,CancellationToken.None);
            },result=>JournalAfterSave(result,"person_note",record==null?"":record.Identity())),true),B(L("取消"),()=>w.Close()));
            if(addEvent) {
                var input=add(new JournalEvent{Date=JournalDate(DateTime.Today)},true);
                w.ContentRendered+=(s,e)=>{input.Date.Focus();input.Frame.BringIntoView();};
            } else w.ContentRendered+=(s,e)=>name.Focus();
            w.ShowDialog();
        }
    }
}