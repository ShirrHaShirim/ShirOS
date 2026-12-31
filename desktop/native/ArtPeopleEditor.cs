using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Microsoft.Win32;
using Row = System.Collections.Generic.Dictionary<string, object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string PeopleAvatarMime(byte[] bytes) {
            if (bytes.Length >= 8 && bytes.Take(8).SequenceEqual(new byte[]{137,80,78,71,13,10,26,10})) return "image/png";
            if (bytes.Length >= 3 && bytes[0] == 255 && bytes[1] == 216 && bytes[2] == 255) return "image/jpeg";
            if (bytes.Length >= 12 && System.Text.Encoding.ASCII.GetString(bytes,0,4) == "RIFF" &&
                System.Text.Encoding.ASCII.GetString(bytes,8,4) == "WEBP") return "image/webp";
            return null;
        }

        static string[] PersonListValue(string text) {
            return text.Split(new[]{',','，','、','\r','\n'},StringSplitOptions.RemoveEmptyEntries)
                .Select(value => value.Trim()).Where(value => value.Length > 0).ToArray();
        }

        void PeopleEditor(Row item, string scope) {
            bool creating = item.S("id") == "";
            var panel = Col();
            var dialog = Modal(creating ? L("新建人物 / 组织") : L("编辑 ") + item.S("title"),panel,650,
                Math.Min(800,SystemParameters.WorkArea.Height-40));
            var title = Field(panel,L("人物名称"),item.S("title"));
            title.MaxLength = 500;
            Add(panel,T(L("人物与组织类型"),13,true));
            var kind = PeopleSelect(L("人物与组织类型"),personKinds,PersonKind,item.S("kind","person"));
            kind.IsEnabled = creating;
            kind.HorizontalAlignment = HorizontalAlignment.Left;
            Add(panel,kind);
            var preview = PeoplePortrait(item,80);
            preview.Margin = new Thickness(0,0,16,0);
            var avatarBar = new DockPanel {Margin = new Thickness(0,12,0,8)};
            DockPanel.SetDock(preview,Dock.Left);
            Add(avatarBar,preview);
            var avatarTools = Col();
            var selectedFile = T("",12,false,"Muted");
            string imageValue = null;
            var feedback = T("",13,false,"Muted");
            feedback.Margin = new Thickness(0,10,0,2);
            var choose = B(item.S("image") == "" ? L("上传头像") : L("更换头像"),() => {
                var picker = new OpenFileDialog {Title = L("选择头像"),Filter = "图片 (*.png;*.jpg;*.jpeg;*.webp)|*.png;*.jpg;*.jpeg;*.webp"};
                if (picker.ShowDialog(dialog) != true) return;
                try {
                    var info = new FileInfo(picker.FileName);
                    if (info.Length > 1499976) throw new InvalidDataException(L("头像文件不能超过 1.5 MB。"));
                    byte[] raw = File.ReadAllBytes(info.FullName);
                    string mime = PeopleAvatarMime(raw);
                    if (raw.Length > 1499976 || mime == null) throw new InvalidDataException(L("请选择不超过 1.5 MB 的 PNG、JPEG 或 WebP 图片。"));
                    var data = "data:" + mime + ";base64," + Convert.ToBase64String(raw);
                    var bitmap = PeopleImage(data);
                    if (bitmap == null) throw new InvalidDataException(L("无法读取这张头像。"));
                    ((ImageBrush)preview.Background).ImageSource = bitmap;
                    imageValue = data;
                    selectedFile.Text = info.Name;
                    feedback.Text = "";
                } catch (IOException ex) {selectedFile.Text = ex.Message;}
                  catch (InvalidDataException ex) {selectedFile.Text = ex.Message;}
                  catch (UnauthorizedAccessException ex) {selectedFile.Text = ex.Message;}
            });
            choose.HorizontalAlignment = HorizontalAlignment.Left;
            Add(avatarTools,choose,T(L("PNG、JPEG、WebP · 最大 1.5 MB"),11,false,"Muted"),selectedFile);
            Add(avatarBar,avatarTools); Add(panel,avatarBar);

            var grid = new UniformGrid {Columns = 2};
            var fields = new Dictionary<string,TextBox>();
            var hosts = new Dictionary<string,StackPanel>();
            var shortFields = new[] {
                new[]{"original_name","原名"},new[]{"country","国家 / 地区"},new[]{"location","所在地"},
                new[]{"languages","使用语言"},new[]{"born_on","出生日期"},new[]{"died_on","逝世日期"},
                new[]{"founded_on","成立时间"},new[]{"dissolved_on","解散 / 结束时间"}
            };
            foreach (var pair in shortFields) {
                var cell = Col();
                cell.Margin = new Thickness(0,0,9,0);
                string key = pair[0];
                var input = Field(cell,pair[1],key == "languages" ? String.Join("、",PersonStrings(item,key)) : item.S(key));
                if (key == "country") input.MaxLength = 200;
                else if (key == "location" || key == "original_name") input.MaxLength = 500;
                else if (key.EndsWith("_on",StringComparison.Ordinal)) input.MaxLength = 100;
                fields[key] = input; hosts[key] = cell; Add(grid,cell);
            }
            Add(panel,grid);
            fields["aliases"] = Field(panel,L("别名"),String.Join("、",PersonStrings(item,"aliases")));
            fields["description"] = Field(panel,L("简介"),item.S("description"),true);
            fields["biography"] = Field(panel,L("生平与创作"),item.S("biography"),true);
            var biographyLabel = (TextBlock)panel.Children[panel.Children.Count-2];
            foreach (var key in new[]{"description","biography"}) {
                fields[key].MinHeight = 84; fields[key].MaxLength = 20000;
            }
            Action setKind = () => {
                string currentKind = PersonChoice(kind);
                bool individual = currentKind == "person";
                hosts["born_on"].Visibility = hosts["died_on"].Visibility = individual ? Visibility.Visible : Visibility.Collapsed;
                hosts["founded_on"].Visibility = hosts["dissolved_on"].Visibility = individual ? Visibility.Collapsed : Visibility.Visible;
                biographyLabel.Text = individual ? "生平与创作" : "发展与活动";
                NameControl(fields["biography"],biographyLabel.Text);
                if (creating && imageValue == null) ((ImageBrush)preview.Background).ImageSource = DefaultPersonImage(currentKind);
            };
            kind.SelectionChanged += (s,e) => setKind();
            setKind();
            Add(panel,feedback);
            var initial = fields.ToDictionary(pair => pair.Key,pair => pair.Value.Text);
            var footer = Bar();
            var save = new Button {Content = L("保存资料"),Foreground = Brushes.White};
            save.SetResourceReference(Button.BackgroundProperty,"Accent");
            bool inFlight = false;
            dialog.Closing += (s,e) => {if (inFlight) e.Cancel = true;};
            save.Click += async (s,e) => {
                if (inFlight) return;
                if (String.IsNullOrWhiteSpace(title.Text)) {feedback.Text = "请输入人物名称。"; title.Focus(); return;}
                bool individual = PersonChoice(kind) == "person";
                var payload = D("title",title.Text.Trim(),"kind",PersonChoice(kind),"domain",scope == "" ? null : scope);
                if (!creating) {payload["id"] = item.S("id"); payload["revision"] = item.N("revision");}
                foreach (var field in fields) {
                    string key = field.Key;
                    if (!creating && field.Value.Text == initial[key]) continue;
                    if ((!individual && (key == "born_on" || key == "died_on")) ||
                        (individual && (key == "founded_on" || key == "dissolved_on"))) continue;
                    if (key == "aliases" || key == "languages") {
                        var values = PersonListValue(field.Value.Text);
                        if (values.Length > (key == "aliases" ? 50 : 30)) {
                            feedback.Text = key == "aliases" ? "别名最多 50 项。" : "使用语言最多 30 项。"; field.Value.Focus(); return;
                        }
                        payload[key] = values;
                    } else payload[key] = key == "biography" || key == "description" ? field.Value.Text : field.Value.Text.Trim();
                }
                if (imageValue != null) payload["image"] = imageValue;
                if (!creating && title.Text.Trim() == item.S("title") && payload.Count == 5) {dialog.Close(); return;}
                try {
                    inFlight = true;
                    panel.IsEnabled = false;
                    feedback.Text = "正在保存…";
                    var response = await service.Get("art/people/save",payload,CancellationToken.None);
                    var saved = response.Child("item");
                    inFlight = false;
                    if (saved.S("id") != "") {
                        dialog.Close();
                        if (creating) OpenPerson(saved,scope); else Replace(new Route("artdetail","people",saved.S("id"),saved.S("title")) {Filter=scope});
                    } else if (response.S("candidate_id") != "") {
                        dialog.Close();
                        if (PersonFlag(response,"review_required")) Info("人物资料已提交待审。");
                        else {Info(response.S("status") == "approved" ? "资料变更已获批准。" : "该次资料变更已处理。"); Reload();}
                    } else feedback.Text = "服务未返回保存结果。";
                } catch (Exception ex) {
                    feedback.Text = ex.Message.IndexOf("revision_conflict",StringComparison.Ordinal) >= 0
                        ? "资料已在别处更新。请重新打开档案，再编辑。" : ex.Message;
                } finally {
                    inFlight = false;
                    panel.IsEnabled = true;
                }
            };
            Add(footer,save,B(L("取消"),() => dialog.Close())); Add(panel,footer);
            dialog.Loaded += (s,e) => title.Focus();
            dialog.ShowDialog();
        }
    }
}