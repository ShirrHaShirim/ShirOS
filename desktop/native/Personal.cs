using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string ArchiveName(string kind){
            switch(kind){case "diary":return "日记库";case "ai_diary":return "AI 日记";case "person_note":return "人物库";case "logs":return "工作库";case "finance":return "财务";default:return "个人主页";}
        }
        WrapPanel PersonalTabs(){
            var tabs=Bar();tabs.Margin=new Thickness(0,0,0,16);
            string current=route.Page=="archive"?route.Kind:route.Page;
            foreach(string key in new[]{"personal","finance","diary","ai_diary","person_note","logs"}){
                string kind=key;bool active=current==kind;string title=ArchiveName(kind);
                var button=B(L(title),()=>Go(new Route(kind=="personal"||kind=="finance"?kind:"archive",kind,"",title)));
                button.Background=Brush("Transparent");button.Margin=new Thickness(0,0,4,0);
                button.Padding=new Thickness(13,8,13,8);button.BorderThickness=new Thickness(0);
                button.SetResourceReference(Button.ForegroundProperty,active?"Ink":"Muted");if(active)button.FontWeight=FontWeights.SemiBold;
                var tab=new Border{Child=button,BorderThickness=new Thickness(0,0,0,active?2:0)};
                tab.SetResourceReference(Border.BorderBrushProperty,"Accent");Add(tabs,tab);
            }
            var privateSpace = B(L("私人空间"), () => System.Diagnostics.Process.Start(
                new System.Diagnostics.ProcessStartInfo(service.LocalOrigin + "/private-space?appearance=native") { UseShellExecute = true }));
            Add(tabs, privateSpace);
            return tabs;
        }
        ComboBox Select(StackPanel p,string label,IEnumerable<string> keys,IEnumerable<string> names,string current){
            var rows=keys.Zip(names,(k,n)=>new KeyValuePair<string,string>(k,n)).ToList();var box=new ComboBox{ItemsSource=rows,DisplayMemberPath="Value",SelectedValuePath="Key",MinHeight=31};
            box.SelectedValue=current;if(box.SelectedIndex<0&&rows.Count>0)box.SelectedIndex=0;Add(p,T(label,13,true),box);NameControl(box,label);return box;
        }
    }
}
