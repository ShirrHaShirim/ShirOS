using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Media;

namespace ShirOS.Native {
    sealed partial class Shell {
        static readonly Regex FileInline = new Regex(@"(\x60[^\x60]+\x60|\*\*[^*]+\*\*|\*[^*]+\*)");
        static readonly Regex FileFence = new Regex(@"^ {0,3}([\x60]{3,}|~{3,})(.*)$");
        static readonly Regex FileHeader = new Regex(@"^ {0,3}(#{1,6})\s+(.+)$");
        static readonly Regex FileList = new Regex(@"^ {0,3}([-+*]|\d+[.)])\s+(.+)$");
        static readonly Regex FileQuote = new Regex(@"^ {0,3}> ?(.*)$");
        static readonly Regex FileDivider = new Regex(@"^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?\s*$");
        static Paragraph FileParagraph(string value) {
            var p = new Paragraph { Margin = new Thickness(0,3,0,9) };
            int position = 0;
            foreach (Match m in FileInline.Matches(value)) {
                if (position < m.Index) p.Inlines.Add(new Run(value.Substring(position, m.Index-position)));
                string token = m.Value;
                bool bold = token.StartsWith("**", StringComparison.Ordinal);
                int inset = bold ? 2 : 1;
                var run = new Run(token.Substring(inset, token.Length - 2 * inset));
                if (bold) run.FontWeight = FontWeights.Bold;
                else if (token[0] == '*') run.FontStyle = FontStyles.Italic;
                else run.FontFamily = new FontFamily("Consolas, Microsoft YaHei");
                p.Inlines.Add(run);
                position = m.Index + token.Length;
            }
            if (position < value.Length) p.Inlines.Add(new Run(value.Substring(position)));
            return p;
        }
        static string[] FileTableCells(string line) { return line.Trim().Trim('|').Split('|').Select(x => x.Trim()).ToArray(); }
        static void FileTableRow(TableRowGroup rows, string[] values, int count, bool heading) {
            var row = new TableRow(); rows.Rows.Add(row);
            for (int i = 0; i < count; i++) {
                var p = FileParagraph(i < values.Length ? values[i] : "");
                p.Margin = new Thickness(0); if (heading) p.FontWeight = FontWeights.Bold;
                var cell = new TableCell(p) { Padding = new Thickness(6), BorderThickness = new Thickness(0,0,0,1) };
                cell.SetResourceReference(TableCell.BorderBrushProperty, "Line"); row.Cells.Add(cell);
            }
        }
        static FlowDocument FileMarkdown(string source) {
            var doc = new FlowDocument { FontSize = 15, FontFamily = new FontFamily("Segoe UI, Microsoft YaHei UI"), PagePadding = new Thickness(14) };
            doc.SetResourceReference(FlowDocument.ForegroundProperty, "Ink");
            var lines = source.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');
            for (int i = 0; i < lines.Length;) {
                string line = lines[i];
                if (String.IsNullOrWhiteSpace(line)) { i++; continue; }
                Match m = FileFence.Match(line);
                if (m.Success) {
                    string fence = m.Groups[1].Value; var code = new StringBuilder(); i++;
                    while (i < lines.Length) {
                        m = FileFence.Match(lines[i]);
                        if (m.Success && m.Groups[1].Value[0] == fence[0] && m.Groups[1].Length >= fence.Length && String.IsNullOrWhiteSpace(m.Groups[2].Value)) { i++; break; }
                        if (code.Length != 0) code.AppendLine();
                        code.Append(lines[i++]);
                    }
                    var block = new Paragraph(new Run(code.ToString())) { Padding = new Thickness(10), FontFamily = new FontFamily("Consolas, Microsoft YaHei") };
                    block.SetResourceReference(Paragraph.BackgroundProperty,"Tint"); doc.Blocks.Add(block); continue;
                }
                if (line.Contains("|") && i + 1 < lines.Length && FileDivider.IsMatch(lines[i+1])) {
                    var table = new Table { CellSpacing = 0 }; var rows = new TableRowGroup(); table.RowGroups.Add(rows);
                    var headers = FileTableCells(line);
                    FileTableRow(rows, headers, headers.Length, true); i += 2;
                    while (i < lines.Length && lines[i].Contains("|")) FileTableRow(rows, FileTableCells(lines[i++]), headers.Length, false);
                    doc.Blocks.Add(table); continue;
                }
                m = FileHeader.Match(line);
                if (m.Success) {
                    var p = FileParagraph(m.Groups[2].Value); p.FontSize = 30 - 2.5 * m.Groups[1].Length;
                    p.FontWeight = FontWeights.SemiBold; p.Margin = new Thickness(0, 12, 0, 6); doc.Blocks.Add(p); i++; continue;
                }
                m = FileList.Match(line);
                if (m.Success) {
                    bool ordered = Char.IsDigit(m.Groups[1].Value[0]);
                    var list = new System.Windows.Documents.List { MarkerStyle = ordered ? TextMarkerStyle.Decimal : TextMarkerStyle.Disc };
                    int start;
                    if (ordered && Int32.TryParse(m.Groups[1].Value.TrimEnd('.', ')'), out start) && start > 0) list.StartIndex = start;
                    do {
                        list.ListItems.Add(new ListItem(FileParagraph(m.Groups[2].Value)));
                        i++; m = i < lines.Length ? FileList.Match(lines[i]) : Match.Empty;
                    } while (m.Success && Char.IsDigit(m.Groups[1].Value[0]) == ordered);
                    doc.Blocks.Add(list); continue;
                }
                m = FileQuote.Match(line);
                if (m.Success) {
                    var p = FileParagraph(m.Groups[1].Value); p.Padding = new Thickness(12,0,0,0); p.BorderThickness = new Thickness(3,0,0,0);
                    p.SetResourceReference(Paragraph.BorderBrushProperty, "Accent"); doc.Blocks.Add(p); i++; continue;
                }
                var para = new StringBuilder(line); i++;
                while (i < lines.Length) {
                    string next = lines[i];
                    if (String.IsNullOrWhiteSpace(next) || FileFence.IsMatch(next) || FileHeader.IsMatch(next) || FileList.IsMatch(next) || FileQuote.IsMatch(next)
                        || (next.Contains("|") && i + 1 < lines.Length && FileDivider.IsMatch(lines[i+1]))) break;
                    para.AppendLine(); para.Append(next); i++;
                }
                doc.Blocks.Add(FileParagraph(para.ToString()));
            }
            return doc;
        }
    }
}
