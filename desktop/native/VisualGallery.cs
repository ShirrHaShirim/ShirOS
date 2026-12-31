using System;
using System.Collections.Generic;
using System.Linq;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Shapes;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        string visualOpenPanel;
        Border VisualFrame(Row item,ImageSource image,double height,bool square=false) {
            var content=new Grid{ClipToBounds=true};
            var box=Box(content,"Tint",0);box.CornerRadius=new CornerRadius(10);box.Height=height;
            if(square)box.Width=height;
            if(image!=null){Add(content,new Image{Source=image,Stretch=Stretch.Uniform,Margin=new Thickness(height>260?24:12)});}
            else{
                byte tone=0;string id=item.S("id");if(id.Length>=2)byte.TryParse(id.Substring(id.Length-2),out tone);
                var tones=dark?new[]{"#333739","#343a35","#30383e","#3b3438"}:new[]{"#eeebe6","#e6e9e5","#e5e9eb","#ebe5e6"};
                box.Background=Brush(tones[tone%4]);
                bool photo=item.S("domain")=="photography";var shape=new Rectangle{Width=90,Height=65,HorizontalAlignment=HorizontalAlignment.Center,VerticalAlignment=VerticalAlignment.Center,
                    Stroke=Brush(dark?"#667077":"#bcc1bc"),StrokeThickness=1,Fill=new LinearGradientBrush(Brush(dark?"#404649":"#f6f4ef").Color,Brush(dark?"#48504d":"#d6dbd6").Color,photo?165:140)};
                content.SizeChanged+=(s,e)=>{shape.Width=Math.Max(0,e.NewSize.Width*(photo?.80:.64));shape.Height=Math.Max(0,e.NewSize.Height*(photo?.70:.65));};
                var note=T(L("暂无图片"),10,false,"Muted");note.VerticalAlignment=VerticalAlignment.Bottom;note.HorizontalAlignment=HorizontalAlignment.Right;note.Margin=new Thickness(10);
                Add(content,shape,note);
            }
            return box;
        }
        Button VisualCard(Row work,string domain,ImageSource image,string meta){
            var panel=Col();var art=VisualFrame(work,image,185);
            art.SizeChanged+=(s,e)=>{if(e.WidthChanged&&e.NewSize.Width>0)art.Height=e.NewSize.Width;};
            var title=T(work.S("title"),14,true);title.Margin=new Thickness(0,8,0,4);Add(panel,art,title,T(meta,12,false,"Muted"));
            var card=B("",()=>OpenArt(domain,work));card.Content=panel;card.Padding=new Thickness(0,0,0,10);card.Background=Brush("Transparent");card.BorderThickness=new Thickness(0);
            card.HorizontalContentAlignment=HorizontalAlignment.Stretch;card.VerticalContentAlignment=VerticalAlignment.Top;NameControl(card,work.S("title"));return card;
        }
        void VisualDisplay(Row item,string kind,StackPanel rootPanel,StackPanel main,StackPanel detail) {
            var cfg=VisualConfig(kind);var images=item.Rows("images");
            var cover=images.Count==0?null:VisualBitmap(images[0].S("src"),1100);
            string date=new[]{"created_on","shot_on","completed_on","premiere_on"}.Select(k=>item.S(k)).FirstOrDefault(v=>v!="");
            var hero=new Grid{Margin=new Thickness(0,8,0,18)};
            hero.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});hero.ColumnDefinitions.Add(new ColumnDefinition());
            hero.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});
            var thumb=VisualFrame(item,cover,92,true);thumb.Margin=new Thickness(0,0,18,0);Add(hero,thumb);
            var text=Col();text.VerticalAlignment=VerticalAlignment.Center;Grid.SetColumn(text,1);
            Add(text,T(VisualJoin(kind=="stage"?L(VisualSchema.Child("levels").S(item.S("entity_type","work"))):"",L(cfg.Child("forms").S(item.S("form"))),date),12,false,"Muted"),T(item.S("title"),31,true));
            if(item.S("original_title")!="")Add(text,T(item.S("original_title"),14,false,"Muted"));
            var creators=item.Rows("credits").Where(c=>new[]{"creator","director","choreographer"}.Contains(c.S("role"))).GroupBy(c=>c.S("person_id"));
            var links=Bar();foreach(var group in creators){var person=group.First().Child("person");string id=group.Key;var button=B(person.S("title"),()=>Go(new Route("artdetail","people",id,person.S("title")){Filter=kind}));button.Padding=new Thickness(3);button.BorderThickness=new Thickness(0);Add(links,button);}
            if(links.Children.Count>0)Add(text,links);Add(hero,text);
            var controls=Col();controls.VerticalAlignment=VerticalAlignment.Center;Grid.SetColumn(controls,2);int rating=item.N("rating");
            Add(controls,T(rating==0?L("未评分"):new string('★',rating)+new string('☆',Math.Max(0,7-rating)),15,true));Add(hero,controls);Add(rootPanel,hero);
            var layout=new Grid();layout.ColumnDefinitions.Add(new ColumnDefinition());layout.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(0)});
            layout.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});layout.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            var aside=Box(detail,"Paper",16);aside.VerticalAlignment=VerticalAlignment.Top;Add(layout,main,aside);Add(rootPanel,layout);
            bool opened=visualOpenPanel==item.S("id");
            Action arrange=()=>{
                bool wide=layout.ActualWidth>=850;
                layout.ColumnDefinitions[1].Width=new GridLength(wide&&opened?Math.Min(345,Math.Max(265,layout.ActualWidth*.32)):0);
                Grid.SetColumn(aside,wide?1:0);Grid.SetRow(aside,wide?0:1);
                aside.Margin=wide?new Thickness(18,0,0,0):new Thickness(0,12,0,0);aside.Visibility=opened?Visibility.Visible:Visibility.Collapsed;
            };
            Action toggle=()=>{opened=!opened;visualOpenPanel=opened?item.S("id"):null;arrange();if(opened&&layout.ActualWidth<850)aside.BringIntoView();};
            Add(controls,B(L("查看资料"),toggle));var heading=new DockPanel();var close=B("×",toggle);NameControl(close,L("关闭详情"));DockPanel.SetDock(close,Dock.Right);
            Add(heading,close,Heading(L("作品资料")));Add(detail,heading);layout.SizeChanged+=(s,e)=>arrange();arrange();
            if(images.Count>0||kind=="painting"||kind=="photography"){
                var picture=VisualFrame(item,cover,420);
                if(images.Count==0)Add(main,picture);
                else{
                    var large=B("",()=>VisualViewer(this,images,0,cfg));large.Content=picture;large.Padding=new Thickness(0);large.Margin=new Thickness(0);large.BorderThickness=new Thickness(0);large.HorizontalContentAlignment=HorizontalAlignment.Stretch;NameControl(large,L("查看原图"));Add(main,large);
                }
                if(images.Count>1){
                    var thumbs=new StackPanel{Orientation=Orientation.Horizontal};var scroll=new ScrollViewer{Content=thumbs,HorizontalScrollBarVisibility=ScrollBarVisibility.Auto,VerticalScrollBarVisibility=ScrollBarVisibility.Disabled,Margin=new Thickness(0,8,0,0)};
                    for(int i=0;i<images.Count;i++){int position=i;var row=images[i];var b=B("",()=>VisualViewer(this,images,position,cfg));var tile=Col();
                        Add(tile,VisualFrame(item,VisualBitmap(row.S("src"),160),70,true),T(L(VisualImageKinds(cfg).S(row.S("kind"))),11,false,"Muted"));
                        b.Content=tile;b.Padding=new Thickness(0);b.BorderThickness=new Thickness(0);b.ToolTip=row.S("caption");NameControl(b,L("查看原图")+" "+(i+1));Add(thumbs,b);}
                    Add(main,scroll);
                }
            }
        }
    }
}