import { writeFileSync } from "node:fs";

export function report(dir,rows,warmups){
  const keys=[...new Set(rows.flatMap(r=>Object.keys(r.checks)))];
  const stat=(rs,key)=>{
    const subset=rs.filter(r=>key in r.checks);
    const n=subset.length, ok=subset.filter(r=>r.checks[key]).length;
    return n?ok+"/"+n+" ("+(ok*100/n).toFixed(1)+"%)":"";
  };
  const times=rows.filter(r=>r.status===200).map(r=>r.ms).sort((a,b)=>a-b);
  const pct=p=>times[Math.ceil(times.length*p)-1];
  const summary=["# Allstats Desk | 500 skenario", "",
    "Pengujian lokal melalui handler chat dengan katalog terkendali. Tidak mengukur layanan produksi.",
    "",rows.length+" giliran dinilai, "+warmups+" giliran persiapan dan 45 kontrol (10 hasil kosong, 25 tanpa riwayat, 10 perubahan kalimat).",
    "Latensi lokal untuk "+times.length+" respons HTTP 200 sampai stream selesai, median "+pct(.5)+" ms dan p95 "+pct(.95)+" ms.",
    "", "| Kelompok | Ukuran | Sesuai / diuji |","|---|---|---:|"];
  for(const g of new Set(rows.map(r=>r.group))){
    const subset=rows.filter(r=>r.group===g);
    for(const key of keys){
      const value=stat(subset,key);
      if(value)summary.push("| "+g+" | "+key+" | "+value+" |");
    }
  }
  summary.push("","## Gabungan per ukuran","","| Ukuran | Sesuai / diuji |","|---|---:|");
  for(const k of keys)summary.push("| "+k+" | "+stat(rows,k)+" |");
  summary.push("","Lihat [metode dan batas penafsiran](../../../scripts/desk/README.md).","");
  writeFileSync(dir+"/summary.md",summary.join("\n"));
  const cols=["id","group","history","query","domains","year","concept","title","kind","resolved",
    "years","keyword","top","topic","parsed","domainsSearched","matchedTitle","featured","freshKeyword","rephrased","ms","status",...keys,"excerpt"];
  const cell=x=>'"'+String(Array.isArray(x)?x.join(" / "):x??"").replaceAll('"','""')+'"';
  const csv=rows.map(r=>cols.map(k=>cell(r.checks[k]??r[k])).join(","));
  writeFileSync(dir+"/results.csv","\uFEFF"+[cols.join(","),...csv].join("\r\n")+"\r\n");
}
