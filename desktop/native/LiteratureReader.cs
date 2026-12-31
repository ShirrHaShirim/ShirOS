using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Web.Script.Serialization;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        sealed class LitPassage {
            public Row Text,Section;
            readonly string[] paragraphs;
            readonly int[] starts;
            readonly List<int> pages=new List<int>{0};
            public readonly string Canonical;
            public TextBox View;
            int page;
            public LitPassage(Row text,Row section) {
                Text=text;Section=section;paragraphs=LitStrings(section,"paragraphs");starts=new int[paragraphs.Length];int pos=0;
                for(int i=0;i<paragraphs.Length;i++){starts[i]=pos;pos+=paragraphs[i].Length+2;}Canonical=String.Join("\n\n",paragraphs);
                while(pages[pages.Count-1]<Canonical.Length){int end=LitSliceEnd(Canonical,pages[pages.Count-1]);if(end==Canonical.Length)break;pages.Add(end);}
            }
            int Para(int pos){int i=Array.BinarySearch(starts,pos);return i<0?Math.Max(0,~i-1):i;}
            public string PageLabel {get{return (page+1)+" / "+pages.Count;}}
            public void Turn(int delta){page=Math.Max(0,Math.Min(pages.Count-1,page+delta));Paint();}
            public void Paint(){int start=pages[page],end=page+1==pages.Count?Canonical.Length:pages[page+1];View.Text=LitCr(Canonical.Substring(start,end-start));View.ScrollToHome();}
            int ToSource(int i){return pages[page]+LitLf(View.Text.Substring(0,Math.Min(View.Text.Length,Math.Max(0,i)))).Length;}
            int ToView(int i){int offset=pages[page];return LitCr(Canonical.Substring(offset,Math.Min(Canonical.Length-offset,Math.Max(0,i-offset)))).Length;}
            public Row Anchor(bool note){
                if(paragraphs.Length==0)throw new ArgumentException("本章没有正文。");int a=ToSource(View.SelectionStart),b=ToSource(View.SelectionStart+View.SelectionLength);
                int first=Para(a),last=Para(b);if(a>=starts[first]+paragraphs[first].Length){if(first+1<paragraphs.Length){first++;a=starts[first];}else a=starts[first]+Math.Max(0,paragraphs[first].Length-1);}
                if(a<Canonical.Length&&a>0&&Char.IsLowSurrogate(Canonical[a]))a--;
                if(!note)return D("text_id",Text.S("id"),"section_id",Section.S("id"),"paragraph_index",first,"text_offset",a-starts[first]);
                if(View.SelectionLength==0)throw new ArgumentException("请先选中要批注的文字。");
                if(last>first&&b==starts[last]){last--;b=starts[last]+paragraphs[last].Length;}else b=Math.Min(b,starts[last]+paragraphs[last].Length);
                if(b<Canonical.Length&&b>0&&Char.IsLowSurrogate(Canonical[b]))b++;
                if(b<=a||String.IsNullOrWhiteSpace(Canonical.Substring(a,b-a)))throw new ArgumentException("请选中正文中的文字。");
                return D("text_id",Text.S("id"),"section_id",Section.S("id"),"paragraph_index",first,"text_offset",a-starts[first],"end_paragraph_index",last,"end_offset",b-starts[last],"quote",Canonical.Substring(a,b-a));
            }
            public void Jump(Row anchor){
                int i=anchor.N("paragraph_index");if(i<0||i>=starts.Length)return;int a=starts[i]+Math.Min(paragraphs[i].Length,anchor.N("text_offset"));
                int pos=pages.BinarySearch(a);page=pos<0?Math.Max(0,~pos-1):pos;Paint();
                int b=a;if(anchor.ContainsKey("end_paragraph_index")){int j=anchor.N("end_paragraph_index");if(j>=i&&j<starts.Length)b=starts[j]+Math.Min(paragraphs[j].Length,anchor.N("end_offset"));}
                int start=ToView(a),end=Math.Min(View.Text.Length,ToView(Math.Min(b,page+1==pages.Count?Canonical.Length:pages[page+1])));
                View.Select(start,Math.Max(0,end-start));var target=View;
                target.Dispatcher.BeginInvoke(new Action(()=>{target.BringIntoView();target.Focus();int line=target.GetLineIndexFromCharacterIndex(start);if(line>=0)target.ScrollToLine(line);}),System.Windows.Threading.DispatcherPriority.Loaded);
            }
        }
        static string LitKey(string title){return Regex.Replace((title??"").Normalize(NormalizationForm.FormKC).ToLowerInvariant(),@"[\p{P}\p{Z}\s]","");}
        static Dictionary<string,string> LitAligned(List<Row> originals,List<Row> translations,Dictionary<string,string> manual){
            var mapping=new Dictionary<string,string>();var used=new HashSet<string>();
            foreach(var o in originals){string target;if(manual.TryGetValue(o.S("id"),out target)){mapping[o.S("id")]=translations.Any(x=>x.S("id")==target)&&used.Add(target)?target:"";}}
            var groups=translations.GroupBy(x=>LitKey(x.S("title"))).Where(g=>g.Count()==1).ToDictionary(g=>g.Key,g=>g.First().S("id"));
            foreach(var o in originals){string target;if(!mapping.ContainsKey(o.S("id"))&&groups.TryGetValue(LitKey(o.S("title")),out target)&&used.Add(target))mapping[o.S("id")]=target;}
            if(originals.Count==translations.Count)for(int i=0;i<originals.Count;i++){var id=originals[i].S("id");var match=translations[i].S("id");if(!mapping.ContainsKey(id)&&used.Add(match))mapping[id]=match;}
            return mapping;
        }
        string LitAlignmentFile(Row w,Row original,Row translation){return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ShirOS","Literature",w.S("id")+"_"+original.S("id")+"_"+original.N("revision")+"_"+translation.S("id")+"_"+translation.N("revision")+".json");}
        static Dictionary<string,string> LitReadAlignment(string path){
            if(File.Exists(path)){try{return new JavaScriptSerializer().Deserialize<Dictionary<string,string>>(File.ReadAllText(path))??new Dictionary<string,string>();}catch(ArgumentException){}catch(IOException){}}
            return new Dictionary<string,string>();
        }
        bool LitAlign(Row w,Row original,Row translation){
            var p=Col();var win=Modal(L("章节对应"),p,640,590);var a=original.Rows("sections");var b=translation.Rows("sections");var file=LitAlignmentFile(w,original,translation);var map=LitAligned(a,b,LitReadAlignment(file));var inputs=new List<ComboBox>();
            foreach(var s in a){string target;map.TryGetValue(s.S("id"),out target);var box=LitChoose(new[]{"无对应章节"}.Concat(b.Select(x=>x.S("title"))),b.FindIndex(x=>x.S("id")==target)+1);Add(p,T(s.S("title")),box);inputs.Add(box);}
            Add(p,B(L("应用"),()=>Run(async()=>{var next=new Dictionary<string,string>();var used=new HashSet<string>();for(int i=0;i<a.Count;i++){int j=inputs[i].SelectedIndex-1;string id=j<0?"":b[j].S("id");if(id!=""&&!used.Add(id))throw new ArgumentException(L("同一译文章节只能对应一次。"));next[a[i].S("id")]=id;}
                Directory.CreateDirectory(Path.GetDirectoryName(file));string temp=file+"."+Guid.NewGuid().ToString("N")+".tmp";try{File.WriteAllText(temp,new JavaScriptSerializer().Serialize(next));if(File.Exists(file))File.Replace(temp,file,null);else File.Move(temp,file);}finally{if(File.Exists(temp))File.Delete(temp);}win.DialogResult=true;await System.Threading.Tasks.Task.FromResult(0);}),true));return win.ShowDialog()==true;
        }
        void LitAnnotation(Row w,Row old,Row anchor){
            var p=Col();var dialog=Modal(old==null?L("添加批注"):L("编辑批注"),p,630,530);var data=anchor??D();if(old!=null)data["annotation_id"]=old.S("id");
            Add(p,T((anchor??old).S("quote"),16));var note=Field(p,L("批注内容"),old==null?"":old.S("content"),true);
            LitSave(p,dialog,async()=>{if(note.Text.Trim()=="")throw new ArgumentException(L("请填写批注。"));data["content"]=note.Text;data["annotation_source"]="human";await LitWrite("annotation-save",w,data);});
            if(dialog.ShowDialog()==true)Reload();
        }
        FrameworkElement LitReader(Route r,Row w,bool edit,bool chapterEdit){
            var texts=w.Rows("texts");var initial=w.Rows("bookmarks").FirstOrDefault(x=>x.S("id")==r.Day);if(initial==null&&r.Day=="resume")initial=w.Child("bookmark");
            var first=initial!=null?texts.FirstOrDefault(x=>x.S("id")==initial.S("text_id")):null;first=first??texts.FirstOrDefault(x=>x.S("kind")=="translation")??texts.First();
            var p=Col();var top=Bar();var choose=LitChoose(texts.Select(LitName),texts.IndexOf(first));NameControl(choose,L("阅读版本"));
            var other=LitChoose(new[]{"单栏阅读"});NameControl(other,L("对照版本"));var chapters=new ComboBox{MinWidth=130,MaxWidth=360,Margin=new Thickness(0,3,7,5)};NameControl(chapters,L("章节"));
            var grid=new Grid();var tools=Bar();var after=Col();Add(p,Heading(L("阅读")),top,tools,grid,after);Add(top,choose,other,chapters);
            var options=new List<Row>();List<Row> secs=null;Row current=first;LitPassage focused=null;bool updating=false;double font=19;
            Action<Row> locate=null;Action draw=null;Action change=null;var visible=new List<LitPassage>();
            Action<Row,Row,int> pane=(edition,section,column)=>{
                var block=Col();Grid.SetColumn(block,column);Add(grid,block);if(section==null){Add(block,T(L("此版本没有对应章节。"),14,false,"Muted"));return;}
                var part=new LitPassage(edition,section);visible.Add(part);if(column==0)focused=part;
                var view=new TextBox{IsReadOnly=true,TextWrapping=TextWrapping.Wrap,AcceptsReturn=true,IsUndoEnabled=false,FontFamily=new FontFamily("Georgia, Microsoft YaHei UI"),FontSize=font,
                    Padding=new Thickness(15,10,15,10),BorderThickness=new Thickness(0),Height=370,VerticalScrollBarVisibility=ScrollBarVisibility.Auto,Margin=new Thickness(2,0,2,0)};
                view.SetResourceReference(TextBox.BackgroundProperty,"Paper");view.SetResourceReference(TextBox.ForegroundProperty,"Ink");NameControl(view,LitName(edition)+" · "+section.S("title"));part.View=view;
                view.GotKeyboardFocus+=(s,e)=>focused=part;var line=Bar();var number=T("",12,false,"Muted");Action<int> turn=d=>{part.Turn(d);number.Text=part.PageLabel;focused=part;};
                Add(block,T(LitName(edition)+" · "+section.S("title"),13,true,"Muted"),view,line);Add(line,B(L("上一段"),()=>turn(-1)),number,B(L("下一段"),()=>turn(1)));part.Paint();number.Text=part.PageLabel;
            };
            draw=()=>{if(updating||chapters.SelectedIndex<0)return;var section=secs[chapters.SelectedIndex];visible.Clear();grid.Children.Clear();grid.ColumnDefinitions.Clear();grid.ColumnDefinitions.Add(new ColumnDefinition());pane(current,section,0);
                int j=other.SelectedIndex-1;if(j>=0&&j<options.Count){var comparison=options[j];grid.ColumnDefinitions.Add(new ColumnDefinition());var original=current.S("kind")=="original"?current:comparison;var translation=original==current?comparison:current;
                    var map=LitAligned(original.Rows("sections"),translation.Rows("sections"),LitReadAlignment(LitAlignmentFile(w,original,translation)));string target;
                    if(current==original)map.TryGetValue(section.S("id"),out target);else target=map.FirstOrDefault(k=>k.Value==section.S("id")).Key;
                    pane(comparison,comparison.Rows("sections").FirstOrDefault(x=>x.S("id")==target),1);}};
            change=()=>{updating=true;current=texts[choose.SelectedIndex];secs=current.Rows("sections");options=texts.Where(x=>x.S("kind")!=current.S("kind")).ToList();
                other.ItemsSource=new[]{"单栏阅读"}.Concat(options.Select(x=>"对照 · "+LitName(x))).ToArray();other.SelectedIndex=0;other.IsEnabled=options.Count>0;
                chapters.ItemsSource=secs.Select((x,i)=>(i+1)+"　"+x.S("title")).ToArray();chapters.SelectedIndex=secs.Count>0?0:-1;updating=false;draw();};
            locate=row=>{int i=texts.FindIndex(x=>x.S("id")==row.S("text_id"));if(i<0)return;choose.SelectedIndex=i;int j=secs.FindIndex(x=>x.S("id")==row.S("section_id"));if(j<0)return;chapters.SelectedIndex=j;if(focused!=null){var part=visible[0];part.Jump(row);}};
            choose.SelectionChanged+=(s,e)=>{if(!updating&&choose.SelectedIndex>=0)change();};other.SelectionChanged+=(s,e)=>draw();chapters.SelectionChanged+=(s,e)=>draw();
            Add(tools,B(L("上一章"),()=>{if(chapters.SelectedIndex>0)chapters.SelectedIndex--;}),B(L("下一章"),()=>{if(chapters.SelectedIndex+1<secs.Count)chapters.SelectedIndex++;}),
                B(L("字号 −"),()=>{font=Math.Max(13,font-1);foreach(var part in visible)part.View.FontSize=font;}),B(L("字号 +"),()=>{font=Math.Min(38,font+1);foreach(var part in visible)part.View.FontSize=font;}));
            var align=B(L("章节对应"),()=>{int j=other.SelectedIndex-1;if(j<0)return;var second=options[j];if(LitAlign(w,current.S("kind")=="original"?current:second,current.S("kind")=="translation"?current:second))draw();});Add(tools,align);align.IsEnabled=false;other.SelectionChanged+=(s,e)=>align.IsEnabled=other.SelectedIndex>0;
            if(edit){Add(tools,B(L("在此加书签"),()=>Run(async()=>{if(focused==null)return;var anchor=focused.Anchor(false);await LitWrite("progress",w,anchor);Reload();})),B(L("批注所选文字"),()=>Run(async()=>{if(focused!=null)LitAnnotation(w,null,focused.Anchor(true));await System.Threading.Tasks.Task.FromResult(0);})));
                if(chapterEdit)Add(tools,B(L("编辑本版本"),()=>LitText(w,current)));}
            if(w.Rows("bookmarks").Any()){Add(after,Heading(L("书签")));foreach(var mark in w.Rows("bookmarks")){var row=Bar();var edition=texts.FirstOrDefault(x=>x.S("id")==mark.S("text_id"));if(edition==null)continue;var section=edition.Rows("sections").FirstOrDefault(x=>x.S("id")==mark.S("section_id"));if(section==null)continue;
                    var paras=LitStrings(section,"paragraphs");int i=mark.N("paragraph_index");string q=i<paras.Length?paras[i].Substring(Math.Min(paras[i].Length,mark.N("text_offset"))):"";
                    Add(row,B(section.S("title")+" · "+LitName(edition),()=>locate(mark)),T(q.Length>48?q.Substring(0,48)+"…":q,13,false,"Muted"));
                    if(edit)LitAction(row,L("移除书签"),"bookmark-clear",w,D("bookmark_id",mark.S("id")));Add(after,row);}}
            if(w.Rows("annotations").Any()){Add(after,Heading(L("批注")));foreach(var note in w.Rows("annotations")){var card=Col();var op=Bar();bool stale=LitFlag(note,"stale");var quote=T(note.S("quote"),14,false,"Muted");Add(card,quote,T(note.S("content")),op);
                if(stale)Add(op,T(L("原文已修改"),12,false,"Muted"));else Add(op,B(L("定位"),()=>locate(note)));if(note.S("source")=="ai")Add(op,T("AI · "+note.S("model"),12,false,"Muted"));
                if(edit){Add(op,B(L("编辑"),()=>LitAnnotation(w,note,null)),B(L("重新定位到选区"),()=>Run(async()=>{if(focused!=null)LitAnnotation(w,note,focused.Anchor(true));await System.Threading.Tasks.Task.FromResult(0);})),B(L("删除批注"),()=>Run(async()=>{if(!Confirm(L("删除此批注？"),L("批注")))return;await LitWrite("annotation-delete",w,D("annotation_id",note.S("id")));Reload();})));}Add(after,Box(card));}}
            change();if(initial!=null&&initial.S("id")!="")locate(initial);return p;
        }
    }
}