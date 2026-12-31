using System;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using Row=System.Collections.Generic.Dictionary<string,object>;

namespace ShirOS.Native {
    sealed partial class Shell {
        static string LedgerCsv(params string[] values) {
            return String.Join(",",values.Select(v=>"\""+(v??"").Replace("\"","\"\"")+"\""));
        }
        async Task LedgerExport(Route r) {
            var dialog=new SaveFileDialog{Title=L("导出流水"),Filter="CSV 文件 (*.csv)|*.csv",DefaultExt=".csv",
                FileName="ShirOS-流水-"+(LedgerMonth(r)==""?"全部":LedgerMonth(r))+".csv",OverwritePrompt=true};
            if(dialog.ShowDialog(this)!=true)return;
            await LedgerExportTo(dialog.FileName,r);
        }
        async Task LedgerExportTo(string target,Route r) {
            var scratch=Path.Combine(Path.GetDirectoryName(target),".shiros-"+Guid.NewGuid().ToString("N")+".tmp");
            try {
                using(var stream=new FileStream(scratch,FileMode.CreateNew,FileAccess.Write,FileShare.None))
                using(var writer=new StreamWriter(stream,new UTF8Encoding(true))) {
                    await writer.WriteLineAsync(LedgerCsv("日期","类型","账户","转入账户","币种","金额","分类","交易对象","备注","ID"));
                    var scope=LedgerScope(r);scope["limit"]=100;
                    int offset=0;
                    while(true) {
                        scope["offset"]=offset;
                        var page=await service.Get("finance/transactions",scope,CancellationToken.None);var items=page.Rows();
                        foreach(var entry in items) await writer.WriteLineAsync(LedgerCsv(entry.S("occurred_on"),entry.S("kind"),entry.S("account_name"),
                            entry.S("destination_name"),entry.S("currency"),entry.S("amount"),entry.S("category"),entry.S("counterparty"),entry.S("note"),entry.S("id")));
                        offset+=items.Count;if(items.Count==0 || offset>=page.N("total"))break;
                    }
                }
                if(File.Exists(target))File.Replace(scratch,target,null);else File.Move(scratch,target);
            } finally {if(File.Exists(scratch))File.Delete(scratch);}
        }
    }
}