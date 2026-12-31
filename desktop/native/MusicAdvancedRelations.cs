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
        static string[] MusicAllowedRoles(string kind) {
            switch(kind) {
                case "work": return new[]{"composer","arranger","publisher","parent_work"};
                case "recording": return new[]{"work","arranger","conductor","performer","singer","ensemble","parent_recording"};
                case "release": return new[]{"recording","work","arranger","label","publisher","reissue_of"};
                case "person": return new[]{"collaborator"};
                case "group": return new[]{"member","former_member","chief_conductor","suborganization","collaborator"};
                case "organization": return new[]{"member","former_member","suborganization","collaborator"};
                case "track": return new[]{"recording","work","arranger","conductor","performer","singer","ensemble"};
                default: return new string[0];
            }
        }
        static string[] MusicRoleTargets(string role) {
            switch(role) {
                case "composer": case "collaborator": return new[]{"person","group","organization"};
                case "arranger": case "performer": return new[]{"person","group"};
                case "conductor": case "singer": case "member": case "former_member": case "chief_conductor": return new[]{"person"};
                case "ensemble": return new[]{"group"};
                case "label": return new[]{"organization"};
                case "publisher": case "suborganization": return new[]{"organization","group"};
                case "work": case "parent_work": return new[]{"work"};
                case "parent_recording": case "recording": return new[]{"recording"};
                case "reissue_of": return new[]{"release"};
                default: return new string[0];
            }
        }
        static Row[] MusicRelationValues(IEnumerable<Row> rows) {
            return rows.Select(x=>D("object_id",x.S("object_id"),"role",x.S("role"),
                "started_on",x.S("started_on")==""?null:x.S("started_on"),"ended_on",x.S("ended_on")==""?null:x.S("ended_on"),
                "source_text",x.S("source_text"),"performance_role",x.S("performance_role"))).ToArray();
        }
        static List<Row> MusicRelationDraft(Row item) {
            return item.Rows("relations").Select(x=>new Row(x)).ToList();
        }
        static DatePicker MusicRelationDate(StackPanel form,string label,string text) {
            var picker=new DatePicker{MinWidth=130,HorizontalAlignment=HorizontalAlignment.Left};
            NameControl(picker,label);DateTime value;
            if(DateTime.TryParseExact(text,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out value))picker.SelectedDate=value;
            Add(form,T(label,13,true),picker);return picker;
        }
        async Task MusicRelationMetadata(Window owner,string kind,List<Row> draft,Row current,CancellationToken ct) {
            var p=Col();var w=Modal(current.S("title")+" · "+MusicRole(current.S("role")),p,520,540);w.Owner=owner;
            ComboBox part=null;
            string role=current.S("role"),original=current.S("performance_role");
            if((kind=="recording"||kind=="track")&&new[]{"performer","ensemble","singer"}.Contains(role)) {
                var context=await MusicGet("relation-context",D("relations",draft.Select(x=>D("object_id",x.S("object_id"),"role",x.S("role"))).ToArray()),ct);
                var catalogue=context.Child("identity_catalogue").Child("parts");var classes=MusicStrings(context,"classes");
                var options=catalogue.Where(x=>{
                    var details=x.Value as Row;
                    return details!=null&&details.S("role")==role&&MusicStrings(details,"classes").Intersect(classes).Any();
                }).Select(x=>x.Key).OrderBy(x=>x,StringComparer.CurrentCulture).ToList();
                if(original!=""&&!options.Contains(original))options.Add(original);
                options.Insert(0,"未指定");part=new ComboBox{ItemsSource=options,SelectedItem=original==""?"未指定":original};
                NameControl(part,L("演出分工"));Add(p,T(L("演出分工"),13,true),part);
            }
            var start=MusicRelationDate(p,L("开始日期"),current.S("started_on"));var end=MusicRelationDate(p,L("结束日期"),current.S("ended_on"));
            var source=Field(p,L("关系来源"),current.S("source_text"),true);source.MinHeight=85;source.MaxLength=5000;
            var actions=Bar();Add(p,actions);
            Add(actions,MusicDialogAction(w,L("确定"),delegate {
                if(start.SelectedDate.HasValue&&end.SelectedDate.HasValue&&end.SelectedDate.Value<start.SelectedDate.Value)throw new InvalidOperationException(L("结束日期不能早于开始日期。"));
                current["started_on"]=start.SelectedDate.HasValue?start.SelectedDate.Value.ToString("yyyy-MM-dd"):null;
                current["ended_on"]=end.SelectedDate.HasValue?end.SelectedDate.Value.ToString("yyyy-MM-dd"):null;
                current["source_text"]=source.Text;
                if(part!=null)current["performance_role"]=part.SelectedIndex==0?"":Convert.ToString(part.SelectedItem);
                w.DialogResult=true;return Task.FromResult(0);
            },true),B(L("取消"),()=>w.DialogResult=false));w.ShowDialog();
        }
        StackPanel MusicRelationPanel(Window owner,string kind,string id,List<Row> draft,CancellationToken ct) {
            var p=Col();var choices=MusicAllowedRoles(kind);var bar=Bar();
            var roles=new ComboBox{ItemsSource=choices.Select(MusicRole).ToArray(),SelectedIndex=0,MinWidth=130};
            NameControl(roles,L("关联类型"));
            var list=new ListBox{MinHeight=120,MaxHeight=270,Margin=new Thickness(0,6,0,6)};
            NameControl(list,L("已关联档案"));
            Action refresh=delegate {
                list.Items.Clear();
                foreach(var row in draft) {
                    list.Items.Add(new ListBoxItem{Content=Joined(MusicRole(row.S("role")),row.S("title"),row.S("performance_role"),row.S("started_on"),row.S("ended_on")),Tag=row});
                }
            };
            var actions=Bar();Add(p,bar,list,actions);
            Add(bar,roles,MusicDialogAction(owner,L("添加关联"),async delegate {
                if(roles.SelectedIndex<0)return;
                int max=kind=="track"?50:100;
                if(draft.Count>=max)throw new InvalidOperationException(L("最多可关联 ")+max+L(" 条档案。"));
                string role=choices[roles.SelectedIndex];
                var chosen=await MusicPickObject(owner,L("选择")+MusicRole(role),MusicRoleTargets(role),role,ct);
                if(chosen==null)return;
                if(chosen.S("id")==id)throw new InvalidOperationException(L("请选择其他档案。"));
                if(draft.Any(x=>x.S("object_id")==chosen.S("id")&&x.S("role")==role))throw new InvalidOperationException(L("此项关联已存在。"));
                draft.Add(MusicRelation(chosen,role));refresh();list.SelectedIndex=draft.Count-1;list.ScrollIntoView(list.SelectedItem);
            }));
            var edit=MusicDialogAction(owner,L("日期、分工与来源"),async delegate {
                var selected=list.SelectedItem as ListBoxItem;if(selected==null)return;
                int index=list.SelectedIndex;await MusicRelationMetadata(owner,kind,draft,(Row)selected.Tag,ct);refresh();list.SelectedIndex=index;
            });
            var remove=B(L("移除关联"),delegate {
                int i=list.SelectedIndex;if(i<0)return;
                draft.RemoveAt(i);refresh();list.SelectedIndex=Math.Min(i,draft.Count-1);
            });
            Add(actions,edit,remove);edit.IsEnabled=remove.IsEnabled=false;
            list.SelectionChanged+=(s,e)=>{ edit.IsEnabled=remove.IsEnabled=list.SelectedIndex>=0; };
            refresh();return p;
        }
        static Row MusicTrackBase(Row track,IEnumerable<Row> relations) {
            var tags=track.Rows("tags").Where(x=>!MusicFlag(x,"derived")).Select(x=>x.S("id")).ToArray();
            var value=D("title",track.S("title"),"disc",track.N("disc"),"position",track.N("position"),
                "duration_seconds",track.S("duration_seconds")==""?null:(object)track.N("duration_seconds"),"relations",MusicRelationValues(relations),"tag_ids",tags);
            return value;
        }
        async Task MusicEditRelations(Row item,CancellationToken ct) {
            var draft=MusicRelationDraft(item);
            string before=MusicJson().Serialize(MusicRelationValues(draft));
            var form=Col();var w=Modal(L("编辑关联 · ")+item.S("title"),form,670,530);
            Add(form,MusicRelationPanel(w,item.S("kind"),item.S("id"),draft,ct));
            var actions=Bar();Add(form,actions);
            Add(actions,MusicDialogAction(w,L("保存关联"),async delegate {
                Row[] values=MusicRelationValues(draft);
                if(before==MusicJson().Serialize(values)){w.DialogResult=false;return;}
                var args=MusicVersion(item);
                string op;
                if(item.S("kind")=="track"){op="track-save";args["track"]=MusicTrackBase(item,draft);}
                else {op="save";args["object"]=D("relations",values);}
                await MusicGet(op,args,ct);w.DialogResult=true;
            },true),B(L("取消"),()=>w.DialogResult=false));
            if(w.ShowDialog()==true)Reload();
            await Task.FromResult(0);
        }
    }
}