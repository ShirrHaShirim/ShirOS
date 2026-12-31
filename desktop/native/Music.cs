using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] MusicKinds={"recording","release","work","people","person","group","organization","track"};
        static readonly string[] MusicNames={"录音","发行","作品","人物与组织","人物","团体","机构","曲目"};
        static readonly string[] MusicRoles={"composer","arranger","conductor","performer","singer","ensemble","label","work","recording","reissue_of","parent_work","parent_recording","publisher","member","former_member","chief_conductor","suborganization","collaborator"};
        static readonly string[] MusicRoleNames={"作曲","改编","指挥","演奏","演唱","乐团","厂牌","作品","录音","原版发行","上级作品","上级录音","出版者","成员","前成员","首席指挥","下属机构","合作者"};
        static string MusicMap(string v,string[] keys,string[] labels){int n=Array.IndexOf(keys,v);return n<0?v:L(labels[n]);}
        static string MusicKind(string k){return MusicMap(k,MusicKinds,MusicNames);}
        static string MusicRole(string k){return MusicMap(k,MusicRoles,MusicRoleNames);}
        static string MusicStatus(string key){return MusicMap(key,new[]{"wishlist","listening","listened"},new[]{"想听","在听","听过"});}
        static string[] MusicStrings(Row row,string key){
            object v;if(!row.TryGetValue(key,out v)||v==null)return new string[0];
            if(v is string)return new[]{(string)v};var a=v as IEnumerable;return a==null?new string[0]:a.OfType<string>().ToArray();
        }
        static string Joined(params string[] parts){return String.Join(" · ",parts.Where(s=>!String.IsNullOrWhiteSpace(s)));}
        static bool MusicFlag(Row row,string k){bool v;return Boolean.TryParse(row.S(k),out v)&&v;}
        static JavaScriptSerializer MusicJson(){return new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue,RecursionLimit=200};}
        static Row MusicFilters(Route r){
            if(r.Filter.StartsWith("music:"))return MusicJson().Deserialize<Row>(Encoding.UTF8.GetString(Convert.FromBase64String(r.Filter.Substring(6))));
            if(r.Filter=="wish"||r.Filter=="wishlist")return D("status","wishlist");
            return r.Filter=="featured"||r.Filter=="frequent"?D("view",r.Filter):new Row();
        }
        Route MusicScope(string kind,Row filters,string label="音乐"){
            return new Route("artlist","music","",label){Day=kind,Filter="music:"+Convert.ToBase64String(Encoding.UTF8.GetBytes(MusicJson().Serialize(filters)))};
        }
        Task<Row> MusicGet(string action,Row data,CancellationToken ct){return service.Get("music/"+action,data,ct);}
        static Row MusicVersion(Row item){return D("id",item.S("id"),"revision",item.N("revision"));}
        static void MusicAssign(Row into,Row from){foreach(var kv in from)into[kv.Key]=kv.Value;}
        void MusicNavigate(string id,string title){if(id!="")Go(new Route("artdetail","music",id,title));}
        static bool MusicProfiles(string k){return k=="person"||k=="group"||k=="organization";}
        static string MusicMeta(Row row){
            string contributor=String.Join(" / ",row.Rows("contributors").Select(x=>x.S("title")).Distinct().Take(3));
            return Joined(MusicKind(row.S("kind")),row.S("release_year",row.S("recorded_on")),contributor,row.S("catalogue"),MusicStatus(row.S("status")),row.S("rating")==""?"":row.S("rating")+" / "+row.S("rating_scale","7"));
        }
        WrapPanel MusicTabs(string selected){
            var tabs=Bar();
            foreach(string k in MusicKinds.Take(4)){var key=k;Add(tabs,B(MusicKind(k),()=>Go(ArtList("music","",key)),key==selected));}
            Add(tabs,B(L("聆听史"),()=>Go(new Route("artlist","listening","","聆听史")),selected=="listening"));return tabs;
        }
        readonly SemaphoreSlim musicSeedLock=new SemaphoreSlim(1,1);
        bool musicTaxonomyReady;
        async Task MusicEnsureTaxonomy(CancellationToken ct){
            if(musicTaxonomyReady)return;await musicSeedLock.WaitAsync(ct);
            try{if(musicTaxonomyReady)return;var taxonomy=await MusicGet("taxonomy",new Row(),ct);
                if(taxonomy.Rows().Count==0)await MusicGet("taxonomy-seed",new Row(),ct);
                musicTaxonomyReady=true;
            }finally{musicSeedLock.Release();}
        }
        void MusicOpenScoped(Row row,Row scope,string work="",string recording=""){
            var selected=new Row();string wk=work==""?scope.S("work_id"):work,rec=recording==""?scope.S("recording_id"):recording;
            if(wk!="")selected["work_id"]=wk;if(rec!="")selected["recording_id"]=rec;
            var dest=new Route("artdetail","music",row.S("id"),row.S("title"));
            dest.Filter=MusicScope("",selected).Filter;Go(dest);
        }
        static string MusicListKind(Route r) {
            if (r.Day != "") return r.Day;
            return r.Filter == "wish" || r.Filter == "wishlist" || r.Filter == "featured" || r.Filter == "frequent"
                ? "release" : "recording";
        }
        async Task<FrameworkElement> Music(Route r,CancellationToken ct){
            await MusicEnsureTaxonomy(ct);
            if(r.Kind=="listening")return await MusicListening(r,ct);
            if(r.Page=="artdetail")return await MusicDetail(r,ct);
            string kind=MusicListKind(r);
            var filters=MusicFilters(r);var q=new Row(filters);q["query"]=r.Query;q["offset"]=r.Offset;q["limit"]=30;
            if(kind=="people")q["kinds"]=new[]{"person","group","organization"};else q["kind"]=kind;
            if(r.Query==""&&!q.ContainsKey("profile_id")&&!q.ContainsKey("work_id")&&!q.ContainsKey("parent_work_id")&&!q.ContainsKey("parent_recording_id")&&!q.ContainsKey("recording_works_id")&&!q.ContainsKey("catalog_category")&&!q.ContainsKey("composer_id")&&!q.ContainsKey("catalog_unknown_composer")){
                if(kind=="work")q["root_works"]=true;if(kind=="recording")q["root_recordings"]=true;
            }
            var list=await MusicGet("list",q,ct);var p=Col();
            Add(p,MusicTabs(kind),Heading(r.Name=="音乐"||r.Name==""?MusicKind(kind):r.Name));
            var bar=Search(r,L("搜索")+MusicKind(kind));Add(bar,B(L("筛选与排序"),()=>Run(()=>MusicFilterDialog(r,kind,ct))),B(L("新建"),()=>Run(()=>MusicEdit(null,kind,null,ct)),true),B(L("导入豆瓣收藏"),()=>Run(()=>MusicImport(null,ct))),B(L("导出音乐库"),()=>Run(()=>MusicExport(null,ct))),B(L("管理分类"),()=>Run(()=>MusicTaxonomy(r,kind,ct))));
            if(kind=="work")MusicAction(bar,L("古典作品目录"),()=>MusicCatalog(r,ct));
            Add(p,bar,T(list.N("total")+L(" 项"),12,false,"Muted"));if(list.Rows().Count==0)Add(p,Box(T(L("没有匹配的音乐档案。"))));
            var grid=Cards(p,295);
            foreach(var row in list.Rows()){
                var tile=Tile(row.S("title"),MusicMeta(row),()=>MusicOpenScoped(row,filters,r.Id));
                if(row.S("image_id")!=""){
                    var dock=new DockPanel();var label=(UIElement)tile.Content;tile.Content=null;
                    var thumb=new Border{Width=66,Height=66,Margin=new Thickness(0,0,12,0)};
                    DockPanel.SetDock(thumb,Dock.Left);Add(dock,thumb,label);tile.Content=dock;
                    RoutedEventHandler loaded=null;loaded=async(s,e)=>{thumb.Loaded-=loaded;try{var art=await MusicBitmap(row,"card",ct);
                        if(art!=null){var frame=row.Child("image_frame");thumb.Background=MusicFrameBrush(art,MusicNumber(frame,"x",50),MusicNumber(frame,"y",50),MusicNumber(frame,"zoom",1));}
                        else thumb.Visibility=Visibility.Collapsed;
                    }catch(OperationCanceledException){}catch(System.IO.IOException){thumb.Visibility=Visibility.Collapsed;}catch(InvalidOperationException){thumb.Visibility=Visibility.Collapsed;}};
                    thumb.Loaded+=loaded;
                }
                Add(grid,tile);
            }
            Pager(p,r,list.N("total"),30);return p;
        }
        static void MusicPick(Row q,string key,ComboBox control){
            var value=Convert.ToString(control.SelectedValue);if(String.IsNullOrEmpty(value))q.Remove(key);else q[key]=value;
        }
        async Task MusicFilterDialog(Route route,string kind,CancellationToken ct){
            var q=MusicFilters(route);var nodes=(await MusicGet("taxonomy",new Row(),ct)).Rows();var p=Col();
            var view=Select(p,L("收藏"),new[]{"","five-star","featured","frequent"},new[]{L("全部"),L("高分"),L("珍藏"),L("常驻")},q.S("view"));
            var status=Select(p,L("聆听状态"),new[]{"","wishlist","listening","listened"},new[]{L("全部"),L("想听"),L("在听"),L("听过")},q.S("status"));
            var sort=Select(p,L("排序"),new[]{"newest","updated","title_asc","title_desc","date_desc","date_asc","rating_desc"},new[]{L("最近加入"),L("最近更新"),L("标题升序"),L("标题降序"),L("日期从新到旧"),L("日期从旧到新"),L("评分从高到低")},q.S("sort","newest"));
            var tax=new Dictionary<string,ComboBox>();foreach(string ns in new[]{"tag","genre","identity"}){
                var n=nodes.Where(x=>x.S("namespace")==ns).ToList();
                tax[ns+"_id"]=Select(p,ns=="tag"?L("标签"):ns=="genre"?L("风格"):L("身份"),new[]{""}.Concat(n.Select(x=>x.S("id"))),new[]{"全部"}.Concat(n.Select(MusicNodeName)),q.S(ns+"_id"));
            }
            var start=Field(p,L("起始日期（YYYY-MM-DD）"),q.S("date_from"));var end=Field(p,L("截止日期（YYYY-MM-DD）"),q.S("date_to"));
            var min=Select(p,L("最低评分"),new[]{""}.Concat(Enumerable.Range(1,7).Select(n=>n.ToString())),new[]{"全部"}.Concat(Enumerable.Range(1,7).Select(n=>n.ToString())),q.S("rating_min"));
            var max=Select(p,L("最高评分"),new[]{""}.Concat(Enumerable.Range(1,7).Select(n=>n.ToString())),new[]{"全部"}.Concat(Enumerable.Range(1,7).Select(n=>n.ToString())),q.S("rating_max"));
            var un=new CheckBox{Content=L("仅未评分"),IsChecked=MusicFlag(q,"unrated")};Add(p,un);
            var win=Modal(L("音乐筛选"),p,560,720);var buttons=Bar();Add(buttons,B(L("应用"),()=>win.DialogResult=true,true),B(L("重置"),()=>{win.Close();Go(ArtList("music","",kind));}));Add(p,buttons);
            if(win.ShowDialog()!=true)return;MusicPick(q,"view",view);MusicPick(q,"status",status);MusicPick(q,"sort",sort);MusicPick(q,"rating_min",min);MusicPick(q,"rating_max",max);
            foreach(var kv in tax)MusicPick(q,kv.Key,kv.Value);q["unrated"]=un.IsChecked==true;
            foreach(var kv in D("date_from",start.Text.Trim(),"date_to",end.Text.Trim())){if((string)kv.Value=="")q.Remove(kv.Key);else q[kv.Key]=kv.Value;}
            var dest=MusicScope(kind,q,route.Name);dest.Query=route.Query;Go(dest);
        }
        static string MusicNodeName(Row x){return x.S("path_name",x.S("display_name",x.S("name")));}
    }
}