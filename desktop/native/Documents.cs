using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        const int PageSize=30;
        Window ModalOwner(){
            Window owner=this;
            while(true){
                var child=owner.OwnedWindows.OfType<Window>().LastOrDefault(w=>w.IsVisible);
                if(child==null)return owner;owner=child;
            }
        }
        Window Modal(string title,UIElement content,double width=650,double height=510) {
            var w=new Window{Owner=ModalOwner(),Title=title,Width=width,Height=height,MinHeight=260,MinWidth=380,WindowStartupLocation=WindowStartupLocation.CenterOwner,FontFamily=FontFamily,Icon=Icon};
            w.Resources=Resources;w.MaxWidth=Math.Max(380,SystemParameters.WorkArea.Width);w.MaxHeight=Math.Max(260,SystemParameters.WorkArea.Height);
            w.SetResourceReference(Window.BackgroundProperty,"Canvas");
            w.Content=new ScrollViewer{Content=content,Padding=new Thickness(24),VerticalScrollBarVisibility=ScrollBarVisibility.Auto};return w;
        }
        TextBox Field(StackPanel form,string label,string value="",bool multi=false){
            var name=T(label,13,true);name.Margin=new Thickness(0,10,0,4);
            var input=new TextBox{Text=value,AcceptsReturn=multi,TextWrapping=multi?TextWrapping.Wrap:TextWrapping.NoWrap,VerticalScrollBarVisibility=multi?ScrollBarVisibility.Auto:ScrollBarVisibility.Disabled,MinHeight=multi?190:32};NameControl(input,label);Add(form,name,input);return input;
        }
        string[] Form(string title,string[] labels,string[] initial,int multiline=-1,string submit="保存"){
            var p=Col();var inputs=new List<TextBox>();for(int i=0;i<labels.Length;i++)inputs.Add(Field(p,labels[i],initial[i]??"",i==multiline));
            var w=Modal(title,p,640,multiline>=0?520:Math.Min(790,140+labels.Length*73));
            var buttons=Bar();buttons.Margin=new Thickness(0,14,0,0);
            Add(buttons,B(L(submit),()=>w.DialogResult=true,true),B(L("取消"),()=>w.DialogResult=false));Add(p,buttons);
            return w.ShowDialog()==true?inputs.Select(x=>x.Text).ToArray():null;
        }
        bool Confirm(string question,string title){return MessageBox.Show(ModalOwner(),question,title,MessageBoxButton.OKCancel,MessageBoxImage.Question)==MessageBoxResult.OK;}
        void Info(string s){MessageBox.Show(ModalOwner(),s,"ShirOS",MessageBoxButton.OK,MessageBoxImage.Information);}
        static string Excerpt(string text){string t=String.Join(" ",text.Split(new[]{'\r','\n'},StringSplitOptions.RemoveEmptyEntries).Select(x=>x.Trim()));return t.Length>180?t.Substring(0,180)+"…":t;}
        void OpenMemory(Row item,string section){if(section=="memory"&&route.Page=="memory"){OpenIndexedMemory(item,route);return;}Go(new Route("record","",item.Identity(),item.S("title","记忆")){Filter=section});}
        void SaveBytes(byte[] bytes,string filename){
            var save=new SaveFileDialog{FileName=Path.GetFileName(filename),OverwritePrompt=true};
            if(save.ShowDialog(ModalOwner())==true)File.WriteAllBytes(save.FileName,bytes);
        }
        async Task PersonalEntry(string kind,string day){
            var date=day!=""?day:DateTime.Today.ToString("yyyy-MM-dd");
            var values=Form(kind=="diary"?L("写日记"):ArchiveName(kind),kind=="diary"?new[]{L("日期（YYYY-MM-DD）"),L("标题（选填）"),L("正文")}:new[]{L("标题"),L("正文")},kind=="diary"?new[]{date,"",""}:new[]{"",""},kind=="diary"?2:1);
            if(values==null)return;string subject=values[0].Trim();
            if(kind=="diary"){DateTime parsed;if(!DateTime.TryParseExact(subject,"yyyy-MM-dd",null,System.Globalization.DateTimeStyles.None,out parsed)){Info("日期格式应为 YYYY-MM-DD。");return;}subject+=(values[1].Trim()==""?"":" "+values[1].Trim());}
            var d=await service.Get("personal-entry-save",D("personal_entry",kind=="logs"?"report":kind,"title",subject,"text",values.Last()),CancellationToken.None);
            Info(d.S("status")=="approved"?"已保存。":"已提交审核。");Reload();
        }
    }
}
