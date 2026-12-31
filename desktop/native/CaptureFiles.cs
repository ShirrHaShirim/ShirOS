using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        const long CaptureMaxImportBytes=50L*1024*1024;

        static void CaptureCheckExport(string filename,long length) {
            string extension=Path.GetExtension(filename);
            if(!String.Equals(extension,".json",StringComparison.OrdinalIgnoreCase) && !String.Equals(extension,".zip",StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException(L("请选择 ZIP 或 conversations.json 文件。"));
            if(length==0)throw new InvalidDataException(L("所选文件为空。"));
            if(length>CaptureMaxImportBytes)throw new InvalidDataException(L("文件超过 50 MB。请解压 ZIP 后选择 conversations.json。"));
        }
        static Row CaptureExportRequest(string path,bool includeFiles) {
            using(var file=new FileStream(path,FileMode.Open,FileAccess.Read,FileShare.Read)) {
                long length=file.Length;CaptureCheckExport(path,length);
                var bytes=new byte[(int)length];
                int offset=0;
                while(offset<bytes.Length) {
                    int count=file.Read(bytes,offset,bytes.Length-offset);
                    if(count==0)throw new EndOfStreamException(L("所选文件未能完整读取。请重新选择。"));
                    offset+=count;
                }
                return D("filename",Path.GetFileName(path),"data",Convert.ToBase64String(bytes),"include_files",includeFiles);
            }
        }
        static string CaptureImportSummary(Row result) {
            var failures=result.Rows("failed");
            string summary=L("已处理 {0}/{1} 个对话\n新增或更新 {2} 条 · 待审 {3} 条 · 重复 {4} 条 · 未完成 {5} 个",
                result.N("imported"),result.N("conversations"),result.N("changed"),result.N("pending"),result.N("unchanged"),failures.Count);
            if(result.N("privacy_omitted_messages")>0)summary+="\n"+L("按隐私设置省略 {0} 条消息，已保留占位。",result.N("privacy_omitted_messages"));
            if(result.N("privacy_omitted_titles")>0)summary+="\n"+L("按隐私设置省略 {0} 个原标题。",result.N("privacy_omitted_titles"));
            if(failures.Count>0)summary+="\n"+String.Join("、",failures.Take(5).Select(f=>L("第 {0} 项 ({1})",f.S("index"),f.S("code"))));
            return summary;
        }

        void CaptureImport(Action refresh=null) { CaptureImport(refresh,this); }

        void CaptureImport(Action refresh,Window owner) {
            var panel=Col();
            var dialog=Modal(L("导入全部对话"),panel,590,420);dialog.Owner=owner??this;
            var fileLabel=T(L("尚未选择文件"),13,false,"Muted");
            var options=new CheckBox {Content=L("同时导入 ZIP 中可匹配的附件原件"),IsEnabled=false,Margin=new Thickness(0,12,0,12)};
            var buttons=Bar();
            var status=T("",14);
            var submit=new Button{Content=L("导入全部对话"),IsEnabled=false};
            string selectedPath=null;
            bool busy=false,refreshOnClose=false;
            var choose=B(L("选择导出文件"),()=>{
                var pick=new OpenFileDialog{Filter=L("ChatGPT 导出 (*.zip;*.json)")+"|*.zip;*.json",CheckFileExists=true};
                if(pick.ShowDialog(dialog)!=true)return;
                try {
                    var selected=new FileInfo(pick.FileName);CaptureCheckExport(selected.Name,selected.Length);
                    selectedPath=selected.FullName;
                    fileLabel.Text=selected.Name;fileLabel.ToolTip=selected.FullName;
                    options.IsEnabled=String.Equals(selected.Extension,".zip",StringComparison.OrdinalIgnoreCase);
                    options.IsChecked=false;submit.IsEnabled=true;status.Text="";
                } catch(Exception error) {
                    selectedPath=null;fileLabel.Text=L("尚未选择文件");fileLabel.ToolTip=null;
                    options.IsEnabled=false;options.IsChecked=false;submit.IsEnabled=false;status.Text=CaptureMessage(error);
                }
            });
            var close=B(L("关闭"),()=>dialog.Close());
            dialog.Closing+=(s,e)=>{e.Cancel=busy;};
            dialog.Closed+=(s,e)=>{if(refreshOnClose && refresh!=null)refresh();};
            submit.Click+=async(s,e)=>{
                if(busy || selectedPath==null)return;
                bool include=options.IsChecked==true;
                string path=selectedPath;
                busy=true;
                choose.IsEnabled=submit.IsEnabled=options.IsEnabled=close.IsEnabled=false;
                status.Text=L("正在逐条导入…");
                try {
                    var result=await Task.Run(async()=>{
                        var request=CaptureExportRequest(path,include);
                        return await service.Get("conversations/import",request,CancellationToken.None);
                    });
                    refreshOnClose=true;
                    status.Text=CaptureImportSummary(result);
                } catch(Exception error) {
                    refreshOnClose=true;
                    status.Text=L("导入未完成。可重新导入同一文件。")+"\n"+CaptureMessage(error);
                } finally {
                    busy=false;choose.IsEnabled=submit.IsEnabled=close.IsEnabled=true;
                    options.IsEnabled=String.Equals(Path.GetExtension(path),".zip",StringComparison.OrdinalIgnoreCase);
                }
            };
            Add(buttons,submit,close);
            Add(panel,T(L("选择 ChatGPT 的 ZIP 导出包或 conversations.json。每个对话单独存入记忆库，重复导入会更新原对话。"),14),
                T(L("单个文件上限为 50 MB，导出的原文件保存在文件库。"),13,false,"Muted"),choose,fileLabel,options,buttons,status);
            dialog.ShowDialog();
        }

        async Task CaptureFileLinks(string fileId) {
            var data=await service.Get("capture/links",D("file_id",fileId),CancellationToken.None);
            var page=Col();var dialog=Modal(L("关联对话"),page,530,430);
            var seen=new HashSet<string>(StringComparer.Ordinal);
            foreach(var item in data.Rows()) {
                string memoryId=item.S("memory_id");
                if(!seen.Add(memoryId.Length>0?memoryId:item.S("id")))continue;
                var row=Col();string title=item.S("title");
                Add(row,T(CapturePlatform(item.S("provider"))+" · "+title,14,true));
                if(memoryId!="")Add(row,B(L("查看记忆"),()=>{
                    dialog.Close();Go(new Route("record","",memoryId,title){Filter="files"});
                }));
                else Add(row,T(L("记忆待审核"),13,false,"Muted"));
                Add(page,Box(row,"Paper",10));
            }
            if(seen.Count==0)Add(page,T(L("暂无可见的关联记忆。"),14,false,"Muted"));
            Add(page,B(L("关闭"),()=>dialog.Close()));
            dialog.ShowDialog();
        }

        async Task<FrameworkElement> CaptureLinkedFiles(string memoryId,CancellationToken ct) {
            var panel=Col();
            Func<Task> refresh=async()=>{
                try {
                    var data=await service.Get("capture/links",D("memory_id",memoryId),ct);
                    ct.ThrowIfCancellationRequested();
                    panel.Children.Clear();
                    var items=data.Rows();
                    panel.Visibility=items.Count>0?Visibility.Visible:Visibility.Collapsed;
                    if(items.Count>0)Add(panel,Heading(L("关联文件")));
                    foreach(var item in items) {
                        string fileId=item.S("file_id"),filename=item.S("filename",L("附件"));
                        var row=Bar();
                        var label=T(filename,14,true);label.VerticalAlignment=VerticalAlignment.Center;
                        label.Margin=new Thickness(0,0,10,0);Add(row,label);
                        if(fileId!="") Add(row,B(L("下载"),()=>Run(async()=>{
                            var bytes=await service.Bytes("files/read",D("id",fileId),ct);
                            ct.ThrowIfCancellationRequested();
                            SaveBytes(bytes,filename);
                        })));
                        else Add(row,T(item.S("state")=="deleted"?L("原件已删除"):L("仅有引用，尚未取得原件"),13,false,"Muted"));
                        Add(panel,row);
                    }
                } catch(OperationCanceledException) {if(ct.IsCancellationRequested)throw;throw new TimeoutException(L("读取关联文件超时。"));}
            };
            Func<Task> load=null;
            load=async()=>{
                try { await refresh(); }
                catch(OperationCanceledException) {throw;}
                catch(Exception error) {
                    panel.Visibility=Visibility.Visible;panel.Children.Clear();
                    Add(panel,Heading(L("关联文件")),T(CaptureMessage(error),13,false,"Muted"),B(L("重新加载"),()=>Run(load)));
                }
            };
            await load();return panel;
        }
    }
}
