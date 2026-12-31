using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static int MusicNumber(TextBox field,string label,int max) {
            int n;
            if(!Int32.TryParse(field.Text.Trim(),NumberStyles.None,CultureInfo.InvariantCulture,out n)||n<1||n>max)
                throw new InvalidOperationException(label+L("应为 1 至 ")+max+L(" 的整数。"));
            return n;
        }
        async Task MusicTrack(Row release,Row track,CancellationToken ct) {
            if(release==null) {
                if(track==null||track.S("release_id")=="")throw new InvalidOperationException(L("请选择所属发行。"));
                release=(await MusicGet("detail",D("id",track.S("release_id")),ct)).Child("item");
            }
            bool isNew=track==null;
            int next=release.Rows("tracks").Where(x=>x.N("disc")==1).Select(x=>x.N("position")).DefaultIfEmpty(0).Max()+1;
            var panel=Col();var w=Modal((isNew?L("添加曲目"):L("编辑曲目"))+" · "+release.S("title"),panel,720,730);
            var title=Field(panel,L("曲名"),track.S("title"));title.MaxLength=500;
            var row=Bar();Add(panel,row);var fields=new List<TextBox>();
            foreach(var pair in new[]{new[]{"碟号",track.S("disc","1")},new[]{"曲序",track.S("position",next.ToString())},new[]{"时长（秒）",track.S("duration_seconds")}}) {
                var col=Col();col.Width=145;col.Margin=new Thickness(0,0,12,8);Add(row,col);fields.Add(Field(col,pair[0],pair[1]));
            }
            var draft=MusicRelationDraft(track);
            Add(panel,new Expander{Header=L("曲目关联"),Content=MusicRelationPanel(w,"track",track.S("id"),draft,ct),Margin=new Thickness(0,8,0,10)});
            var extras=Col();var notes=new Dictionary<string,TextBox>();
            foreach(var pair in new[]{new[]{"description","介绍"},new[]{"source_notes","来源说明"},new[]{"lyrics","歌词"},new[]{"critical_reception","专业评价"},new[]{"personal_notes","个人笔记"}}) {
                var input=Field(extras,pair[1],track.S(pair[0]),true);input.MinHeight=65;input.MaxHeight=130;
                input.MaxLength=pair[0]=="source_notes"?10000:20000;notes[pair[0]]=input;
            }
            Add(panel,new Expander{Header=L("介绍与笔记"),Content=extras,Margin=new Thickness(0,0,0,12)});
            var bar=Bar();Add(panel,bar);
            Add(bar,MusicDialogAction(w,isNew?L("添加曲目"):L("保存曲目"),async delegate {
                var value=MusicTrackBase(track,draft);
                value["title"]=MusicRequired(title.Text,L("曲名"));value["disc"]=MusicNumber(fields[0],L("碟号"),100);value["position"]=MusicNumber(fields[1],L("曲序"),1000);
                value["duration_seconds"]=String.IsNullOrWhiteSpace(fields[2].Text)?null:(object)MusicNumber(fields[2],L("时长"),Int32.MaxValue);
                foreach(var kv in notes)if(isNew||kv.Value.Text!=track.S(kv.Key))value[kv.Key]=kv.Value.Text;
                var req=MusicVersion(isNew?release:track);
                if(isNew)req["object"]=D("tracks",new[]{value});
                else {req["track"]=value;req["release_revision"]=release.N("revision");}
                await MusicGet(isNew?"save":"track-save",req,ct);w.DialogResult=true;
            },true),B(L("取消"),()=>w.DialogResult=false));
            if(w.ShowDialog()==true)Reload();
        }
        async Task MusicPromote(Row item,CancellationToken ct) {
            var p=Col();var w=Modal(L("建立独立录音 · ")+item.S("title"),p,580,350);
            Row chosen=null,created=null;var display=T(L("尚未选择录音组"),15);var controls=Bar();var actions=Bar();
            Add(p,T(L("选择这条独立录音所属的整张录音或录音组。"),14),controls,display,actions);
            var commit=MusicDialogAction(w,L("建立独立录音"),async delegate {
                if(chosen==null)return;
                var args=MusicVersion(item);args["recording_id"]=chosen.S("id");
                var result=await MusicGet("track-promote",args,ct);created=result.Child("item");w.DialogResult=true;
            },true);commit.IsEnabled=false;
            Add(controls,MusicDialogAction(w,L("选择所属录音"),async delegate {
                var picked=await MusicPickObject(w,L("选择所属整张录音或录音组"),new[]{"recording"},"parent_recording",ct);
                if(picked!=null){chosen=picked;display.Text=chosen.S("title");commit.IsEnabled=true;}
            }));
            Add(actions,commit,B(L("取消"),()=>w.DialogResult=false));
            if(w.ShowDialog()==true&&created!=null)MusicNavigate(created.S("id"),created.S("title"));
            await Task.FromResult(0);
        }
    }
}