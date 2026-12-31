using System;
using System.Collections.Generic;
using System.Globalization;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly Dictionary<string,string> hgPaths=new Dictionary<string,string>{
            {"music","M9 18V5l12-2v13M9 9l12-2M9 18c0 2-6 3-6 0s6-3 6 0m12-2c0 2-6 3-6 0s6-3 6 0"},
            {"literature","M12 5v16M3 3l9 2 9-2v16l-9 2-9-2z"},
            {"film","M3 4h18v16H3zM7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4"},
            {"painting","M3 3h18v18H3zM3 17l6-7 5 6 3-3 4 5M15 7h.01"},
            {"sculpture","M6 21h12M8 17h8v4H8zM8 17l-2-7 6-7 6 7-2 7M6 10h12M12 3v14"},
            {"photography","M3 7h5l2-3h4l2 3h5v13H3zM16 13a4 4 0 1 1-8 0 4 4 0 0 1 8 0"},
            {"architecture","M3 21h18M5 21V9l7-6 7 6v12M9 21v-6h6v6M9 10h6"},
            {"stage","M3 4c4 2 6 2 10 0v8c0 4-5 6-5 6s-5-2-5-6zM6 9h1m2 0h1M6 13h4M16 7l5 1v8c0 4-5 6-5 6l-3-2"},
            {"people","M8 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M1 21v-3c0-6 14-6 14 0v3M16 4c5 0 5 7 0 7m2 4c3 0 5 2 5 6"},
            {"read","M12 5v16M3 3l9 2 9-2v16l-9 2-9-2zM14.5 10.5l1.6 1.5 3-4"},
            {"history","M3 5v5h5M3 10a9 9 0 1 1 1 8M12 7v6l4 2"},
            {"heart","M12 21 3 12C-3 4 7-1 12 6c5-7 15-2 9 6z"},
            {"star","m12 2 3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1z"}
        };
        static FrameworkElement HgIcon(string key,double size){
            var svg=new Canvas{Width=24,Height=24};
            var path=new System.Windows.Shapes.Path{Data=Geometry.Parse(hgPaths[key]),StrokeThickness=1.55,StrokeStartLineCap=PenLineCap.Round,StrokeEndLineCap=PenLineCap.Round,StrokeLineJoin=PenLineJoin.Round};
            path.SetResourceReference(Shape.StrokeProperty,"Muted");svg.Children.Add(path);return new Viewbox{Width=size,Height=size,Child=svg,VerticalAlignment=VerticalAlignment.Center,HorizontalAlignment=HorizontalAlignment.Center};
        }
        sealed class HgCover:FrameworkElement {
            static readonly string[,] vinyl={{"#a4afb6","#253543","#405260","#ddb77a"},{"#b5bea3","#293d35","#46594d","#e9cf92"},{"#af998a","#3c3033","#55474a","#dac9ab"}};
            static readonly string[,] cloth={{"#ac513c","#fcf1ce"},{"#e3d0a0","#554836"},{"#456567","#eceddb"}};
            readonly string domain,initial;
            readonly int tone;readonly bool compact;
            public ImageSource Picture;
            public HgCover(string domain,string title,bool compact){
                this.domain=domain;this.compact=compact;title=title.Trim();initial=title.Length==0?"":StringInfo.GetNextTextElement(title);
                int value=0;for(int i=0,n=1;i<title.Length;i++,n++){int cp=char.IsSurrogatePair(title,i)?char.ConvertToUtf32(title,i++):title[i];value=(value+(int)((long)n*cp%3))%3;}tone=value;
                IsHitTestVisible=false;ClipToBounds=true;
            }
            protected override Size MeasureOverride(Size constraint){
                double width=compact?52:double.IsInfinity(constraint.Width)?124:constraint.Width;
                return new Size(width,compact?52:width*1.25);
            }
            protected override void OnRender(DrawingContext dc){
                double w=ActualWidth,h=ActualHeight;if(w<1||h<1)return;var rect=new Rect(0,0,w,h);
                dc.PushClip(new RectangleGeometry(rect,3,3));
                if(Picture!=null&&Picture.Width>0&&Picture.Height>0){
                    dc.DrawRectangle(domain=="film"?Brush("#262728"):(Brush)FindResource("Tint"),null,rect);
                    double scale=compact?Math.Max(w/Picture.Width,h/Picture.Height):Math.Min(w/Picture.Width,h/Picture.Height);
                    double pw=Picture.Width*scale,ph=Picture.Height*scale;
                    dc.DrawImage(Picture,new Rect((w-pw)/2,(h-ph)/2,pw,ph));
                }else if(domain=="music"){
                    var ink=Brush(vinyl[tone,1]);var line=new Pen(Brush(vinyl[tone,2]),Math.Max(.7,w*.007));
                    dc.DrawRectangle(Brush(vinyl[tone,0]),null,rect);
                    double r=w*.64;var center=new Point(w*(tone==2?-.35:.08)+r,h*(tone==2?1.07:1.13)-r);
                    dc.DrawEllipse(ink,null,center,r,r);
                    for(int i=1;i<=16;i++)dc.DrawEllipse(null,line,center,r*i/16,r*i/16);
                    dc.DrawEllipse(Brush(vinyl[tone,3]),null,center,r*.21,r*.21);dc.DrawEllipse(ink,null,center,r*.024,r*.024);
                }else{
                    bool book=domain=="literature";var print=Brush(book?cloth[tone,1]:"#393c37");dc.DrawRectangle(Brush(book?cloth[tone,0]:"#e4ded0"),null,rect);
                    if(book){
                        dc.DrawLine(new Pen(Brush("#27000000"),1.5),new Point(w*.08,0),new Point(w*.08,h));
                        foreach(var y in new[]{h*.13,h*.13+2,h*.88-2,h*.88})dc.DrawLine(new Pen(print,.8),new Point(.16*w,y),new Point(.9*w,y));
                    }else{
                        dc.PushTransform(new TranslateTransform(w*.11,h*.1));dc.PushTransform(new ScaleTransform(.6,.6));dc.DrawGeometry(null,new Pen(print,1.6),Geometry.Parse(hgPaths[domain]));dc.Pop();dc.Pop();
                    }
                    var letter=new FormattedText(initial,CultureInfo.CurrentUICulture,FlowDirection.LeftToRight,new Typeface("Georgia, SimSun"),Math.Max(12,w*.48),print,VisualTreeHelper.GetDpi(this).PixelsPerDip);
                    dc.DrawText(letter,new Point(Math.Max(0,w*.88-letter.Width),Math.Max(0,h*(book?.79:.92)-letter.Height)));
                }
                dc.Pop();
            }
        }
        readonly SemaphoreSlim hgImages=new SemaphoreSlim(3,3);
        Button HgCard(string domain,Row item,bool compact,CancellationToken token){
            string title=item.S("title");var art=new HgCover(domain,title,compact);var words=Col();words.VerticalAlignment=VerticalAlignment.Center;
            var caption=HgText(title,14,true,"Ink",true);caption.TextWrapping=TextWrapping.Wrap;caption.LineHeight=19;caption.MaxHeight=38;
            Add(words,caption,HgText(ArtName(domain),12,false,"Muted"));
            Panel inner;
            if(compact){
                var row=new Grid();row.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(52)});row.ColumnDefinitions.Add(new ColumnDefinition());words.Margin=new Thickness(9,0,0,0);Grid.SetColumn(words,1);inner=row;
            }else{inner=Col();words.Margin=new Thickness(0,7,0,0);}
            Add(inner,art,words);var b=HgButton(title+" · "+L(ArtName(domain)),inner,()=>OpenArt(domain,item));b.ToolTip=title;b.VerticalAlignment=VerticalAlignment.Top;b.Margin=new Thickness(0,0,8,8);b.Padding=new Thickness(1);
            string inline=item.Child("cover").S("src",item.Child("poster").S("data_url"));
            if(inline!=""||item.S("image_id")!="")HgVisible(b,async ()=>{
                await hgImages.WaitAsync(token);
                try{
                    var img=await Task.Run(()=>Cover(domain,item,token),token);
                    if(img==null&&inline!=""&&item.S("image_id")!=""&&domain=="music")img=Decode(await service.Bytes("music/image-read",D("id",item.S("image_id")),token));
                    if(!token.IsCancellationRequested&&img!=null){art.Picture=img;art.InvalidateVisual();}
                }finally{hgImages.Release();}
            },token);
            return b;
        }
    }
}
