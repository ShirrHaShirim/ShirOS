using System;
using System.IO;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        void CinemaReview(Row work) {
            var p=Col();var dialog=Modal(L("新增评价"),p,550,430);
            int rating=work.N("rating");var bar=Bar();var stars=new Button[7];var value=T("");
            Action draw=()=>{for(int i=0;i<7;i++)stars[i].Content=i<rating?"★":"☆";value.Text=rating==0?"未评分":rating+" / 7";};
            for(int i=0;i<7;i++){int n=i+1;stars[i]=B("",()=>{rating=n;draw();});NameControl(stars[i],L("评分 ")+n+" / 7");Add(bar,stars[i]);}
            Add(p,T(L("七星评分"),14,true),bar,value,B(L("清除评分"),()=>{rating=0;draw();}));draw();
            var comment=CinemaField(p,L("短评"),"",true,20000);
            CinemaFinish(dialog,p,L("保存评价"),()=>CinemaChange(work,"review",D("rating",rating==0?null:(object)rating,"comment",comment.Text)));
            dialog.ShowDialog();
        }
        void CinemaViewing(Row work){
            var p=Col();var dialog=Modal(L("记录观影"),p,520,390);
            var date=new DatePicker{SelectedDate=DateTime.Today};NameControl(date,L("观影日期"));Add(p,T(L("观影日期"),14,true),date);
            var note=CinemaField(p,L("观影笔记"),"",true,20000);
            CinemaFinish(dialog,p,L("保存记录"),async()=>{
                if(!date.SelectedDate.HasValue)throw new FormatException(L("请选择观影日期。"));
                await CinemaChange(work,"viewing",D("watched_on",date.SelectedDate.Value.ToString("yyyy-MM-dd",System.Globalization.CultureInfo.InvariantCulture),"note",note.Text));
            });dialog.ShowDialog();
        }
        static Uri CinemaVideoUri(Row source) {
            string address=source.S("address");
            if(source.S("type")=="local"){
                if(!Path.IsPathRooted(address)||!File.Exists(address))throw new IOException("找不到本地片源。");
                return new Uri(Path.GetFullPath(address));
            }
            Uri uri;if(!Uri.TryCreate(source.S("src",address),UriKind.Absolute,out uri)||(uri.Scheme!=Uri.UriSchemeHttps&&uri.Scheme!=Uri.UriSchemeHttp))
                throw new IOException("片源地址无效。");
            return uri;
        }
        void CinemaPlay(string title,Row source) {
            Uri uri;try{uri=CinemaVideoUri(source);}catch(IOException ex){Info(ex.Message);return;}
            var p=Col();var dialog=Modal(title,p,890,655);
            var player=new MediaElement{LoadedBehavior=MediaState.Manual,UnloadedBehavior=MediaState.Manual,Stretch=Stretch.Uniform,Height=390,Volume=.8};
            var background=new Border{Background=Brush("#111"),Child=player};var bar=Bar();
            var seek=new Slider{Minimum=0,Maximum=1,IsEnabled=false,Margin=new Thickness(0,8,0,6)};NameControl(seek,L("播放位置"));
            var volume=new Slider{Minimum=0,Maximum=1,Value=.8,Width=85,VerticalAlignment=VerticalAlignment.Center};NameControl(volume,L("音量"));
            var stamp=T("00:00",13,false,"Muted");var error=T("",14,false,"Muted");var time=new DispatcherTimer{Interval=TimeSpan.FromMilliseconds(300)};
            bool playing=false,refreshing=false;Button toggle=null;
            Action<bool> play=v=>{if(v)player.Play();else player.Pause();playing=v;toggle.Content=v?L("暂停"):L("播放");};
            toggle=B(L("播放"),()=>play(!playing));
            Func<double,string> format=seconds=>TimeSpan.FromSeconds(Math.Max(0,seconds)).ToString(seconds>=3600?@"h\:mm\:ss":@"m\:ss");
            Action tick=()=>{
                double pos=player.Position.TotalSeconds;
                if(!seek.IsMouseCaptureWithin && seek.IsEnabled){refreshing=true;seek.Value=pos;refreshing=false;}
                stamp.Text=format(pos)+(seek.IsEnabled?" / "+format(seek.Maximum):"");
            };
            time.Tick+=(s,e)=>tick();
            player.MediaOpened+=(s,e)=>{if(player.NaturalDuration.HasTimeSpan){seek.Maximum=player.NaturalDuration.TimeSpan.TotalSeconds;seek.IsEnabled=seek.Maximum>0;}time.Start();};
            player.MediaEnded+=(s,e)=>{play(false);player.Position=TimeSpan.Zero;tick();};
            player.MediaFailed+=(s,e)=>{time.Stop();playing=false;toggle.Content=L("播放");error.Text="Windows 无法播放这个片源。"+(e.ErrorException==null?"":" "+e.ErrorException.Message);};
            seek.ValueChanged+=(s,e)=>{if(!refreshing && seek.IsEnabled)player.Position=TimeSpan.FromSeconds(seek.Value);};
            volume.ValueChanged+=(s,e)=>player.Volume=volume.Value;
            Add(bar,toggle,B(L("从头播放"),()=>{player.Position=TimeSpan.Zero;play(true);}),stamp,T(L("音量"),13),volume);
            Add(p,background,seek,bar,T(source.S("title"),13,false,"Muted"),error);
            dialog.Loaded+=(s,e)=>{player.Source=uri;play(true);};dialog.Closed+=(s,e)=>{time.Stop();player.Close();};
            dialog.ShowDialog();
        }
    }
}