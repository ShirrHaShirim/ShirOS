using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        readonly SemaphoreSlim hgReads=new SemaphoreSlim(2,2);
        sealed class HgGroup {
            public string Domain;
            public int Total;
            public List<Row> Items;
        }
        async Task<HgGroup> HgRead(string domain,string key,int limit,CancellationToken token){
            var fields=ArtFields(domain);fields["limit"]=limit;fields["sort"]="newest";
            if(domain=="music"){
                fields["kind"]=key=="works"?"work":"release";fields["view"]=key=="works"?"all":key;fields["cross_library"]=false;fields["offset"]=0;
                if(key=="works")fields["root_works"]=true;
            }else if(key!="works")fields["collection"]=key;
            await hgReads.WaitAsync(token);
            try {
                var data=await service.Get(Endpoint(domain)+"/list",fields,token);token.ThrowIfCancellationRequested();
                return new HgGroup{Domain=domain,Items=data.Rows(),Total=data.N("total")};
            }finally{hgReads.Release();}
        }
        static void HgVisible(FrameworkElement host,Func<Task> load,CancellationToken token){
            // Defer storage reads until the native scroller approaches the shelf.
            EventHandler check=null;RoutedEventHandler loaded=null,detach=null;
            ScrollViewer viewer=null;ScrollChangedEventHandler moved=null;
            bool done=false,mounted=false;
            Action release=()=>{
                host.LayoutUpdated-=check;host.Loaded-=loaded;host.Unloaded-=detach;
                if(viewer!=null)viewer.ScrollChanged-=moved;
            };
            check=async (s,e)=>{
                if(done||!mounted||host.ActualHeight<=0)return;
                if(viewer!=null){
                    double y=host.TranslatePoint(new Point(0,0),viewer).Y;
                    if(y>viewer.ActualHeight+120||y+host.ActualHeight< -120)return;
                }
                done=true;release();
                if(token.IsCancellationRequested)return;
                try{await load();}
                catch(OperationCanceledException){}
                catch(System.IO.IOException){}
                catch(InvalidOperationException){}
                catch(NotSupportedException){}
                catch(System.Net.Http.HttpRequestException){}
                catch(FormatException){}
            };
            loaded=(s,e)=>{
                DependencyObject parent=host;
                while(parent!=null&&!(parent is ScrollViewer))parent=VisualTreeHelper.GetParent(parent);
                mounted=true;viewer=parent as ScrollViewer;
                moved=(sender,args)=>check(sender,EventArgs.Empty);
                if(viewer!=null)viewer.ScrollChanged+=moved;
                check(host,EventArgs.Empty);
            };
            detach=(s,e)=>{done=true;release();};
            host.LayoutUpdated+=check;host.Loaded+=loaded;host.Unloaded+=detach;
        }
        static void HgLoad(StackPanel host,Func<Task> populate,CancellationToken token){
            Action read=null;
            read=async ()=>{
                if(token.IsCancellationRequested)return;
                host.Children.Clear();Add(host,T(L("正在读取…"),13,false,"Muted"));
                try {await populate();}
                catch(Exception ex){
                    if(token.IsCancellationRequested)return;
                    host.Children.Clear();var status=T(L("读取未完成"),13,false,"Muted");status.ToolTip=ex.Message;
                    var retry=B(L("重试"),read);retry.HorizontalAlignment=HorizontalAlignment.Left;Add(host,status,retry);
                }
            };
            Add(host,T(L("正在读取…"),13,false,"Muted"));
            HgVisible(host,()=>{read();return Task.FromResult(true);},token);
        }
        static string HgEmpty(string key){return L(key=="works"?"还没有作品":key=="featured"?"还没有加入珍藏":"还没有加入常驻");}
        FrameworkElement HgShelf(string key,CancellationToken token){
            bool recent=key=="works";int limit=recent?6:4;
            var root=Col();var count=HgText("",12,false,"Muted");var list=Col();list.MinHeight=recent?140:55;
            Action open=recent?(Action)null:()=>Go(HgCollectionRoute(key));Add(root,HgHeading(HgName(key),count,open),list);
            HgLoad(list,async ()=>{
                var all=await Task.WhenAll(arts.Select(k=>HgRead(k,key,limit,token)));token.ThrowIfCancellationRequested();
                var grid=new UniformGrid{Columns=recent?6:2};
                if(recent){Action<double> resize=w=>grid.Columns=w<425?2:w<650?3:6;resize(list.ActualWidth);list.SizeChanged+=(s,e)=>{if(e.WidthChanged)resize(e.NewSize.Width);};}
                int shown=0;
                for(int index=0;index<limit&&shown<limit;index++)foreach(var group in all){
                    if(index>=group.Items.Count||shown>=limit)continue;Add(grid,HgCard(group.Domain,group.Items[index],!recent,token));shown++;
                }
                count.Text=L(recent?"全库 {0} 项":"{0} 项",all.Sum(g=>g.Total));list.Children.Clear();
                if(shown==0)Add(list,T(HgEmpty(key),13,false,"Muted"));else Add(list,grid);
            },token);return root;
        }

        void HgCollectionPage(StackPanel page,string filter,CancellationToken token){
            string key=filter=="frequent"?"frequent":"featured";
            var count=HgText("",13,false,"Muted");Add(page,HgHeading(HgName(key),count,null));
            Add(page,T(key=="featured"?L("想反复回到的作品"):L("放在手边，随时回来"),13,false,"Muted"));
            var controls=Bar();foreach(string option in new[]{"featured","frequent"}){string target=option;Add(controls,B(L(HgName(target)),()=>{if(target!=key)Go(HgCollectionRoute(target));},key==target));}Add(page,controls);
            var tabs=Bar();var counts=new Dictionary<string,TextBlock>();foreach(string domain in arts){
                var k=domain;var row=new StackPanel{Orientation=Orientation.Horizontal};var n=HgText("…",12,false,"Muted");n.Margin=new Thickness(6,0,0,0);
                Add(row,HgLabel(k,ArtName(k),false,false),n);var chip=HgButton(ArtName(k),row,()=>Go(ArtList(k,key)));chip.Padding=new Thickness(8,5,8,5);chip.SetResourceReference(Button.BorderBrushProperty,"Line");chip.Margin=new Thickness(0,0,6,5);Add(tabs,chip);counts.Add(k,n);
            }
            var groups=Col();Add(page,tabs,groups);
            HgLoad(groups,async ()=>{
                var all=await Task.WhenAll(arts.Select(k=>HgRead(k,key,12,token)));token.ThrowIfCancellationRequested();groups.Children.Clear();count.Text=L("{0} 项",all.Sum(g=>g.Total));
                foreach(var group in all){
                    string domain=group.Domain;counts[domain].Text=group.Total.ToString();if(group.Total==0)continue;
                    var heading=HgHeading(ArtName(domain),HgText(L("{0} 项",group.Total),12,false,"Muted"),()=>Go(ArtList(domain,key)));heading.Margin=new Thickness(0,10,0,8);
                    var grid=new UniformGrid{Columns=groups.ActualWidth>=720?3:2};grid.SizeChanged+=(s,e)=>{if(e.WidthChanged)grid.Columns=e.NewSize.Width>=1100?4:e.NewSize.Width>=720?3:e.NewSize.Width>=420?2:1;};
                    foreach(var item in group.Items)Add(grid,HgCard(domain,item,true,token));Add(groups,heading,grid);
                }
                if(groups.Children.Count==0)Add(groups,T(HgEmpty(key),14,false,"Muted"));
            },token);
        }
    }
}
