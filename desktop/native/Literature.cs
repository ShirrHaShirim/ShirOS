using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Row = System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] LitForms = "short_story novella novel poetry essay drama biography diary_letters travelogue reportage mythology fairy_tale classics history treatise other unclassified".Split();
        static readonly string[] LitFormNamesSources = "短篇小说 中篇小说 长篇小说 诗歌 散文 戏剧 传记 日记与书信 游记 报告文学 神话 童话 典籍 历史 论著 其他 未分类".Split();
        static string[] LitFormNames { get { return UiLabels(LitFormNamesSources); } }
        static readonly string[] LitStates = new[]{"","wishlist","reading","read"};
        static readonly string[] LitStateNamesSources = new[]{"未标记","想读","在读","已读"};
        static string[] LitStateNames { get { return UiLabels(LitStateNamesSources); } }
        static string[] LitStrings(Row row,string key) {
            object value;
            if(!row.TryGetValue(key,out value) || value is string || !(value is IEnumerable))return new string[0];
            return ((IEnumerable)value).OfType<string>().ToArray();
        }
        static string LitLabel(string value,string[] keys,string[] names) {int index=Array.IndexOf(keys,value);return index<0?value:names[index];}
        static bool LitFlag(Row row,string key){return String.Equals(row.S(key),"true",StringComparison.OrdinalIgnoreCase);}
        static string LitName(Row t){return (t.S("kind")=="translation"?"译文":"原文")+" · "+t.S("language")+(t.Child("translator").S("title")==""?"":" · "+t.Child("translator").S("title"));}
        static string LitJoin(IEnumerable<string> items){return String.Join(" · ",items.Where(x=>!String.IsNullOrWhiteSpace(x)));}
        static ComboBox LitChoose(IEnumerable<string> names,int index=0) {
            var box=new ComboBox{ItemsSource=names.ToArray(),MinWidth=100,MaxWidth=410,Margin=new Thickness(0,3,7,5),SelectedIndex=index};return box;
        }
        static Route LitDetailRoute(Row w,string mark=""){return new Route("artdetail","literature",w.S("id"),w.S("title")){Day=mark};}
        Task<Row> LitCall(string action,Row args,CancellationToken ct){return service.Get("art/literature/"+action,args,ct);}
        async Task<Row> LitWrite(string action,Row work,Row fields) {
            if(work!=null){fields["id"]=work.S("id");fields["revision"]=work.N("revision");}
            var result=await LitCall(action,fields,CancellationToken.None);
            if(LitFlag(result,"review_required"))Info("已提交审核。");
            return result;
        }
        void LitAction(Panel p,string label,string action,Row w,Row args){Add(p,B(label,()=>Run(async()=>{await LitWrite(action,w,args);Reload();})));}
        void LitSave(StackPanel panel,Window dialog,Func<Task> action,string title="保存"){
            var bar=Bar();Button button=null;bool saving=false;
            button=B(L(title),()=>Run(async()=>{if(saving)return;saving=true;button.IsEnabled=false;try{await action();dialog.DialogResult=true;}finally{saving=false;button.IsEnabled=true;}}),true);
            dialog.Closing+=(s,e)=>{if(saving&&dialog.DialogResult!=true)e.Cancel=true;};
            var cancel=B(L("取消"),()=>dialog.DialogResult=false);Add(bar,button,cancel);Add(panel,bar);
        }
        Border LitCover(Row work,bool compact=false){
            bool collection=work.S("kind")=="collection";
            string form=work.S("form");var paper=TryFindResource("Paper") as System.Windows.Media.SolidColorBrush;
            bool dark=paper!=null&&(paper.Color.R*.299+paper.Color.G*.587+paper.Color.B*.114)<128;
            string fill=form=="novel"?(dark?"#343e3b":"#e0e5e1"):form=="essay"?(dark?"#403b35":"#e7e1d8"):form=="poetry"?(dark?"#373c45":"#e0e3e9"):(dark?"#3c3c3a":"#e8e4dc");
            string ink=dark?"#e6e7e6":form=="novel"?"#3c4c45":form=="essay"?"#514638":form=="poetry"?"#3e4759":"#3d3a35";
            var panel=new Grid();panel.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});panel.RowDefinitions.Add(new RowDefinition());panel.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            var label=T(collection?"COLLECTION":"LITERATURE",compact?8:9);var title=T(work.S("title"),compact?16:23);
            title.FontFamily=new System.Windows.Media.FontFamily("Georgia, SimSun");title.VerticalAlignment=VerticalAlignment.Center;title.MaxHeight=compact?59:98;title.TextTrimming=TextTrimming.CharacterEllipsis;
            var genre=T(collection?L("作品集"):work.S("original_title")!=""?work.S("original_title"):LitLabel(form,LitForms,LitFormNames),compact?9:11);genre.MaxHeight=compact?18:34;genre.TextTrimming=TextTrimming.CharacterEllipsis;
            label.Foreground=title.Foreground=genre.Foreground=Brush(ink);label.Opacity=.72;genre.Opacity=.82;Grid.SetRow(title,1);Grid.SetRow(genre,2);Add(panel,label,title,genre);
            var cover=new Border{Child=panel,Background=Brush(fill),CornerRadius=new CornerRadius(compact?6:10),Padding=new Thickness(compact?12:17),Height=compact?137:208};
            if(compact)cover.Width=110;else cover.SizeChanged+=(sender,e)=>{double h=Math.Min(310,Math.Max(150,e.NewSize.Width*1.25));if(Math.Abs(cover.Height-h)>.5)cover.Height=h;};
            return cover;
        }
        Button LitBook(Row item,string details){
            var card=Tile(item.S("title"),details,()=>Go(LitDetailRoute(item)));var stack=(StackPanel)card.Content;
            var cover=LitCover(item);cover.Margin=new Thickness(0,0,0,8);stack.Children.Insert(0,cover);
            card.Padding=new Thickness(0,0,0,8);card.Margin=new Thickness(0,0,16,14);card.BorderThickness=new Thickness(0);card.Background=System.Windows.Media.Brushes.Transparent;return card;
        }
        async Task<FrameworkElement> Literature(Route r,CancellationToken ct){
            if(r.Page=="artdetail"){var result=await LitCall("detail",D("id",r.Id),ct);SyncArtCrumbs(r,result.Child("item"),ct);return LitWork(r,result.Child("item"),result.Child("capabilities"));}
            var args=D("query",r.Query,"offset",r.Offset,"limit",PageSize);
            string[] options=(r.Day??"").Split('|');string sort=options[0]==""?"newest":options[0];
            args["sort"]=sort;var forms=options.Length>1?options[1].Split(new[]{','},StringSplitOptions.RemoveEmptyEntries):new string[0];args["forms"]=forms;
            string filter=r.Filter=="wish"?"wishlist":r.Filter;
            if(filter=="featured"||filter=="frequent")args["collection"]=filter;
            else if(!String.IsNullOrEmpty(filter))args["status"]=filter;
            var page=await LitCall("list",args,ct);var p=Col();var bar=Search(r,L("搜索书名、作者或标签"));
            Add(p,Banner(L("文学"),page.N("total")+L(" 项作品")),bar);
            var filterKeys=new[]{"","wishlist","reading","read","featured","frequent"};
            var filterNames=new[]{"全部作品","想读","在读","已读","珍藏","常驻"};
            var sortKeys=new[]{"newest","title_asc","rating_desc"};
            var pick=LitChoose(filterNames,Math.Max(0,Array.IndexOf(filterKeys,filter)));
            var order=LitChoose(new[]{"最近加入","按标题","按评分"},Math.Max(0,Array.IndexOf(sortKeys,sort)));
            NameControl(pick,L("阅读状态与收藏"));NameControl(order,L("排序"));
            Action<string[]> apply=selected=>{var next=r.Copy();next.Filter=filterKeys[pick.SelectedIndex];next.Day=sortKeys[order.SelectedIndex]+"|"+String.Join(",",selected);next.Offset=0;Replace(next);};
            pick.SelectionChanged+=(s,e)=>{if(pick.SelectedIndex>=0)apply(forms);};order.SelectionChanged+=(s,e)=>{if(order.SelectedIndex>=0)apply(forms);};
            Add(bar,pick,order,B(forms.Length==0?L("文学形式"):LitJoin(forms.Select(f=>LitLabel(f,LitForms,LitFormNames))),()=>{
                var body=Col();var checks=LitChecks(body,LitForms,LitFormNames,forms);var win=Modal(L("筛选文学形式"),body,450,530);Add(body,B(L("应用筛选"),()=>win.DialogResult=true,true));if(win.ShowDialog()==true)apply(checks());}));
            Add(bar,B(L("文学人物"),()=>Go(ArtList("people","literature"))));if(LitFlag(page.Child("capabilities"),"create_works"))Add(bar,B(L("新建作品"),()=>LitMetadata(null,false),true),B(L("新建作品集"),()=>LitMetadata(null,true)));
            var resume=page.Child("resume");if(resume.N("saved_sequence")>0||resume.S("work_id")!="")Add(p,Heading(L("接着读")),Tile(resume.S("title"),LitJoin(new[]{resume.S("section_title"),resume.S("excerpt")}),()=>Go(new Route("artdetail","literature",resume.S("work_id"),resume.S("title")){Day=resume.S("bookmark_id")})));
            var cards=new System.Windows.Controls.Primitives.UniformGrid{Columns=4};cards.SizeChanged+=(s,e)=>{int count=Math.Max(1,(int)(e.NewSize.Width/195));if(cards.Columns!=count)cards.Columns=count;};Add(p,cards);foreach(var item in page.Rows()){
                string details=item.S("kind")=="collection"?"作品集 · "+item.N("member_count")+" 部":LitJoin(new[]{item.Child("author").S("title"),LitJoin(LitStrings(item,"forms").Select(x=>LitLabel(x,LitForms,LitFormNames))),item.S("status")==""?"":LitLabel(item.S("status"),LitStates,LitStateNames)});
                Add(cards,LitBook(item,LitJoin(new[]{details,item.N("rating")>0?item.S("rating")+" / 7":""})));
            }
            if(!page.Rows().Any())Add(p,T(L("没有匹配的作品。"),14,false,"Muted"));Pager(p,r,page.N("total"),PageSize);return p;
        }
        FrameworkElement LitWork(Route r,Row w,Row caps){
            bool edit=LitFlag(caps,"editing"),collection=w.S("kind")=="collection";var p=Col();
            var hero=new Grid{Margin=new Thickness(0,5,0,12)};hero.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(128)});hero.ColumnDefinitions.Add(new ColumnDefinition());var cover=LitCover(w,true);cover.HorizontalAlignment=HorizontalAlignment.Left;Add(hero,cover);var info=Banner(w.S("title"),LitJoin(new[]{w.S("original_title"),LitJoin(w.Rows("authors").Select(x=>x.S("title"))),w.S("year"),collection?"作品集":LitJoin(LitStrings(w,"forms").Select(x=>LitLabel(x,LitForms,LitFormNames))),LitJoin(LitStrings(w,"languages"))}));Grid.SetColumn(info,1);Add(hero,info);Add(p,hero);
            var bar=Bar();Add(p,bar);
            if(edit)Add(bar,B(L("编辑资料"),()=>LitMetadata(w,collection)));
            if(LitFlag(caps,"collections"))foreach(var pair in new[]{new[]{"featured","珍藏"},new[]{"frequent","常驻"}}){bool active=LitStrings(w,"collections").Contains(pair[0]);LitAction(bar,(active?L("取消"):L("加入"))+pair[1],"collection",w,D("collection",pair[0],"active",!active));}
            if(!collection){
                if(edit)Add(bar,B(L("阅读状态 · ")+LitLabel(w.S("status"),LitStates,LitStateNames),()=>{var menu=new ContextMenu();foreach(var pair in new[]{new[]{"wishlist","想读"},new[]{"read","标为已读"},new[]{"resume","取消已读"},new[]{"","清除阅读意向"}}){if((pair[0]=="resume"&&!LitFlag(w,"read_completed"))||((pair[0]==""||pair[0]=="wishlist")&&w.Child("bookmark").S("id")!=""))continue;var op=pair;var m=new MenuItem{Header=L(op[1])};m.Click+=(s,e)=>Run(async()=>{await LitWrite("status",w,D("status",op[0]));Reload();});menu.Items.Add(m);}menu.IsOpen=true;}),B(L("写评价"),()=>LitReview(w)),B(L("添加正文版本"),()=>LitText(w,null)));
                if(w.Rows("texts").Count>0)Add(p,LitReader(r,w,edit,LitFlag(caps,"chapter_editing")));
                else Add(p,T(L("尚无原文或译文。"),14,false,"Muted"));
            }
            foreach(var f in new[]{new[]{"summary","简介"},new[]{"background","创作背景"},new[]{"work_information","作品资料"},new[]{"personal_notes","个人笔记"}})if(w.S(f[0])!="")Add(p,Heading(f[1]),T(w.S(f[0])));
            foreach(var f in new[]{new[]{"themes","主题"},new[]{"tags","标签"}}){var names=LitStrings(w,f[0]);if(names.Length>0)Add(p,Heading(f[1]),T(LitJoin(names)));}
            if(w.Rows("sources").Any()){Add(p,Heading(L("资料来源")));foreach(var source in w.Rows("sources"))Add(p,T(LitJoin(new[]{source.S("title"),source.S("note")})));}
            if(w.Rows("related_people").Any()){Add(p,Heading(L("相关人物")));var people=Bar();foreach(var person in w.Rows("related_people").Where(x=>x.S("id")!=""))Add(people,B(person.S("title")+" · "+person.S("role"),()=>OpenArt("people",person)));Add(p,people);}
            foreach(var key in new[]{"members","work_sets"})if(w.Rows(key).Any()){Add(p,Heading(key=="members"?L("收录作品"):L("所属作品集")));var list=Cards(p,230);foreach(var member in w.Rows(key)){if(LitFlag(member,"archived"))Add(list,T(member.S("title")+L(" · 已归档")));else Add(list,Tile(member.S("title"),"",()=>Go(LitDetailRoute(member))));}}
            if(w.Rows("review_history").Any()){Add(p,Heading(L("评价记录")));foreach(var rec in w.Rows("review_history").AsEnumerable().Reverse())Add(p,T(LitJoin(new[]{rec.S("created_at").Split('T')[0],rec.S("rating")==""?"":rec.S("rating")+" / 7",rec.S("comment") }))); }
            if(LitFlag(caps,"delete_works"))Add(p,B(collection?L("移除作品集"):L("移除作品"),()=>Run(async()=>{if(!Confirm(L("移除《")+w.S("title")+"》？",L("文学库")))return;var result=await LitWrite("delete",w,D());if(!LitFlag(result,"review_required"))Go(ArtList("literature"));})));
            return p;
        }
        void LitReview(Row w){var p=Col();var win=Modal(L("写评价 · ")+w.S("title"),p);var score=LitChoose(new[]{"未评分","1","2","3","4","5","6","7"},w.N("rating"));Add(p,T(L("评分")),score);var comment=Field(p,L("短评"),"",true);
            LitSave(p,win,async()=>{await LitWrite("review",w,D("rating",score.SelectedIndex==0?null:(object)score.SelectedIndex,"comment",comment.Text));});if(win.ShowDialog()==true)Reload();}
    }
}