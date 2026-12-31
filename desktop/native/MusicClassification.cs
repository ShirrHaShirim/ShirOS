using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] MusicNamespaces={"tag","genre","identity"};
        static readonly string[] MusicNamespaceLabelsSources={"私人标签","音乐风格","人物身份"};
        static string[] MusicNamespaceLabels { get { return UiLabels(MusicNamespaceLabelsSources); } }
        static TreeView MusicTree(List<Row> nodes){
            var tree=new TreeView{Height=340};var items=new Dictionary<string,TreeViewItem>();
            foreach(var row in nodes)items[row.S("id")]=new TreeViewItem{Header=MusicNodeName(row),Tag=row};
            foreach(var row in nodes){TreeViewItem parent;var entry=items[row.S("id")];if(items.TryGetValue(row.S("parent_id"),out parent)&&parent!=entry)parent.Items.Add(entry);else tree.Items.Add(entry);}
            return tree;
        }
        async Task MusicTaxonomy(Route route,string kind,CancellationToken ct){
            var all=(await MusicGet("taxonomy",new Row(),ct)).Rows();var p=Col();var ns=Select(p,L("分类体系"),MusicNamespaces,MusicNamespaceLabels,kind=="people"?"identity":"tag");
            var holder=Col();Add(p,holder);TreeView tree=null;var win=Modal(L("音乐分类"),p,660,600);
            Action draw=()=>{string value=(string)ns.SelectedValue;tree=MusicTree(all.Where(x=>x.S("namespace")==value).ToList());holder.Children.Clear();Add(holder,tree);};
            draw();ns.SelectionChanged+=(s,e)=>draw();
            Func<Row> selected=()=>tree.SelectedItem==null?null:((TreeViewItem)tree.SelectedItem).Tag as Row;
            Func<Task> refresh=async()=>{all=(await MusicGet("taxonomy",new Row(),ct)).Rows();draw();};
            Func<bool,Task> edit=async rename=>{
                var node=selected();if(rename&&(node==null||MusicFlag(node,"derived_only")))return;
                string section=Convert.ToString(ns.SelectedValue);var choices=all.Where(x=>x.S("namespace")==section&&(!rename||x.S("id")!=node.S("id"))&&!MusicFlag(x,"derived_only")).ToList();
                var form=Col();var name=Field(form,L("名称"),rename?node.S("name"):"");
                var parent=Select(form,L("上级分类"),new[]{""}.Concat(choices.Select(x=>x.S("id"))),new[]{"顶层"}.Concat(choices.Select(MusicNodeName)),node==null?"":node.S(rename?"parent_id":"id"));
                var box=Modal(rename?L("编辑分类"):L("添加分类"),form,460,325);box.Owner=win;Add(form,B(L("保存"),()=>box.DialogResult=true,true));if(box.ShowDialog()!=true)return;
                var payload=rename?MusicVersion(node):new Row();MusicAssign(payload,D("namespace",section,"name",name.Text.Trim(),"parent_id",MusicNullable(Convert.ToString(parent.SelectedValue))));
                await MusicGet("taxonomy-save",payload,ct);await refresh();
            };
            var bar=Bar();Add(bar,B(L("查看档案"),()=>{var n=selected();if(n==null)return;win.Close();Go(MusicScope(kind,D(n.S("namespace")+"_id",n.S("id")),MusicNodeName(n)));}),B(L("新建"),()=>Run(()=>edit(false))),B(L("编辑"),()=>Run(()=>edit(true))),B(L("删除"),()=>Run(async()=>{
                var node=selected();if(node!=null&&!MusicFlag(node,"derived_only")&&Confirm(L("删除分类「")+node.S("name")+"」？",L("删除分类"))){await MusicGet("taxonomy-delete",MusicVersion(node),ct);await refresh();}
            })));Add(p,bar);win.ShowDialog();
        }
        async Task MusicSetTags(Row item,CancellationToken ct){
            var nodes=(await MusicGet("taxonomy",new Row(),ct)).Rows();
            var p=Col();var w=Modal(L("设置分类"),p,620,680);var sets=new Dictionary<string,Tuple<HashSet<string>,HashSet<string>>>();
            var tabs=new TabControl{MinHeight=360};Add(p,tabs);
            foreach(string ns in MusicNamespaces){
                if(ns=="genre"&&item.S("kind")!="work"||ns=="identity"&&!MusicProfiles(item.S("kind")))continue;
                string key=ns=="tag"?"tags":ns=="genre"?"genres":"identities";
                var valid=nodes.Where(x=>x.S("namespace")==ns&&!MusicFlag(x,"derived_only")).ToList();
                var allowed=new HashSet<string>(valid.Select(x=>x.S("id")));var assigned=new HashSet<string>(item.Rows(key).Where(x=>!MusicFlag(x,"derived_only")&&!MusicFlag(x,"derived")).Select(x=>x.S("id")).Where(allowed.Contains));
                var current=new HashSet<string>(assigned);sets[ns+"_ids"]=Tuple.Create(assigned,current);
                var body=Col();var q=Field(body,L("查找分类"));var entries=Col();var view=new ScrollViewer{Content=entries,Height=345,VerticalScrollBarVisibility=ScrollBarVisibility.Auto};Add(body,view);
                Action draw=()=>{entries.Children.Clear();foreach(var x in valid.Where(x=>MusicNodeName(x).IndexOf(q.Text,StringComparison.OrdinalIgnoreCase)>=0)){
                    string id=x.S("id");var check=new CheckBox{Content=MusicNodeName(x),IsChecked=current.Contains(id),Margin=new Thickness(3)};
                    check.Checked+=(s,e)=>current.Add(id);check.Unchecked+=(s,e)=>current.Remove(id);Add(entries,check);
                }};q.TextChanged+=(s,e)=>draw();draw();tabs.Items.Add(new TabItem{Header=MusicMap(ns,MusicNamespaces,MusicNamespaceLabels),Content=body});
            }Add(p,B(L("保存分类"),()=>w.DialogResult=true,true));if(w.ShowDialog()!=true)return;
            Row patch=new Row();foreach(var kv in sets)if(!kv.Value.Item1.SetEquals(kv.Value.Item2))patch[kv.Key]=kv.Value.Item2.ToArray();
            if(patch.Count==0)return;
            if(item.S("kind")=="track"){
                var track=MusicTrackBase(item,MusicRelationDraft(item));MusicAssign(track,patch);
                await MusicMutation("track-save",item,D("track",track),ct);return;
            }
            await MusicMutation("save",item,D("object",patch),ct);
        }
        async Task MusicCatalogEdit(Row work,CancellationToken ct){
            var options=(await MusicGet("catalog-categories",new Row(),ct)).Rows();
            if(options.Count==0)return;var assigned=work.Rows("catalog_assignments");var old=assigned.FirstOrDefault(x=>MusicFlag(x,"is_primary"));
            var p=Col();var primary=Select(p,L("主目录"),options.Select(x=>x.S("code")),options.Select(x=>x.S("name_zh")),old.S("category_code","unclassified"));
            var aux=new ListBox{SelectionMode=SelectionMode.Multiple,MaxHeight=220};Add(p,T(L("其他目录"),13,true),aux);
            foreach(var node in options){string code=node.S("code");var element=new ListBoxItem{Content=node.S("name_zh"),Tag=code,
                IsSelected=assigned.Any(x=>!MusicFlag(x,"is_primary")&&x.S("category_code")==code)};aux.Items.Add(element);}
            var note=Field(p,L("目录依据"),old.S("source_text"));var w=Modal(L("编辑作品目录"),p,570,570);
            Add(p,B(L("保存"),()=>w.DialogResult=true,true));if(w.ShowDialog()!=true)return;string codeMain=Convert.ToString(primary.SelectedValue);
            var extra=aux.SelectedItems.Cast<ListBoxItem>().Select(x=>(string)x.Tag).Where(x=>x!=codeMain).ToArray();
            await MusicMutation("save",work,D("object",D("catalog_primary",codeMain,"catalog_auxiliary",extra,"catalog_source",note.Text)),ct);
        }
        async Task MusicCatalog(Route r,CancellationToken ct){
            var result=await MusicGet("catalog-tree",new Row(),ct);var tree=new TreeView{Height=400};var p=Col();var win=Modal(L("古典作品目录"),p,650,600);var search=Field(p,L("查找作曲家或目录"));
            Action draw=()=>{tree.Items.Clear();foreach(var composer in result.Rows("composers")){
                var group=new TreeViewItem{Header=composer.S("title","作曲家未知"),Tag=Tuple.Create(composer,new Row())};
                foreach(var node in composer.Rows("nodes")){
                    string label=node.S("name_zh",node.S("code"));if(search.Text!=""&&composer.S("title").IndexOf(search.Text,StringComparison.OrdinalIgnoreCase)<0&&label.IndexOf(search.Text,StringComparison.OrdinalIgnoreCase)<0)continue;
                    group.Items.Add(new TreeViewItem{Header=label+"　"+(node.N("total")+node.N("collections")),Tag=Tuple.Create(composer,node)});
                }if(group.Items.Count>0){group.IsExpanded=search.Text!="";tree.Items.Add(group);}
            }};search.TextChanged+=(s,e)=>draw();draw();
            Action choose=()=>{var entry=tree.SelectedItem as TreeViewItem;if(entry==null)return;var pair=(Tuple<Row,Row>)entry.Tag;var filter=D("sort","catalog_order");
                if(pair.Item1.S("id")=="")filter["catalog_unknown_composer"]=true;else filter["composer_id"]=pair.Item1.S("id");if(pair.Item2.S("code")!="")filter["catalog_category"]=pair.Item2.S("code");
                win.Close();Go(MusicScope("work",filter,Joined(pair.Item1.S("title","作曲家未知"),pair.Item2.S("name_zh"))));};
            Add(p,tree,B(L("浏览作品"),choose,true));tree.KeyDown+=(s,e)=>{if(e.Key==System.Windows.Input.Key.Enter)choose();};win.ShowDialog();
        }
        readonly SemaphoreSlim musicImages=new SemaphoreSlim(4,4);
        async Task<ImageSource> MusicBitmap(Row item,string variant,CancellationToken ct){
            string id=item.S("image_id");if(id=="")return null;await musicImages.WaitAsync(ct);
            try{
                byte[] raw=await service.Bytes("music/image-read",D("id",id,"image_variant",variant),ct);
                try{return Decode(raw);}catch(NotSupportedException){ }catch(FileFormatException){ }
                if(variant!="full"){
                    raw=await service.Bytes("music/image-read",D("id",id),ct);
                    try{return Decode(raw);}catch(NotSupportedException){ }catch(FileFormatException){ }
                }
                BitmapSource result=null;await FileRenderImage(raw,".webp",value=>result=value,ct);return result;
            }finally{musicImages.Release();}
        }
        static double MusicNumber(Row r,string key,double fallback){double result;return double.TryParse(r.S(key),System.Globalization.NumberStyles.Float,System.Globalization.CultureInfo.InvariantCulture,out result)?result:fallback;}
        static ImageBrush MusicFrameBrush(ImageSource source,double x,double y,double zoom){
            double width=source.Width,height=source.Height;if(width<=0||height<=0)return new ImageBrush(source);
            double side=Math.Min(width,height)/Math.Max(1,zoom);return new ImageBrush(source){ViewboxUnits=BrushMappingMode.Absolute,Viewbox=new Rect((width-side)*x/100,(height-side)*y/100,side,side),Stretch=Stretch.Fill};
        }
        async Task MusicImage(Row item,CancellationToken ct){
            var p=Col();var win=Modal(L("封面与取景"),p,540,720);var frame=item.Child("image_frame");var info=item.Child("image_info");
            var image=await MusicBitmap(item,"full",ct);var box=new Border{Width=195,Height=195,HorizontalAlignment=HorizontalAlignment.Left};Add(p,box);
            var sliders=new List<Slider>();foreach(var key in new[]{"x","y","zoom"}){
                var slider=new Slider{Minimum=key=="zoom"?1:0,Maximum=key=="zoom"?4:100,Value=MusicNumber(frame,key,key=="zoom"?1:50),TickFrequency=key=="zoom"?.1:1,Margin=new Thickness(0,3,0,8)};
                sliders.Add(slider);Add(p,T(key=="x"?L("水平位置"):key=="y"?L("垂直位置"):L("缩放"),12),slider);
            }
            Action redraw=()=>{if(image!=null)box.Background=MusicFrameBrush(image,sliders[0].Value,sliders[1].Value,sliders[2].Value);};
            foreach(var s in sliders)s.ValueChanged+=(sender,e)=>redraw();redraw();string path="";
            var filename=T("",12,false,"Muted");Add(p,B(L("选择本地图片"),()=>{
                var open=new OpenFileDialog{Filter="图片|*.jpg;*.jpeg;*.png;*.webp"};if(open.ShowDialog(win)!=true)return;
                if(new FileInfo(open.FileName).Length>8*1024*1024){Info("图片应小于 8 MB。");return;}
                path=open.FileName;filename.Text=Path.GetFileName(path);try{image=Decode(File.ReadAllBytes(path));redraw();}catch(NotSupportedException){box.Background=null;}
            }),filename);
            var url=Field(p,L("来源网址"),info.S("source_url"));var credit=Field(p,L("署名"),info.S("credit"));var license=Field(p,L("使用许可"),info.S("license"));
            var bar=Bar();MusicAction(bar,L("保存"),async()=>{
                var data=MusicVersion(item);Row current=item;
                if(path!=""){
                    MusicAssign(data,D("upload_request_id",Guid.NewGuid().ToString(),"filename",Path.GetFileName(path),"image_data",Convert.ToBase64String(File.ReadAllBytes(path)),"image_source_url",url.Text.Trim(),"image_credit",credit.Text.Trim(),"image_license",license.Text.Trim()));
                    var result=await MusicGet("image-upload",data,ct);if(!MusicSaved(result))return;current=result.Child("item");
                    if(current.N("revision")==0)current=(await MusicGet("detail",D("id",item.S("id")),ct)).Child("item");
                }
                if(current.S("image_id")!=""){data=MusicVersion(current);data["image_frame"]=D("x",sliders[0].Value,"y",sliders[1].Value,"zoom",sliders[2].Value);await MusicGet("image-frame",data,ct);}
                win.DialogResult=true;Reload();
            });
            if(item.S("image_id")!="")MusicAction(bar,L("移除图片"),async()=>{if(Confirm(L("移除当前图片？"),L("封面与取景"))){await MusicGet("image-remove",MusicVersion(item),ct);win.Close();Reload();}});
            Add(p,bar);win.ShowDialog();
        }
    }
}