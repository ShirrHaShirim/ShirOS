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
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly string[] arts={"music","literature","film","painting","sculpture","photography","architecture","stage"};
        static readonly string[] artNamesSources={"音乐","文学","电影","绘画","装置","摄影","建筑","戏剧"};
        static string[] artNames { get { return UiLabels(artNamesSources); } }
        static string ArtName(string key){int i=Array.IndexOf(arts,key);return i<0?L("人物 / 组织"):artNames[i];}
        static string Endpoint(string domain){return domain=="music"?"music":domain=="literature"||domain=="people"||domain=="film"?"art/"+domain:"art/visual";}
        static Row ArtFields(string k){return arts.Skip(3).Contains(k)?D("domain",k):new Row();}
        Route ArtList(string k,string filter="",string kind=""){return new Route("artlist",k,"",ArtName(k)){Filter=filter,Day=kind};}
        void OpenArt(string k,Row item){Go(new Route("artdetail",k,item.S("id"),item.S("title",ArtName(k))));}
        int quoteIndex=new Random().Next(4);
        static readonly string[] quotes={"一切艺术都是无用的。","色彩是一种直接影响灵魂的力量。","诗人是世间未被承认的立法者。","美即是真，真即是美。"};
        static readonly string[] authors={"奥斯卡·王尔德 · 《道林·格雷的画像》序言","瓦西里·康定斯基 · 《论艺术的精神》第五章","珀西·比希·雪莱 · 《诗辩》","约翰·济慈 · 《希腊古瓮颂》"};
        static BitmapSource Decode(byte[] raw){var image=new BitmapImage();using(var stream=new MemoryStream(raw)){image.BeginInit();image.CacheOption=BitmapCacheOption.OnLoad;image.DecodePixelWidth=440;image.StreamSource=stream;image.EndInit();image.Freeze();}return image;}
        async Task<ImageSource> Cover(string k,Row item,CancellationToken ct){
            string source=item.Child("cover").S("src",item.Child("poster").S("data_url",item.Child("image").S("src")));
            try{
                if(source.StartsWith("data:image/")&&source.IndexOf(',')>0)return Decode(Convert.FromBase64String(source.Substring(source.IndexOf(',')+1)));
                if((k=="music"||k=="people")&&item.S("image_id")!="")return Decode(await service.Bytes("music/image-read",D("id",item.S("image_id")),ct));
            }catch(OperationCanceledException){throw;}catch(FormatException){}catch(NotSupportedException){}catch(IOException){}catch(InvalidOperationException){}
            return null;
        }
        async Task<Button> Sleeve(string k,Row item,bool compact,CancellationToken ct){
            var card=Tile(item.S("title"),ArtName(k),()=>OpenArt(k,item));var inner=(StackPanel)card.Content;var image=await Cover(k,item,ct);
            var art=new Border{Height=compact?64:130,CornerRadius=new CornerRadius(3),ClipToBounds=true,Margin=new Thickness(0,0,0,7),Background=Brush(k=="literature"?"#a95842":k=="music"?"#a1afb6":"#485c63")};
            if(image!=null)art.Child=new Image{Source=image,Stretch=Stretch.Uniform};
            else if(k=="music"){var disc=new Grid{Height=compact?62:120,Width=compact?62:120,HorizontalAlignment=HorizontalAlignment.Right};for(int i=0;i<7;i++)disc.Children.Add(new System.Windows.Shapes.Ellipse{Margin=new Thickness(i*3),Fill=Brush(i==6?"#c8ab7a":"#293845"),Stroke=Brush("#50616b"),StrokeThickness=.8});art.Child=disc;}
            else{var title=item.S("title");var initial=T(title.Length>0?StringInfo.GetNextTextElement(title):ArtName(k),compact?32:50);initial.Foreground=Brush("#f5edd4");initial.HorizontalAlignment=HorizontalAlignment.Center;initial.VerticalAlignment=VerticalAlignment.Center;art.Child=initial;}
            card.Background=Brush("Transparent");card.BorderThickness=new Thickness(0);card.Padding=new Thickness(0);inner.Children.Insert(0,art);return card;
        }
    }
}
