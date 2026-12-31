using System;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string[] LitSplit(string text){return text.Split(new[]{',','，','\n','；',';'},StringSplitOptions.RemoveEmptyEntries).Select(x=>x.Trim()).Where(x=>x!="").Distinct().ToArray();}
        Func<string[]> LitChecks(Panel p,string[] keys,string[] names,string[] initial){
            var group=Bar();var boxes=new List<CheckBox>();
            for(int i=0;i<keys.Length;i++){var c=new CheckBox{Content=names[i],IsChecked=initial.Contains(keys[i]),Margin=new Thickness(0,5,14,6)};c.SetResourceReference(CheckBox.ForegroundProperty,"Ink");Add(group,c);boxes.Add(c);}Add(p,group);
            return ()=>initial.Where(x=>Array.IndexOf(keys,x)>=0&&boxes[Array.IndexOf(keys,x)].IsChecked==true).Concat(keys.Where((k,i)=>boxes[i].IsChecked==true&&!initial.Contains(k))).ToArray();
        }
        Func<string[]> LitPicker(StackPanel p,string title,IEnumerable<Row> initial,bool members=false,bool single=false){
            var selected=initial.Where(x=>x.S("id")!="").ToList();var chips=Bar();var controls=Bar();
            Add(p,T(title,14,true),chips,controls);Action paint=()=>{chips.Children.Clear();foreach(var row in selected.ToArray()){
                var b=B(row.S("title")+"  ×",()=>{});b.ToolTip=L("移除 ")+row.S("title");b.Click+=(s,e)=>{selected.Remove(row);chips.Children.Remove(b);};Add(chips,b);}};
            Action<Row> add=row=>{if(selected.Any(x=>x.S("id")==row.S("id")))return;if(single)selected.Clear();selected.Add(row);paint();};paint();
            Add(controls,B(L("选择")+title,()=>{
                var body=Col();var win=Modal(L("选择")+title,body,510,540);var query=Field(body,L("搜索名称"));var list=new ListBox{DisplayMemberPath="Title",Height=275,Margin=new Thickness(0,8,0,5)};
                var bar=Bar();var results=new List<Row>();int offset=0,total=0,sequence=0;var label=T("",12,false,"Muted");
                Func<Task> load=async()=>{int ticket=++sequence;var args=D("query",query.Text.Trim(),"limit",30,"offset",offset);if(members){args["kind"]="work";args["include_members"]=true;}else if(query.Text.Trim()=="")args["domain"]="literature";
                    var data=await LitCall(members?"list":"people",args,CancellationToken.None);if(ticket!=sequence||!win.IsVisible)return;results=data.Rows();total=data.N("total");list.ItemsSource=null;list.DisplayMemberPath="";list.ItemsSource=results.Select(x=>x.S("title")).ToList();label.Text=total==0?"没有匹配项":(offset+1)+"–"+Math.Min(offset+30,total)+" / "+total;};
                Action search=()=>{offset=0;Run(load);};Action choose=()=>{int n=list.SelectedIndex;if(n>=0&&n<results.Count){add(results[n]);win.DialogResult=true;}};
                query.KeyDown+=(s,e)=>{if(e.Key==System.Windows.Input.Key.Enter)search();};list.MouseDoubleClick+=(s,e)=>choose();
                Add(bar,B(L("搜索"),search),B(L("上一页"),()=>{if(offset>=30){offset-=30;Run(load);}}),B(L("下一页"),()=>{if(offset+30<total){offset+=30;Run(load);}}),label);Add(body,bar,list,B(L("选取"),choose,true));win.Loaded+=(s,e)=>Run(load);win.ShowDialog();}));
            if(!members)Add(controls,B(L("新建人物"),()=>{var form=Col();var dialog=Modal(L("新建人物"),form);var name=Field(form,L("姓名"));var bio=Field(form,L("简介"),"",true);
                LitSave(form,dialog,async()=>{if(name.Text.Trim()=="")throw new ArgumentException(L("请填写姓名。"));var result=await service.Get("art/people/save",D("title",name.Text.Trim(),"description",bio.Text,"kind","person","domain","literature"),CancellationToken.None);
                    if(LitFlag(result,"review_required"))Info("已提交审核。");else add(result.Child("item"));});dialog.ShowDialog();}));
            return ()=>selected.Select(x=>x.S("id")).ToArray();
        }
        void LitMetadata(Row existing,bool collection){
            var w=existing??new Row();var p=Col();var win=Modal((existing==null?L("新建"):L("编辑"))+(collection?L("作品集"):L("作品")),p,730,720);
            var title=Field(p,collection?L("作品集名称"):L("作品名称"),w.S("title"));
            var payload=D("kind",collection?"collection":"work");
            Func<string[]> authors=null,forms=null,members=null;TextBox languages=null,tags=null,themes=null;var widgets=new Dictionary<string,TextBox>();
            if(collection)members=LitPicker(p,L("收录作品"),w.Rows("members"),true);
            else{widgets["original_title"]=Field(p,L("原名"),w.S("original_title"));authors=LitPicker(p,L("作者"),w.Rows("authors"));Add(p,T(L("文学形式"),14,true));forms=LitChecks(p,LitForms,LitFormNames,existing==null?new[]{"essay"}:LitStrings(w,"forms"));
                languages=Field(p,L("原作语言（可用逗号分隔）"),existing==null?"zh":String.Join("，",LitStrings(w,"languages")));widgets["year"]=Field(p,L("创作时间"),w.S("year"));}
            foreach(var f in new[]{new[]{"summary","简介"},new[]{"work_information","作品资料"},new[]{"background","创作背景"},new[]{"personal_notes","个人笔记"}}){
                var input=Field(p,f[1],w.S(f[0]),true);input.MinHeight=65;input.Height=80;widgets[f[0]]=input;}
            themes=Field(p,L("主题（可用逗号分隔）"),String.Join("，",LitStrings(w,"themes")));tags=Field(p,L("标签（可用逗号分隔）"),String.Join("，",LitStrings(w,"tags")));
            var sources=new List<Tuple<TextBox,TextBox>>();var refs=Col();Add(p,Heading(L("资料来源")),refs);
            Action<Row> source=item=>{var block=Col();var st=Field(block,L("来源名称"),item.S("title"));var note=Field(block,L("说明"),item.S("note"),true);note.MinHeight=40;note.Height=55;var pair=Tuple.Create(st,note);sources.Add(pair);
                Add(block,B(L("移除此来源"),()=>{sources.Remove(pair);refs.Children.Remove(block);}));Add(refs,block);};foreach(var entry in w.Rows("sources"))source(entry);Add(p,B(L("添加来源"),()=>source(new Row())));
            Row created=null;LitSave(p,win,async()=>{payload["title"]=title.Text.Trim();if(title.Text.Trim()=="")throw new ArgumentException(L("请填写名称。"));
                if(collection)payload["member_ids"]=members();else{payload["author_ids"]=authors();payload["forms"]=forms();payload["languages"]=LitSplit(languages.Text);if(forms().Length==0||LitSplit(languages.Text).Length==0)throw new ArgumentException(L("请选择文学形式，并填写语言。"));}
                foreach(var kv in widgets)payload[kv.Key]=kv.Value.Text;payload["tags"]=LitSplit(tags.Text);payload["themes"]=LitSplit(themes.Text);
                payload["sources"]=sources.Select(x=>D("title",x.Item1.Text,"note",x.Item2.Text)).ToList();
                var result=await LitWrite(existing==null?"create":"metadata-save",existing,payload);if(existing==null&&!LitFlag(result,"review_required"))created=result.Child("item");
            });if(win.ShowDialog()==true){if(created!=null&&created.S("id")!="")Go(LitDetailRoute(created));else Reload();}
        }
        sealed class LitDraft {
            public string Id,Title,Body,OldTitle,OldBody;
            public LitDraft(string title,string body,string id=null){Id=id;OldTitle=Title=title;OldBody=Body=body;}
        }
        static List<LitDraft> LitParse(string value){
            var sections=new List<LitDraft>();var lines=new List<string>();string title="正文";
            Action flush=()=>{while(lines.Count>0&&String.IsNullOrWhiteSpace(lines[lines.Count-1]))lines.RemoveAt(lines.Count-1);if(lines.Count>0)sections.Add(new LitDraft(title,String.Join("\n",lines)));lines.Clear();};
            foreach(string line in LitLf(value).Split('\n')){var match=System.Text.RegularExpressions.Regex.Match(line,@"^#{1,3}\s+(.+)$");
                if(match.Success){flush();title=match.Groups[1].Value.Trim();}else if(lines.Count>0||!String.IsNullOrWhiteSpace(line))lines.Add(line);}flush();return sections;
        }
        static string LitLf(string text){return (text??"").Replace("\r\n","\n").Replace('\r','\n');}
        static string LitCr(string text){return LitLf(text).Replace("\n","\r\n");}
        static string LitExport(IEnumerable<LitDraft> sections){return String.Join("\n\n",sections.Select(c=>"# "+c.Title+"\n\n"+c.Body));}
        static int LitSliceEnd(string value,int start) {
            int end=Math.Min(start+6000,value.Length);if(end==value.Length)return end;
            int split=value.LastIndexOf('\n',end-1,Math.Min(1500,end-start));if(split>=start)return split+1;
            return Char.IsLowSurrogate(value[end])&&Char.IsHighSurrogate(value[end-1])?end-1:end;
        }
        static string LitDecode(string path,int encoding){
            byte[] bytes=File.ReadAllBytes(path);Encoding decoder=encoding==1?new UTF8Encoding(false,true):encoding==2?Encoding.GetEncoding(54936):encoding==3?new UnicodeEncoding(false,true,true):encoding==4?new UnicodeEncoding(true,true,true):null;
            if(decoder==null){if(bytes.Length>=2&&bytes[0]==255&&bytes[1]==254)decoder=Encoding.Unicode;else if(bytes.Length>=2&&bytes[0]==254&&bytes[1]==255)decoder=Encoding.BigEndianUnicode;else{try{return new UTF8Encoding(false,true).GetString(bytes).TrimStart('\uFEFF');}catch(DecoderFallbackException){decoder=Encoding.GetEncoding(54936,EncoderFallback.ExceptionFallback,DecoderFallback.ExceptionFallback);}}}
            return decoder.GetString(bytes).TrimStart('\uFEFF');
        }
        void LitText(Row w,Row edition){
            bool replacing=edition==null;var chapters=edition==null?new List<LitDraft>():edition.Rows("sections").Select(x=>new LitDraft(x.S("title"),String.Join("\n\n",LitStrings(x,"paragraphs")),x.S("id"))).ToList();
            if(chapters.Count==0)chapters.Add(new LitDraft("正文",""));
            var p=Col();var win=Modal(edition==null?L("添加正文版本"):L("编辑正文 · ")+LitName(edition),p,800,760);
            var kinds=new[]{"original","translation"};int kind=edition==null?(w.Rows("texts").Any(t=>t.S("kind")=="original")?1:0):Array.IndexOf(kinds,edition.S("kind"));
            var type=LitChoose(new[]{"原文","译文"},kind);type.IsEnabled=edition==null&&!w.Rows("texts").Any(t=>t.S("kind")=="original");Add(p,T(L("版本"),14,true),type);
            var lang=Field(p,L("语言"),edition==null?(kind==0?w.S("language","zh"):"zh"):edition.S("language"));var trans=Col();Add(p,trans);
            var translator=LitPicker(trans,L("译者"),edition==null?new Row[0]:new[]{edition.Child("translator")},false,true);
            Action showTranslator=()=>trans.Visibility=type.SelectedIndex==1?Visibility.Visible:Visibility.Collapsed;showTranslator();type.SelectionChanged+=(s,e)=>showTranslator();
            var actions=Bar();var codec=LitChoose(new[]{"自动识别编码","UTF-8","GB18030 / GBK","UTF-16 LE","UTF-16 BE"});Add(actions,codec);Add(p,actions);
            var chapter=new ComboBox{Margin=new Thickness(0,5,0,5)};NameControl(chapter,L("编辑章节"));Add(p,T(L("章节"),14,true),chapter);var controls=Bar();Add(p,controls);
            var title=Field(p,L("章节标题"));var body=Field(p,L("正文"),"",true);body.Height=225;var nav=Bar();Add(p,nav);var meter=T("",12,false,"Muted");
            int index=0,start=0,span=0;bool refreshing=false;var pageStarts=new Stack<int>();
            Action commit=()=>{var c=chapters[index];c.Title=title.Text;c.Body=c.Body.Substring(0,start)+LitLf(body.Text)+c.Body.Substring(start+span);span=LitLf(body.Text).Length;};
            Action render=()=>{var c=chapters[index];int end=LitSliceEnd(c.Body,start);span=end-start;title.Text=c.Title;body.Text=LitCr(c.Body.Substring(start,span));meter.Text=(start+Math.Min(span,1))+"–"+end+" / "+c.Body.Length;};
            Action refresh=()=>{refreshing=true;chapter.ItemsSource=null;chapter.ItemsSource=chapters.Select((c,i)=>(i+1)+"　"+c.Title).ToArray();chapter.SelectedIndex=index;refreshing=false;start=0;pageStarts.Clear();render();};
            chapter.SelectionChanged+=(s,e)=>{if(refreshing||chapter.SelectedIndex<0)return;commit();index=chapter.SelectedIndex;refresh();};
            Add(nav,B(L("上一段"),()=>{if(pageStarts.Count==0)return;commit();start=pageStarts.Pop();render();}),B(L("下一段"),()=>{commit();if(start+span>=chapters[index].Body.Length)return;pageStarts.Push(start);start+=span;render();}),meter);
            Add(controls,B(L("新增章节"),()=>{commit();chapters.Add(new LitDraft("新章节",""));index=chapters.Count-1;replacing=true;refresh();}),B(L("移除本章"),()=>{if(chapters.Count==1||!Confirm(L("从当前草稿移除本章？"),L("章节")))return;chapters.RemoveAt(index);index=Math.Min(index,chapters.Count-1);replacing=true;refresh();}));
            Add(actions,B(L("导入文件"),()=>Run(async()=>{var open=new OpenFileDialog{Filter="文本或 Markdown|*.txt;*.md;*.markdown"};if(open.ShowDialog(win)!=true)return;int enc=codec.SelectedIndex;
                if(new FileInfo(open.FileName).Length>40000004)throw new ArgumentException(L("文件超过版本的字符限制。"));var next=await Task.Run(()=>LitParse(LitDecode(open.FileName,enc)));
                if(next.Count==0)throw new ArgumentException(L("文件中没有正文。"));if(next.Sum(c=>(long)c.Body.Length)>10000000)throw new ArgumentException(L("正文超过 1,000 万字符。"));
                commit();if(chapters.Any(c=>c.Body.Trim()!="")&&!Confirm(L("以文件内容替换当前草稿？"),L("导入文件")))return;chapters=next;index=0;replacing=true;refresh();})),
                B(L("导出全文"),()=>Run(async()=>{commit();var save=new SaveFileDialog{Filter="Markdown|*.md|文本文件|*.txt",FileName=String.Concat(w.S("title").Split(Path.GetInvalidFileNameChars()))+".md"};if(save.ShowDialog(win)==true){var text=LitExport(chapters);await Task.Run(()=>File.WriteAllText(save.FileName,text,new UTF8Encoding(true)));}})));
            refresh();LitSave(p,win,async()=>{commit();if(chapters.Any(c=>String.IsNullOrWhiteSpace(c.Title)||String.IsNullOrWhiteSpace(c.Body)))throw new ArgumentException(L("请填写每一章的标题和正文。"));
                if(lang.Text.Trim()=="")throw new ArgumentException(L("请填写语言。"));var args=D("language",lang.Text.Trim(),"kind",kinds[type.SelectedIndex]);
                if(type.SelectedIndex==1){if(translator().Length==0)throw new ArgumentException(L("请选择译者。"));args["translator_id"]=translator()[0];}
                if(edition!=null)args["text_id"]=edition.S("id");if(replacing){if(edition!=null&&!Confirm(L("替换全文会清除这个版本的书签，已有批注会标记为需要重新定位。继续保存？"),L("替换正文")))throw new OperationCanceledException();args["body"]=LitExport(chapters);await LitWrite("text-save",w,args);}
                else{var patches=new List<Row>();foreach(var c in chapters.Where(c=>c.Body!=c.OldBody||c.Title!=c.OldTitle)){var patch=D("section_id",c.Id);if(c.Title!=c.OldTitle)patch["title"]=c.Title;if(c.Body!=c.OldBody)patch["edits"]=new[]{LitDelta(c.OldBody,c.Body)};patches.Add(patch);}
                    if(patches.Count==0&&lang.Text.Trim()==edition.S("language")&&(type.SelectedIndex==0||translator()[0]==edition.Child("translator").S("id")))return;
                    args["chapters"]=patches;await LitWrite("text-chapters-save",w,args);}
            });if(win.ShowDialog()==true)Reload();
        }
        static Row LitDelta(string before,string after){
            int start=0;while(start<before.Length&&start<after.Length&&before[start]==after[start])start++;
            if(start>0&&start<before.Length&&Char.IsLowSurrogate(before[start]))start--;
            int a=before.Length,b=after.Length;while(a>start&&b>start&&before[a-1]==after[b-1]){a--;b--;}
            if(a<before.Length&&Char.IsLowSurrogate(before[a])){a++;b++;}
            return D("start",start,"end",a,"body",after.Substring(start,b-start));
        }
    }
}