using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        // Keep modal inputs editable after validation or service errors and serialize submit clicks.
        Button MusicDialogAction(Window owner,string caption,Func<Task> callback,bool primary=false) {
            return B(caption,async delegate {
                owner.IsEnabled=false;
                try { await callback(); }
                catch(OperationCanceledException) { }
                catch(Exception e) { if(owner.IsVisible)MessageBox.Show(owner,e.Message,caption,MessageBoxButton.OK,MessageBoxImage.Warning); }
                finally { if(owner.IsVisible)owner.IsEnabled=true; }
            },primary);
        }
        static string MusicRequired(string value,string label) {
            if(String.IsNullOrWhiteSpace(value))throw new InvalidOperationException(L("请填写")+label+"。");
            return value.Trim();
        }
        async Task MusicImport(Row item,CancellationToken ct) {
            bool reviews=item!=null;
            var form=Col();
            var w=Modal(reviews?L("导入历史评价 · ")+item.S("title"):L("导入豆瓣收藏"),form,710,700);
            var controls=Bar();
            var format=new ComboBox{ItemsSource=new[]{"JSON","CSV"},SelectedIndex=0,MinWidth=95};
            NameControl(format,L("文件格式"));
            var fileLabel=T(L("未选择文件"),13,false,"Muted");
            Add(form,T(reviews?L("每行一条评价，可填写日期、评分、评分制和短评。"):L("每条收藏需要 douban_id、title 和 status（想听、在听、听过）。"),13,false,"Muted"),controls,fileLabel);
            var content=Field(form,L("文件内容"),"",true);
            content.MinHeight=135;content.MaxHeight=230;
            string filename="",approvedContent=null,approvedFormat=null,approvedName=null;
            var preview=Col();var actions=Bar();Add(form,actions,preview);
            var commit=MusicDialogAction(w,L("确认导入"),async delegate {
                var type=Convert.ToString(format.SelectedItem).ToLowerInvariant();
                if(approvedContent!=content.Text||approvedFormat!=type||approvedName!=filename)throw new InvalidOperationException(L("请预览当前内容。"));
                var args=reviews?MusicVersion(item):new Row();
                MusicAssign(args,D("content",approvedContent,"format",type,"filename",filename==""?"import."+type:filename));
                var result=await MusicGet(reviews?"review-import":"import",args,ct);
                w.DialogResult=true;
                Info(reviews?"已导入 "+result.S("imported")+" 条评价，跳过重复 "+result.S("skipped")+" 条。":
                    "已新增 "+result.S("created")+" 条，更新 "+result.S("updated")+" 条，未变 "+result.S("unchanged")+" 条。");
            },true);
            Action reset=delegate {approvedContent=null;commit.IsEnabled=false;preview.Children.Clear();};
            content.TextChanged+=(s,e)=>reset();format.SelectionChanged+=(s,e)=>reset();reset();
            Add(controls,format,MusicDialogAction(w,L("选择文件"),async delegate {
                var select=new OpenFileDialog{Filter="CSV 或 JSON 文件|*.csv;*.json",CheckFileExists=true};
                if(select.ShowDialog(w)!=true)return;
                var file=new FileInfo(select.FileName);
                if(file.Length>300000)throw new InvalidOperationException(L("请将文件拆分为每批不超过 300 KB。"));
                string input=await Task.Run(()=>File.ReadAllText(file.FullName,new UTF8Encoding(false,true)),ct);
                filename=file.Name;fileLabel.Text=filename;format.SelectedIndex=file.Extension.Equals(".csv",StringComparison.OrdinalIgnoreCase)?1:0;content.Text=input;reset();
            }),B(L("保存 CSV 模板"),delegate {
                var file=new SaveFileDialog{FileName=reviews?"shiros-review-template.csv":"douban-template.csv",Filter="CSV|*.csv"};
                if(file.ShowDialog(w)==true)File.WriteAllText(file.FileName,reviews?"date,rating,rating_scale,comment\r\n":"douban_id,title,status,rating,comment,marked_at,release_year\r\n",new UTF8Encoding(true));
            }));
            Add(actions,MusicDialogAction(w,L("预览导入"),async delegate {
                reset();var type=Convert.ToString(format.SelectedItem).ToLowerInvariant();
                string source=content.Text;
                if(String.IsNullOrWhiteSpace(source))throw new InvalidOperationException(L("请选择文件或粘贴内容。"));
                if(Encoding.UTF8.GetByteCount(source)>300000)throw new InvalidOperationException(L("每批最多 300 KB。"));
                var args=D("content",source,"format",type,"filename",filename==""?"import."+type:filename);
                if(reviews)args["id"]=item.S("id");
                var result=await MusicGet(reviews?"review-import-preview":"import-preview",args,ct);
                if(!w.IsVisible)return;
                Add(preview,Heading(L("共 ")+result.S("count")+L(" 条")+(reviews?L("，新增 ")+result.S("new")+L(" 条，重复 ")+result.S("skipped")+L(" 条"):"")));
                foreach(var row in result.Rows().Take(20)) {
                    Add(preview,T(reviews?Joined(row.S("date"),row.S("rating")==""?"未评分":row.S("rating")+" / "+row.S("rating_scale"),row.S("comment")):row.Child("object").S("title")));
                }
                approvedContent=source;approvedFormat=type;approvedName=filename;commit.IsEnabled=result.N("count")>0;
            }),commit,B(L("取消"),()=>w.DialogResult=false));
            if(w.ShowDialog()==true)Reload();
            await Task.FromResult(0);
        }
        async Task MusicExport(Row item,CancellationToken ct) {
            var save=new SaveFileDialog{FileName=item==null?"shiros-music.json":"shiros-review-history.json",Filter="JSON|*.json",OverwritePrompt=true};
            if(save.ShowDialog(this)!=true)return;
            await MusicExportTo(item,save.FileName,ct);
            Info("已导出到 "+save.FileName);
        }
        async Task MusicExportTo(Row item,string path,CancellationToken ct) {
            string temporary=Path.Combine(Path.GetDirectoryName(path),"."+Guid.NewGuid().ToString("N")+".tmp");
            try {
                using(var output=new FileStream(temporary,FileMode.CreateNew,FileAccess.Write,FileShare.None,81920,true)) {
                    await service.DownloadTo("music/"+(item==null?"export":"review-export"),item==null?new Row():D("id",item.S("id")),output,ct);
                }
                ct.ThrowIfCancellationRequested();
                if(File.Exists(path))File.Replace(temporary,path,null);else File.Move(temporary,path);
            } finally { if(File.Exists(temporary))File.Delete(temporary); }
        }
    }
}