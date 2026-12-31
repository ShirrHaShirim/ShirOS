using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        async Task<FrameworkElement> JournalArchive(Route r,CancellationToken ct) {
            bool people=r.Kind=="person_note",logs=r.Kind=="logs",ai=r.Kind=="ai_diary";
            var data=await service.Get(logs?"operational-logs":"library",JournalQuery(r.Kind,r.Day,r.Query,r.Offset,PageSize,r.Filter),ct);
            var page=Col();Add(page,PersonalTabs());
            var counter=T(data.N("total")+(people?L(" 份档案"):logs?L(" 份报告"):L(" 篇日记")),13,false,"Muted");
            counter.VerticalAlignment=VerticalAlignment.Center;
            Add(page,JournalLine(Heading(ArchiveName(r.Kind)),counter));
            var tools=Search(r,people?L("按称呼、别名或往来内容搜索…"):logs?L("搜索报告标题与全文…"):L("搜索日记标题与全文…"));
            if(people)Add(tools,B(L("新建人物档案"),()=>JournalPersonEditor(null,null,false),true));
            else if(ai)Add(tools,B(L("每日总结任务"),JournalTaskPrompt));
            else Add(tools,B(logs?L("新建工作报告"):L("写日记"),()=>JournalCompose(r.Kind,r.Day),true));
            if(r.Day!="")Add(tools,B(r.Day+"  ×",()=>{var n=r.Copy();n.Day="";n.Offset=0;Replace(n);}));
            Add(page,tools);
            if(people||logs) {
                var filters=Bar();var keys=people?new[]{""}.Concat(JournalProfile.Relations).ToArray():journalLogKeys;
                var labels=people?new[]{L("全部关系")}.Concat(UiLabels(JournalProfile.Relations)).ToArray():journalLogNames;
                for(int i=0;i<keys.Length;i++) {
                    string filter=keys[i];
                    Add(filters,B(labels[i],()=>{var n=r.Copy();n.Offset=0;n.Filter=filter;Replace(n);},r.Filter==filter));
                }
                Add(page,filters);
            }
            var rows=data.Rows();
            if(rows.Count==0)Add(page,Box(T(people?(r.Filter==""?L("还没有人物档案"):L("这个分类还没有人物档案")):logs?L("没有符合条件的工作报告"):L("没有符合条件的日记"),15,false,"Muted")));
            else if(people) {
                var cards=Cards(page,238);
                foreach(var row in rows) {
                    string name=JournalTopic(row.S("title"));
                    string relation,aliases;
                    JournalProfile.Header(row.S("text"),out relation,out aliases);
                    var card=Tile(name,relation+(aliases==""?"":"  ·  "+aliases),()=>JournalOpen(row,r.Kind));Add(cards,card);
                }
            } else if(logs) {
                foreach(var row in rows) {
                    var title=row.S("title");var date=row.S("added_at",row.S("created_at",row.S("observed_at")));
                    if(date.Length>10)date=date.Substring(0,10);
                    var copy=Col();Add(copy,T(JournalTopic(title),16,true));
                    var excerpt=T(JournalPreview(row.S("text")),13,false,"Muted");excerpt.MaxHeight=44;excerpt.TextTrimming=TextTrimming.CharacterEllipsis;Add(copy,excerpt);
                    var dateLabel=T(date,12,false,"Muted");dateLabel.Margin=new Thickness(12,0,0,0);
                    var b=JournalButton(title,JournalLine(copy,dateLabel),()=>JournalOpen(row,r.Kind));b.Padding=new Thickness(5,12,5,12);
                    var border=new Border{Child=b,BorderThickness=new Thickness(0,1,0,0)};border.SetResourceReference(Border.BorderBrushProperty,"Line");Add(page,border);
                }
            } else foreach(var row in rows)Add(page,JournalDiaryRow(row,r.Kind));
            Pager(page,r,data.N("total"),PageSize);return page;
        }
        void JournalTaskPrompt() {
            const string prompt="按北京时间总结当天我和 AI 的工作与对话。先读取 ShirOS 工作报告和已归档对话，以及你当前有权限访问的当天聊天。只写能从来源确认的进展、决定与待办，附上来源标题和 ShirOS ID。不要转录隐私细节或编造未见到的对话。如果没有当天可核对的资料，不创建记录。用 knowledge_query(action='ai-diaries', payload={query:当天日期}) 检查当天是否已有条目。标题使用「个人｜YYYY-MM-DD｜AI日记」。首次用 propose_memory 保存，后续更新须先 fetch 并按当前修订编辑同一条。检查保存结果。";
            var p=Col();Add(p,Heading(L("每日总结任务")),T(L("在 ChatGPT 或 Codex 的任务设置中选择每日运行时间，并使用下面的提示词。生成的条目会显示在 AI 日记中。")));
            var field=Field(p,L("任务提示词"),prompt,true);field.IsReadOnly=true;
            var w=Modal(L("每日总结任务"),p,610,490);var actions=Bar();Button copy=null;
            copy=B(L("复制任务提示词"),()=>{
                try{Clipboard.SetText(prompt);copy.Content=L("已复制");}catch(System.Runtime.InteropServices.COMException){field.Focus();field.SelectAll();}
            });
            Add(actions,copy,B(L("关闭"),()=>w.Close()));Add(p,actions);w.ShowDialog();
        }
        static bool JournalBadTitle(string value) {
            return Regex.IsMatch(value.Normalize(NormalizationForm.FormKC),@"[|｜/\\\r\n]");
        }
        static string JournalDate(DateTime? value) {
            return value.HasValue?value.Value.ToString("yyyy-MM-dd",CultureInfo.InvariantCulture):"";
        }
        DatePicker JournalPickDate(StackPanel p,string label,string initial) {
            var l=T(label,13,true);l.Margin=new Thickness(0,10,0,4);
            var picker=new DatePicker{MinHeight=32,Language=System.Windows.Markup.XmlLanguage.GetLanguage(UiCulture.IetfLanguageTag),SelectedDateFormat=DatePickerFormat.Short};
            DateTime value;if(DateTime.TryParseExact(initial,"yyyy-MM-dd",CultureInfo.InvariantCulture,DateTimeStyles.None,out value))picker.SelectedDate=value;
            NameControl(picker,label);Add(p,l,picker);return picker;
        }
        static Action JournalCommit(Window w,StackPanel form,TextBlock status,Func<Task<Row>> send,Action<Row> done) {
            bool busy=false;
            w.Closing+=(s,e)=>{if(busy)e.Cancel=true;};
            return async ()=>{
                if(busy)return;
                Row result;
                try {
                    status.Text="";busy=true;form.IsEnabled=false;
                    result=await send();
                    bool pending=result.S("status")=="pending" || result.S("review_required")=="True";
                    if(!pending && result.S("status")!="approved" && result.S("edited")!="True")
                        throw new InvalidOperationException(L("服务未确认保存结果。"));
                } catch(Exception ex) {status.Text=ex.Message;return;}
                finally{busy=false;form.IsEnabled=true;}
                w.Close();done(result);
            };
        }
        void JournalAfterSave(Row result,string kind,string oldId="") {
            if(result.S("status")=="pending" || result.S("review_required")=="True"){Info("已提交待审。");Reload();return;}
            string id=result.S("memory_id",oldId);
            if(String.IsNullOrEmpty(id)){JournalGoto(kind);return;}
            if(kind=="person_note")Go(new Route("archive",kind,id,ArchiveName(kind)));
            else Go(new Route("record","",id,ArchiveName(kind)){Filter="personal"});
        }
        void JournalCompose(string kind,string day) {
            bool diary=kind=="diary";
            var p=Col();var name=diary?"写日记":"新建工作报告";
            Add(p,Heading(name));
            var date=diary?JournalPickDate(p,L("日记日期"),day==""?JournalDate(DateTime.Today):day):null;
            var title=Field(p,diary?L("标题（可选）"):L("标题"));title.MaxLength=diary?160:180;
            var bodyInput=Field(p,L("正文"),"",true);bodyInput.MaxLength=100000;bodyInput.Height=220;
            var status=T("",13,false,"Muted");var actions=Bar();Add(p,status,actions);
            var w=Modal(name,p,670,diary?620:540);
            Add(actions,B(L("保存"),JournalCommit(w,p,status,async ()=>{
                string subject=title.Text.Trim();
                if(diary) {
                    string key=JournalDate(date.SelectedDate);
                    if(key=="")throw new InvalidOperationException(L("请选择日记日期。"));
                    subject=(key+" "+subject).Trim();
                }
                if(subject=="" || JournalBadTitle(subject))throw new InvalidOperationException(L("请填写标题，并避免使用竖线或斜杠。"));
                if(String.IsNullOrWhiteSpace(bodyInput.Text))throw new InvalidOperationException(L("请填写正文。"));
                return await service.Get("personal-entry-save",D("personal_entry",diary?"diary":"report","title",subject,"text",bodyInput.Text),CancellationToken.None);
            },result=>JournalAfterSave(result,kind)),true),B(L("取消"),()=>w.Close()));
            w.ContentRendered+=(s,e)=>title.Focus();w.ShowDialog();
        }
    }
}