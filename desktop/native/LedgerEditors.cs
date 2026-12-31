using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        Window LedgerWindow(string title,Panel form,double width,double height) {
            var w=Modal(title,form,width,Math.Min(height,SystemParameters.WorkArea.Height-32));
            w.Resources=Resources;return w;
        }
        static TextBlock LedgerLabel(string label) {
            var caption=T(label,13,true);caption.Margin=new Thickness(0,9,0,4);return caption;
        }
        static DatePicker LedgerDate(StackPanel p,string label,string initial,DateTime today) {
            DateTime d;var box=new DatePicker{DisplayDateEnd=today,MinHeight=32,SelectedDateFormat=DatePickerFormat.Short};
            if(DateTime.TryParseExact(initial,"yyyy-MM-dd",LedgerCulture,DateTimeStyles.None,out d))box.SelectedDate=d;
            NameControl(box,label);Add(p,LedgerLabel(label),box);return box;
        }
        static string LedgerDay(DatePicker box) {
            if(!box.SelectedDate.HasValue)throw new ArgumentException(L("请选择日期。"));
            return box.SelectedDate.Value.ToString("yyyy-MM-dd",LedgerCulture);
        }
        static DateTime LedgerToday(Row data) {
            DateTime d;return DateTime.TryParseExact(data.S("today"),"yyyy-MM-dd",LedgerCulture,DateTimeStyles.None,out d)?d:DateTime.Today;
        }
        static string LedgerAmount(string text,int digits,bool positive) {
            decimal n;string raw=text.Trim();
            if(!Decimal.TryParse(raw,NumberStyles.AllowLeadingSign|NumberStyles.AllowDecimalPoint,LedgerCulture,out n))
                throw new ArgumentException(L("请输入有效金额。"));
            if(positive && n<=0)throw new ArgumentException(L("金额必须大于零。"));
            if(Decimal.Round(n,digits)!=n)throw new ArgumentException(L("金额的小数位数与所选币种不符。"));
            return n.ToString("F"+digits,LedgerCulture);
        }
        static Grid LedgerPair(Panel panel,out StackPanel left,out StackPanel right) {
            var grid=new Grid();grid.ColumnDefinitions.Add(new ColumnDefinition());grid.ColumnDefinitions.Add(new ColumnDefinition());
            left=Col();right=Col();left.Margin=new Thickness(0,0,8,0);right.Margin=new Thickness(8,0,0,0);
            LedgerPlace(grid,left,0);LedgerPlace(grid,right,1);Add(panel,grid);return grid;
        }
        static Row LedgerRevision(Row item) {
            return item==null?new Row():D("id",item.S("id"),"revision",item.N("revision"));
        }
        static string LedgerError(Exception error) {
            var messages=new Dictionary<string,string>{
                {"finance.revision_conflict","记录已经更新，请关闭并刷新后重试。"},
                {"finance.invalid_precision","金额的小数位数与所选币种不符。"},
                {"finance.account_has_balance","账户仍有余额，请先处理余额再停用。"},
                {"finance.account_currency_locked","账户已有流水，币种和开账日期需保持原值。"},
                {"finance.transfer_currency_mismatch","转账的两个账户需使用相同币种。"},
                {"finance.account_archived","此账户已停用。"},{"finance.account_not_found","账户已不存在。"},
                {"finance.transaction_not_found","流水已不存在。"},{"finance.future_date","请选择今天或之前的日期。"},
                {"finance.before_opening","流水日期不能早于账户的开账日期。"},
                {"finance.invalid_transaction","请填写账户、有效金额和收支类型。"},
                {"finance.invalid_transfer","请选择不同的同币种转入账户。"},{"finance.invalid_account","请填写账户名称和类型。"},
                {"permission.denied","当前连接没有财务编辑权限。"}
            };
            foreach(var kv in messages)if(error.Message.Contains(kv.Key))return kv.Value;
            return error.Message;
        }
        sealed class LedgerRequest {
            string operation,signature,id;
            public string Key(string op,Row fields) {
                string json=new JavaScriptSerializer().Serialize(new SortedDictionary<string,object>(fields,StringComparer.Ordinal));
                if(json!=signature||op!=operation) {operation=op;signature=json;id=Guid.NewGuid().ToString("D");}
                return id;
            }
        }
        void LedgerSubmit(Window w,StackPanel form,string primary,string endpoint,Func<Row> payload,
            string secondary=null,string secondaryEndpoint=null,Func<Row> alternate=null) {
            var error=T("",13);error.SetResourceReference(TextBlock.ForegroundProperty,"Ink");
            error.Visibility=Visibility.Collapsed;var controls=Bar();controls.HorizontalAlignment=HorizontalAlignment.Right;
            var request=new LedgerRequest();bool running=false;
            w.Closing+=(s,e)=>{if(running)e.Cancel=true;};
            Func<string,Func<Row>,Task> send=async(op,build)=>{
                if(running)return;
                try {
                    var args=build();if(args==null)return;
                    args["request_id"]=request.Key(op,args);
                    running=true;form.IsEnabled=false;error.Visibility=Visibility.Collapsed;
                    await service.Get("finance/"+op,args,CancellationToken.None);
                    running=false;w.DialogResult=true;
                } catch(Exception ex) {
                    running=false;form.IsEnabled=true;error.Text=LedgerError(ex);error.Visibility=Visibility.Visible;error.BringIntoView();
                }
            };
            if(secondary!=null) Add(controls,LedgerLink(secondary,()=>Run(()=>send(secondaryEndpoint,alternate))));
            var cancel=B(L("取消"),()=>w.DialogResult=false);cancel.IsCancel=true;
            var save=B(primary,()=>Run(()=>send(endpoint,payload)),true);save.IsDefault=true;
            Add(controls,cancel,save);Add(form,error,controls);
            if(w.ShowDialog()==true)Reload();
        }

        void LedgerAccount(Row data,Row item,Row preset) {
            bool editing=item!=null;string title=editing?"编辑账户":"添加账户";
            var form=Col();var w=LedgerWindow(title,form,560,600);Add(form,Heading(title));
            string provider=editing?item.S("provider"):preset.S("key","other");
            var templateBar=Bar();if(!editing)Add(form,templateBar);
            StackPanel left,right;LedgerPair(form,out left,out right);
            var name=Field(left,L("账户名称"),editing?item.S("name"):preset.S("name"));name.MaxLength=100;
            Add(right,LedgerLabel(L("账户类型")));
            var kinds=new[]{"cash","bank","debit","credit","wallet","other"}.Zip(new[]{"现金","银行账户","储蓄卡","信用卡","电子钱包","其他"},LedgerChoice);
            var type=LedgerPicker(L("账户类型"),kinds,editing?item.S("kind"):preset.S("kind","other"));Add(right,type);
            LedgerPair(form,out left,out right);Add(left,LedgerLabel(L("币种")));
            var currency=LedgerPicker(L("币种"),data.Rows("currencies").Select(c=>LedgerChoice(c.S("code"),c.S("name")+" · "+c.S("code"))),item.S("currency","CNY"));Add(left,currency);
            var balance=Field(right,L("期初净余额"),item.S("opening_balance","0"));
            var opened=LedgerDate(form,L("开账日期"),item.S("opened_on",data.S("today")),LedgerToday(data));
            var help=T(L("信用卡欠款填负数。期初余额不计入当月收入。"),12,false,"Muted");help.Margin=new Thickness(0,8,0,12);Add(form,help);
            if(!editing) {
                foreach(var template in data.Rows("templates")) {
                    var b=B(template.S("name"),()=>{
                        provider=template.S("key");name.Text=provider=="other"?"":template.S("name");type.SelectedValue=template.S("kind");
                        foreach(Button t in templateBar.Children)t.SetResourceReference(Button.BorderBrushProperty,(string)t.Tag==provider?"Accent":"Line");
                    });
                    b.Tag=template.S("key");b.Padding=new Thickness(8,3,8,3);
                    if((string)b.Tag==provider)b.SetResourceReference(Button.BorderBrushProperty,"Accent");Add(templateBar,b);
                }
            }
            Func<Row> save=()=>{
                if(String.IsNullOrWhiteSpace(name.Text))throw new ArgumentException(L("请填写账户名称。"));
                var body=LedgerRevision(item);body["name"]=name.Text.Trim();body["kind"]=LedgerValue(type);
                body["provider"]=provider;body["currency"]=LedgerValue(currency);
                body["opening_balance"]=LedgerAmount(balance.Text,LedgerDigits(data,LedgerValue(currency)),false);
                body["opened_on"]=LedgerDay(opened);return body;
            };
            Func<Row> archive=()=>MessageBox.Show(w,L("停用「")+item.S("name")+"」？",L("停用账户"),MessageBoxButton.OKCancel,
                MessageBoxImage.Question)==MessageBoxResult.OK?LedgerRevision(item):null;
            LedgerSubmit(w,form,editing?"保存账户":"创建账户","account-save",save,editing?"停用账户":null,"account-archive",archive);
        }
        static IEnumerable<string> LedgerCategories(Row data,string kind) {
            object raw;
            return data.Child("categories").TryGetValue(kind,out raw)&&raw is IEnumerable?
                ((IEnumerable)raw).OfType<string>():Enumerable.Empty<string>();
        }
        void LedgerTransaction(Row data,Row item,string selectedAccount) {
            var active=data.Rows("accounts").Where(a=>!LedgerTrue(a,"archived")).ToList();
            if(active.Count==0){LedgerAccount(data,null,null);return;}
            string title=item==null?"记一笔":"编辑流水";
            var form=Col();var w=LedgerWindow(title,form,565,630);Add(form,Heading(title));
            StackPanel left,right;LedgerPair(form,out left,out right);Add(left,LedgerLabel(L("类型")));
            var kind=LedgerPicker(L("类型"),new[]{"expense","income","transfer"}.Select(k=>LedgerChoice(k,LedgerKind(k))),item.S("kind","expense"));Add(left,kind);
            var date=LedgerDate(right,L("发生日期"),item.S("occurred_on",data.S("today")),LedgerToday(data));
            LedgerPair(form,out left,out right);Add(left,LedgerLabel(L("账户")));
            var from=LedgerPicker(L("账户"),active.Select(a=>LedgerChoice(a.S("id"),a.S("name")+" · "+a.S("currency"))),
                item.S("account_id",selectedAccount==""?active[0].S("id"):selectedAccount));
            if(from.SelectedIndex<0)from.SelectedIndex=0;Add(left,from);
            var amount=Field(right,L("金额"),item.S("amount"));
            var toArea=Col();Add(toArea,LedgerLabel(L("转入账户")));
            var to=LedgerPicker(L("转入账户"),new List<KeyValuePair<string,string>>(),"");Add(toArea,to);
            var categoryArea=Col();Add(categoryArea,LedgerLabel(L("分类")));
            var category=new ComboBox{MinHeight=32,IsEditable=true,IsTextSearchEnabled=false,Text=item.S("category")};
            NameControl(category,L("分类"));Add(categoryArea,category);Add(form,toArea,categoryArea);
            var other=Field(form,L("交易对象"),item.S("counterparty"));other.MaxLength=200;
            var note=Field(form,L("备注"),item.S("note"),true);note.MaxLength=4000;note.MinHeight=62;note.Height=62;
            Action update=()=>{
                var a=active.First(x=>x.S("id")==LedgerValue(from));bool transfer=LedgerValue(kind)=="transfer";
                var options=active.Where(x=>x.S("id")!=a.S("id") && x.S("currency")==a.S("currency"))
                    .Select(x=>LedgerChoice(x.S("id"),x.S("name"))).ToList();
                string preserve=LedgerValue(to);if(preserve=="")preserve=item.S("destination_account_id");
                to.ItemsSource=options;to.SelectedValue=preserve;
                toArea.Visibility=transfer?Visibility.Visible:Visibility.Collapsed;
                categoryArea.Visibility=transfer?Visibility.Collapsed:Visibility.Visible;
                string old=category.Text;category.ItemsSource=LedgerCategories(data,LedgerValue(kind)).ToList();category.Text=old;
                amount.ToolTip=a.S("currency");
            };
            update();kind.SelectionChanged+=(s,e)=>update();from.SelectionChanged+=(s,e)=>update();
            Func<Row> save=()=>{
                var account=active.First(a=>a.S("id")==LedgerValue(from));bool transfer=LedgerValue(kind)=="transfer";
                var day=LedgerDay(date);
                if(String.CompareOrdinal(day,account.S("opened_on"))<0)throw new ArgumentException(L("流水日期不能早于账户的开账日期。"));
                if(transfer){
                    var destination=active.FirstOrDefault(a=>a.S("id")==LedgerValue(to));
                    if(destination==null)throw new ArgumentException(L("请选择同币种的转入账户。"));
                    if(String.CompareOrdinal(day,destination.S("opened_on"))<0)throw new ArgumentException(L("流水日期不能早于转入账户的开账日期。"));
                }
                if(!transfer && category.Text.Trim().Length>80)throw new ArgumentException(L("分类最多 80 个字符。"));
                var body=LedgerRevision(item);body["account_id"]=account.S("id");
                body["destination_account_id"]=transfer?LedgerValue(to):null;body["kind"]=LedgerValue(kind);
                body["occurred_on"]=day;body["category"]=transfer?"账户转账":category.Text.Trim();
                body["amount"]=LedgerAmount(amount.Text,LedgerDigits(data,account.S("currency")),true);
                body["counterparty"]=other.Text.Trim();body["note"]=note.Text.Trim();return body;
            };
            LedgerSubmit(w,form,item==null?"保存记录":"保存流水","transaction-save",save);
        }
        void LedgerDelete(Row data,Row item) {
            var form=Col();var w=LedgerWindow(L("删除这笔流水？"),form,415,285);
            Add(form,Heading(L("删除这笔流水？")),T(item.S("occurred_on")+" · "+item.S("account_name")+" · "+LedgerMoney(data,item.S("currency"),item.S("amount"))),
                T(L("余额和月度统计会随之更新。"),13,false,"Muted"));
            LedgerSubmit(w,form,"删除流水","transaction-delete",()=>LedgerRevision(item));
        }
    }
}