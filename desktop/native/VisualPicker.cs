using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using Row = System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        Row VisualPick(Window owner,string kind,string self,bool credit,Row initial){
            var old=initial??new Row();var p=Col();var w=VisualDialog(owner,credit?L("人物与机构"):L("相关艺术"),p,610,660);
            var roleOptions=credit?VisualConfig(kind).Child("roles"):new Row();
            if(!credit)foreach(var name in VisualStrings(VisualSchema,"relationRoles"))roleOptions[name]=name;
            var role=VisualSelect(p,credit?L("参与身份"):L("关联方式"),roleOptions,old.S("role",credit?"creator":"相关作品"));
            var domains=new Row();foreach(var k in arts)domains[k]=ArtName(k);
            var domain=credit?null:VisualSelect(p,L("领域"),domains,old.S("target_domain",kind));
            var character=credit && (kind=="stage" || old.S("character")!="")?Field(p,L("饰演角色"),old.S("character")):null;
            Row chosen=old.Child(credit?"person":"target");string chosenDomain=old.S("target_domain",kind);
            var query=Field(p,credit?L("搜索人物或机构"):L("搜索作品"));
            var feedback=T("",13,false,"Muted");
            var selected=T("",14,true);Action drawSelection=()=>selected.Text=chosen.S("id")==""?"":"已选　"+chosen.S("title");
            var list=new ListBox{Height=180,DisplayMemberPath="Value"};NameControl(list,L("搜索结果"));
            int serial=0;CancellationTokenSource pending=null;
            Func<Task> load=async ()=>{
                int sequence=++serial;
                if(pending!=null)pending.Cancel();
                var request=new CancellationTokenSource();pending=request;
                list.ItemsSource=null;feedback.Text="正在读取…";
                string scope=credit?"":Convert.ToString(domain.SelectedValue);
                try{
                    Row response=credit?await service.Get("art/people/list",D("query",query.Text.Trim(),"limit",50),request.Token)
                        :await VisualRequest("options",D("domain",scope,"query",query.Text.Trim(),"limit",100),request.Token);
                    if(sequence!=serial||request.IsCancellationRequested)return;
                    var rows=response.Rows().Where(x=>x.S("id")!=self && (credit||Convert.ToString(role.SelectedValue)!="使用录音"||x.S("kind")=="recording"))
                        .Select(x=>new KeyValuePair<Row,string>(x,VisualJoin(x.S("title"),!credit&&scope=="music"?VisualMusicKind(x.S("kind")):""))).ToList();
                    list.ItemsSource=rows;feedback.Text=rows.Count==0?"没有找到匹配项。":"";
                }catch(OperationCanceledException){}catch(Exception ex){if(sequence==serial)feedback.Text=ex.Message;}
                finally{if(pending==request)pending=null;request.Dispose();}
            };
            var controls=Bar();Add(controls,B(L("搜索"),()=>Run(load)));
            if(credit)Add(controls,B(L("新建人物 / 组织"),()=>{
                var person=VisualNewPerson(w,kind,query.Text.Trim());
                if(person!=null){chosen=person;drawSelection();}
            }));
            var timer=new System.Windows.Threading.DispatcherTimer{Interval=TimeSpan.FromMilliseconds(275)};
            timer.Tick+=(s,e)=>{timer.Stop();Run(load);};
            query.TextChanged+=(s,e)=>{timer.Stop();timer.Start();};
            query.KeyDown+=(s,e)=>{if(e.Key==Key.Enter){e.Handled=true;timer.Stop();Run(load);}};
            if(domain!=null)domain.SelectionChanged+=(s,e)=>{chosen=new Row();drawSelection();Run(load);};
            if(!credit)role.SelectionChanged+=(s,e)=>{
                if(Convert.ToString(role.SelectedValue)=="使用录音"){
                    if(chosen.S("kind")!="recording"){chosen=new Row();drawSelection();}
                    if(Convert.ToString(domain.SelectedValue)!="music"){domain.SelectedValue="music";return;}
                }
                Run(load);
            };
            list.SelectionChanged+=(s,e)=>{
                if(list.SelectedItem==null)return;
                chosen=((KeyValuePair<Row,string>)list.SelectedItem).Key;
                if(!credit)chosenDomain=Convert.ToString(domain.SelectedValue);
                drawSelection();
            };
            Add(p,controls,feedback,list,selected);drawSelection();
            Row result=null;
            VisualSubmit(w,p,L("确定"),()=>{
                string id=chosen.S("id");if(id=="")throw new InvalidOperationException(L("请先选择一项。"));
                if(!credit&&Convert.ToString(role.SelectedValue)=="使用录音"&&chosen.S("kind")!="recording")throw new InvalidOperationException(L("请选择音乐库的一条录音。"));
                result=credit?D("person_id",id,"person",chosen,"role",role.SelectedValue,"character",character==null?old.S("character"):character.Text):
                    D("target_id",id,"target",chosen,"target_domain",chosenDomain,"role",role.SelectedValue);return Task.FromResult(true);
            });
            w.Loaded+=(s,e)=>Run(load);w.Closed+=(s,e)=>{timer.Stop();++serial;if(pending!=null)pending.Cancel();};
            w.ShowDialog();return result;
        }
        static string VisualMusicKind(string key){return key=="recording"?"录音":key=="release"?"发行":key=="work"?"作品":key;}
        Row VisualNewPerson(Window owner,string domain,string initial){
            var p=Col();var w=VisualDialog(owner,L("新建人物 / 组织"),p,500,360);
            var name=Field(p,L("名称"),initial);name.MaxLength=150;var type=VisualSelect(p,L("类型"),D("person","人物","group","团体","organization","机构"),"person");
            Row result=null;VisualSubmit(w,p,L("保存人物"),async()=>{
                if(string.IsNullOrWhiteSpace(name.Text))throw new InvalidOperationException(L("请输入名称。"));
                result=await VisualWrite("people-save",D("domain",domain,"title",name.Text.Trim(),"kind",type.SelectedValue));
            });
            w.ShowDialog();return result;
        }
    }
}