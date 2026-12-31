using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        async Task<FrameworkElement> PersonProfile(Route route, CancellationToken ct) {
            string scope = arts.Contains(route.Filter) ? route.Filter : "";
            var response = await service.Get("art/people/detail",D("id",route.Id,"domain",scope == "" ? null : scope),ct);
            var item = response.Child("item"); SyncArtCrumbs(route,item,ct);
            var page = Col();
            var navBar = Bar();
            Add(navBar,B(L("← 人物 / 组织"), () => Go(ArtList("people",scope))));
            if (scope != "") Add(navBar,B(L("人物 / 组织总览"), () => Go(ArtList("people"))));
            Add(page,navBar);

            var hero = new DockPanel {LastChildFill = true};
            var portrait = PeoplePortrait(item,112);
            portrait.Margin = new Thickness(0,0,24,0);
            DockPanel.SetDock(portrait,Dock.Left);
            Add(hero,portrait);
            bool hasMusic = PersonStrings(item,"domains").Contains("music");
            if (PersonFlag(response.Child("capabilities"),"editing") && !PersonFlag(item,"archived")) {
                var edit = B(L("编辑"),() => {
                    if (hasMusic) Run(async () => {
                        var detail = await service.Get("music/detail",D("id",item.S("id")),CancellationToken.None);
                        if (this.route == route) await MusicEdit(detail.Child("item"),detail.Child("item").S("kind"),null,CancellationToken.None);
                    });
                    else PeopleEditor(item,scope);
                });
                edit.VerticalAlignment = VerticalAlignment.Top;
                NameControl(edit,L("编辑 ") + item.S("title"));
                DockPanel.SetDock(edit,Dock.Right);
                Add(hero,edit);
            }
            var intro = Col();
            var title = T(item.S("title"),28,true);
            title.Margin = new Thickness(0,0,0,8);
            Add(intro,title,PersonBadges(item));
            if (item.S("description") != "") {
                var description = T(item.S("description"),13,false,"Muted");
                description.Margin = new Thickness(0,7,0,5);
                Add(intro,description);
            }
            if (hasMusic) {
                var music = B(L("查看音乐资料"),() => OpenArt("music",item));
                music.HorizontalAlignment = HorizontalAlignment.Left;
                Add(intro,music);
            }
            Add(hero,intro);
            var header = Box(hero,"Paper",24);
            header.CornerRadius = new CornerRadius(16);
            header.Margin = new Thickness(0,0,0,22);
            Add(page,header);

            var info = PersonInformation(item,scope);
            var credits = item.Rows("contributions").Where(x => x.S("id") != "")
                .GroupBy(x => Tuple.Create(x.S("domain"),x.S("id"))).ToList();
            if (credits.Count == 0) {
                info.HorizontalAlignment = HorizontalAlignment.Left;
                info.MaxWidth = 720;
                Add(page,info);
                return page;
            }
            var works = Col();
            Add(works,Heading(L("相关作品与参与")));
            var grid = PeopleCards(166);
            foreach (var group in credits) {
                var credit = group.First();
                var roles = String.Join(" · ",group.Select(x => x.S("role")).Where(x => x != "").Distinct());
                var cover = group.Select(x => x.S("image")).FirstOrDefault(x => x != "") ?? "";
                Add(grid,PersonCreditCard(credit,roles,cover));
            }
            Add(works,grid);
            var layout = new Grid();
            layout.ColumnDefinitions.Add(new ColumnDefinition());
            layout.ColumnDefinitions.Add(new ColumnDefinition());
            layout.RowDefinitions.Add(new RowDefinition {Height = GridLength.Auto});
            layout.RowDefinitions.Add(new RowDefinition {Height = GridLength.Auto});
            Action<double> arrange = width => {
                bool wide = width >= 740;
                layout.ColumnDefinitions[0].Width = wide ? new GridLength(0.8,GridUnitType.Star) : new GridLength(1,GridUnitType.Star);
                layout.ColumnDefinitions[1].Width = wide ? new GridLength(2,GridUnitType.Star) : new GridLength(0);
                info.Margin = new Thickness(0,0,wide ? 28 : 0,wide ? 0 : 12);
                Grid.SetColumn(works,wide ? 1 : 0);
                Grid.SetRow(works,wide ? 0 : 1);
            };
            arrange(ActualWidth-270);
            layout.SizeChanged += (s,e) => {if (e.WidthChanged) arrange(e.NewSize.Width);};
            Add(layout,info,works);
            Add(page,layout);
            return page;
        }

        StackPanel PersonInformation(Row item, string scope) {
            string kind = item.S("kind");
            var info = Col();
            Add(info,Heading(kind == "person" ? L("个人资料") : kind == "group" ? L("团体资料") : L("机构资料")));
            var facts = new Grid();
            facts.ColumnDefinitions.Add(new ColumnDefinition {Width = new GridLength(90)});
            facts.ColumnDefinitions.Add(new ColumnDefinition());
            var languages = PersonStrings(item,"languages").Select(x => x == "zh" ? "中文" : x == "en" ? "English" : x);
            var roles = item.Rows("contributions").Select(x => x.S("role")).Where(x => x != "").Distinct();
            var fields = new[] {
                new[]{"原名",item.S("original_name")}, new[]{"别名",String.Join(" / ",PersonStrings(item,"aliases"))},
                new[]{"国家 / 地区",item.S("country")}, new[]{"所在地",item.S("location")}, new[]{"出生日期",item.S("born_on")},
                new[]{"逝世日期",item.S("died_on")}, new[]{"成立时间",item.S("founded_on")}, new[]{"解散 / 结束时间",item.S("dissolved_on")},
                new[]{"使用语言",String.Join(" / ",languages)}, new[]{"参与身份",String.Join(" · ",roles)}
            };
            foreach (var pair in fields.Where(pair => pair[1] != "")) {
                int i = facts.RowDefinitions.Count;
                facts.RowDefinitions.Add(new RowDefinition {Height = GridLength.Auto});
                var label = T(pair[0],12,false,"Muted");
                var value = T(pair[1],13);
                label.Margin = value.Margin = new Thickness(0,2,8,9);
                Grid.SetRow(label,i); Grid.SetRow(value,i); Grid.SetColumn(value,1);
                Add(facts,label,value);
            }
            Add(info,facts);
            if (item.S("biography") != "") Add(info,Heading(kind == "person" ? L("生平与创作") : L("发展与活动")),T(item.S("biography"),13));
            var members = item.Rows("members");
            if (members.Any()) {
                Add(info,Heading(L("成员")));
                foreach (var member in members.Where(x => x.S("id") != "")) {
                    var button = Tile(member.S("title"),member.S("role"),() => OpenPerson(member,""));
                    Add(info,button);
                }
            }
            var sources = item.Rows("sources");
            if (sources.Any()) {
                Add(info,Heading(L("资料来源")));
                foreach (var source in sources) {
                    string title = source.S("title");
                    if (title == "") title = source.S("platform");
                    if (title != "") Add(info,T(title,13,true));
                    if (source.S("note") != "") Add(info,T(source.S("note"),12,false,"Muted"));
                }
            }
            return info;
        }

        Button PersonCreditCard(Row credit, string roles, string cover) {
            string domain = credit.S("domain"), title = credit.S("title");
            var button = B("", () => {
                if (arts.Contains(domain)) OpenArt(domain,credit);
                else Run(() => RelatedArtWork(credit));
            });
            button.BorderThickness = new Thickness(0);
            button.Margin = new Thickness(0,0,12,16);
            button.Padding = new Thickness(0);
            button.Background = Brushes.Transparent;
            button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            var column = Col();
            var art = new Border {Height = 160, CornerRadius = new CornerRadius(9), Padding = new Thickness(10)};
            var paint = PeopleImage(cover);
            if (paint != null) art.Background = new ImageBrush(paint) {Stretch = Stretch.UniformToFill};
            else art.SetResourceReference(Border.BackgroundProperty,"Tint");
            var lettering = new Grid();
            var domainTag = CreditTag(arts.Contains(domain) ? ArtName(domain) : domain);
            domainTag.VerticalAlignment = VerticalAlignment.Top;
            var typeTag = CreditTag(credit.S("kind") == "release" ? "发行" : credit.S("kind") == "recording" ? "录音" : "作品");
            typeTag.VerticalAlignment = VerticalAlignment.Bottom;
            Add(lettering,domainTag,typeTag);
            if (paint == null) {
                var text = new StringInfo(title);
                var printed = T(text.SubstringByTextElements(0,Math.Min(6,text.LengthInTextElements)),22);
                printed.FontFamily = new FontFamily("STSong, SimSun, Georgia");
                printed.VerticalAlignment = VerticalAlignment.Center;
                Add(lettering,printed);
            }
            art.Child = lettering;
            var name = T(title,14,true);
            name.Margin = new Thickness(0,7,0,2);
            Add(column,art,name,T(roles,12,false,"Muted"));
            button.Content = column;
            NameControl(button,title);
            return button;
        }

        static Border CreditTag(string label) {
            var tag = new Border {Child = T(label,10,false,"Muted"), CornerRadius = new CornerRadius(4),
                HorizontalAlignment = HorizontalAlignment.Left,Padding = new Thickness(5,2,5,2)};
            tag.SetResourceReference(Border.BackgroundProperty,"Paper");
            return tag;
        }

        async Task RelatedArtWork(Row credit) {
            var original = route;
            var response = await service.Get("art/works/detail",D("id",credit.S("id")),CancellationToken.None);
            if (route != original) return;
            var item = response.Child("item");
            var column = Col();
            Add(column,Heading(item.S("title",credit.S("title"))),T(item.S("description")));
            var modal = Modal(item.S("title",credit.S("title")),column);
            foreach (var person in item.Rows("contributors").Where(x => x.S("id") != "")) {
                Add(column,Tile(person.S("title"),person.S("role"),() => {modal.Close(); OpenPerson(person,"");}));
            }
            Add(column,B(L("关闭"),() => modal.Close()));
            modal.ShowDialog();
        }
    }
}