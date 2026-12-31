using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Media;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        const int LedgerPageSize = 50;
        static readonly CultureInfo LedgerCulture = CultureInfo.InvariantCulture;

        static string LedgerMonth(Route r) {
            return r.Day=="*" ? "" : r.Day=="" ? DateTime.Today.ToString("yyyy-MM",LedgerCulture) : r.Day;
        }
        static Row LedgerScope(Route r) {
            var scope=D("month",LedgerMonth(r),"account_id",r.Id==""?null:r.Id);
            if(r.Filter=="expense" || r.Filter=="category") scope["kind"]="expense";
            if(r.Filter=="category") scope["expense_category"]=r.Query;
            return scope;
        }
        static bool LedgerTrue(Row row,string key) {
            return String.Equals(row.S(key),"true",StringComparison.OrdinalIgnoreCase);
        }
        static string LedgerKind(string kind) {
            return kind=="income"?"收入":kind=="expense"?"支出":"账户转账";
        }
        static int LedgerDigits(Row data,string currency) {
            var cur=data.Rows("currencies").FirstOrDefault(x=>x.S("code")==currency);
            return cur==null?2:cur.N("digits");
        }
        void LedgerAmountColor(TextBlock label,string kind) {
            var ink=TryFindResource("Ink") as SolidColorBrush;
            bool darkCanvas=ink!=null && ink.Color.R>150;
            if(kind=="income")label.Foreground=Brush(darkCanvas?"#83cdb0":"#287b61");
            if(kind=="expense")label.Foreground=Brush(darkCanvas?"#e28c87":"#a4493d");
        }
        static string LedgerMoney(Row data,string currency,string value) {
            decimal number;
            if(!Decimal.TryParse(value,NumberStyles.Number,LedgerCulture,out number)) return currency+" "+value;
            return (number<0?"−":"")+currency+" "+Math.Abs(number).ToString("N"+LedgerDigits(data,currency),LedgerCulture);
        }
        static ComboBox LedgerPicker(string label,IEnumerable<KeyValuePair<string,string>> options,string key) {
            var cb=new ComboBox{DisplayMemberPath="Value",SelectedValuePath="Key",ItemsSource=options.ToList(),
                MinWidth=100,MinHeight=32,VerticalContentAlignment=VerticalAlignment.Center};
            cb.SelectedValue=key;
            NameControl(cb,label);return cb;
        }
        static KeyValuePair<string,string> LedgerChoice(string key,string name) {
            return new KeyValuePair<string,string>(key,name);
        }
        static string LedgerValue(ComboBox box){return box.SelectedValue as string??"";}
        static Button LedgerLink(string label,Action action) {
            var b=B(label,action);b.Background=Brushes.Transparent;b.BorderThickness=new Thickness(0);
            b.Padding=new Thickness(6,4,6,4);b.Margin=new Thickness(2,0,0,0);
            b.SetResourceReference(Button.ForegroundProperty,"Accent");return b;
        }
        static Border LedgerRule(FrameworkElement child) {
            var box=new Border{Child=child,BorderThickness=new Thickness(0,0,0,1),Padding=new Thickness(0,12,0,12)};
            box.SetResourceReference(Border.BorderBrushProperty,"Line");return box;
        }
        static Grid LedgerColumns() {
            var grid=new Grid();
            grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});
            grid.ColumnDefinitions.Add(new ColumnDefinition{Width=GridLength.Auto});
            return grid;
        }
        static void LedgerPlace(Grid grid,UIElement item,int col) { Grid.SetColumn(item,col);grid.Children.Add(item); }
        static string LedgerCategory(string name) {return name==""?"未分类":name;}
        void LedgerBrowse(Route r,string filter,string category) {
            var dest=r.Copy();dest.Filter=filter;dest.Query=category;dest.Offset=0;
            dest.Name="财务"+(filter==""?"":"   ›   支出分类")+(filter=="category"?"   ›   "+LedgerCategory(category):"");
            Go(dest);
        }
        async Task<FrameworkElement> Ledger(Route r,CancellationToken ct) {
            var scope=LedgerScope(r);int offset=r.Offset;
            scope["offset"]=offset;scope["limit"]=LedgerPageSize;
            var data=await service.Get("finance/overview",scope,ct);
            if(offset>0 && offset>=data.N("total")) {
                offset=Math.Max(0,(data.N("total")-1)/LedgerPageSize*LedgerPageSize);scope["offset"]=offset;
                data=await service.Get("finance/overview",scope,ct);
            }
            ct.ThrowIfCancellationRequested();
            var view=r.Copy();view.Offset=offset;
            var active=data.Rows("accounts").Where(x=>!LedgerTrue(x,"archived")).ToList();
            bool writable=LedgerTrue(data,"can_write");
            var panel=Col();Add(panel,PersonalTabs());
            var toolbar=Bar();string monthKey=LedgerMonth(r);
            var monthButton=B(monthKey==""?L("全部月份"):DateTime.ParseExact(monthKey,"yyyy-MM",LedgerCulture).ToString("yyyy年M月",LedgerCulture),
                ()=>LedgerPickMonth(view));NameControl(monthButton,L("选择月份"));
            var choices=new[]{LedgerChoice("","全部账户")}.Concat(active.Select(a=>LedgerChoice(a.S("id"),a.S("name")+" · "+a.S("currency"))));
            var archived=data.Rows("accounts").FirstOrDefault(a=>a.S("id")==r.Id && LedgerTrue(a,"archived"));
            if(archived!=null)choices=choices.Concat(new[]{LedgerChoice(r.Id,archived.S("name")+" · 已停用")});
            var selected=LedgerPicker(L("筛选账户"),choices,r.Id);selected.MaxWidth=230;selected.Margin=new Thickness(0,0,8,4);
            selected.SelectionChanged+=(s,e)=>{var dest=view.Copy();dest.Id=LedgerValue(selected);dest.Offset=0;Replace(dest);};
            Add(toolbar,monthButton,selected,B(L("导出流水"),()=>Run(()=>LedgerExport(view))),B(L("刷新"),Reload));
            if(writable) Add(toolbar,B(L("添加账户"),()=>LedgerAccount(data,null,null)),B(L("＋ 记一笔"),()=>LedgerTransaction(data,null,view.Id),true));
            Add(panel,toolbar);
            var balances=new UniformGrid{Columns=1,Margin=new Thickness(0,0,0,10)};
            int currencyCount=data.Child("balances").Count;
            balances.SizeChanged+=(s,e)=>balances.Columns=Math.Max(1,Math.Min(currencyCount,(int)(e.NewSize.Width/210)));
            foreach(var balance in data.Child("balances").OrderBy(x=>x.Key)) {
                var stats=Col();Add(stats,T(L("账户余额 · ")+balance.Key,12,false,"Muted"),T(LedgerMoney(data,balance.Key,Convert.ToString(balance.Value,LedgerCulture)),24,true));
                var box=Box(stats,"Paper",18);box.CornerRadius=new CornerRadius(10);box.Margin=new Thickness(0,0,8,4);Add(balances,box);
            }
            if(balances.Children.Count>0) Add(panel,balances);
            var grid=new Grid();grid.ColumnDefinitions.Add(new ColumnDefinition());
            grid.ColumnDefinitions.Add(new ColumnDefinition{Width=new GridLength(280)});
            grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});grid.RowDefinitions.Add(new RowDefinition{Height=GridLength.Auto});
            var ledger=Col();var accounts=Col();var lhs=Box(ledger,"Paper",16);var rhs=Box(accounts,"Paper",16);
            lhs.VerticalAlignment=rhs.VerticalAlignment=VerticalAlignment.Top;
            Action<double> layout=width=>{bool stack=width<730;
                grid.ColumnDefinitions[1].Width=new GridLength(stack?0:Math.Min(290,width*0.31));
                Grid.SetColumn(rhs,stack?0:1);Grid.SetRow(rhs,stack?1:0);
                rhs.Margin=stack?new Thickness(0,12,0,0):new Thickness(12,0,0,0);};
            layout(Math.Max(400,ActualWidth-270));grid.SizeChanged+=(s,e)=>layout(e.NewSize.Width);
            Add(grid,lhs,rhs);Add(panel,grid);
            var head=LedgerColumns();var title=Heading(r.Filter==""?L("收支流水"):L("支出明细"));title.Margin=new Thickness(0,0,0,6);
            var count=T(data.N("total")+L(" 笔"),12,false,"Muted");count.VerticalAlignment=VerticalAlignment.Center;
            LedgerPlace(head,title,0);LedgerPlace(head,count,1);Add(ledger,head);
            var browse=Bar();Add(browse,B(L("全部流水"),()=>{if(r.Filter!="")LedgerBrowse(view,"","");},r.Filter==""),
                B(L("支出分类"),()=>{if(r.Filter=="")LedgerBrowse(view,"expense","");},r.Filter!=""));
            if(r.Filter!="") {
                var groups=data.Rows("expense_groups").GroupBy(x=>x.S("category"))
                    .Select(g=>LedgerChoice("category:"+g.Key,LedgerCategory(g.Key)+" · "+g.Sum(x=>x.N("count")))).ToList();
                string current=r.Filter=="category"?"category:"+r.Query:"all";
                if(r.Filter=="category"&&!groups.Any(x=>x.Key==current))groups.Add(LedgerChoice(current,LedgerCategory(r.Query)+" · 0"));
                groups.Insert(0,LedgerChoice("all","全部支出"));var picker=LedgerPicker(L("支出类别"),groups,current);
                picker.SelectionChanged+=(s,e)=>{string v=LedgerValue(picker);if(v=="all")LedgerBrowse(view,"expense","");
                    else if(v.StartsWith("category:",StringComparison.Ordinal))LedgerBrowse(view,"category",v.Substring(9));};Add(browse,picker);
            }
            Add(ledger,browse);
            var totals=Bar();foreach(var a in data.Rows("totals")) {
                var amount=T(LedgerKind(a.S("kind"))+"  "+LedgerMoney(data,a.S("currency"),a.S("amount")),13,true,a.S("kind")=="income"?"Accent":"Ink");
                LedgerAmountColor(amount,a.S("kind"));amount.Margin=new Thickness(0,0,16,3);Add(totals,amount);
            }
            if(totals.Children.Count>0)Add(ledger,totals);
            var items=data.Rows();
            foreach(var t in items) {
                var row=LedgerColumns();var desc=Col();
                Add(desc,T(t.S("category")==""?LedgerKind(t.S("kind")):t.S("category"),15,true),
                    T(t.S("occurred_on")+"   "+t.S("account_name")+(t.S("destination_name")==""?"":" → "+t.S("destination_name")),12,false,"Muted"));
                if(t.S("counterparty")!=""||t.S("note")!="")Add(desc,T(String.Join(" · ",new[]{t.S("counterparty"),t.S("note")}.Where(x=>x!="")),13,false,"Muted"));
                var right=Col();right.Margin=new Thickness(10,0,0,0);right.HorizontalAlignment=HorizontalAlignment.Right;
                string kind=t.S("kind");var money=T((kind=="income"?"+":kind=="expense"?"−":"")+LedgerMoney(data,t.S("currency"),t.S("amount")),15,true,kind=="income"?"Accent":"Ink");
                LedgerAmountColor(money,kind);money.HorizontalAlignment=HorizontalAlignment.Right;Add(right,money);
                bool mutable=writable && active.Any(a=>a.S("id")==t.S("account_id")) && (kind!="transfer"||active.Any(a=>a.S("id")==t.S("destination_account_id")));
                if(mutable) {
                    var actions=new StackPanel{Orientation=Orientation.Horizontal,HorizontalAlignment=HorizontalAlignment.Right};
                    Add(actions,LedgerLink(L("编辑"),()=>LedgerTransaction(data,t,view.Id)),LedgerLink(L("删除"),()=>LedgerDelete(data,t)));Add(right,actions);
                }
                LedgerPlace(row,desc,0);LedgerPlace(row,right,1);Add(ledger,LedgerRule(row));
            }
            if(items.Count==0) {
                var empty=Col();empty.HorizontalAlignment=HorizontalAlignment.Center;empty.Margin=new Thickness(0,22,0,22);
                Add(empty,T(r.Filter==""?L("开始记录每一笔收支"):L("当前范围没有支出"),16,true),T(active.Count>0?L("当前范围内还没有流水。"):L("先添加一个账户，再记入收支。"),13,false,"Muted"));
                if(writable)Add(empty,LedgerLink(active.Count>0?L("记一笔"):L("添加第一个账户"),()=>LedgerTransaction(data,null,view.Id)));Add(ledger,empty);
            }
            Pager(ledger,view,data.N("total"),LedgerPageSize);
            var accountHead=LedgerColumns();var acctTitle=Heading(L("我的账户"));acctTitle.Margin=new Thickness(0,0,0,6);
            LedgerPlace(accountHead,acctTitle,0);if(writable)LedgerPlace(accountHead,LedgerLink("＋",()=>LedgerAccount(data,null,null)),1);Add(accounts,accountHead);
            foreach(var a in active) {
                var card=Col();var line=LedgerColumns();var name=T(a.S("name"),15,true);
                var idName=new DockPanel();string provider=a.S("provider"),display=a.S("name");
                string initial=provider=="visa"?"V":provider=="unionpay"?"银":provider=="alipay"?"支":provider=="wechat"?"微":String.IsNullOrEmpty(display)?"￥":StringInfo.GetNextTextElement(display);
                var glyph=T(initial,13,true,"Accent");glyph.HorizontalAlignment=HorizontalAlignment.Center;glyph.VerticalAlignment=VerticalAlignment.Center;
                var badge=Box(glyph,"Tint",0);badge.Width=badge.Height=28;badge.Margin=new Thickness(0,0,8,0);badge.BorderThickness=new Thickness(0);
                DockPanel.SetDock(badge,Dock.Left);name.VerticalAlignment=VerticalAlignment.Center;Add(idName,badge,name);
                LedgerPlace(line,idName,0);if(writable)LedgerPlace(line,LedgerLink(L("编辑"),()=>LedgerAccount(data,a,null)),1);
                Add(card,line,T(a.S("currency"),12,false,"Muted"),T(LedgerMoney(data,a.S("currency"),a.S("balance")),18,true));Add(accounts,LedgerRule(card));
            }
            if(active.Count==0 && writable) {
                Add(accounts,T(L("选择常用类型，快速添加账户。"),13,false,"Muted"));var presets=Bar();
                foreach(var tpl in data.Rows("templates").Where(x=>new[]{"cash","unionpay","visa","alipay","wechat","other"}.Contains(x.S("key"))))
                    Add(presets,B(tpl.S("name"),()=>LedgerAccount(data,null,tpl)));
                Add(accounts,presets);
            }
            if(!writable)Add(panel,T(L("当前连接可查看财务记录。"),13,false,"Muted"));
            return panel;
        }
        void LedgerPickMonth(Route r) {
            string current=LedgerMonth(r);int year=current==""?DateTime.Today.Year:Int32.Parse(current.Substring(0,4),LedgerCulture);
            var p=Col();var dialog=LedgerWindow(L("选择月份"),p,410,365);string picked=null;
            Action<string> choose=v=>{picked=v;dialog.DialogResult=true;};
            Action paint=null;
            paint=()=>{
                p.Children.Clear();var nav=Bar();var prev=B("‹",()=>{year--;paint();});prev.IsEnabled=year>1;NameControl(prev,L("上一年"));
                var next=B("›",()=>{year++;paint();});next.IsEnabled=year<9999;NameControl(next,L("下一年"));
                Add(nav,prev,T(year+L(" 年"),18,true),next);Add(p,nav);
                var months=new UniformGrid{Columns=4};
                for(int i=1;i<=12;i++){var val=new DateTime(year,i,1).ToString("yyyy-MM",LedgerCulture);
                    Add(months,B(i+L("月"),()=>choose(val),val==current));}
                Add(p,months);var foot=Bar();Add(foot,B(L("全部月份"),()=>choose("*"),current==""),B(L("本月"),()=>choose("")));Add(p,foot);
            };
            paint();if(dialog.ShowDialog()!=true)return;var n=r.Copy();n.Day=picked;n.Offset=0;Replace(n);
        }
    }
}