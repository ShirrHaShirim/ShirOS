using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Row = System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        Row visualSchema;
        Row VisualSchema {
            get { return visualSchema ?? (visualSchema = new JavaScriptSerializer().Deserialize<Row>(File.ReadAllText(Asset("art-object-schema.json")))); }
        }
        Row VisualConfig(string kind) { return VisualSchema.Child("configs").Child(kind); }
        static Row VisualImageKinds(Row cfg) {
            var kinds = cfg.Child("imageKinds");
            return kinds.Count > 0 ? kinds : D("photo","图片","detail","局部");
        }
        static string[] VisualStrings(Row row, string key) {
            object value;
            return row.TryGetValue(key,out value) && value is IEnumerable && !(value is string)
                ? ((IEnumerable)value).OfType<string>().ToArray() : new string[0];
        }
        static readonly Row visualStatus = D("","未设置","wishlist","想看","watching","在看","watched","看过");
        static readonly Row visualSort = D("newest","最近添加","title_asc","名称 A → Z","rating_desc","评分从高到低","year_desc","年份从近到远");
        static string VisualJoin(params string[] values) {
            return string.Join("  ·  ",values.Where(s=>!string.IsNullOrWhiteSpace(s)));
        }
        static bool VisualCan(Row response,string capability) {
            return string.Equals(response.Child("capabilities").S(capability),"true",StringComparison.OrdinalIgnoreCase);
        }
        Task<Row> VisualRequest(string action,Row data,CancellationToken ct) { return service.Get("art/visual/"+action,data,ct); }
        sealed class VisualPending : Exception {
            public VisualPending(string id) : base("变更已提交至待审页。"+(string.IsNullOrEmpty(id)?"":" 候选编号 "+id)) {}
        }
        async Task<Row> VisualWrite(string action,Row data) {
            var result=await VisualRequest(action,data,CancellationToken.None);
            if(result.S("review_required").Equals("true",StringComparison.OrdinalIgnoreCase))
                throw new VisualPending(result.S("candidate_id"));
            var item=result.Child("item");
            if(item.S("id")=="") throw new InvalidOperationException(L("服务未返回保存结果。"));
            return item;
        }
        ComboBox VisualSelect(StackPanel host,string label,Row options,string current) {
            return Select(host,label,options.Keys,options.Values.Select(Convert.ToString),current);
        }
        Window VisualDialog(Window owner,string title,UIElement content,double width=720,double height=660) {
            var w=Modal(title,content,width,height);
            w.Owner=owner ?? this;
            w.MaxWidth=SystemParameters.WorkArea.Width; w.MaxHeight=SystemParameters.WorkArea.Height;
            return w;
        }
        void VisualSubmit(Window dialog,StackPanel host,string label,Func<Task> submit) {
            var note=T("",13,false,"Muted"); var actions=Bar(); var cancel=B(L("取消"),()=>dialog.DialogResult=false);
            Button save=null;
            save=B(label,async ()=>{
                if(!save.IsEnabled)return;
                save.IsEnabled=cancel.IsEnabled=false;
                System.ComponentModel.CancelEventHandler busy=(s,e)=>e.Cancel=true;
                dialog.Closing+=busy;
                try {
                    await submit();
                    dialog.Closing-=busy;
                    dialog.DialogResult=true;
                } catch(VisualPending pending) {
                    dialog.Closing-=busy;
                    MessageBox.Show(dialog,pending.Message,"ShirOS",MessageBoxButton.OK,MessageBoxImage.Information);
                    dialog.DialogResult=false;
                } catch(Exception ex) {
                    dialog.Closing-=busy;
                    note.Text=ex.Message; save.IsEnabled=cancel.IsEnabled=true;
                }
            },true);
            Add(actions,save,cancel); Add(host,note,actions);
        }
        async Task<FrameworkElement> VisualArt(Route r,CancellationToken ct) {
            string kind=r.Kind;
            var cfg=VisualConfig(kind);
            if(cfg.Count==0)throw new InvalidOperationException(L("未找到艺术领域。"));
            if(r.Page=="artdetail") {
                var response=await VisualRequest("detail",D("domain",kind,"id",r.Id),ct);
                SyncArtCrumbs(r,response.Child("item"),ct);return VisualDetail(kind,response);
            }
            var filters=r.Filter.Split('/');
            string collection=filters.FirstOrDefault(f=>f=="featured"||f=="frequent")??"";
            string status=kind=="stage"?(filters.FirstOrDefault(f=>f=="wishlist"||f=="watching"||f=="watched"||f=="wish")??""):"";
            if(status=="wish")status="wishlist";
            string sort=visualSort.ContainsKey(r.Day)?r.Day:"newest";
            var forms=cfg.Child("forms");
            string form=forms.ContainsKey(r.Id)?r.Id:"";
            const int size=24;
            var responseList=await VisualRequest("list",D("domain",kind,"query",r.Query,"form",form,"collection",collection,"status",status,"sort",sort,"offset",r.Offset,"limit",size),ct);
            var p=Col(); Add(p,Banner(ArtName(kind),L("共 ")+responseList.N("total")+L(" 项")));
            var tools=Search(r,L("搜索作品、创作者或标签"));
            Add(tools,B(L("人物 / 组织"),()=>Go(ArtList("people",kind))));
            if(VisualCan(responseList,"create_works"))Add(tools,B(L("新建作品"),()=>VisualEditor(kind,null,null),true));
            Add(p,tools);
            var filtersBar=Bar(); Add(p,filtersBar);
            Func<string,Row,string,ComboBox> select=(label,options,current)=>{
                var box=Col();box.MinWidth=120;box.Margin=new Thickness(0,0,12,0);
                var control=VisualSelect(box,label,options,current);Add(filtersBar,box);return control;
            };
            var types=D("","全部类型");foreach(var entry in forms)types[entry.Key]=entry.Value;
            var typeBox=select("类型",types,form);
            var collectionBox=select("收藏",D("","全部作品","featured","珍藏","frequent","常驻"),collection);
            var sortBox=select("排序",visualSort,sort); ComboBox statusBox=null;
            if(kind=="stage") {
                var options=new Row(visualStatus);options[""]="全部状态";statusBox=select("观看状态",options,status);
            }
            SelectionChangedEventHandler apply=(s,e)=>{
                var next=r.Copy();next.Id=Convert.ToString(typeBox.SelectedValue);next.Day=Convert.ToString(sortBox.SelectedValue);
                next.Filter=string.Join("/",new[]{Convert.ToString(collectionBox.SelectedValue),statusBox==null?"":Convert.ToString(statusBox.SelectedValue)}.Where(x=>x!=""));
                next.Offset=0;Replace(next);
            };
            typeBox.SelectionChanged+=apply;collectionBox.SelectionChanged+=apply;sortBox.SelectionChanged+=apply;
            if(statusBox!=null)statusBox.SelectionChanged+=apply;
            var items=responseList.Rows();
            if(items.Count==0)Add(p,Box(T(L("没有符合条件的作品。"),14,false,"Muted")));
            else {
                var grid=Cards(p,240);
                foreach(var item in items){
                    string meta=VisualJoin(L(forms.S(item.S("form"))),kind=="stage"?L(VisualSchema.Child("levels").S(item.S("entity_type"))):"",item.S("rating")==""?"":item.S("rating")+" / 7");
                    Add(grid,VisualCard(item,kind,await Cover(kind,item,ct),meta));
                }
            }
            Pager(p,r,responseList.N("total"),size);return p;
        }
        FrameworkElement VisualDetail(string kind,Row response) {
            var item=response.Child("item");var cfg=VisualConfig(kind);
            var rootPanel=Col();var p=Col();var detail=Col();var actions=Col();bool editable=VisualCan(response,"editing");
            VisualDisplay(item,kind,rootPanel,p,detail);
            if(editable)Add(actions,B(L("编辑资料"),()=>VisualEditor(kind,item,null)));
            if(editable&&kind=="stage"&&item.S("entity_type")!="performance")
                Add(actions,B(item.S("entity_type")=="production"?L("添加演出"):L("添加制作"),()=>VisualEditor(kind,null,item)));
            Add(p,Heading(L("作品简介")),T(item.S("summary")==""?L("暂无简介"):item.S("summary")));
            if(item.S("background")!="")Add(p,T(item.S("background")));
            var facts=Bar();
            foreach(var entry in cfg.Child("facts"))if(item.S(entry.Key)!=""){
                var cell=Col();cell.Margin=new Thickness(0,0,24,10);
                Add(cell,T(Convert.ToString(entry.Value),12,false,"Muted"),T(item.S(entry.Key),15,true));Add(facts,cell);
            }
            string tags=string.Join("  ·  ",VisualStrings(item,"tags"));
            if(facts.Children.Count>0)Add(detail,facts);
            if(tags!="")Add(detail,T(tags,13,false,"Muted"));Add(detail,actions);
            var credits=item.Rows("credits");
            if(credits.Count>0){
                Add(p,Heading(L("创作者与机构")));var grid=Cards(p,230);
                foreach(var group in credits.GroupBy(c=>c.S("person_id"))){
                    var person=group.First().Child("person");
                    string label=string.Join("、",group.Select(c=>VisualJoin(cfg.Child("roles").S(c.S("role")),c.S("character"))).Distinct());
                    Add(grid,Tile(person.S("title"),label,()=>Go(new Route("artdetail","people",person.S("id"),person.S("title")){Filter=kind})));
                }
            }
            var children=item.Rows("children");
            if(children.Count>0){Add(p,Heading(item.S("entity_type")=="production"?L("具体演出"):L("舞台制作")));var grid=Cards(p);foreach(var c in children)Add(grid,Tile(c.S("title"),cfg.Child("forms").S(c.S("form")),()=>OpenArt(kind,c)));}
            var relations=item.Rows("relations");
            if(relations.Count>0){
                Add(p,Heading(L("相关艺术")));var grid=Cards(p);
                foreach(var rel in relations){var t=rel.Child("target");var d=rel.S("target_domain");Add(grid,Tile(t.S("title"),VisualJoin(rel.S("role"),ArtName(d)),()=>OpenArt(d,t)));}
            }
            Add(detail,Heading(L("我的评价")));int rating=item.N("rating");
            var personal=Bar();Add(personal,T(rating==0?L("未评分"):rating+" / 7",16,true));
            if(editable)Add(personal,B(L("新增评价"),()=>VisualReview(item)));
            string[] memberships=VisualStrings(item,"collections");
            foreach(var pair in new[]{new[]{"featured","珍藏"},new[]{"frequent","常驻"}}){
                string key=pair[0];bool active=memberships.Contains(key);
                if(editable)Add(personal,B((active?L("移出"):L("加入"))+pair[1],()=>Run(async()=>{await VisualUpdate(item,"collection",D("collection",key,"active",!active));Reload();})));
                else if(active)Add(personal,T(pair[1]));
            }
            Add(detail,personal);
            if(kind=="stage"){
                var state=Col();
                if(editable){var box=VisualSelect(state,L("观看状态"),visualStatus,item.S("status"));box.HorizontalAlignment=HorizontalAlignment.Left;box.MinWidth=160;
                    box.SelectionChanged+=(s,e)=>{box.IsEnabled=false;Run(async()=>{try{await VisualUpdate(item,"status",D("status",Convert.ToString(box.SelectedValue)));}finally{Reload();}});};
                }else Add(state,T(L("观看状态  ")+visualStatus.S(item.S("status"))));
                Add(detail,state);
            }
            var reviews=item.Rows("review_history");
            if(reviews.Count>0){
                var entries=Col();foreach(var rev in reviews.AsEnumerable().Reverse()){
                    Add(entries,T(VisualJoin(rev.S("created_at"),rev.S("rating")==""?"未评分":rev.S("rating")+" / 7"),12,false,"Muted"));
                    if(rev.S("comment")!="")Add(entries,T(rev.S("comment")));
                }
                Add(detail,new Expander{Header=L("评价历史 · ")+reviews.Count,Content=entries,Margin=new Thickness(0,8,0,12)});
            }
            if(item.S("personal_notes")!="")Add(detail,Heading(L("私人笔记")),T(item.S("personal_notes")));
            if(item.Rows("sources").Count>0){
                Add(detail,Heading(L("资料来源")));
                foreach(var src in item.Rows("sources")){
                    Uri uri;var label=src.S("title")==""?src.S("url"):src.S("title");
                    if(Uri.TryCreate(src.S("url"),UriKind.Absolute,out uri)&&(uri.Scheme=="http"||uri.Scheme=="https")){
                        var url=uri.AbsoluteUri;var b=B(label,()=>Run(()=>{Process.Start(new ProcessStartInfo(url){UseShellExecute=true});return Task.FromResult(true);}));b.HorizontalAlignment=HorizontalAlignment.Left;Add(detail,b);
                    }else Add(detail,T(label,14,true));
                    if(src.S("note")!="")Add(detail,T(src.S("note"),13,false,"Muted"));
                }
            }
            return rootPanel;
        }
        async Task VisualUpdate(Row item,string action,Row data) {
            data["id"]=item.S("id");data["domain"]=item.S("domain");data["revision"]=item.N("revision");await VisualWrite(action,data);
        }
        void VisualReview(Row item){
            var p=Col();var w=VisualDialog(this,L("新增评价"),p,500,470);
            var options=D("","未评分");for(int i=1;i<=7;i++)options[i.ToString()]=i+" / 7";
            var rating=VisualSelect(p,L("评分"),options,item.S("rating"));var comment=Field(p,L("短评（可选）"),"",true);
            VisualSubmit(w,p,L("保存评价"),()=>VisualUpdate(item,"review",D("rating",rating.SelectedIndex==0?(object)null:rating.SelectedIndex,"comment",comment.Text)));
            if(w.ShowDialog()==true)Reload();
        }
        static BitmapSource VisualBitmap(string data,int width) {
            if(string.IsNullOrEmpty(data)||!data.StartsWith("data:image/")||data.IndexOf(',')<0)return null;
            try{
                var bytes=Convert.FromBase64String(data.Substring(data.IndexOf(',')+1));
                using(var stream=new MemoryStream(bytes)){
                    var img=new BitmapImage();img.BeginInit();img.CacheOption=BitmapCacheOption.OnLoad;
                    if(width>0)img.DecodePixelWidth=width;
                    img.StreamSource=stream;img.EndInit();img.Freeze();return img;
                }
            }catch(FormatException){return null;}catch(NotSupportedException){return null;}catch(IOException){return null;}catch(InvalidOperationException){return null;}
        }
        void VisualViewer(Window owner,List<Row> images,int index,Row cfg) {
            var stage=new DockPanel();var w=VisualDialog(owner,L("作品图库"),stage,1000,780);w.Content=stage;
            var toolbar=Bar();DockPanel.SetDock(toolbar,Dock.Bottom);Add(stage,toolbar);var caption=T("");caption.Margin=new Thickness(8);
            var viewport=new ScrollViewer{HorizontalScrollBarVisibility=ScrollBarVisibility.Auto,VerticalScrollBarVisibility=ScrollBarVisibility.Auto};
            var picture=new Image{Stretch=Stretch.Fill,HorizontalAlignment=HorizontalAlignment.Center,VerticalAlignment=VerticalAlignment.Center};viewport.Content=picture;Add(stage,viewport);
            double zoom=1;BitmapSource image=null;
            Action scale=()=>{if(image==null)return;double fit=Math.Min(Math.Max(1,viewport.ActualWidth-20)/image.PixelWidth,Math.Max(1,viewport.ActualHeight-20)/image.PixelHeight);
                double factor=Math.Min(1,fit)*zoom;picture.Width=image.PixelWidth*factor;picture.Height=image.PixelHeight*factor;};
            Action<int> draw=delta=>{index=(index+delta+images.Count)%images.Count;zoom=1;var row=images[index];image=VisualBitmap(row.S("src",row.S("data_url")),0);picture.Source=image;
                caption.Text=VisualJoin((index+1)+" / "+images.Count,VisualImageKinds(cfg).S(row.S("kind")),row.S("caption"),image==null?"无法解码图片":"");scale();};
            Add(toolbar,B(L("上一张"),()=>draw(-1)),B(L("下一张"),()=>draw(1)),B(L("缩小"),()=>{zoom=Math.Max(.125,zoom/1.5);scale();}),B(L("放大"),()=>{zoom=Math.Min(16,zoom*1.5);scale();}),B(L("适应窗口"),()=>{zoom=1;scale();}),caption);
            w.PreviewKeyDown+=(s,e)=>{if(e.Key==Key.Left||e.Key==Key.Right){draw(e.Key==Key.Left?-1:1);e.Handled=true;}};
            viewport.SizeChanged+=(s,e)=>scale();draw(0);w.ShowDialog();
        }
    }
}