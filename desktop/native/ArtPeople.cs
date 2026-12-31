using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Threading;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        const int PeoplePageSize = 24;
        static readonly string[] personKinds = {"person", "group", "organization"};
        static readonly string[] personLabels = {"人物", "团体", "机构"};
        readonly Dictionary<string, ImageSource> personDefaults = new Dictionary<string, ImageSource>();
        readonly SemaphoreSlim portraitDownloads = new SemaphoreSlim(4);

        static string PersonKind(string key) {
            int index = Array.IndexOf(personKinds, key);
            return index >= 0 ? L(personLabels[index]) : key;
        }

        static IEnumerable<string> PersonStrings(Row row, string field) {
            object value;
            return row.TryGetValue(field, out value) && value is IEnumerable && !(value is string)
                ? ((IEnumerable)value).OfType<string>().Where(s => !String.IsNullOrWhiteSpace(s))
                : Enumerable.Empty<string>();
        }

        static bool PersonFlag(Row row, string field) {
            return String.Equals(row.S(field), "true", StringComparison.OrdinalIgnoreCase);
        }

        static ComboBox PeopleSelect(string label, IEnumerable<string> keys, Func<string, string> display, string selected) {
            var box = new ComboBox {MinWidth = 108, Margin = new Thickness(0,0,8,4),
                VerticalContentAlignment = VerticalAlignment.Center, Padding = new Thickness(8,5,8,5),
                SelectedValuePath = "Tag"};
            foreach (string key in keys) box.Items.Add(new ComboBoxItem {Tag = key, Content = display(key)});
            box.SelectedValue = selected;
            NameControl(box, label);
            return box;
        }

        static string PersonChoice(ComboBox control) {
            var item = control.SelectedItem as ComboBoxItem;
            return item == null ? "" : Convert.ToString(item.Tag);
        }

        ImageSource DefaultPersonImage(string kind) {
            if (!personKinds.Contains(kind)) kind = "person";
            ImageSource fallback;
            if (!personDefaults.TryGetValue(kind, out fallback))
                personDefaults[kind] = fallback = Bitmap(Asset("music-avatars/" + kind + ".png"));
            return fallback;
        }

        static ImageSource PeopleImage(string data) {
            int comma = data.IndexOf(',');
            if (comma < 0 || !data.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase)) return null;
            try { return Decode(Convert.FromBase64String(data.Substring(comma+1))); }
            catch (FormatException) { return null; }
            catch (IOException) { return null; }
            catch (NotSupportedException) { return null; }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
        }

        Border PeoplePortrait(Row row, double size) {
            var frame = new Border {Width = size, Height = size, CornerRadius = new CornerRadius(9),
                HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Top};
            ImageSource image = PeopleImage(row.S("image"));
            var paint = new ImageBrush(image ?? DefaultPersonImage(row.S("kind"))) {Stretch = Stretch.UniformToFill};
            frame.Background = paint;
            string imageId = row.S("image_id");
            if (image != null || imageId == "") return frame;
            CancellationTokenSource pendingPortrait = null;
            frame.Loaded += async (s,e) => {
                if (pendingPortrait != null || image != null) return;
                var request = new CancellationTokenSource();
                pendingPortrait = request;
                try {
                    await portraitDownloads.WaitAsync(request.Token);
                    try {
                        var bytes = await service.Bytes("music/image-read", D("id",imageId,"image_variant","card"), request.Token);
                        request.Token.ThrowIfCancellationRequested();
                        image = Decode(bytes);
                        paint.ImageSource = image;
                    } finally { portraitDownloads.Release(); }
                } catch (OperationCanceledException) {}
                  catch (IOException) {}
                  catch (InvalidOperationException) {}
                  catch (NotSupportedException) {}
                  catch (System.Net.Http.HttpRequestException) {}
                  catch (ArgumentException) {}
                finally {
                    if (pendingPortrait == request) pendingPortrait = null;
                    request.Dispose();
                }
            };
            frame.Unloaded += (s,e) => { if (pendingPortrait != null) pendingPortrait.Cancel(); };
            return frame;
        }

        static UniformGrid PeopleCards(double minWidth) {
            var grid = new UniformGrid {Columns = 1};
            grid.SizeChanged += (s,e) => {
                int columns = Math.Max(1,(int)(e.NewSize.Width / minWidth));
                if (grid.Columns != columns) grid.Columns = columns;
            };
            return grid;
        }

        static WrapPanel PersonBadges(Row row) {
            var tags = new WrapPanel();
            foreach (var domain in PersonStrings(row,"domains").Distinct()) {
                var badge = new Border {Child = T(ArtName(domain),11,false,"Muted"), CornerRadius = new CornerRadius(5),
                    Padding = new Thickness(6,3,6,3), Margin = new Thickness(0,0,4,3)};
                badge.SetResourceReference(Border.BackgroundProperty, "Tint");
                Add(tags, badge);
            }
            return tags;
        }

        void OpenPerson(Row item, string scope) {
            Go(new Route("artdetail","people",item.S("id"),item.S("title","人物档案")) {Filter = scope});
        }

        Button PersonCard(Row item, string scope) {
            var button = B("", () => OpenPerson(item,scope));
            button.Padding = new Thickness(10,18,10,14);
            button.Margin = new Thickness(0,0,12,12);
            button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
            var column = Col();
            var name = T(item.S("title"),14,true);
            name.TextAlignment = TextAlignment.Center;
            name.Margin = new Thickness(0,8,0,3);
            var kind = T(PersonKind(item.S("kind")),11,false,"Muted");
            kind.TextAlignment = TextAlignment.Center;
            var tags = PersonBadges(item);
            tags.HorizontalAlignment = HorizontalAlignment.Center;
            tags.Margin = new Thickness(0,6,0,0);
            Add(column, PeoplePortrait(item,80), name, kind, tags);
            button.Content = column;
            NameControl(button,item.S("title"));
            return button;
        }

        async Task<FrameworkElement> ArtPeople(Route r, CancellationToken ct) {
            if (r.Page == "artdetail") return await PersonProfile(r,ct);
            string scope = arts.Contains(r.Filter) ? r.Filter : "";
            var page = Col();
            Add(page, Heading(scope == "" ? L("人物 / 组织") : ArtName(scope) + L("人物 / 组织")));
            var toolbar = Bar();
            var search = new TextBox {Text = r.Query, MinWidth = 175, Width = 256, MaxLength = 250,
                ToolTip = L("搜索人物、团体与机构"), Margin = new Thickness(0,0,8,4)};
            NameControl(search,L("搜索人物、团体与机构"));
            var kind = PeopleSelect(L("人物与组织类型"),new[]{""}.Concat(personKinds),
                x => x == "" ? "全部类型" : PersonKind(x),r.Day);
            var domain = PeopleSelect(L("所属艺术领域"),new[]{""}.Concat(arts),x => x == "" ? "全部领域" : ArtName(x),r.Id);
            Add(toolbar,search,kind);
            if (scope == "") Add(toolbar,domain);
            else Add(toolbar,B(L("人物 / 组织总览"), () => Go(ArtList("people"))),B(L("返回") + ArtName(scope), () => Go(ArtList(scope))));
            var create = B(L("新建人物"), () => PeopleEditor(new Row(),scope),true);
            if (scope != "" && scope != "music") Add(toolbar,create);
            var status = T("",12,false,"Muted");
            status.Margin = new Thickness(0,0,0,12);
            var results = Col();
            Add(page, toolbar,status,results);
            Func<CancellationToken,Task> load = async token => {
                string selectedDomain = scope == "" ? r.Id : scope;
                var response = await service.Get("art/people/list",D("query",r.Query.Trim(),"kind",r.Day == "" ? null : r.Day,
                    "domain",selectedDomain == "" ? null : selectedDomain,"sort","title_asc","limit",PeoplePageSize,"offset",r.Offset),token);
                token.ThrowIfCancellationRequested();
                int total = response.N("total");
                results.Children.Clear();
                create.Visibility = PersonFlag(response.Child("capabilities"),"editing") ? Visibility.Visible : Visibility.Collapsed;
                status.Text = total + " 项";
                var items = response.Rows().GroupBy(x => x.S("id")).Select(group => group.First()).ToList();
                if (items.Count == 0) {
                    Add(results, Heading(L("没有匹配的人物或组织")),T(L("调整名称、类型或领域再试。"),13,false,"Muted"));
                } else {
                    var cards = PeopleCards(168);
                    foreach (var item in items) Add(cards,PersonCard(item,scope));
                    Add(results,cards);
                }
                Pager(results,r,total,PeoplePageSize);
            };
            await load(ct);
            var timer = new DispatcherTimer {Interval = TimeSpan.FromMilliseconds(250)};
            CancellationTokenSource active = null;
            Action immediate = async () => {
                timer.Stop();
                if (active != null) active.Cancel();
                var request = new CancellationTokenSource();
                active = request;
                try { status.Text = "正在读取…"; await load(request.Token); }
                catch (OperationCanceledException) {}
                catch (Exception ex) {
                    if (!request.IsCancellationRequested) {
                        status.Text = "读取人物库未完成";
                        results.Children.Clear();
                        Add(results,T(ex.Message,12,false,"Muted"),B(L("重试"),() => Reload()));
                    }
                } finally {
                    if (active == request) active = null;
                    request.Dispose();
                }
            };
            Action update = () => {
                if (active != null) active.Cancel();
                r.Query = search.Text;
                r.Day = PersonChoice(kind);
                if (scope == "") r.Id = PersonChoice(domain);
                r.Offset = 0;
            };
            timer.Tick += (s,e) => immediate();
            search.TextChanged += (s,e) => {update(); timer.Stop(); timer.Start();};
            search.KeyDown += (s,e) => {if (e.Key == Key.Enter) {e.Handled = true; immediate();}};
            kind.SelectionChanged += (s,e) => {update(); immediate();};
            domain.SelectionChanged += (s,e) => {update(); immediate();};
            page.Unloaded += (s,e) => {timer.Stop(); if (active != null) active.Cancel();};
            return page;
        }
    }
}