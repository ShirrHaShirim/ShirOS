using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using Microsoft.Win32;
using Row = System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static Row VisualOnly(Row source,params string[] keys) {
            var target=new Row();foreach(var key in keys){object value;if(source.TryGetValue(key,out value))target[key]=value;}return target;
        }
        static Row VisualImagePayload(Row row){
            return row.S("id")!=""?VisualOnly(row,"id","kind","caption"):VisualOnly(row,"data_url","kind","caption");
        }
        static void VisualAddPage(TabControl tabs,string label,FrameworkElement form){
            tabs.Items.Add(new TabItem{Header=label,Content=new ScrollViewer{Content=form,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,Padding=new Thickness(12,6,14,8)}});
        }
        static string VisualNextStage(Row item){return item.S("entity_type")=="production"?"performance":"production";}
        void VisualEditor(string kind,Row original,Row parent) {
            bool editing=original!=null;
            var old=original??new Row();
            var cfg=VisualConfig(kind);var forms=cfg.Child("forms");var levels=VisualSchema.Child("levels");
            string level=editing?old.S("entity_type","work"):parent==null?"work":VisualNextStage(parent);
            string title=editing?"编辑资料":parent==null?"新建作品":"添加"+levels.S(level);
            var frame=new DockPanel{Margin=new Thickness(18)};
            var w=VisualDialog(this,title,frame,840,745);w.Content=frame;
            var buttons=Col();DockPanel.SetDock(buttons,Dock.Bottom);Add(frame,buttons);
            var tabs=new TabControl();Add(frame,tabs);var main=Col();VisualAddPage(tabs,L("作品资料"),main);
            var inputs=new Dictionary<string,TextBox>();
            inputs["title"]=Field(main,L("作品名称"),old.S("title"));inputs["title"].MaxLength=500;
            inputs["original_title"]=Field(main,L("原名"),old.S("original_title"));inputs["original_title"].MaxLength=500;
            var form=VisualSelect(main,L("类型"),forms,old.S("form",parent==null?"":parent.S("form")));
            foreach(var field in cfg.Child("facts")){
                inputs[field.Key]=Field(main,Convert.ToString(field.Value),old.S(field.Key));
                inputs[field.Key].MaxLength=250;
            }
            var tags=Field(main,L("标签"),string.Join("、",VisualStrings(old,"tags")));
            var notes=Col();VisualAddPage(tabs,L("简介与笔记"),notes);
            foreach(var pair in new[]{new[]{"summary","简介"},new[]{"background","创作背景"},new[]{"personal_notes","私人笔记"}}){
                inputs[pair[0]]=Field(notes,pair[1],old.S(pair[0]),true);inputs[pair[0]].MaxLength=20000;
            }
            var credits=old.Rows("credits").Select(c=>new Row(c)).ToList();
            var relations=old.Rows("relations").Select(c=>new Row(c)).ToList();
            var sources=old.Rows("sources").Select(c=>new Row(c)).ToList();
            var images=old.Rows("images").Select(c=>new Row(c)).ToList();
            var children=new List<Row>();
            var peopleTab=Col();VisualAddPage(tabs,L("人物与关联"),peopleTab);
            Add(peopleTab,Heading(L("创作者与机构")));
            VisualRows(peopleTab,credits,
                c=>VisualJoin(c.Child("person").S("title"),cfg.Child("roles").S(c.S("role")),c.S("character")),
                (c)=>VisualPick(w,kind,old.S("id"),true,c),"添加署名");
            Add(peopleTab,Heading(L("相关艺术")));
            VisualRows(peopleTab,relations,c=>VisualJoin(c.S("role"),c.Child("target").S("title"),ArtName(c.S("target_domain"))),
                c=>VisualPick(w,kind,old.S("id"),false,c),"添加关联");
            var gallery=Col();VisualAddPage(tabs,L("图片"),gallery);VisualEditImages(w,gallery,images,cfg);
            var sourceTab=Col();VisualAddPage(tabs,L("资料来源"),sourceTab);
            VisualRows(sourceTab,sources,c=>VisualJoin(c.S("title"),c.S("url"),c.S("note")),c=>VisualSource(w,c),"添加来源");
            if(kind=="stage"&&editing&&level!="performance"){
                string label=levels.S(VisualNextStage(old));var drafts=Col();VisualAddPage(tabs,label,drafts);
                foreach(var row in old.Rows("children"))Add(drafts,T(row.S("title"),14,true));
                VisualRows(drafts,children,c=>VisualJoin(c.S("title"),c.S("premiere_on"),c.S("venue")),c=>VisualStageDraft(w,old,c),"添加"+label);
            }
            Row saved=null;
            VisualSubmit(w,buttons,L("保存资料"),async ()=>{
                if(string.IsNullOrWhiteSpace(inputs["title"].Text)){tabs.SelectedIndex=0;inputs["title"].Focus();throw new InvalidOperationException(L("请输入作品名称。"));}
                var payload=VisualOnly(old,"countries","languages","genres","year","duration_minutes");
                foreach(var k in VisualStrings(VisualSchema,"fields"))payload[k]=inputs.ContainsKey(k)?inputs[k].Text:old.S(k);
                payload["domain"]=kind;payload["form"]=form.SelectedValue;payload["entity_type"]=level;
                if(editing){payload["id"]=old.S("id");payload["revision"]=old.N("revision");}
                if(parent!=null)payload["parent_id"]=parent.S("id");else if(old.S("parent_id")!="")payload["parent_id"]=old.S("parent_id");
                payload["tags"]=tags.Text.Split(new[]{',','，','、'},StringSplitOptions.RemoveEmptyEntries).Select(x=>x.Trim()).Where(x=>x.Length>0).ToArray();
                payload["credits"]=credits.Select(c=>VisualOnly(c,"person_id","role","character")).ToArray();
                payload["relations"]=relations.Select(c=>VisualOnly(c,"target_id","target_domain","role")).ToArray();
                payload["images"]=images.Select(VisualImagePayload).ToArray();
                payload["sources"]=sources.Select(c=>VisualOnly(c,"title","url","note")).ToArray();
                payload["child_drafts"]=children;
                saved=await VisualWrite(editing?"metadata-save":"create",payload);
            });
            if(w.ShowDialog()==true&&saved!=null){
                if(editing)Replace(new Route("artdetail",kind,saved.S("id"),saved.S("title")));else OpenArt(kind,saved);
            }
        }
        void VisualRows(StackPanel host,List<Row> items,Func<Row,string> describe,Func<Row,Row> edit,string addLabel) {
            var rows=Col();Action draw=null;
            draw=()=>{
                rows.Children.Clear();
                foreach(var item in items){
                    var line=new DockPanel();var actions=Bar();DockPanel.SetDock(actions,Dock.Right);Add(line,actions);
                    Add(actions,B(L("编辑"),()=>{var value=edit(item);if(value!=null){items[items.IndexOf(item)]=value;draw();}}),
                        B(L("移除"),()=>{items.Remove(item);draw();}));
                    Add(line,T(describe(item)));Add(rows,line);
                }
            };
            var add=B(addLabel,()=>{var item=edit(null);if(item!=null){items.Add(item);draw();}});add.HorizontalAlignment=HorizontalAlignment.Left;
            Add(host,rows,add);draw();
        }
        Row VisualSource(Window owner,Row current){
            current=current??new Row();var p=Col();var w=VisualDialog(owner,L("资料来源"),p,560,450);
            var title=Field(p,L("来源名称"),current.S("title"));var url=Field(p,L("链接"),current.S("url"));
            var note=Field(p,L("备注"),current.S("note"),true);note.MinHeight=75;Row result=null;
            VisualSubmit(w,p,L("确定"),()=>{
                Uri uri;if(url.Text.Trim()!=""&&(!Uri.TryCreate(url.Text.Trim(),UriKind.Absolute,out uri)||(uri.Scheme!="https"&&uri.Scheme!="http")))throw new InvalidOperationException(L("请输入完整的 HTTP 或 HTTPS 链接。"));
                if(string.IsNullOrWhiteSpace(title.Text+url.Text+note.Text))throw new InvalidOperationException(L("请输入来源。"));
                result=D("title",title.Text,"url",url.Text.Trim(),"note",note.Text);return Task.FromResult(true);
            });
            w.ShowDialog();return result;
        }
        Row VisualStageDraft(Window owner,Row parent,Row current){
            current=current??new Row();var p=Col();var cfg=VisualConfig("stage");var w=VisualDialog(owner,L("编辑")+VisualSchema.Child("levels").S(VisualNextStage(parent)),p,580);
            var fields=new Dictionary<string,TextBox>();fields["title"]=Field(p,L("名称"),current.S("title"));
            var type=VisualSelect(p,L("类型"),cfg.Child("forms"),current.S("form",parent.S("form")));
            foreach(string key in new[]{"premiere_on","venue","language","running_time","summary"})
                fields[key]=Field(p,cfg.Child("facts").S(key,"简介"),current.S(key),key=="summary");
            Row result=null;
            VisualSubmit(w,p,L("确定"),()=>{if(string.IsNullOrWhiteSpace(fields["title"].Text))throw new InvalidOperationException(L("请输入名称。"));
                result=D("form",type.SelectedValue);foreach(var field in fields)result[field.Key]=field.Value.Text;return Task.FromResult(true);
            });w.ShowDialog();return result;
        }
        void VisualEditImages(Window owner,StackPanel host,List<Row> items,Row cfg){
            var kinds=VisualImageKinds(cfg);var rows=Col();var note=T("",13,false,"Muted");Action draw=null;
            draw=()=>{
                rows.Children.Clear();
                for(int i=0;i<items.Count;i++){
                    int index=i;var row=items[i];var block=Col();var body=new DockPanel();
                    var src=row.S("src",row.S("data_url"));var thumb=VisualBitmap(src,220);
                    if(thumb!=null){
                        var preview=B("",()=>VisualViewer(owner,items,index,cfg));preview.Content=new Image{Source=thumb,Width=100,Height=85,Stretch=Stretch.Uniform};
                        NameControl(preview,L("查看原图"));DockPanel.SetDock(preview,Dock.Left);Add(body,preview);
                    }
                    var meta=Col();var kind=VisualSelect(meta,L("图片类型"),kinds,row.S("kind","photo"));
                    kind.SelectionChanged+=(s,e)=>row["kind"]=kind.SelectedValue;
                    var caption=Field(meta,L("图片说明"),row.S("caption"));caption.MaxLength=250;caption.TextChanged+=(s,e)=>row["caption"]=caption.Text;
                    Add(body,meta);Add(block,body);var actions=Bar();if(index==0)Add(actions,T(L("主图"),13,true));else {
                        Add(actions,B(L("设为主图"),()=>{items.RemoveAt(index);items.Insert(0,row);draw();}),B(L("上移"),()=>{items.RemoveAt(index);items.Insert(index-1,row);draw();}));
                    }
                    if(index+1<items.Count)Add(actions,B(L("下移"),()=>{items.RemoveAt(index);items.Insert(index+1,row);draw();}));
                    Add(actions,B(L("移除"),()=>{items.Remove(row);draw();}));Add(block,actions);Add(rows,Box(block));
                }
            };
            var add=B(L("添加图片"),()=>{
                var picker=new OpenFileDialog{Filter="图片 (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp",Multiselect=true};
                if(picker.ShowDialog(owner)!=true)return;
                try{
                    if(items.Count+picker.FileNames.Length>12)throw new InvalidOperationException(L("每个作品最多可以添加 12 张图片。"));
                    var added=new List<Row>();
                    foreach(string file in picker.FileNames){
                        if(new FileInfo(file).Length>8*1024*1024)throw new InvalidOperationException(L("图片不能超过 8 MB。"));
                        var ext=Path.GetExtension(file).ToLowerInvariant();
                        var mime=ext==".png"?"png":ext==".jpg"||ext==".jpeg"?"jpeg":ext==".webp"?"webp":null;
                        if(mime==null)throw new InvalidOperationException(L("请选择 PNG、JPEG 或 WebP 图片。"));
                        var data="data:image/"+mime+";base64,"+Convert.ToBase64String(File.ReadAllBytes(file));
                        var caption=Path.GetFileName(file);added.Add(D("data_url",data,"kind","photo","caption",caption.Substring(0,Math.Min(250,caption.Length))));
                    }
                    items.AddRange(added);note.Text="";draw();
                } catch(Exception ex){note.Text=ex.Message;}
            });
            add.HorizontalAlignment=HorizontalAlignment.Left;Add(host,add,note,rows);draw();
        }
    }
}