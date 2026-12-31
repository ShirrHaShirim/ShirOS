using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Markup;

namespace ShirOS.Native {
    // Only UI call sites supply message keys. Catalogue content and work titles are opaque.
    sealed partial class Shell {
        static readonly CultureInfo ChineseUi = CultureInfo.GetCultureInfo("zh-CN");
        static readonly CultureInfo EnglishUi = CultureInfo.GetCultureInfo("en-US");
        static readonly Regex FormatSlot = new Regex(@"\{([0-9]+)\}");
        static Dictionary<string,string> messages = new Dictionary<string,string>(StringComparer.Ordinal);
        static string catalogueDirectory;
        static CultureInfo uiCulture = ChineseUi;
        readonly HashSet<string> liveMessages = new HashSet<string>(StringComparer.Ordinal);

        static string[] UiLabels(string[] sources) { return Array.ConvertAll(sources, source => L(source)); }

        public static CultureInfo UiCulture { get { return uiCulture; } }
        public static string L(string source, params object[] values) {
            if (source == null) return "";
            string english;
            string text = uiCulture == EnglishUi && messages.TryGetValue(source, out english) ? english : source;
            if (values == null || values.Length == 0) return text;
            return FormatSlot.Replace(text, delegate(Match match) {
                int index;
                if (!Int32.TryParse(match.Groups[1].Value, out index) || index >= values.Length) return match.Value;
                return Convert.ToString(values[index], uiCulture);
            });
        }

        string LocalePreferencePath { get { return Path.Combine(root, ".local", "native-locale.txt"); } }
        void InitLocale() {
            string web = Path.Combine(root, "src", "shiros", "apps", "web");
            if (!String.Equals(web, catalogueDirectory, StringComparison.OrdinalIgnoreCase)) {
                messages = NativeCatalogue.Read(web);
                catalogueDirectory = web;
            }
            string current = "zh";
            try {
                if (File.Exists(LocalePreferencePath)) current = File.ReadAllText(LocalePreferencePath).Trim();
                else {
                    string desktopSettings = Path.Combine(root, ".local", "desktop-settings.json");
                    if (File.Exists(desktopSettings)) {
                        var settings = new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(File.ReadAllText(desktopSettings));
                        object preferred;
                        if (settings != null && settings.TryGetValue("language", out preferred)) current = preferred as string;
                    }
                }
            } catch (IOException) {} catch (UnauthorizedAccessException) {} catch (ArgumentException) {} catch (InvalidOperationException) {}
            SetUiLanguage(current);
        }

        void SetUiLanguage(string language) {
            uiCulture = language == "en" ? EnglishUi : ChineseUi;
            Language = XmlLanguage.GetLanguage(uiCulture.IetfLanguageTag);
            foreach (string key in liveMessages) Resources[LocaleResource(key)] = L(key);
        }

        void ChangeLocale(string language) {
            if (language != "zh" && language != "en") throw new ArgumentOutOfRangeException("language");
            if ((language == "en") == (uiCulture == EnglishUi)) return;
            string path = LocalePreferencePath;
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            string scratch = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try {
                File.WriteAllText(scratch, language, new UTF8Encoding(false));
                try { File.Move(scratch, path); }
                catch (IOException) { if (!File.Exists(path)) throw; File.Replace(scratch, path, null); }
            } finally { if (File.Exists(scratch)) File.Delete(scratch); }
            SetUiLanguage(language);
            Reload();
            RefreshDesktopSettingsLocale();
        }

        static string LocaleResource(string source) { return "ShirOS.Locale." + source; }
        void BindUi(FrameworkElement element, DependencyProperty property, string source) {
            string key = LocaleResource(source);
            if (liveMessages.Add(source)) Resources[key] = L(source);
            element.SetResourceReference(property, key);
        }

        FrameworkElement LocaleSelector() {
            var panel = new StackPanel { Margin = new Thickness(0, 10, 0, 12) };
            var label = T(L("界面语言"), 14, true);
            var select = new ComboBox {
                Width = 175, Margin = new Thickness(0, 6, 0, 0),
                HorizontalAlignment = HorizontalAlignment.Left, MinHeight = 30
            };
            select.Items.Add("简体中文");
            select.Items.Add("English");
            select.SelectedIndex = uiCulture == EnglishUi ? 1 : 0;
            AutomationProperties.SetName(select, L("界面语言"));
            select.SelectionChanged += delegate {
                try { ChangeLocale(select.SelectedIndex == 1 ? "en" : "zh"); }
                catch (IOException ex) { select.SelectedIndex = uiCulture == EnglishUi ? 1 : 0; MessageBox.Show(this, ex.Message, "ShirOS"); }
                catch (UnauthorizedAccessException ex) { select.SelectedIndex = uiCulture == EnglishUi ? 1 : 0; MessageBox.Show(this, ex.Message, "ShirOS"); }
            };
            panel.Children.Add(label);
            panel.Children.Add(select);
            return panel;
        }
    }
}
