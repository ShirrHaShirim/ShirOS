using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;

namespace ShirOS.Native {
    sealed class JournalEvent {
        public string Date="",Kind="见面",Title="",Notes="",Source="",Reflection="";
    }
    sealed class JournalProfile {
        const string Marker="【人物档案 v1】";
        public static readonly string[] Relations={"未分类","家人","朋友","同事","合作者","其他"};
        public static readonly string[] EventKinds={"见面","沟通","约定","共同经历","其他"};
        public static readonly HashSet<string> Family=new HashSet<string>{"父亲","母亲","爸爸","妈妈","爸","妈","爷爷","奶奶","外公","外婆","祖父","祖母","外祖父","外祖母"};
        public string Relation="未分类",Aliases="",Met="",Intro="",Interests="";
        public readonly List<JournalEvent> Events=new List<JournalEvent>();
        public bool Legacy;
        static string Content(string body) {
            return Regex.Replace((body??"").Replace("\r\n","\n").Replace('\r','\n'),@"^【主题】[^\n]*\n\n","");
        }
        public static bool Header(string body,out string relation,out string aliases) {
            relation=Relations[0];aliases="";
            var lines=Content(body).Split(new[]{'\n'},4);
            if(lines.Length<3 || lines[0]!=Marker || !lines[1].StartsWith("【关系】",StringComparison.Ordinal) || !lines[2].StartsWith("【别名】",StringComparison.Ordinal))return false;
            var value=lines[1].Substring(4);
            if(!Relations.Contains(value))return false;
            relation=value;aliases=lines[2].Substring(4);return true;
        }
        sealed class Reader {
            readonly string[] lines; int index;
            public Reader(string content) {lines=content.Split('\n');}
            public void Skip(){while(index<lines.Length && lines[index]=="")index++;}
            public bool End {get{return index>=lines.Length;}}
            public string Line(){if(End)throw new FormatException();return lines[index++];}
            public void Require(string expected){if(Line()!=expected)throw new FormatException();}
            public string Field(string label){var line=Line();string prefix="【"+label+"】";if(!line.StartsWith(prefix,StringComparison.Ordinal))throw new FormatException();return line.Substring(prefix.Length);}
            public string Block(string title){
                Skip();Require(title);var values=new List<string>();
                while(!End && (lines[index]==">" || lines[index].StartsWith("> ",StringComparison.Ordinal))) {
                    string line=Line();values.Add(line.Length>1?line.Substring(2):"");
                }
                Skip();return String.Join("\n",values);
            }
        }
        public static JournalProfile Parse(string body) {
            var text=Content(body);
            var legacy=new JournalProfile{Legacy=true,Intro=text};
            string rel,alias;if(!Header(body,out rel,out alias))return legacy;
            try {
                var lines=new Reader(text);lines.Require(Marker);
                var p=new JournalProfile{Relation=lines.Field("关系"),Aliases=lines.Field("别名"),Met=lines.Field("相识日期")};
                p.Intro=lines.Block("## 人物简介");p.Interests=lines.Block("## 偏好与共同话题");lines.Require("## 往来时间线");lines.Skip();
                while(!lines.End){
                    var date=Regex.Match(lines.Line(),@"^### (\d{4}-\d{2}-\d{2})$");if(!date.Success)throw new FormatException();
                    var e=new JournalEvent{Date=date.Groups[1].Value,Kind=lines.Field("类型"),Title=lines.Field("标题")};
                    if(!EventKinds.Contains(e.Kind) || e.Title=="")throw new FormatException();
                    e.Notes=lines.Block("#### 发生的事");e.Source=lines.Block("#### 参考来源");e.Reflection=lines.Block("#### 个人复盘");p.Events.Add(e);
                }
                return p;
            } catch(FormatException) {return legacy;}
        }
        static void Block(List<string> lines,string heading,string value) {
            lines.Add(heading);string body=value.Trim().Replace("\r\n","\n").Replace('\r','\n');
            if(body!="")foreach(string line in body.Split('\n'))lines.Add(line==""?">":"> "+line);
            lines.Add("");
        }
        public string Save() {
            var lines=new List<string>{Marker,"【关系】"+Relation,"【别名】"+Aliases.Trim(),"【相识日期】"+Met,""};
            Block(lines,"## 人物简介",Intro);Block(lines,"## 偏好与共同话题",Interests);lines.Add("## 往来时间线");lines.Add("");
            foreach(var e in Events) {
                lines.Add("### "+e.Date);lines.Add("【类型】"+e.Kind);lines.Add("【标题】"+e.Title.Trim());lines.Add("");
                Block(lines,"#### 发生的事",e.Notes);Block(lines,"#### 参考来源",e.Source);Block(lines,"#### 个人复盘",e.Reflection);
            }
            return String.Join("\n",lines).TrimEnd();
        }
    }
}