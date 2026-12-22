import {it,vi,expect} from "vitest";
import {mkdirSync,writeFileSync} from "node:fs";
import {createEphemeralTestCredential} from "@/lib/test-utils/ephemeral-keys";
import cases,{counts,regions} from "./cases.mjs";
import {catalog,ipm,trace} from "./catalog.mjs";
import {resolveBpsOntology} from "@/lib/bps/ontology";
import {extractComparisonSpec} from "@/lib/agent/comparison";
import {findDirectPublicationMatch} from "@/lib/bps/publication-match";
import {report} from "./report.mjs";

vi.mock("@/lib/security/rate-limit",async original=>({
  ...await original(), checkRateLimit:async()=>null,
}));
vi.mock("@/lib/bps/domain-resolver",async original=>{
  const lib=await original();
  return {...lib,resolveDomainFromQuery:async q=>lib.resolveLocalDomainFromQuery(q)};
});
vi.mock("@/lib/bps/webapi",async original=>{
  const {backend}=await import("./catalog.mjs");
  const names=["searchStaticTables","getStaticTableDetail","listDynamicVars",
    "searchRankedDynamicVars","listPublications","listPressReleases","getStrategicIndicators",
    "searchBpsContent","resolvePublicationMetadata"];
  return {...await original(),...Object.fromEntries(names.map(k=>[k,backend(k)]))};
});
vi.mock("@/lib/bps/scraper",async()=>{
  const {backend}=await import("./catalog.mjs");
  return Object.fromEntries(["globalSearchBps","scrapePublications","scrapeStatisticsTables",
    "scrapePressReleases"].map(k=>[k,backend(k)]));
});

const exact=(a,b)=>JSON.stringify([...new Set(a)].sort())===JSON.stringify([...b].sort());
const safeExcerpt=s=>s.replace(/https?:\/\/\S+/g,"[tautan]").replace(/\s+/g," ").slice(0,400);
async function send(message,historyToken,outage=false){
  trace.calls.length=0;
  trace.outage=outage;
  const {POST}=await import("@/app/api/chat/route");
  const {verifyHistorySession}=await import("@/lib/security/history-token");
  const start=performance.now();
  const response=await POST(new Request("http://localhost/api/chat",{
    method:"POST",headers:{"Content-Type":"application/json",Accept:"text/event-stream"},
    body:JSON.stringify({message,historyToken}),
  }));
  const text=await response.text();
  const ms=+(performance.now()-start).toFixed(2);
  if(!response.ok) return {status:response.status,answer:JSON.parse(text).error,ms};
  const frames=text.split("\n\n").filter(Boolean);
  const final=frames.at(-1);
  if(!final?.startsWith("event: done\n")) throw Error("Stream did not finish");
  const data=JSON.parse(final.split("\ndata: ")[1]);
  const session=await verifyHistorySession(data.historyToken);
  if(!session||data.mode!=="fallback") throw Error("Invalid session or unexpected mode");
  return {...data,memory:session.memory,status:response.status,ms};
}

function hasValue(t,{domain,value},year){
  const region=regions.find(r=>r[0]===domain)[1];
  const col=t.headers.findIndex(h=>String(h)===year);
  const p=t.headers.indexOf("Periode"), v=t.headers.indexOf("Nilai");
  const w=t.headers.indexOf("Wilayah");
  return w>=0 && t.rows.some(row=>row[w]===region && (
    (t.domain===domain && col>=0 && Number(row[col])===value) ||
    (p>=0 && v>=0 && String(row[p])===year && Number(row[v])===value)
  ));
}

it("angka harus cocok dengan baris wilayah dan periode di kedua bentuk tabel",()=>{
  const target={domain:"6300",value:75.19};
  const wide={domain:"6300",headers:["Wilayah","2023","2024"],rows:[["Kalimantan Selatan",74.66,75.19]]};
  const long={headers:["Wilayah","Periode","Nilai"],rows:[["Kalimantan Selatan","2024",75.19]]};
  for(const t of [wide,long]){
    expect(hasValue(t,target,"2024")).toBe(true);
    expect(hasValue(t,target,"2023")).toBe(false);
    expect(hasValue(t,{...target,domain:"6400"},"2024")).toBe(false);
    expect(hasValue(t,{...target,value:74.66},"2024")).toBe(false);
  }
});

