using System;
using System.Collections;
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
        static readonly string[] filmForms = {"feature","short","documentary","animation","series","season","episode"};
        static readonly string[] filmFormNamesSources = {"电影","短片","纪录片","动画","剧集","季","集"};
        static string[] filmFormNames { get { return UiLabels(filmFormNamesSources); } }
        static readonly string[] filmStates = {"","watching","watched","wishlist"};
        static readonly string[] filmStateNamesSources = {"未设状态","在看","看过","想看"};
        static string[] filmStateNames { get { return UiLabels(filmStateNamesSources); } }
        static readonly string[] filmRoles = {"director","writer","actor","composer","producer","production"};
        static readonly string[] filmRoleNamesSources = {"导演","编剧","演员","配乐","制片","制作机构"};
        static string[] filmRoleNames { get { return UiLabels(filmRoleNamesSources); } }
        static readonly string[] filmSorts = {"newest","title_asc","rating_desc","year_desc"};
        static readonly string[] filmSortNamesSources = {"最近添加","名称 A → Z","评分从高到低","年份从新到旧"};
        static string[] filmSortNames { get { return UiLabels(filmSortNamesSources); } }

        static string CinemaName(string[] keys,string[] names,string key) {
            int i=Array.IndexOf(keys,key);return i<0?key:names[i];
        }
        static string[] CinemaTags(Row data,string key) {
            object value;
            return data.TryGetValue(key,out value) && value is IEnumerable && !(value is string)
                ? ((IEnumerable)value).OfType<string>().ToArray() : new string[0];
        }
        static string CinemaStars(int value) {
            return value>0 && value<=7 ? new string('★',value)+new string('☆',7-value) : "未评分";
        }
        Task<Row> FilmApi(string action,Row args,CancellationToken ct) {
            return service.Get("art/film/"+action,args,ct);
        }
        static ComboBox CinemaChoice(string label,IEnumerable<string> keys,IEnumerable<string> names,string current) {
            var items=keys.Zip(names,(k,v)=>new KeyValuePair<string,string>(k,v)).ToList();
            var box=new ComboBox {ItemsSource=items,DisplayMemberPath="Value",SelectedValuePath="Key",MinHeight=32,
                Margin=new Thickness(0,0,7,5),VerticalContentAlignment=VerticalAlignment.Center,ToolTip=label};
            box.SelectedValue=current;
            if(box.SelectedIndex<0 && items.Count>0)box.SelectedIndex=0;
            NameControl(box,label);
            return box;
        }
        ComboBox CinemaFilter(string label,string[] keys,string[] names,string current,Action<string> changed) {
            var box=CinemaChoice(label,keys,names,current);
            box.SelectionChanged+=(s,e)=>{if(box.SelectedIndex>=0)changed((string)box.SelectedValue);};
            return box;
        }
        async Task<FrameworkElement> Cinema(Route r,CancellationToken ct) {
            if(r.Page=="artdetail")return await CinemaDetail(r,ct);
            var filters=new[]{"","","","newest"};
            var parts=r.Day.Split('|');
            if(parts.Length==filters.Length)for(int i=0;i<filters.Length;i++)filters[i]=Uri.UnescapeDataString(parts[i]);
            string collection=r.Filter;
            if(collection=="wish")filters[0]="wishlist";
            if(filmStates.Contains(collection)&&collection!="")filters[0]=collection;
            if(collection!="featured" && collection!="frequent")collection="";
            Action<int,string> set=(idx,val)=>{
                var next=r.Copy();filters[idx]=val;next.Day=String.Join("|",filters.Select(Uri.EscapeDataString));next.Filter=collection;next.Offset=0;Replace(next);
            };
            var result=await FilmApi("list",D("query",r.Query,"status",filters[0],"form",filters[1],"genre",filters[2],
                "sort",filters[3],"collection",collection,"offset",r.Offset,"limit",24),ct);
            var p=Col();Add(p,Banner(L("电影"),L("共 ")+result.N("total")+L(" 部作品")));
            var tools=Search(r,L("搜索作品、人物或标签"));
            Add(tools,B(L("人物 / 组织"),()=>Go(ArtList("people","film"))));
            if(result.Child("capabilities").S("editing")=="True")Add(tools,B(L("新建作品"),()=>CinemaEditor(null,null),true));
            Add(p,tools);
            var bar=Bar();var genres=CinemaTags(result,"genres").OrderBy(x=>x).ToArray();
            Add(bar,CinemaFilter(L("收藏"),new[]{"","featured","frequent"},new[]{L("全部收藏"),L("珍藏"),L("常驻")},collection,
                v=>{var n=r.Copy();n.Filter=v;n.Day=String.Join("|",filters.Select(Uri.EscapeDataString));n.Offset=0;Replace(n);}),
                CinemaFilter(L("观看状态"),filmStates,new[]{L("全部状态"),L("在看"),L("看过"),L("想看")},filters[0],v=>set(0,v)),
                CinemaFilter(L("类型"),new[]{""}.Concat(filmForms.Take(5)).ToArray(),new[]{"全部类型"}.Concat(filmFormNames.Take(5)).ToArray(),filters[1],v=>set(1,v)),
                CinemaFilter(L("题材"),new[]{""}.Concat(genres).ToArray(),new[]{"全部题材"}.Concat(genres).ToArray(),filters[2],v=>set(2,v)),
                CinemaFilter(L("排序方式"),filmSorts,filmSortNames,filters[3],v=>set(3,v))); Add(p,bar);
            var grid=new System.Windows.Controls.Primitives.UniformGrid{Columns=5};
            grid.SizeChanged+=(s,e)=>{int n=Math.Max(1,(int)(e.NewSize.Width/168));if(n!=grid.Columns)grid.Columns=n;};Add(p,grid);
            foreach(var work in result.Rows()){
                var card=await Sleeve("film",work,false,ct);
                var stack=(StackPanel)card.Content;var poster=(Border)stack.Children[0];poster.Height=218;
                poster.CornerRadius=new CornerRadius(8);
                var artwork=poster.Child as Image;if(artwork!=null)artwork.Stretch=Stretch.UniformToFill;
                poster.SizeChanged+=(s,e)=>{if(e.WidthChanged&&e.NewSize.Width>0)poster.Height=e.NewSize.Width*1.5;};
                card.VerticalContentAlignment=VerticalAlignment.Top;card.Margin=new Thickness(0,8,16,12);
                var meta=(TextBlock)stack.Children[stack.Children.Count-1];
                meta.Text=String.Join("  ·  ",new[]{CinemaName(filmForms,filmFormNames,work.S("form")),work.S("year"),
                    work.N("rating")>0?CinemaStars(work.N("rating")):""}.Where(v=>v!=""));
                Add(grid,card);
            }
            if(!result.Rows().Any())Add(p,T(L("没有匹配的作品"),15,false,"Muted"));
            Pager(p,r,result.N("total"),24);
            return p;
        }
        async Task<FrameworkElement> CinemaDetail(Route r,CancellationToken ct) {
            var result=await FilmApi("detail",D("id",r.Id),ct);var w=result.Child("item");SyncArtCrumbs(r,w,ct);
            bool edit=result.Child("capabilities").S("editing")=="True";
            var p=Col();var trail=Bar();
            Add(trail,B(L("电影"),()=>Go(ArtList("film"))));
            foreach(var par in w.Rows("parents")){var entry=par;Add(trail,B(entry.S("title"),()=>OpenArt("film",entry)));}
            Add(p,trail);
            var hero=new DockPanel{LastChildFill=true};
            var cover=await Cover("film",w,ct);
            if(cover!=null){var poster=new Image{Source=cover,Width=128,Height=176,Stretch=Stretch.Uniform,Margin=new Thickness(0,0,22,0)};
                DockPanel.SetDock(poster,Dock.Left);Add(hero,poster);}
            var copy=Col();Add(copy,T(String.Join("  ·  ",new[]{CinemaName(filmForms,filmFormNames,w.S("form")),w.S("year"),String.Join(" / ",CinemaTags(w,"countries"))}.Where(v=>v!="")),13,false,"Muted"),T(w.S("title"),30,true));
            if(w.S("original_title")!="")Add(copy,T(w.S("original_title"),16,false,"Muted"));
            var directors=Bar();foreach(var credit in w.Rows("credits").Where(c=>c.S("role")=="director")){
                var director=credit.Child("person");Add(directors,B(director.S("title")+L(" · 导演"),()=>Go(new Route("artdetail","people",director.S("id"),director.S("title")){Filter="film"})));
            }Add(copy,directors);
            var actions=Bar();actions.Margin=new Thickness(0,12,0,0);
            foreach(var s in w.Rows("video_sources")){var video=s;Add(actions,B(L("播放"),()=>CinemaPlay(w.S("title"),video),true));}
            Add(actions,T(CinemaStars(w.N("rating")),15,true));
            if(edit) {
                var states=CinemaChoice(L("观看状态"),filmStates,filmStateNames,w.S("status"));
                states.SelectionChanged+=(s,e)=>Run(async()=>{
                    string selected=(string)states.SelectedValue;if(selected==w.S("status"))return;
                    states.IsEnabled=false;
                    try {await CinemaChange(w,"status",D("status",selected));}
                    finally{states.SelectedValue=w.S("status");states.IsEnabled=true;}
                });
                Add(actions,states);
            }else Add(actions,T(CinemaName(filmStates,filmStateNames,w.S("status"))));
            var main=Col();var details=Col();
            var structure=new Grid{Margin=new Thickness(0,12,0,0)};var detailBox=Box(details,"Paper",16);
            detailBox.VerticalAlignment=VerticalAlignment.Top;CinemaLayout(structure,main,detailBox,false);
            bool shown=false;Button toggle=null;toggle=B(L("查看资料 →"),()=>{shown=!shown;toggle.Content=shown?L("收起资料"):L("查看资料 →");CinemaLayout(structure,main,detailBox,shown);});
            structure.SizeChanged+=(s,e)=>{if((e.PreviousSize.Width<760)!=(e.NewSize.Width<760))CinemaLayout(structure,main,detailBox,shown);};
            Add(actions,toggle);Add(copy,actions);Add(hero,copy);Add(p,Box(hero,"Paper",18),structure);Add(details,Heading(L("作品资料")));
            var facts=new[]{new[]{"片长",w.S("duration_minutes")==""?"":w.S("duration_minutes")+" 分钟"},new[]{"国家 / 地区",String.Join(" / ",CinemaTags(w,"countries"))},
                new[]{"语言",String.Join(" / ",CinemaTags(w,"languages"))},new[]{"题材",String.Join(" · ",CinemaTags(w,"genres"))},new[]{"标签",String.Join(" · ",CinemaTags(w,"tags"))}};
            foreach(var line in facts.Where(x=>x[1]!=""))Add(details,T(line[0]+"    "+line[1]));
            if(edit){var editActions=Bar();Add(editActions,B(L("编辑资料"),()=>CinemaEditor(w,null)),B(L("记录观影"),()=>CinemaViewing(w)));Add(details,editActions);}
            foreach(var key in new[]{new[]{"summary","作品简介"},new[]{"background","创作背景"}})if(w.S(key[0])!="")Add(main,Heading(key[1]),T(w.S(key[0])));
            if(w.S("form")=="series"||w.S("form")=="season"){
                Add(main,Heading(L("季与集")));var seasons=Bar();if(edit){string kind=w.S("form")=="series"?"season":"episode";Add(seasons,B(kind=="season"?L("添加季"):L("添加集"),()=>CinemaEditor(null,w)));}Add(main,seasons);
                var children=Cards(main,190);foreach(var child in w.Rows("children")){var c=child;Add(children,Tile(c.S("title"),CinemaName(filmForms,filmFormNames,c.S("form"))+" "+c.S("position"),()=>OpenArt("film",c)));}
            }
            if(w.Rows("credits").Count>0){Add(main,Heading(L("演职人员")));var credits=Cards(main,205);
                foreach(var group in w.Rows("credits").GroupBy(c=>c.S("person_id"))){var person=group.First().Child("person");
                    var roles=group.Select(c=>String.Join(" · ",new[]{CinemaName(filmRoles,filmRoleNames,c.S("role")),c.S("character")}.Where(v=>v!="")));
                    var link=Tile(person.S("title",group.Key),String.Join(" / ",roles),()=>Go(new Route("artdetail","people",person.S("id"),person.S("title")){Filter="film"}));Add(credits,link);
                }
            }
            if(w.Rows("relations").Count>0){Add(main,Heading(L("相关艺术")));var related=Cards(main,200);foreach(var item in w.Rows("relations")){var rel=item;var target=rel.Child("target");
                Add(related,Tile(target.S("title",rel.S("target_id")),rel.S("role")+"  ·  "+ArtName(rel.S("target_domain")),()=>Go(new Route("artdetail",rel.S("target_domain"),rel.S("target_id"),target.S("title")){Day=target.S("kind")})));}}
            var stills=w.Rows("images").Where(i=>i.S("kind")=="still").ToList();
            if(stills.Count>0){Add(main,Heading(L("剧照")));var gallery=Cards(main,200);foreach(var img in stills){var image=CinemaPicture(img,154);if(image!=null)Add(gallery,image);}}
            Add(details,Heading(L("我的评价")));var buttons=Bar();if(edit){Add(buttons,B(L("新增评价"),()=>CinemaReview(w)));
                foreach(string k in new[]{"featured","frequent"}){string key=k;bool on=CinemaTags(w,"collections").Contains(key);
                    Add(buttons,B((on?"✓ ":"")+(key=="featured"?L("珍藏"):L("常驻")),()=>Run(()=>CinemaChange(w,"collection",D("collection",key,"active",!on)))));}
            }Add(details,buttons);
            var reviews=Col();foreach(var rev in w.Rows("review_history").AsEnumerable().Reverse()){Add(reviews,T(CinemaStars(rev.N("rating"))+"   "+rev.S("created_at"),13,true));
                if(rev.S("comment")!="")Add(reviews,T(rev.S("comment")));}
            if(reviews.Children.Count>0)Add(details,new Expander{Header=L("评价历史 · ")+w.Rows("review_history").Count,Content=reviews});
            Add(details,Heading(L("观影记录")));foreach(var entry in w.Rows("viewings").AsEnumerable().Reverse()){Add(details,T(entry.S("watched_on"),14,true));if(entry.S("note")!="")Add(details,T(entry.S("note")));}
            if(w.Rows("viewings").Count==0)Add(details,T(L("暂无观影记录"),13,false,"Muted"));
            if(w.S("personal_notes")!="")Add(details,Heading(L("私人笔记")),T(w.S("personal_notes")));
            if(w.Rows("sources").Count>0){Add(details,Heading(L("资料来源")));foreach(var s in w.Rows("sources"))Add(details,T(String.Join("  ·  ",new[]{s.S("title"),s.S("note"),s.S("url")}.Where(v=>v!=""))));}
            return p;
        }
        static void CinemaLayout(Grid host,StackPanel main,Border details,bool open){
            bool stacked=host.ActualWidth<760;
            if(host.Children.Count==0)Add(host,main,details);
            host.ColumnDefinitions.Clear();host.RowDefinitions.Clear();host.ColumnDefinitions.Add(new ColumnDefinition());
            host.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            host.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            host.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(open&&!stacked?290:0)});
            Grid.SetRow(details,0);Grid.SetRow(main,stacked&&open?1:0);Grid.SetColumn(details,stacked?0:1);
            details.Visibility=open?Visibility.Visible:Visibility.Collapsed;details.Margin=stacked?new Thickness(0,0,0,10):new Thickness(14,0,0,0);
        }
        static Image CinemaPicture(Row data,int height) {
            string uri=data.S("data_url",data.S("src"));int comma=uri.IndexOf(',');
            if(!uri.StartsWith("data:image/")||comma<0)return null;
            try{return new Image{Source=Decode(Convert.FromBase64String(uri.Substring(comma+1))),Height=height,Stretch=Stretch.Uniform,ToolTip=data.S("caption")};}
            catch(FormatException){return null;}catch(NotSupportedException){return null;}catch(System.IO.IOException){return null;}catch(InvalidOperationException){return null;}
        }
        async Task<Row> CinemaSubmit(string action,Row args,Row current) {
            if(current!=null){args["id"]=current.S("id");args["revision"]=current.N("revision");}
            var response=await FilmApi(action,args,CancellationToken.None);
            if(response.Child("item").Count==0){
                var status=response.S("status");
                if(status=="pending")Info("已提交艺术资料审核。");
                else if(status=="approved")Info("这项更改已经获批。");
                else if(status=="rejected")Info("这项更改已被驳回。");
                else throw new InvalidOperationException(L("服务未返回保存结果。"));
            }
            return response.Child("item");
        }
        async Task CinemaChange(Row item,string action,Row payload){
            await CinemaSubmit(action,payload,item);
            if(route.Page=="artdetail" && route.Id==item.S("id"))Reload();
        }
    }
}