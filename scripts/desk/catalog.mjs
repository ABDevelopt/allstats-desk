import { regions, title } from "./cases.mjs";

// Official IPM values transcribed from the linked releases. Table layout is synthetic.
export const ipm = {
  "6400": {2023:78.20, 2024:78.79, url:"https://kaltim.bps.go.id/id/pressrelease/2024/12/02/1117/indeks-pembangunan-manusia--ipm--kalimantan-timur-tahun-2024-mencapai-78-79--meningkat-0-59-poin--0-75-persen--dibandingkan-tahun-sebelumnya--78-20--.html"},
  "6300": {2023:74.66, 2024:75.19, url:"https://kalsel.bps.go.id/id/pressrelease/2024/12/02/1886/indeks-pembangunan-manusia-ipm-provinsi-kalimantan-selatan-tahun-2024.html"},
  "0000": {2023:74.39, 2024:75.02, url:"https://www.bps.go.id/id/pressrelease/2024/11/15/2296/indekspembangunan-manusia--ipm--indonesia-tahun-2024-mencapai-75-02--"},
};
export const catalog = regions.filter(r=>r[0]!=="0000").flatMap(r=>
  [2026,2025,2024,2023,2022,2021].map(y=>({
    kind:"publication",id:r[0]+"-"+y,domain:r[0],domainName:r[1],
    title:title(r,y),date:y+"-02-28",
  }))
);
function table(domain){
  const entry=ipm[domain];
  if(!entry) return null;
  const name=regions.find(r=>r[0]===domain)[1];
  return {id:"ipm-"+domain, title:"Indeks Pembangunan Manusia (IPM) "+name, domain,
    domainName:name,source:"webapi",unit:"Poin",headers:["Wilayah","2023","2024"],
    rows:[[name,entry[2023],entry[2024]]],officialUrl:entry.url};
}

// Observe the application's search calls without feeding it the expected labels.
export const trace = {calls:[], outage:false};
export function backend(name){
  return async (domain, query) => {
    trace.calls.push({name,domain,query});
    if(trace.outage) throw new Error("Service unavailable (503)");
    if(name==="getStaticTableDetail") return table(domain);
    if(name==="searchStaticTables"){
      const t=table(domain);
      const items=t && /\bipm\b|pembangunan manusia/i.test(query)
        ? [{table_id:t.id,title:t.title,officialUrl:t.officialUrl}] : [];
      return {items,total:items.length};
    }
    if(name==="listPublications"){
      // A domain-scoped catalogue, with competing editions. No network or PDF.
      const terms=String(query).toLowerCase().match(/[a-z0-9]+/g)??[];
      const generic=terms.some(s=>["publikasi","buku","pdf"].includes(s));
      return catalog.filter(p=>p.domain===domain && (generic ||
        terms.some(t=>t.length>=4 && p.title.toLowerCase().split(" ").includes(t))
      )).map(p=>({
        pub_id:p.id,domain:p.domain,domainName:p.domainName,title:p.title,rl_date:p.date,
      }));
    }
    if(name==="listDynamicVars"||name==="searchRankedDynamicVars") return {items:[],total:0};
    if(name==="resolvePublicationMetadata") return null;
    return [];
  };
}