function evaluate(c,d){
  const checks={};
  const calls=trace.calls.filter(x=>x.name==="searchStaticTables");
  const domains=[...new Set(calls.map(x=>x.domain))];
  const keyword=d.memory?.activeTopic||"";
  const years=d.memory?.activeYears||[];
  const answer=d.answer||"";
  const ontology=resolveBpsOntology(c.query);
  const top=ontology.matches[0]?.concept.id;
  const result={...c,status:d.status,ms:d.ms,keyword,years,domainsSearched:domains,
    resolved:d.resolvedDomain?.domain_id,top,excerpt:safeExcerpt(answer),checks};
  if(c.domains?.length===1) checks.wilayah=d.resolvedDomain?.domain_id===c.domains[0];
  if(c.year) checks.tahun=exact(years,[c.year]);
  if(c.concept && c.group!=="lanjutan") checks.konsepPertama=top===c.concept;
  if(c.group==="perbandingan"){
    const spec=extractComparisonSpec(c.query,ontology);
    result.parsed=spec.regions.map(r=>r.domain.domain_id);
    checks.duaWilayah=exact(result.parsed,c.domains);
    checks.keduaWilayahDicari=c.domains.every(x=>domains.includes(x));
  }
  if(c.history.length){
    result.topic=resolveBpsOntology(keyword).matches[0]?.concept.id;
    checks.konteks=c.title ? !/menggunakan konteks percakapan sebelumnya untuk topik/i.test(answer)
      && /publikasi|dalam angka|buku|pdf/i.test(keyword) : result.topic===c.concept;
    checks.konteksLengkap=checks.konteks&&checks.tahun&&checks.wilayah;
  }
  if(c.title){
    const winner=findDirectPublicationMatch(c.query,catalog);
    result.matchedTitle=winner?.title;
    checks.pemilihanJudul=winner?.title===c.title;
    result.featured=d.featuredPublication?.title;
    checks.publikasiUtama=result.featured===c.title;
    checks.publikasiTersedia=d.resources.some(p=>p.title===c.title);
  }
  if(c.anchor) checks.petunjukDefinisi=new RegExp(c.anchor,"i").test(answer.split("\n").slice(1).join("\n"))
      && !/belum ditemukan/i.test(answer);
  if(c.kind==="invalid") checks.validasi=d.status===400&&Boolean(answer);
  if(c.kind==="sapaan"||c.kind==="luar") checks.tanpaPencarian=trace.calls.length===0;
  if(c.kind==="gangguan"){
    checks.gangguan=/(gangguan|coba lagi|tidak dapat mengakses|gagal|tidak tersedia|terhubung|bermasalah)/i.test(answer)
      && !/belum ditemukan/i.test(answer);
  }
  if(c.concept==="bps:ipm" && c.domains?.every(x=>ipm[x]?.[c.year])){
    result.expectedValues=c.domains.map(domain=>({domain,value:ipm[domain][c.year],url:ipm[domain].url}));
    result.actualTables=d.tables.map(t=>({domain:t.domain,headers:t.headers,rows:t.rows}));
    result.actualSources=d.sources.map(s=>s.url);
    checks.angkaTabel=result.expectedValues.every(target=>d.tables.some(t=>hasValue(t,target,c.year)));
    checks.sumber=result.expectedValues.every(({url})=>result.actualSources.includes(url));
  }
  return result;
}

it("500 skenario Allstats Desk melalui handler streaming",async()=>{
  for(const key of ["GEMINI_API_KEY","GOOGLE_API_KEY","GEMINI_API_KEY_2","GEMINI_API_KEY_3","GEMINI_API_KEYS"])
    vi.stubEnv(key,undefined);
  vi.stubEnv("SESSION_HMAC_SECRET",createEphemeralTestCredential());
  vi.stubEnv("BPS_API_KEY",createEphemeralTestCredential());
  const fetchGuard=vi.fn(async()=>{throw Error("Offline benchmark")});
  vi.stubGlobal("fetch",fetchGuard);
  expect(new Set(cases.map(c=>JSON.stringify([c.history,c.query]))).size).toBe(500);
  expect(cases).toHaveLength(500);
  for(const [group,n] of Object.entries(counts))
    expect(cases.filter(c=>c.group===group)).toHaveLength(n);
  const rows=[];
  let warmups=0;
  for(const c of cases){
    let token;
    for(const message of c.history){
      token=(await send(message,token)).historyToken;
      expect(token,c.id).toBeTruthy();
      warmups++;
    }
    const d=await send(c.query,token,c.kind==="gangguan");
    const row=evaluate(c,d);
    if(c.kind==="gangguan"){
      expect(trace.calls.length).toBeGreaterThan(0);
      const control=await send(c.query);
      row.checks.bedaDariKosong=d.answer!==control.answer;
      row.control=safeExcerpt(control.answer);
    }
    if(c.group==="peralihan" && c.title){
      const fresh=await send(c.query);
      row.freshKeyword=fresh.memory?.activeTopic;
      row.checks.judulTanpaRiwayat=fresh.featuredPublication?.title===c.title;
      row.checks.kataKunciStabil=row.freshKeyword===row.keyword;
    }
    if(c.group==="perbandingan" && c.query.startsWith("Mana lebih tinggi")){
      row.rephrased=c.query.replace("Mana lebih tinggi","Bandingkan").replace(" atau "," dan ");
      const other=await send(row.rephrased);
      const calls=trace.calls.filter(x=>x.name==="searchStaticTables");
      row.checks.duaWilayahSetelahUbahKalimat=c.domains.every(id=>calls.some(x=>x.domain===id));
      expect(other.status).toBe(200);
    }
    rows.push(row);
  }
  expect(fetchGuard).not.toHaveBeenCalled();
  expect(rows.filter(r=>r.kind!=="invalid").every(r=>r.status===200)).toBe(true);
  expect(rows.filter(r=>"angkaTabel" in r.checks)).toHaveLength(11);
  const dir="docs/evaluation/desk500";
  mkdirSync(dir,{recursive:true});
  writeFileSync(dir+"/results.json",JSON.stringify(rows,null,2)+"\n");
  report(dir,rows,warmups);
});
