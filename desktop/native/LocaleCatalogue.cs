using System;
using System.Collections.Generic;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace ShirOS.Native {
    static partial class NativeCatalogue {
        const string Literal = @"(?:""(?:\\.|[^""\\])*""|'(?:\\.|[^'\\])*')";
        static readonly Regex Register = new Regex(@"(?<![\w.])(?:I\.|window\.ShirosI18n\.)?register\(\s*\{(?<body>[\s\S]*?)\}\s*\)\s*;");
        static readonly Regex Pair = new Regex(@"\G\s*(?<key>" + Literal + @")\s*:\s*(?<value>" + Literal + @")\s*(?:,|$)");
        static readonly string[] Modules = {
            "app", "art-home", "art-people", "capture", "film", "knowledge", "literature",
            "music", "personal-people", "theme", "visual"
        };

        internal static Dictionary<string,string> Read(string directory) {
            var text = new Dictionary<string,string>(StringComparer.Ordinal);
            var serializer = new JavaScriptSerializer();
            string main = ReadAsset(directory, "i18n-en");
            int opening = main.IndexOf('{'), closing = main.LastIndexOf('}');
            if (opening >= 0 && closing > opening) {
                var english = serializer.Deserialize<Dictionary<string,string>>(main.Substring(opening, closing - opening + 1));
                foreach (var item in english) text[item.Key] = item.Value;
            }
            // Read only literal-to-literal entries. No browser or script engine participates.
            foreach (string module in Modules) {
                string source = ReadAsset(directory, module);
                foreach (Match block in Register.Matches(source)) {
                    string body = block.Groups["body"].Value;
                    foreach (Match entry in Pair.Matches(body))
                        text[Decode(entry.Groups["key"].Value)] = Decode(entry.Groups["value"].Value);
                }
            }
            AddNativeMessages(text);
            return text;
        }

        static string ReadAsset(string path, string module) {
            string filename = Path.Combine(path, module + ".js");
            return File.Exists(filename) ? File.ReadAllText(filename) : "";
        }
        static string Decode(string literal) { return Regex.Unescape(literal.Substring(1, literal.Length - 2)); }

        static void AddNativeMessages(Dictionary<string,string> text) {
            foreach (var pair in WorkflowMessages) text[pair.Key] = pair.Value;
            foreach (var pair in NativeMessages)
                text[pair.Key] = pair.Value;
        }
    }
}
