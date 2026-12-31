using System;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static JavaScriptSerializer ReviewSerializer(){return new JavaScriptSerializer{MaxJsonLength=Int32.MaxValue};}
        static string ReviewJson(Row row,string key,object fallback=null) {
            object value;if(!row.TryGetValue(key,out value)||value==null)value=fallback;
            var raw=ReviewSerializer().Serialize(value);var sb=new StringBuilder();bool quoted=false,escaped=false;int indent=0;
            Action line=()=>{sb.AppendLine();sb.Append(' ',Math.Max(0,indent)*2);};
            for(int i=0;i<raw.Length;i++){
                char c=raw[i];
                if(quoted){sb.Append(c);if(escaped)escaped=false;else if(c=='\\')escaped=true;else if(c=='"')quoted=false;continue;}
                if(c=='"'){quoted=true;sb.Append(c);}
                else if(c=='{'||c=='['){sb.Append(c);if(i+1<raw.Length&&(raw[i+1]=='}'||raw[i+1]==']')){sb.Append(raw[++i]);}else{indent++;line();}}
                else if(c=='}'||c==']'){indent--;line();sb.Append(c);}
                else if(c==','){sb.Append(c);line();}
                else if(c==':')sb.Append(": ");else sb.Append(c);
            }return sb.ToString();
        }
        static readonly Dictionary<string,string> ReviewRules=new Dictionary<string,string>{
            {"privacy_omitted","原文因隐私未收录，需核对"},{"phone","电话号码"},{"email","电子邮箱"},{"private_identifier","私人身份标识"},
            {"owner_context","本人或家庭隐私上下文"},{"owner_private_field","个人隐私字段"},{"private_url_component","网址含私人信息字段"},
            {"uncertain_owner_context","无法确认归属的个人信息"},{"uncertain_text_encoding","文本编码异常"},{"policy_instruction","候选内容包含试图指挥审核的指令"},
            {"reviewer_unavailable_or_invalid","本地 AI 不可用或结果无效"},{"reviewer_busy","本地 AI 忙，请人工确认"},{"uncertain_or_contradictory","AI 结果不确定或矛盾"}
        };
        static void ReviewReasons(StackPanel p,Row description) {
            var reasons=description.Rows("reasons");if(reasons.Count>0)Add(p,Heading(L("触发原因")));
            foreach(var reason in reasons){string rule=reason.S("rule"),label;Add(p,T(MemoJoin(reason.S("field"),ReviewRules.TryGetValue(rule,out label)?label:rule),13));}
        }
        async Task<FrameworkElement> Review(Route r,CancellationToken ct) {
            var result=await service.Get("queue",null,ct);var p=Col();var items=result.Rows();Add(p,Banner(L("待审"),items.Count+L(" 条候选")));
            if(items.Count==0){Add(p,Box(T(L("暂时没有待审内容"),17,true),"Paper",28));return p;}
            foreach(var group in items.GroupBy(x=>x.S("library")=="art"?"艺术库":"记忆库")){
                Add(p,Heading(group.Key));var cards=Cards(p,300);
                foreach(var row in group){string meta=MemoJoin(row.S("domain",row.S("kind")),row.S("action"),MemoDate(row.S("observed_at",row.S("created_at"))));
                    Add(cards,Tile(row.S("title","待审内容"),meta+(MemoBody(row)==""?"":"\n"+MemoExcerpt(MemoBody(row))),()=>Run(()=>InspectReview(row))));}
            }return p;
        }
        static object[] ReviewParseSources(string input) {
            var values=ReviewSerializer().DeserializeObject(input) as object[];
            if(values==null||values.Length>30||values.Any(x=>!(x is Row)))throw new FormatException(L("来源须为 JSON 对象数组，最多 30 条。"));
            return values;
        }
        async Task InspectReview(Row row) {
            string id=row.S("id");bool art=row.S("library")=="art";
            var data=await service.Get(art?"content-review/inspect":"inspect",D("id",id),CancellationToken.None);
            var candidate=data.Child("candidate");if(candidate.Count==0)throw new InvalidOperationException(L("候选记录不存在。"));
            var p=Col();var w=Modal(L("审核"),p,850,780);var status=T("",13,false,"Muted");var buttons=Bar();var source=data.Child("source");
            int revision=candidate.N("revision");string title=candidate.S("proposed_title",candidate.S("title",row.S("title","待审内容")));
            Add(p,Heading(title),T(MemoJoin(art?"艺术库":"记忆库",candidate.S("domain",source.S("kind")),candidate.S("action"),"版本 "+revision),13,false,"Muted"));
            bool target=candidate.S("target_memory_id")!="";TextBox titleField=null,sourcesField=null,bodyField=null;
            string baselineTitle=title,baselineBody=MemoBody(candidate),baselineSources=ReviewJson(candidate,"proposed_sources",new object[0]);
            if(art) {
                Add(p,T(L("对象  ")+candidate.S("object_id","新建")+L("  ·  候选  ")+id,13,false,"Muted"));
                ReviewReasons(p,candidate);var reviewer=candidate.Child("reviewer");Add(p,T(MemoJoin(reviewer.S("reviewer"),reviewer.S("model","rules"),reviewer.S("policy")),13,false,"Muted"));
                Add(p,MemoFold(L("已批准的原状态"),MemoReader(ReviewJson(candidate,"before_state"),235),true),
                    MemoFold(L("拟议字段变化"),MemoReader(ReviewJson(candidate,"delta"),260),true));
            } else {
                var policy=data.Child("content_review");if(policy.Count>0){Add(p,T(MemoJoin(policy.S("policy"),policy.S("reviewer")),13,false,"Muted"));ReviewReasons(p,policy);}
                Add(p,T(MemoJoin(source.S("origin"),candidate.S("suggested_fact_level"),candidate.S("review_reason")),13,false,"Muted"));
                if(target){Add(p,T(L("目标记忆  ")+candidate.S("target_memory_id")+L("  ·  基础版本 ")+candidate.S("expected_memory_revision"),13,false,"Muted"));titleField=Field(p,L("拟议标题"),title);}
                bodyField=Field(p,L("待审核正文"),baselineBody,true);bodyField.Height=205;
                if(target){sourcesField=Field(p,L("拟议来源（JSON）"),baselineSources,true);sourcesField.Height=160;}
                var details=Col();Add(details,T(MemoJoin(source.S("title"),source.S("id",candidate.S("source_id")),MemoDate(source.S("observed_at",candidate.S("observed_at")))),13,false,"Muted"));
                var original=source.S("safe_text",source.S("text",source.S("original_text",candidate.S("original_text"))));if(original!="")Add(details,MemoReader(original,220));
                Add(p,MemoFold(L("原始来源"),details));if(data.Rows("history").Count>0)Add(p,MemoFold(L("审核历史"),MemoReader(ReviewJson(data,"history"),200)));
            }
            var approve=MemoCommit(w,p,status,art?L("批准此变更"):L("批准"),async()=>{
                if(!Confirm(L("批准这条候选？"),L("批准")))throw new InvalidOperationException(L("已取消。"));
                await service.Get(art?"content-review/approve":"approve",D("id",id,"revision",revision),CancellationToken.None);
            },true);
            var reject=MemoCommit(w,p,status,art?L("拒绝变更"):L("拒绝"),async()=>{
                if(!Confirm(L("拒绝这条候选？"),L("拒绝")))throw new InvalidOperationException(L("已取消。"));
                await service.Get(art?"content-review/reject":"reject",art?D("id",id,"revision",revision):D("id",id),CancellationToken.None);
            });
            bool reopen=false;
            if(!art) {
                var save=MemoCommit(w,p,status,L("保存修改"),async()=>{
                    var payload=D("id",id,"text",bodyField.Text);
                    if(target){payload["title"]=titleField.Text;payload["sources"]=ReviewParseSources(sourcesField.Text);}
                    await service.Get("edit",payload,CancellationToken.None);reopen=true;
                });Action validate=()=>{
                    bool valid=true;if(target){try{ReviewParseSources(sourcesField.Text);}catch{valid=false;}}
                    bool dirty=bodyField.Text!=baselineBody||(target&&(titleField.Text!=baselineTitle||sourcesField.Text!=baselineSources));
                    save.IsEnabled=dirty&&valid&&!String.IsNullOrWhiteSpace(bodyField.Text);approve.IsEnabled=!dirty&&valid;
                    status.Text=valid?(dirty?"有尚未保存的修改。":""):"来源须为 JSON 对象数组，最多 30 条。";
                };bodyField.TextChanged+=(s,e)=>validate();if(target){titleField.TextChanged+=(s,e)=>validate();sourcesField.TextChanged+=(s,e)=>validate();}validate();Add(buttons,save);
                if(candidate.S("source_id")!="")Add(buttons,MemoCommit(w,p,status,L("撤销来源"),async()=>{
                    if(!Confirm(L("撤销这条来源及其候选？"),L("撤销来源")))throw new InvalidOperationException(L("已取消。"));
                    await service.Get("revoke",D("id",candidate.S("source_id"),"kind","intake_source"),CancellationToken.None);
                }));
            }
            Add(buttons,approve,reject,B(L("关闭"),()=>w.Close()));Add(p,buttons,status);
            if(w.ShowDialog()==true){Reload();if(reopen)await InspectReview(row);}
        }
    }
}