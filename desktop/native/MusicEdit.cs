using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] MusicClasses={"classical","rock","pop","jazz","electronic","hiphop","world","other"};
        static readonly string[] MusicClassNamesSources={"古典","摇滚","流行","爵士","电子","Hip-Hop","世界音乐","其他"};
        static string[] MusicClassNames { get { return UiLabels(MusicClassNamesSources); } }
        async Task MusicMutation(string action,Row item,Row extra,CancellationToken ct){
            var payload=MusicVersion(item);MusicAssign(payload,extra);var result=await MusicGet(action,payload,ct);
            if(!MusicSaved(result))return;Reload();
        }
        bool MusicSaved(Row response){
            if(response.S("status")=="review_required"||MusicFlag(response,"review_required")||response.S("status")=="pending_review"){
                Info("已提交审核。");return false;
            }return true;
        }
        static object MusicNullable(string text){return String.IsNullOrWhiteSpace(text)?null:(object)text.Trim();}
        static string[] MusicSplit(string text){return text.Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Select(s=>s.Trim()).Where(s=>s!="").Distinct().ToArray();}
        async Task<Row> MusicPickObject(Window owner,string title,string[] kinds,string role,CancellationToken ct){
            var panel=Col();var input=Field(panel,L("搜索档案"));var rows=new ListBox{MinHeight=230,MaxHeight=340,DisplayMemberPath="[title]"};Add(panel,rows);
            var win=Modal(title,panel,560,520);win.Owner=owner??this;Row picked=null;int offset=0,total=0;int sequence=0;
            var message=T("",12,false,"Muted");var bar=Bar();Button prev=null,next=null;
            Func<Task> lookup=async()=>{int serial=++sequence;var q=D("kinds",kinds,"query",input.Text.Trim(),"offset",offset,"limit",40);
                if(role!="")q["relation_role"]=role;
                var result=await MusicGet("relation-options",q,ct);if(serial!=sequence)return;
                var options=result.Rows();rows.ItemsSource=options;total=result.ContainsKey("total")?result.N("total"):offset+options.Count+(options.Count==40?1:0);
                message.Text=options.Count==0?"没有匹配的档案":(offset+1)+"–"+(offset+options.Count);prev.IsEnabled=offset>0;next.IsEnabled=offset+40<total;};
            Action choose=()=>{picked=rows.SelectedItem as Row;if(picked!=null)win.DialogResult=true;};
            prev=B(L("上一页"),()=>{offset=Math.Max(0,offset-40);Run(lookup);});next=B(L("下一页"),()=>{offset+=40;Run(lookup);});
            Add(bar,B(L("搜索"),()=>{offset=0;Run(lookup);}),prev,next,B(L("选择"),choose,true),B(L("取消"),()=>win.DialogResult=false));Add(panel,message,bar);
            rows.MouseDoubleClick+=(s,e)=>choose();input.KeyDown+=(s,e)=>{if(e.Key==Key.Enter){e.Handled=true;offset=0;Run(lookup);}};
            await lookup();ct.ThrowIfCancellationRequested();return win.ShowDialog()==true?picked:null;
        }
        async Task MusicEdit(Row item,string kind,Row initialRelation,CancellationToken ct){
            if(item!=null&&kind=="track"){await MusicTrack(null,item,ct);return;}
            if(kind=="people"||kind==""){
                var chooser=Col();var type=Select(chooser,L("档案类型"),new[]{"person","group","organization"},new[]{L("人物"),L("团体"),L("机构")},"person");var choice=Modal(L("新建音乐档案"),chooser,410,235);Add(chooser,B(L("继续"),()=>choice.DialogResult=true,true));
                if(choice.ShowDialog()!=true)return;kind=Convert.ToString(type.SelectedValue);
            }
            var src=item??new Row();var p=Col();var name=Field(p,L("名称"),src.S("title"));
            var fields=new Dictionary<string,TextBox>();var original=new Dictionary<string,string>();
            string specific=kind=="release"?"release_year released_on medium edition catalogue barcode":kind=="work"?"catalogue composed_on":kind=="recording"?"recorded_on location recording_history":kind=="person"?"country born_on died_on official_url":"country founded_on dissolved_on official_url";
            foreach(string key in ("aliases "+specific+" description lyrics critical_reception source_notes personal_notes").Split(' ')){
                string value=key=="aliases"?String.Join(Environment.NewLine,MusicStrings(src,"aliases")):src.S(key);
                bool multiline=new[]{"aliases","description","lyrics","critical_reception","source_notes","personal_notes","recording_history"}.Contains(key);
                var input=Field(p,MusicFieldTitle(key)+(key=="aliases"?L("（每行一个）"):""),value,multiline);
                if(multiline){input.MinHeight=54;input.MaxHeight=145;}fields[key]=input;original[key]=value;
            }
            ComboBox form=null;string formKey=kind+"_form";
            if(kind=="work")form=Select(p,L("作品类型"),new[]{"","album","collection","folder"},new[]{L("一般作品"),L("专辑作品"),L("作品集"),L("目录")},src.S(formKey));
            if(kind=="release"||kind=="recording")form=Select(p,MusicFieldTitle(formKey),new[]{"","album","compilation"},new[]{L("一般"),L("专辑"),L("合辑")},src.S(formKey));
            var classes=new List<CheckBox>();var oldClasses=MusicStrings(src,"music_classes");if(oldClasses.Length==0&&src.S("music_class")!="")oldClasses=new[]{src.S("music_class")};
            if(kind=="work"){
                Add(p,T(L("作品大类"),13,true));var bar=Bar();
                for(int i=0;i<MusicClasses.Length;i++){var check=new CheckBox{Content=MusicClassNames[i],Tag=MusicClasses[i],IsChecked=oldClasses.Contains(MusicClasses[i]),Margin=new Thickness(0,4,12,4)};classes.Add(check);Add(bar,check);}Add(p,bar);
            }
            var relations=new List<Row>();if(initialRelation!=null)relations.Add(initialRelation);
            var win=Modal((item==null?L("新建"):L("编辑"))+MusicKind(kind),p,700,755);
            if(item==null)Add(p,Heading(L("关联档案")),MusicRelationPanel(win,kind,"",relations,ct));
            var buttons=Bar();Button save=null;save=B(L("保存"),()=>Run(async()=>{
                if(String.IsNullOrWhiteSpace(name.Text))throw new InvalidOperationException(L("请填写名称。"));
                var patch=new Row();if(item==null)patch["kind"]=kind;if(item==null||name.Text.Trim()!=src.S("title"))patch["title"]=name.Text.Trim();
                foreach(var kv in fields){
                    string key=kv.Key,value=kv.Value.Text;if(value==original[key])continue;
                    if(key=="aliases")patch[key]=MusicSplit(value);
                    else if(key=="release_year"){int year=0;if(value.Trim()!=""&&(!Int32.TryParse(value,out year)||year<1||year>9999))throw new InvalidOperationException(L("请输入有效的发行年。"));patch[key]=value.Trim()==""?null:(object)year;}
                    else if(new[]{"barcode","catalogue","born_on","died_on","recorded_on","released_on"}.Contains(key))patch[key]=MusicNullable(value);
                    else patch[key]=value;
                }
                if(form!=null&&Convert.ToString(form.SelectedValue)!=src.S(formKey))patch[formKey]=form.SelectedValue;
                if(kind=="work"){var values=classes.Where(c=>c.IsChecked==true).Select(c=>(string)c.Tag).ToArray();
                    if(!new HashSet<string>(values).SetEquals(oldClasses))patch["music_classes"]=values;
                    if(item==null&&values.Length==0&&!relations.Any(x=>x.S("role")=="parent_work"))throw new InvalidOperationException(L("请选择作品大类或上级作品。"));
                }
                if(item==null&&relations.Count>0)patch["relations"]=MusicRelationValues(relations);
                if(item==null&&kind=="release"&&!relations.Any(x=>x.S("role")=="recording"))throw new InvalidOperationException(L("请选择此发行收录的录音。"));
                if(patch.Count==0){win.DialogResult=false;return;}
                var data=item==null?new Row():MusicVersion(item);data["object"]=patch;save.IsEnabled=false;
                try{var response=await MusicGet("save",data,ct);if(!MusicSaved(response))return;
                    win.DialogResult=true;var record=response.Child("item");if(item==null&&record.S("id")!="")MusicNavigate(record.S("id"),record.S("title"));else Reload();}
                finally{save.IsEnabled=true;}
            }),true);
            Add(buttons,save,B(L("取消"),()=>win.DialogResult=false));Add(p,buttons);win.ShowDialog();
        }
        async Task MusicChangeStatus(Row item,CancellationToken ct){
            bool locked=MusicFlag(item.Child("playback_evidence"),"completed");var p=Col();
            string[] keys=locked?new[]{"","wishlist","listening"}:new[]{"","wishlist","listening","listened"};
            var sel=Select(p,locked?L("重听计划"):L("聆听状态"),keys,keys.Select(s=>s==""?"未标记":MusicStatus(s)),item.S(locked?"listening_intent":"status"));
            var win=Modal(L("聆听状态"),p,420,230);Add(p,B(L("保存"),()=>win.DialogResult=true,true));if(win.ShowDialog()!=true)return;
            var value=MusicNullable(Convert.ToString(sel.SelectedValue));await MusicMutation(locked?"listening-intent":"save",item,locked?D("intent",value):D("object",D("status",value)),ct);
        }
        async Task MusicReview(Row item,bool historical,CancellationToken ct){
            var p=Col();var rating=Select(p,L("评分"),new[]{""}.Concat(Enumerable.Range(1,7).Select(x=>x.ToString())),new[]{"无评分"}.Concat(Enumerable.Range(1,7).Select(x=>x+" / 7")),historical?"":item.S("rating"));
            var date=historical?Field(p,L("评价日期（YYYY-MM-DD）"),DateTime.Now.ToString("yyyy-MM-dd")):null;
            var comment=Field(p,L("短评"),"",true);var win=Modal(historical?L("补录历史评价"):L("写评价"),p,600,520);Add(p,B(L("保存评价"),()=>win.DialogResult=true,true));
            if(win.ShowDialog()!=true)return;string value=Convert.ToString(rating.SelectedValue);var data=D("rating",value==""?null:(object)Int32.Parse(value),"rating_scale",7,"comment",comment.Text);
            if(historical)data["historical_date"]=date.Text.Trim();await MusicMutation(historical?"review-history-add":"review",item,data,ct);
        }
        async Task MusicSource(Row item,CancellationToken ct){
            var values=Form(L("添加音源"),new[]{L("平台"),L("链接")},new[]{"",""});if(values==null)return;
            await MusicMutation("source",item,D("platform",values[0].Trim(),"url",values[1].Trim()),ct);
        }
        async Task MusicLog(Row item,CancellationToken ct){
            var p=Col();var start=Field(p,L("开始时间（北京时间）"),DateTimeOffset.UtcNow.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-dd HH:mm:ss"));
            var duration=Field(p,L("实际时长（秒，未知可留空）"));var platform=Field(p,L("播放平台"),"manual");
            var completed=new CheckBox{Content=L("已听完")};Add(p,completed);var w=Modal(L("登记聆听"),p,510,410);Add(p,B(L("登记"),()=>w.DialogResult=true,true));if(w.ShowDialog()!=true)return;
            DateTime wall;if(!DateTime.TryParse(start.Text,CultureInfo.CurrentCulture,DateTimeStyles.None,out wall))throw new InvalidOperationException(L("请输入有效的开始时间。"));
            var date=new DateTimeOffset(DateTime.SpecifyKind(wall,DateTimeKind.Unspecified),TimeSpan.FromHours(8));
            int seconds=0;if(duration.Text.Trim()!=""&&(!int.TryParse(duration.Text,out seconds)||seconds<1))throw new InvalidOperationException(L("时长应为正整数。"));
            await MusicMutation("listen",item,D("started_at",date.ToUniversalTime().ToString("o"),"timezone","Asia/Shanghai","platform",platform.Text.Trim(),"actual_seconds",seconds>0?(object)seconds:null,"completed",completed.IsChecked==true,"event_kind","manual"),ct);
        }
    }
}