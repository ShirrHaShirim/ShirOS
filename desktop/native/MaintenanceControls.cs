using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static List<string> MaintenanceTypes(Row row){
            object types;
            if(row!=null && row.TryGetValue("art_types",out types) && types is IEnumerable)
                return ((IEnumerable)types).OfType<string>().ToList();
            return MaintenanceFlag(row,"music")?new List<string>{"music"}:new List<string>();
        }
        static ComboBox MaintenancePicker(List<Row> rows,string label){
            var picker=new ComboBox{Margin=new Thickness(0,4,0,8),MinHeight=30};NameControl(picker,label);
            foreach(var row in rows)picker.Items.Add(new ComboBoxItem{Content=row.S("name"),Tag=row});
            picker.SelectedIndex=rows.Count>0?0:-1;picker.IsEnabled=rows.Count>0;return picker;
        }
        static Row MaintenanceSelection(ComboBox picker){
            var item=picker.SelectedItem as ComboBoxItem;return item==null?null:(Row)item.Tag;
        }
        FrameworkElement MaintenanceControls(Row packet,List<Row> domains,List<Row> tags){
            var stack=Col();var modes=Bar();var policy=packet.Child("publication_policy");
            foreach(string mode in new[]{"automatic","manual"}){
                string selected=mode;bool current=policy.S("mode","manual")==mode;
                var b=MaintenanceButton(mode=="automatic"?L("自动"):L("人工"),async()=>{
                    var origin=route;
                    await MaintenanceRequest("publication-policy-save",D("publication_mode",selected),CancellationToken.None);
                    if(route==origin)Reload();
                },this,current);
                b.IsEnabled=MaintenanceFlag(policy,"can_configure")&&!current;Add(modes,b);
            }
            var review=Col();Add(review,Heading(L("综述审核")),modes);Add(stack,Box(review));
            var task=Col();var enabled=MaintenancePicker(domains,L("已启用领域"));
            var enqueue=MaintenanceButton(L("建立领域维护任务"),()=>MaintenanceEnqueue("L1",MaintenanceSelection(enabled).S("id")),this,true);
            enqueue.IsEnabled=domains.Count>0;
            Add(task,Heading(L("新建维护任务")),T(L("已启用领域"),12,false,"Muted"),enabled,enqueue,MaintenanceButton(L("建立核心原则候选"),()=>MaintenanceEnqueue("L0",null),this));
            var taskBox=Box(task);taskBox.Margin=new Thickness(0,8,0,8);Add(stack,taskBox);
            var rootTags=tags.Where(x=>x.S("parent_id")=="").ToList();
            var picker=MaintenancePicker(rootTags,L("顶层标签"));
            var typeList=packet.ContainsKey("art_types")?MaintenanceTypes(packet):new List<string>{"music"};
            var checks=Col();var domainSettings=Col();var choices=new Dictionary<string,CheckBox>();
            var save=MaintenanceButton(L("保存领域设置"),async()=>{
                var current=MaintenanceSelection(picker);
                if(current==null || !Confirm(L("保存这个领域与所选艺术档案的关联？每个门类只能关联一个领域。"),L("领域设置")))return;
                string[] selected=choices.Where(c=>c.Value.IsChecked==true).Select(c=>c.Key).ToArray();
                var input=D("domain_id",current.S("id"));
                if(typeList.Count==1&&typeList[0]=="music")input["music"]=selected.Contains("music");else input["art_types"]=selected;
                var origin=route;
                await MaintenanceRequest("domain-enable",input,CancellationToken.None);
                if(route==origin)Reload();
            },this);
            Action render=()=>{
                checks.Children.Clear();choices.Clear();
                var tag=MaintenanceSelection(picker);var current=domains.FirstOrDefault(d=>d.S("id")==tag.S("id"));
                save.Content=current==null?L("启用领域维护"):L("保存领域设置");save.IsEnabled=tag!=null;
                foreach(string type in typeList){
                    var owner=domains.FirstOrDefault(d=>MaintenanceTypes(d).Contains(type));
                    bool locked=owner!=null&&owner.S("id")!=tag.S("id");
                    string label=MaintenanceLabel(type)+(locked?"　已关联 "+owner.S("name"):"");
                    var check=new CheckBox{Content=label,IsChecked=MaintenanceTypes(current).Contains(type),IsEnabled=tag!=null&&!locked,Margin=new Thickness(0,4,0,4)};
                    check.SetResourceReference(Control.ForegroundProperty,"Ink");choices[type]=check;Add(checks,check);
                }
            };
            picker.SelectionChanged+=(s,e)=>render();render();
            Add(domainSettings,T(L("顶层标签"),12,false,"Muted"),picker,T(L("关联艺术档案"),13,true),checks,save);
            Add(stack,Box(MaintenanceDisclosure(L("领域设置"),domainSettings), "Paper",12));
            return stack;
        }
    }
}