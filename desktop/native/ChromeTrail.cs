using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        // The hierarchy comes from the catalogue. Use history only to restore
        // the search, page and filters of a nearby listing.
        Route PreviousArtList(string kind) {
            return back.TakeWhile(x=>x.Page=="artdetail"||x.Page=="artlist")
                .FirstOrDefault(x=>x.Page=="artlist"&&x.Kind==kind);
        }
        void DrawRouteTrail(Route current,string key,string section,Row item) {
            var steps=new List<KeyValuePair<string,Route>>();
            Action<string,Route> append=(label,dest)=>{
                if(!string.IsNullOrWhiteSpace(label))steps.Add(new KeyValuePair<string,Route>(label,dest));
            };
            string rootTitle=L(section);
            append(rootTitle,new Route(key));
            string end=current.Name;
            if(current.Page=="artdetail"||current.Page=="artlist"){
                bool detail=current.Page=="artdetail";
                string kind=current.Kind;
                if(kind=="people"){
                    if(arts.Contains(current.Filter)){
                        var listing=PreviousArtList(current.Filter);
                        append(ArtName(current.Filter),listing==null?ArtList(current.Filter):listing.Copy());
                    }
                    append(ArtName("people"),ArtList("people",current.Filter));
                }else if(kind=="listening"){
                    append(ArtName("music"),ArtList("music"));
                }else if(arts.Contains(kind)){
                    append(ArtName(kind),ArtList(kind));
                    Route listing=detail?PreviousArtList(kind):current;
                    if (listing==null) {
                        string category=kind=="music"?item.S("kind"):"";
                        if (category=="track") category="release";
                        if (MusicProfiles(category)) category="people";
                        listing=ArtList(kind,"",category);
                    }
                    if (kind=="music") {
                        string category=MusicListKind(listing);
                        if (category!="recording") append(MusicKind(category),ArtList(kind,"",category));
                    }
                    string filter=listing.Filter.Split('/').FirstOrDefault()??"";
                    string collection=filter=="featured"?"珍藏":filter=="frequent"?"常驻":filter=="reading"?"正在阅读":filter=="read"?"已读":filter=="watching"?"在看":filter=="watched"?"看过":filter=="wish"||filter=="wishlist"?(kind=="music"?"想听":"Wishlist"):"";
                    if(collection!="")append(L(collection),listing.Copy());
                    if(detail){
                        foreach(var parent in item.Rows("parents")){
                            string id=parent.S("id");if(id!=""&&id!=current.Id)append(parent.S("title"),new Route("artdetail",kind,id,parent.S("title")));
                        }
                        if(kind=="music"){
                            var parents=item.Rows("relations").Where(rel=>rel.S("role")=="parent_work"||rel.S("role")=="parent_recording").ToList();
                            if(parents.Count==1){
                                var parent=parents[0];string id=parent.S("object_id");
                                if(id!=""&&id!=current.Id)append(parent.S("title"),new Route("artdetail",kind,id,parent.S("title")));
                            }
                        }
                    }
                }
                if(detail)append(item.S("title",end==""?L("作品资料"):end),null);
                else if(!arts.Contains(kind)&&kind!="people")append(L(end),null);
                else if(kind=="music"&&end!=""&&end!="音乐"&&end!=ArtName(kind)&&end!=steps.Last().Key)append(end,null);
            }else if(end!=""&&end!=section&&end!=rootTitle)append(end,null);
            crumbs.Children.Clear();
            for(int i=0;i<steps.Count;i++){
                var step=steps[i];string label=step.Key;
                if(i>0)Add(crumbs,T(" › ",14,false,"Muted"));
                if(i+1<steps.Count&&step.Value!=null){
                    var target=step.Value;var b=B(label,()=>Go(target.Copy()));b.ToolTip=label;
                    b.BorderThickness=new Thickness(0);b.Margin=new Thickness(0);b.Padding=new Thickness(2,4,2,4);b.MaxWidth=155;
                    NameControl(b,label);Add(crumbs,b);
                }else{
                    var t=T(label,13,true);t.ToolTip=label;t.TextWrapping=TextWrapping.NoWrap;t.TextTrimming=TextTrimming.CharacterEllipsis;
                    t.VerticalAlignment=VerticalAlignment.Center;t.MaxWidth=Math.Max(118,Math.Min(310,ActualWidth*.3));Add(crumbs,t);
                }
            }
        }
        void SyncArtCrumbs(Route displayed,Row item,CancellationToken token){
            if(!token.IsCancellationRequested&&ReferenceEquals(route,displayed))DrawRouteTrail(displayed,"art","艺术",item);
        }
    }
}