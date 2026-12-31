using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] filmCommonFields={"created_on","medium","support","dimensions","holding","period","style","shot_on","location","process","equipment","technique","designed_on","completed_on","function","structure","site_area","floor_area","premiere_on","language","running_time","venue"};
        static string[] CinemaSplit(string text){return text.Split(new[]{',','，','、'},StringSplitOptions.RemoveEmptyEntries).Select(v=>v.Trim()).Where(v=>v!="").ToArray();}
        void CinemaFinish(Window dialog,StackPanel form,string label,Func<Task> save) {
            var actions=Bar();var error=T("",13);error.Visibility=Visibility.Collapsed;error.Foreground=Brush("#ac4034");
            bool busy=false;dialog.Closing+=(s,e)=>{if(busy)e.Cancel=true;};
            Button submit=null;var cancel=B(L("取消"),()=>dialog.DialogResult=false);
            submit=B(label,async()=>{
                if(busy)return;
                busy=true;submit.IsEnabled=false;cancel.IsEnabled=false;error.Visibility=Visibility.Collapsed;
                try {await save();busy=false;dialog.DialogResult=true;}
                catch(Exception ex){error.Text=ex.Message.Contains("(409)")?"这部作品已有更新。请关闭编辑器，刷新作品后重新编辑。":ex.Message;error.Visibility=Visibility.Visible;error.BringIntoView();}
                finally {busy=false;submit.IsEnabled=true;cancel.IsEnabled=true;}
            },true);
            actions.Margin=new Thickness(0,14,0,0);Add(actions,submit,cancel);Add(form,error,actions);
        }
        static ListBox CinemaList(StackPanel panel,string title) {
            var list=new ListBox{DisplayMemberPath="Value",SelectedValuePath="Key",MaxHeight=135,MinHeight=34};
            NameControl(list,title);Add(panel,Heading(title),list);return list;
        }
        static void CinemaListRows(ListBox list,List<Row> values,Func<Row,string> render) {
            var items=values.Select(v=>new KeyValuePair<Row,string>(v,render(v))).ToList();
            list.ItemsSource=items;if(items.Count>0)list.SelectedIndex=items.Count-1;
        }
        void CinemaCollectionEdit(StackPanel panel,string title,List<Row> values,Func<Row,string> render,Action<Row,Action<Row>> edit) {
            var list=CinemaList(panel,title);var bar=Bar();Action paint=()=>CinemaListRows(list,values,render);
            Action<Row> open=row=>edit(row,updated=>{if(row==null)values.Add(updated);else values[values.IndexOf(row)]=updated;paint();});
            Add(bar,B(L("添加"),()=>open(null)),B(L("编辑"),()=>{var row=list.SelectedValue as Row;if(row!=null)open(row);}),
                B(L("移除"),()=>{var row=list.SelectedValue as Row;if(row!=null){values.Remove(row);paint();}}));
            list.MouseDoubleClick+=(s,e)=>{var row=list.SelectedValue as Row;if(row!=null)open(row);};Add(panel,bar);paint();
        }
        TextBox CinemaField(StackPanel form,string label,string value,bool multi,int max) {
            var field=Field(form,label,value,multi);field.MaxLength=max;if(multi)field.MinHeight=75;return field;
        }
        void CinemaEditor(Row old,Row parent) {
            var seed=old??new Row();
            string kind=parent==null?seed.S("form","feature"):(parent.S("form")=="series"?"season":"episode");
            var layout=Col();var tabs=new TabControl();Add(layout,tabs);
            Func<string,StackPanel> tab=name=>{var panel=Col();panel.Margin=new Thickness(5,8,5,5);tabs.Items.Add(new TabItem{Header=name,Content=panel});return panel;};
            var main=tab("作品资料");var people=tab("演职与关联");var media=tab("图像与片源");var sourcesTab=tab("资料来源");
            var dialog=Modal(old!=null?L("编辑影视作品"):parent==null?L("新建影视作品"):L("添加")+CinemaName(filmForms,filmFormNames,kind),layout,760,720);
            var title=CinemaField(main,L("作品名称"),seed.S("title"),false,500);
            var original=CinemaField(main,L("原名"),seed.S("original_title"),false,500);
            var allowed=parent!=null||seed.S("parent_id")!=""||seed.Rows("children").Count>0?new[]{kind}:filmForms.Take(5).ToArray();
            var form=Select(main,L("类型"),allowed,allowed.Select(v=>CinemaName(filmForms,filmFormNames,v)),kind);
            var year=CinemaField(main,L("年份"),seed.S("year"),false,4);
            var duration=CinemaField(main,L("片长（分钟）"),seed.S("duration_minutes"),false,4);
            var lists=new Dictionary<string,TextBox>();
            foreach(var pair in new[]{new[]{"countries","国家 / 地区"},new[]{"languages","语言"},new[]{"genres","题材"},new[]{"tags","标签"}})
                lists[pair[0]]=CinemaField(main,pair[1],String.Join(", ",CinemaTags(seed,pair[0])),false,6000);
            var paragraphs=new Dictionary<string,TextBox>();
            foreach(var pair in new[]{new[]{"summary","简介"},new[]{"background","创作背景"},new[]{"personal_notes","私人笔记"}})
                paragraphs[pair[0]]=CinemaField(main,pair[1],seed.S(pair[0]),true,20000);
            var credits=seed.Rows("credits");var relations=seed.Rows("relations");var images=seed.Rows("images");var sources=seed.Rows("sources");
            CinemaCollectionEdit(people,L("演职人员"),credits,v=>String.Join("   ",new[]{v.Child("person").S("title",v.S("person_id")),CinemaName(filmRoles,filmRoleNames,v.S("role")),v.S("character")}.Where(n=>n!="")),
                (row,done)=>CinemaCredit(dialog,row,done));
            CinemaCollectionEdit(people,L("相关艺术"),relations,v=>v.S("role")+"   "+v.Child("target").S("title",v.S("target_id")),
                (row,done)=>CinemaRelation(dialog,seed.S("id"),row,done));
            CinemaCollectionEdit(sourcesTab,L("资料来源"),sources,v=>String.Join("   ",new[]{v.S("title"),v.S("url"),v.S("note")}.Where(n=>n!="")),
                (row,done)=>CinemaSource(dialog,row,done));
            var imageList=CinemaList(media,L("海报与剧照"));var preview=new ContentControl();Add(media,preview);imageList.SelectionChanged+=(s,e)=>{
                var selected=imageList.SelectedValue as Row;preview.Content=selected==null?null:CinemaPicture(selected,120);};
            Action draw=()=>CinemaListRows(imageList,images,v=>(v.S("kind")=="poster"?"海报":"剧照")+"   "+v.S("caption"));
            Action<string> choose=type=>{var picked=CinemaImageFile(dialog,type);if(picked==null)return;
                if(type=="poster")images.RemoveAll(i=>i.S("kind")=="poster");images.Add(picked);draw();};
            var imageActions=Bar();Add(imageActions,B(L("添加海报"),()=>choose("poster")),B(L("添加剧照"),()=>choose("still")),B(L("移除图片"),()=>{
                var selected=imageList.SelectedValue as Row;if(selected!=null){images.Remove(selected);draw();}}));Add(media,imageActions);draw();
            var video=CinemaField(media,L("片源地址"),seed.Rows("video_sources").Select(v=>v.S("address")).FirstOrDefault()??"",false,4000);
            Add(media,B(L("选择本地视频"),()=>{var file=new OpenFileDialog{Filter="视频文件|*.mp4;*.m4v;*.mov;*.mkv;*.avi;*.webm;*.ogg;*.ogv"};
                if(file.ShowDialog(dialog)==true)video.Text=file.FileName;}));
            Row saved=null;
            CinemaFinish(dialog,layout,L("保存资料"),async()=>{
                if(String.IsNullOrWhiteSpace(title.Text))throw new FormatException(L("请填写作品名称。"));
                if(year.Text!=""&&(year.Text.Length!=4||year.Text.Any(c=>c<'0'||c>'9')))throw new FormatException(L("年份应为四位数字。"));
                int minutes=0;if(duration.Text!=""&&(!Int32.TryParse(duration.Text,out minutes)||minutes<1||minutes>5000))throw new FormatException(L("片长应在 1 至 5000 分钟之间。"));
                // Shared art metadata is replacement-based. Carry forward optional fields from imported records.
                var data=D("title",title.Text.Trim(),"original_title",original.Text,"form",form.SelectedValue,"year",year.Text,
                    "duration_minutes",minutes==0?null:(object)minutes,"video_address",video.Text,
                    "images",images.Select(i=>i.S("id")==""?i:D("id",i.S("id"))).ToArray(),
                    "sources",sources.Select(s=>D("title",s.S("title"),"url",s.S("url"),"note",s.S("note"))).ToArray(),
                    "relations",relations.Select(v=>D("target_domain",v.S("target_domain"),"target_id",v.S("target_id"),"role",v.S("role"))).ToArray(),
                    "credits",credits.Select(v=>D("person_id",v.S("person_id"),"role",v.S("role"),"character",v.S("character"))).ToArray());
                foreach(var field in filmCommonFields)if(seed.S(field)!="")data[field]=seed.S(field);
                foreach(var field in paragraphs)data[field.Key]=field.Value.Text;
                foreach(var field in lists)data[field.Key]=CinemaSplit(field.Value.Text);
                if(parent!=null)data["parent_id"]=parent.S("id");
                saved=await CinemaSubmit(old==null?"create":"metadata-save",data,old);
            });
            dialog.ContentRendered+=(s,e)=>title.Focus();
            if(dialog.ShowDialog()==true){
                if(old==null && saved!=null && saved.S("id")!="")OpenArt("film",saved);
                else Reload();
            }
        }
        Row CinemaImageFile(Window owner,string kind) {
            var dialog=new OpenFileDialog{Filter="图片|*.png;*.jpg;*.jpeg;*.webp",CheckFileExists=true};
            if(dialog.ShowDialog(owner)!=true)return null;
            try{
                var file=new FileInfo(dialog.FileName);if(file.Length>1572864)throw new IOException("图片限 1.5 MB。");
                string ext=file.Extension.ToLowerInvariant();string mime=ext==".jpg"||ext==".jpeg"?"jpeg":ext==".png"?"png":ext==".webp"?"webp":null;
                if(mime==null)throw new IOException("请选择 PNG、JPEG 或 WebP 图片。");
                return D("kind",kind,"caption",file.Name.Length<=150?file.Name:file.Name.Substring(0,150),
                    "data_url","data:image/"+mime+";base64,"+Convert.ToBase64String(File.ReadAllBytes(file.FullName)));
            }catch(Exception ex){MessageBox.Show(owner,ex.Message,L("图片"),MessageBoxButton.OK,MessageBoxImage.Warning);return null;}
        }
        void CinemaSource(Window owner,Row current,Action<Row> done) {
            var value=current??new Row();var p=Col();var w=Modal(L("资料来源"),p,520,440);w.Owner=owner;
            var title=Field(p,L("标题"),value.S("title"));var url=Field(p,L("网址"),value.S("url"));var note=CinemaField(p,L("说明"),value.S("note"),true,20000);
            Add(p,B(L("确认"),()=>{if(new[]{title.Text,url.Text,note.Text}.Any(v=>!String.IsNullOrWhiteSpace(v)))w.DialogResult=true;},true));
            if(w.ShowDialog()==true)done(D("title",title.Text,"url",url.Text,"note",note.Text));
        }
        // Keep the currently selected entity available when narrowing a lookup, including imported credits.
        void CinemaLookup(Window w,StackPanel p,Row initial,Func<string,CancellationToken,Task<List<Row>>> load,out Func<Row> selection,out Action refresh) {
            var query=Field(p,L("搜索名称"));query.MaxLength=250;
            var hits=new ListBox{DisplayMemberPath="Value",SelectedValuePath="Key",MinHeight=120,MaxHeight=175};
            var error=T("",13,false,"Muted");Row selected=initial;int sequence=0;var life=new CancellationTokenSource();
            var timer=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromMilliseconds(230)};
            Action fetch=async()=>{
                timer.Stop();int version=++sequence;
                try {var rows=await load(query.Text.Trim(),life.Token);if(life.IsCancellationRequested||version!=sequence)return;
                    var preferred=selected;
                    var keep=preferred==null?rows:new[]{preferred}.Concat(rows).GroupBy(v=>v.S("id")).Select(g=>g.First()).ToList();
                    hits.ItemsSource=keep.Select(v=>new KeyValuePair<Row,string>(v,v.S("title")+"   "+CinemaKind(v.S("kind")))).ToList();
                    if(preferred!=null)hits.SelectedValue=preferred;else if(hits.Items.Count>0)hits.SelectedIndex=0;
                    error.Text=rows.Count==0?"没有匹配的条目":"";
                }catch(OperationCanceledException){}catch(Exception ex){if(!life.IsCancellationRequested&&version==sequence)error.Text=ex.Message;}
            };
            hits.SelectionChanged+=(s,e)=>selected=hits.SelectedValue as Row;
            query.TextChanged+=(s,e)=>{sequence++;timer.Stop();timer.Start();};
            timer.Tick+=(s,e)=>fetch();w.Loaded+=(s,e)=>fetch();w.Closed+=(s,e)=>{timer.Stop();life.Cancel();life.Dispose();};
            NameControl(hits,L("选择条目"));Add(p,hits,error);selection=()=>selected;
            refresh=()=>{selected=null;hits.ItemsSource=null;sequence++;fetch();};
        }
        static string CinemaKind(string kind){
            return CinemaName(new[]{"person","group","organization","recording","work","release"},new[]{"人物","团体","机构","录音","作品","发行"},kind);
        }
        void CinemaCredit(Window owner,Row current,Action<Row> done) {
            var data=current??new Row();var p=Col();var w=Modal(L("演职人员"),p,545,585);w.Owner=owner;
            var role=Select(p,L("参与身份"),filmRoles,filmRoleNames,data.S("role","director"));
            Func<Row> chosen;Action refresh;
            CinemaLookup(w,p,current==null?null:current.Child("person"),async(q,ct)=>(await service.Get("art/people/list",D("query",q,"limit",50),ct)).Rows(),out chosen,out refresh);
            var character=CinemaField(p,L("角色名"),data.S("character"),false,100);
            Action<Row> accept=person=>{done(D("person_id",person.S("id"),"person",person,"role",role.SelectedValue,"character",character.Text));w.DialogResult=true;};
            var buttons=Bar();Add(buttons,B(L("确认"),()=>{var person=chosen();if(person!=null)accept(person);},true),
                B(L("新建人物 / 组织"),()=>CinemaCreatePerson(w,accept)),B(L("取消"),()=>w.DialogResult=false));Add(p,buttons);w.ShowDialog();
        }
        void CinemaCreatePerson(Window owner,Action<Row> done){
            var p=Col();var w=Modal(L("新建人物 / 组织"),p,470,360);w.Owner=owner;
            var title=CinemaField(p,L("名称"),"",false,150);var kind=Select(p,L("类型"),new[]{"person","group","organization"},new[]{L("人物"),L("团体"),L("机构")},"person");
            Row person=null;CinemaFinish(w,p,L("保存人物"),async()=>{if(String.IsNullOrWhiteSpace(title.Text))throw new FormatException(L("请填写名称。"));
                person=await CinemaSubmit("people-save",D("title",title.Text.Trim(),"kind",kind.SelectedValue),null);});
            if(w.ShowDialog()==true && person!=null && person.S("id")!="")done(person);
        }
        void CinemaRelation(Window owner,string workId,Row current,Action<Row> done) {
            var value=current??new Row();var p=Col();var w=Modal(L("相关艺术"),p,555,585);w.Owner=owner;
            var domain=Select(p,L("领域"),arts,artNames,value.S("target_domain","literature"));string[] roles={"改编自","使用录音","引用","相关作品"};
            var role=Select(p,L("关联方式"),roles,roles,value.S("role","改编自"));Func<Row> chosen;Action refresh;
            CinemaLookup(w,p,current==null?null:current.Child("target"),async(q,ct)=>{
                string d=(string)domain.SelectedValue;var rows=(await FilmApi("options",D("domain",d,"query",q,"limit",250),ct)).Rows();
                return rows.Where(v=>v.S("id")!=workId && ((string)role.SelectedValue!="使用录音"||v.S("kind")=="recording")).ToList();
            },out chosen,out refresh);
            domain.SelectionChanged+=(s,e)=>{role.SelectedValue=(string)domain.SelectedValue=="literature"?"改编自":(string)domain.SelectedValue=="music"?"使用录音":"相关作品";refresh();};
            role.SelectionChanged+=(s,e)=>refresh();
            Add(p,B(L("确认"),()=>{var target=chosen();if(target==null)return;
                done(D("target_domain",domain.SelectedValue,"target_id",target.S("id"),"role",role.SelectedValue,"target",target));w.DialogResult=true;},true));w.ShowDialog();
        }
    }
}