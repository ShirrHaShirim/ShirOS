using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string MemoTagPath(Row tag,Dictionary<string,Row> map) {
            var parts=new List<string>();var seen=new HashSet<string>();var current=tag;
            while(current!=null&&seen.Add(current.S("id"))){
                parts.Add(current.S("name"));if(!map.TryGetValue(current.S("parent_id"),out current))break;
            }
            parts.Reverse();return String.Join(" / ",parts);
        }
        static List<Row> MemoSortTags(List<Row> items) {
            var map=items.ToDictionary(x=>x.S("id"));foreach(var tag in items)tag["path"]=MemoTagPath(tag,map);
            return items.OrderBy(x=>x.S("path"),StringComparer.CurrentCultureIgnoreCase).ToList();
        }
        // Keep entered text and the error together if a write fails.
        static Button MemoCommit(Window dialog,Panel panel,TextBlock status,string label,Func<Task> send,bool primary=false) {
            bool busy=false;dialog.Closing+=(s,e)=>{if(busy)e.Cancel=true;};
            return B(label,async()=>{
                if(busy)return;
                panel.IsEnabled=false;busy=true;status.Text="正在保存…";
                try{await send();busy=false;dialog.DialogResult=true;}
                catch(Exception ex){status.Text=ex.Message;}
                finally{busy=false;panel.IsEnabled=true;}
            },primary);
        }
        async Task ChooseTag(Route r) {
            var p=Col();var w=Modal(L("标签"),p,520,640);
            Action<string> choose=id=>{w.Close();var n=r.Copy();n.Filter=id;n.Offset=0;Replace(n);};
            var buttons=Bar();Add(buttons,B(L("全部记忆"),()=>choose(""),r.Filter==""),B(L("未加标签"),()=>choose("__none__"),r.Filter=="__none__"));
            var search=Field(p,L("查找标签"));var list=new ListBox{Height=324,Margin=new Thickness(0,7,0,10),DisplayMemberPath="Content"};
            var status=T("",13,false,"Muted");var manage=Bar();var items=new List<Row>();var tagMap=new Dictionary<string,Row>();
            Action populate=()=>{
                string selected=list.SelectedItem is ListBoxItem?((ListBoxItem)list.SelectedItem).Tag as string:r.Filter;
                list.Items.Clear();
                foreach(var t in items.Where(t=>t.S("path").IndexOf(search.Text.Trim(),StringComparison.CurrentCultureIgnoreCase)>=0)){
                    var row=new ListBoxItem{Content=t.S("path"),Tag=t.S("id")};list.Items.Add(row);if((string)row.Tag==selected)list.SelectedItem=row;
                }
            };
            Func<Task> refresh=async()=>{items=MemoSortTags((await service.Get("tags",null,CancellationToken.None)).Rows());tagMap=items.ToDictionary(x=>x.S("id"));populate();};
            Func<Row> selectedTag=()=>list.SelectedItem==null?null:tagMap[(string)((ListBoxItem)list.SelectedItem).Tag];
            search.TextChanged+=(s,e)=>populate();
            Action apply=()=>{var tag=selectedTag();if(tag!=null)choose(tag.S("id"));};list.MouseDoubleClick+=(s,e)=>apply();
            Add(manage,B(L("应用筛选"),apply,true),B(L("新建"),()=>Run(async()=>{if(await MemoEditTag(w,items,null,selectedTag()))await refresh();})),
                B(L("编辑"),()=>Run(async()=>{var tag=selectedTag();if(tag!=null&&await MemoEditTag(w,items,tag,null))await refresh();})),
                B(L("删除"),()=>Run(async()=>{var tag=selectedTag();if(tag==null||!Confirm(L("删除标签「")+tag.S("path")+"」？",L("删除标签")))return;
                    try{await service.Get("tag-delete",D("id",tag.S("id")),CancellationToken.None);await refresh();
                        if(r.Filter==tag.S("id"))choose("");}catch(Exception ex){status.Text=ex.Message;}
                })));
            Add(p,buttons,list,manage,status);await refresh();w.ShowDialog();
        }
        Task<bool> MemoEditTag(Window owner,List<Row> all,Row tag,Row parent) {
            var p=Col();var w=Modal(tag==null?L("新建标签"):L("编辑标签"),p,460,350);w.Owner=owner;
            var field=Field(p,L("名称"),tag==null?"":tag.S("name"));
            Add(p,T(L("上级标签"),13,true));var parents=new ComboBox{MinHeight=32,Margin=new Thickness(0,4,0,12)};Add(p,parents);
            string current=tag==null?(parent==null?"":parent.S("id")):tag.S("parent_id");
            var top=new ComboBoxItem{Content=L("无"),Tag=""};parents.Items.Add(top);parents.SelectedItem=top;
            var byId=all.ToDictionary(x=>x.S("id"));
            foreach(var item in all){
                var ancestor=item;bool excluded=false;
                while(tag!=null&&ancestor!=null){if(ancestor.S("id")==tag.S("id")){excluded=true;break;}if(!byId.TryGetValue(ancestor.S("parent_id"),out ancestor))break;}
                if(excluded)continue;
                var entry=new ComboBoxItem{Content=item.S("path"),Tag=item.S("id")};parents.Items.Add(entry);if((string)entry.Tag==current)parents.SelectedItem=entry;
            }
            var status=T("",13,false,"Muted");var commands=Bar();
            var save=MemoCommit(w,p,status,L("保存"),async()=>{
                if(field.Text.Trim()=="")throw new InvalidOperationException(L("请输入标签名称。"));
                var parentId=(string)((ComboBoxItem)parents.SelectedItem).Tag;
                var payload=D("name",field.Text.Trim(),"parent_id",parentId==""?null:parentId);if(tag!=null)payload["id"]=tag.S("id");
                await service.Get(tag==null?"tag-create":"tag-update",payload,CancellationToken.None);
            },true);Add(commands,save,B(L("取消"),()=>w.Close()));Add(p,commands,status);return Task.FromResult(w.ShowDialog()==true);
        }
        async Task MemoAssignTags(string id) {
            var tagsTask=service.Get("tags",null,CancellationToken.None);var currentTask=service.Get("memory-tags",D("id",id),CancellationToken.None);
            await Task.WhenAll(tagsTask,currentTask);
            var all=MemoSortTags(tagsTask.Result.Rows());var chosen=new HashSet<string>(currentTask.Result.Rows().Select(x=>x.S("id")));
            var p=Col();var w=Modal(L("编辑标签"),p,520,610);var search=Field(p,L("查找标签"));var list=Col();
            var checks=new List<CheckBox>();foreach(var tag in all){
                string key=tag.S("id");var check=new CheckBox{Content=tag.S("path"),IsChecked=chosen.Contains(key),Margin=new Thickness(3,5,3,5)};
                check.SetResourceReference(Control.ForegroundProperty,"Ink");check.Checked+=(s,e)=>chosen.Add(key);check.Unchecked+=(s,e)=>chosen.Remove(key);
                checks.Add(check);Add(list,check);
            }
            search.TextChanged+=(s,e)=>{foreach(var check in checks)check.Visibility=((string)check.Content).IndexOf(search.Text.Trim(),StringComparison.CurrentCultureIgnoreCase)>=0?Visibility.Visible:Visibility.Collapsed;};
            Add(p,new ScrollViewer{Content=list,Height=330,VerticalScrollBarVisibility=ScrollBarVisibility.Auto});
            var status=T("",13,false,"Muted");var buttons=Bar();
            Add(buttons,MemoCommit(w,p,status,L("保存"),async()=>{
                if(chosen.Count>30)throw new InvalidOperationException(L("每条记忆最多可选 30 个标签。"));
                await service.Get("set-memory-tags",D("id",id,"tag_ids",chosen.ToArray()),CancellationToken.None);
            },true),B(L("取消"),()=>w.Close()));Add(p,buttons,status);if(w.ShowDialog()==true)Reload();
        }
    }
}