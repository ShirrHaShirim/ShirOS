using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static bool MusicReviewable(Row item){
            if(item.ContainsKey("reviewable"))return MusicFlag(item,"reviewable");
            return item.S("kind")=="recording"&&item.N("parent_recording_count")==0&&item.S("recording_form")!="compilation";
        }
        void MusicAction(Panel actions,string label,Func<Task> action){Add(actions,B(label,()=>Run(action)));}
        static string MusicFieldTitle(string key){
            string[] keys={"release_year","catalogue","barcode","recorded_on","location","composed_on","released_on","medium","edition","description","personal_notes","source_notes","lyrics","critical_reception","recording_history","country","born_on","died_on","founded_on","dissolved_on","official_url","catalog_primary","catalog_source","aliases","catalog_auxiliary","work_form","release_form","recording_form","music_classes","roles"};
            string[] names={"发行年","目录号","条形码","录音日期","录音地点","创作时间","发行日期","载体","版本","简介","个人笔记","来源说明","歌词","评论选录","录音沿革","国家或地区","出生日期","逝世日期","成立时间","解散时间","官方网站","主目录","目录依据","别名","其他目录","作品类型","发行类型","录音类型","音乐类别","角色"};
            return MusicMap(key,keys,names);
        }
        async Task<FrameworkElement> MusicDetail(Route r,CancellationToken ct){
            var item=(await MusicGet("detail",D("id",r.Id),ct)).Child("item");SyncArtCrumbs(r,item,ct);string k=item.S("kind"),id=item.S("id");
            var scope=MusicFilters(r);HashSet<string> visibleTracks=null;Row range=null;
            if(k=="release"&&(scope.S("work_id")!=""||scope.S("recording_id")!="")){
                var request=D("id",id);MusicAssign(request,scope);range=await MusicGet("browse-context",request,ct);
                visibleTracks=new HashSet<string>(MusicStrings(range,"track_ids"));
            }
            var p=Col();Add(p,MusicTabs(MusicProfiles(k)?"people":k));var hero=new DockPanel();
            var cover=await MusicBitmap(item,"hero",ct);if(cover!=null){var frame=item.Child("image_frame");var image=new Border{Background=MusicFrameBrush(cover,MusicNumber(frame,"x",50),MusicNumber(frame,"y",50),MusicNumber(frame,"zoom",1)),Width=128,Height=128,Margin=new Thickness(0,0,18,0)};DockPanel.SetDock(image,Dock.Left);Add(hero,image);}
            var info=Col();Add(info,T(item.S("title"),28,true),T(MusicMeta(item),13,false,"Muted"));
            var aliases=MusicStrings(item,"aliases");if(aliases.Length>0)Add(info,T(String.Join(" / ",aliases),13,false,"Muted"));Add(hero,info);Add(p,Box(hero));
            var toolbar=Bar();MusicAction(toolbar,L("编辑资料"),()=>MusicEdit(item,k,null,ct));MusicAction(toolbar,L("编辑关联"),()=>MusicEditRelations(item,ct));MusicAction(toolbar,L("设置分类"),()=>MusicSetTags(item,ct));MusicAction(toolbar,L("封面与取景"),()=>MusicImage(item,ct));
            if(k=="release")foreach(string lib in new[]{"featured","frequent"}){
                var key=lib;bool active=item.Rows("memberships").Any(x=>x.S("library")==key&&MusicFlag(x,"active"));
                MusicAction(toolbar,(active?L("移出"):L("加入"))+(key=="featured"?L("珍藏"):L("常驻")),()=>MusicMutation("membership",item,D("library",key,"active",!active),ct));
            }
            if(k=="release"){MusicAction(toolbar,L("聆听状态"),()=>MusicChangeStatus(item,ct));MusicAction(toolbar,L("添加曲目"),()=>MusicTrack(item,null,ct));}
            if(k=="release"||k=="recording"||k=="track"){MusicAction(toolbar,L("登记聆听"),()=>MusicLog(item,ct));MusicAction(toolbar,L("添加音源"),()=>MusicSource(item,ct));}
            if(MusicReviewable(item))MusicAction(toolbar,L("写评价"),()=>MusicReview(item,false,ct));
            if(k=="track")MusicAction(toolbar,L("关联独立录音"),()=>MusicPromote(item,ct));
            if(k!="track")MusicAction(toolbar,L("档案管理"),()=>MusicLifecycle(item,ct));Add(p,toolbar);
            var nav=Bar();
            if(k=="work"){
                if(item.S("music_class")=="classical"||MusicStrings(item,"music_classes").Contains("classical"))MusicAction(nav,L("编辑作品目录"),()=>MusicCatalogEdit(item,ct));
                Add(nav,B(L("子作品"),()=>Go(MusicScope("work",D("parent_work_id",id,"sort","work_order"),item.S("title")+" · 子作品"))),B(L("相关录音"),()=>Go(MusicScope("recording",D("work_id",id,"include_child_works",true),item.S("title")+" · 录音"))));
                MusicAction(nav,L("添加子作品"),()=>MusicEdit(null,"work",MusicRelation(item,"parent_work"),ct));MusicAction(nav,L("添加关联录音"),()=>MusicEdit(null,"recording",MusicRelation(item,"work"),ct));
            }
            if(k=="recording"){
                Add(nav,B(L("子录音"),()=>Go(MusicScope("recording",D("parent_recording_id",id,"sort","recording_order"),item.S("title")+" · 子录音"))),B(L("收录发行"),()=>{var dest=MusicScope("release",D("recording_id",id),item.S("title")+" · 发行");dest.Id=scope.S("work_id");Go(dest);}));
                if(item.N("parent_recording_count")==0)MusicAction(nav,L("添加子录音"),()=>MusicEdit(null,"recording",MusicRelation(item,"parent_recording"),ct));
                MusicAction(nav,L("添加收录发行"),()=>MusicEdit(null,"release",MusicRelation(item,"recording"),ct));
            }
            if(MusicProfiles(k)){
                var sections=await MusicGet("profile-sections",D("id",id,"root_works",true,"root_recordings",true),ct);
                foreach(var section in sections.Rows()){string key=section.S("section");string label=key=="members"?"成员":MusicKind(key);
                    Add(nav,B(label+" "+section.S("total",section.S("count")),()=>Go(MusicScope(key=="members"?"people":key,D("profile_id",id,"profile_section",key),item.S("title")+" · "+label))));}
            }
            if(nav.Children.Count>0)Add(p,nav);
            foreach(string field in "release_year catalogue barcode recorded_on location composed_on released_on medium edition country born_on died_on founded_on dissolved_on official_url catalog_primary catalog_source".Split(' ')){
                string val=item.S(field);if(val!="")Add(p,T(MusicFieldTitle(field)+"　"+val,14,false,"Muted"));
            }
            foreach(string group in new[]{"tags","genres","identities"}){
                var rows=item.Rows(group);if(rows.Count==0)continue;var tags=Bar();Add(tags,T(group=="tags"?L("标签　"):group=="genres"?L("风格　"):L("身份　"),13,true));
                foreach(var tag in rows){string filter=group=="tags"?"tag_id":group=="genres"?"genre_id":"identity_id";Add(tags,B(MusicNodeName(tag),()=>Go(MusicScope(MusicProfiles(k)?"people":k,D(filter,tag.S("id")),MusicNodeName(tag)))));}Add(p,tags);
            }
            foreach(string field in "description recording_history lyrics critical_reception source_notes personal_notes".Split(' '))if(item.S(field)!="")Add(p,Heading(MusicFieldTitle(field)),T(item.S(field)));
            if(range!=null){var scopeBar=Bar();Add(scopeBar,T(L("当前范围 ")+range.N("matched_tracks")+" / "+range.N("total_tracks")+L(" 首曲目"),13,true),B(L("查看完整发行"),()=>MusicNavigate(id,item.S("title"))));Add(p,scopeBar);}
            foreach(string group in new[]{"tracks","child_works","works","releases","contributors","relations","related"}){
                var rows=item.Rows(group);if(group=="tracks"&&visibleTracks!=null)rows=rows.Where(x=>visibleTracks.Contains(x.S("id"))).ToList();if(rows.Count==0)continue;string name=MusicMap(group,new[]{"tracks","child_works","works","releases","contributors","relations","related"},new[]{"曲目","子作品","作品","发行","参与者","关联档案","引用此档案"});
                var exp=new Expander{Header=name+"　"+rows.Count,IsExpanded=group=="tracks"||group=="works",Margin=new Thickness(0,8,0,4)};
                var body=Col();foreach(var row in rows){
                    string target=group=="relations"?row.S("object_id"):row.S("id");string label=(group=="tracks"?row.S("disc")+"."+row.S("position")+"　":"")+row.S("title");
                    var line=Bar();Add(line,B(label,()=>{if(row.S("kind")=="release"&&(k=="work"||k=="recording"))MusicOpenScoped(row,scope,k=="work"?id:"",k=="recording"?id:"");else MusicNavigate(target,row.S("title"));}));string desc=Joined(MusicRole(row.S("role")),row.S("performance_role"),row.S("source_text"));if(desc!="")Add(line,T(desc,13,false,"Muted"));
                    if(group=="tracks"){
                        MusicAction(line,L("播放"),async()=>{var t=(await MusicGet("detail",D("id",target),ct)).Child("item");var sources=t.Rows("sources");foreach(var linked in t.Rows("relations").Where(x=>x.S("role")=="recording")){if(sources.Count>0)break;sources=(await MusicGet("detail",D("id",linked.S("object_id")),ct)).Child("item").Rows("sources");}if(sources.Count==0){Info(L("这条音轨尚未关联音源。"));return;}MusicOpenUrl(sources[0].S("url"));});
                        MusicAction(line,L("编辑"),async()=>await MusicTrack(item,(await MusicGet("detail",D("id",target),ct)).Child("item"),ct));
                        MusicAction(line,L("移除"),async()=>{var reason=Form(L("从本发行移除「")+row.S("title")+"」",new[]{L("移除原因")},new[]{""},-1,L("确认移除"));if(reason!=null)await MusicMutation("track-remove",item,D("object_ids",new[]{target},"source_revisions",D(target,row.N("revision")),"reason",reason[0],"confirm",true),ct);});
                    }
                    Add(body,line);
                }
                exp.Content=body;Add(p,exp);
            }
            if(item.Rows("sources").Count>0){Add(p,Heading(L("音源")));foreach(var source in item.Rows("sources")){var url=source.S("url");Add(p,B(Joined(source.S("platform"),url),()=>MusicOpenUrl(url)));}}
            var ratings=item.Rows("recording_ratings");if(ratings.Count>0){
                var rated=Col();foreach(var rec in ratings)Add(rated,Tile(rec.S("title"),Joined(rec.S("rating")==""?L("未评分"):rec.S("rating")+" / "+rec.S("rating_scale","7"),rec.S("comment")),()=>MusicNavigate(rec.S("id"),rec.S("title"))));
                Add(p,new Expander{Header=L("收录录音评分")+"　"+ratings.Count,Content=rated,IsExpanded=ratings.Count==1});
            }
            var reviews=item.Rows("reviews");if(reviews.Count>0||MusicReviewable(item)){
                Add(p,Heading(L("评价记录")));var bar=Bar();
                if(MusicReviewable(item)){MusicAction(bar,L("补录历史评价"),()=>MusicReview(item,true,ct));MusicAction(bar,L("导入评价"),()=>MusicImport(item,ct));}
                MusicAction(bar,L("导出评价"),()=>MusicExport(item,ct));Add(p,bar);
                foreach(var rev in reviews){var line=Bar();Add(line,T(Joined(rev.S("historical_date",rev.S("reviewed_at",rev.S("created_at"))),rev.S("rating")==""?"":rev.S("rating")+" / "+rev.S("rating_max","7"),rev.S("comment"))));MusicAction(line,L("删除评价"),async()=>{if(Confirm(L("删除这条评价？"),L("评价记录")))await MusicMutation("review-delete",item,D("review_id",rev.S("id")),ct);});Add(p,line);}
            }
            var events=item.Rows("listening");if(events.Count>0){Add(p,Heading(L("聆听记录")));foreach(var entry in events)Add(p,T(MusicEvent(entry)));}
            var audit=item.Rows("history");if(audit.Count>0){var entries=Col();foreach(var a in audit)Add(entries,T(Joined("v"+a.S("revision"),a.S("action"),MusicTime(a.S("created_at")),a.S("source_id")),12,false,"Muted"));Add(p,new Expander{Header=L("修订记录　")+audit.Count,Content=entries});}
            return p;
        }
        static Row MusicRelation(Row item,string role){return D("object_id",item.S("id"),"title",item.S("title"),"role",role);}
        static void MusicOpenUrl(string url){Uri uri;if(Uri.TryCreate(url,UriKind.Absolute,out uri)&&(uri.Scheme=="https"||uri.Scheme=="http"))Process.Start(new ProcessStartInfo(uri.AbsoluteUri){UseShellExecute=true});}
        static string MusicTime(string v){DateTimeOffset date;return DateTimeOffset.TryParse(v,out date)?date.ToOffset(TimeSpan.FromHours(8)).ToString("yyyy-MM-dd HH:mm"):v;}
        static string MusicEvent(Row row){return Joined(MusicTime(row.S("started_at")),row.S("platform"),row.S("actual_seconds")==""?"时长未知":TimeSpan.FromSeconds(row.N("actual_seconds")).ToString(),MusicFlag(row,"completed")?"听完":"");}
        async Task<FrameworkElement> MusicListening(Route r,CancellationToken ct){
            var historyTask=MusicGet("listening",D("timezone","Asia/Shanghai","offset",r.Offset,"limit",60),ct);var statsTask=MusicGet("stats",new Row(),ct);await Task.WhenAll(historyTask,statsTask);
            var history=historyTask.Result;var stats=statsTask.Result.Child("listening");var p=Col();Add(p,MusicTabs("listening"),Heading(L("聆听史")));
            Add(p,Box(T(Joined(stats.S("events","0")+" 次聆听",TimeSpan.FromSeconds(stats.N("actual_seconds")).TotalHours.ToString("0.#")+" 小时",(stats.N("events")-stats.N("known_duration_events"))+" 次时长待补"),18,true)));
            var periods=new TabControl{Margin=new Thickness(0,12,0,12),MaxHeight=240};
            foreach(var key in new[]{"daily","weekly","monthly","entities"}){
                var panel=Col();foreach(var row in history.Rows(key)){
                    var text=Joined(row.S("day",row.S("title")),row.S("events")+" 次");if(key=="entities")Add(panel,B(text,()=>MusicNavigate(row.S("id"),row.S("title"))));else Add(panel,T(text));}
                periods.Items.Add(new TabItem{Header=MusicMap(key,new[]{"daily","weekly","monthly","entities"},new[]{"按天","按周","按月","关联档案"}),Content=new ScrollViewer{Content=panel,VerticalScrollBarVisibility=ScrollBarVisibility.Auto}});
            }Add(p,periods,Heading(L("聆听记录")));var grid=Cards(p,320);foreach(var row in history.Rows())Add(grid,Tile(row.S("title"),MusicEvent(row),()=>MusicNavigate(row.S("object_id"),row.S("title"))));
            if(history.Rows().Count==0)Add(p,T(L("暂无聆听记录")));Pager(p,r,stats.N("events"),60);return p;
        }
    }
}