// Expected labels are authored independently of the application's resolvers.
export const regions = [
  ["6400","Kalimantan Timur","Kaltim"], ["0000","Indonesia","nasional"],
  ["6409","Kabupaten Penajam Paser Utara","PPU"], ["6471","Kota Balikpapan","Balikpapan"],
  ["6472","Kota Samarinda","Samarinda"], ["6300","Kalimantan Selatan","Kalsel"],
  ["3200","Jawa Barat","Jabar"], ["3300","Jawa Tengah","Jateng"],
  ["3500","Jawa Timur","Jatim"], ["5100","Bali","Bali"],
  ["6401","Kabupaten Paser","Paser"], ["6403","Kabupaten Kutai Kartanegara","Kukar"],
  ["6404","Kabupaten Kutai Timur","Kutim"], ["3400","DI Yogyakarta","DIY"],
  ["7300","Sulawesi Selatan","Sulsel"], ["1200","Sumatera Utara","Sumut"],
];
// id, display name, acronym/alias, definition anchor, informal/typo variants
const topics = [
  ["ipm","Indeks Pembangunan Manusia","IPM","kesehatan|umur panjang|pendidikan",["ipem","indeks pembangnan manusia","nilai ipm dong"]],
  ["jumlah_penduduk","Jumlah Penduduk","jumlah penduduk","tinggal|domisili|menetap",["jml pddk","jumlh pendduk","berapa orang yang tinggal"]],
  ["tpt","Tingkat Pengangguran Terbuka","TPT","angkatan kerja",["persen yang nganggur","tingkat penganguran terbuka","brp tpt"]],
  ["p0","Persentase Penduduk Miskin","P0","garis kemiskinan",["berapa persen warga miskin","persentse penduduk miskin","persen org miskin"]],
  ["tpak","Tingkat Partisipasi Angkatan Kerja","TPAK","usia kerja",["partisipasi angkatan krja","brp tpak","tingkt partisipasi angkatan kerja"]],
  ["gini_ratio","Gini Ratio","rasio gini","ketimpangan|pemerataan",["kesenjangan kaya miskin","gini rasio","rasio gni"]],
  ["rls","Rata-rata Lama Sekolah","RLS","25 tahun|pendidikan formal",["rata2 lama sekolah","rata rata lama skolah","berapa tahun rata-rata orang sekolah"]],
  ["hls","Harapan Lama Sekolah","HLS","7 tahun|tujuh tahun|diharapkan",["hrpan lama sekolah","brp hls","harapan lama skolah"]],
  ["kepadatan_penduduk","Kepadatan Penduduk","kepadatan penduduk","luas|per km|kilometer",["orang per km2","sepadat apa penduduk","kepadatan pnduduk"]],
  ["garis_kemiskinan","Garis Kemiskinan","garis kemiskinan","kebutuhan|pengeluaran",["batas pengeluaran untuk disebut miskin","garis kemisknan","ambang miskin"]],
  ["pdrb_adhk","PDRB Atas Dasar Harga Konstan","PDRB ADHK","tahun dasar|harga tetap",["pdrb harga konstan","pdrb adh k","pdrb riil"]],
  ["pdrb_adhb","PDRB Atas Dasar Harga Berlaku","PDRB ADHB","tahun berjalan|harga berlaku",["pdrb harga brlaku","pdrb nominal","pdrb adh b"]],
  ["p1","Indeks Kedalaman Kemiskinan","P1","jarak|kesenjangan|selisih",["indeks kedalaman kemisknan","kedalaman kemiskinan","brp p1 kemiskinan"]],
  ["p2","Indeks Keparahan Kemiskinan","P2","penyebaran|ketimpangan|kuadrat",["indeks keparahan kemisknan","keparahan kemiskinan","p2 kemiskinan dong"]],
  ["sex_ratio","Rasio Jenis Kelamin","rasio jenis kelamin","laki-laki|perempuan",["rasio cowok dan cewek","sex ratio","rasio jnis kelamin"]],
  ["inflasi","Inflasi","inflasi","kenaikan|naik",[]],
  ["ihk","Indeks Harga Konsumen","IHK","harga barang|harga dari|paket komoditas",[]],
  ["ntp","Nilai Tukar Petani","NTP","diterima|dibayar",[]],
  ["tpk","Tingkat Penghunian Kamar","TPK","malam kamar|kamar tersedia",[]],
  ["susenas","Survei Sosial Ekonomi Nasional","Susenas","rumah tangga|kesejahteraan",[]],
  ["sakernas","Survei Angkatan Kerja Nasional","Sakernas","ketenagakerjaan|tenaga kerja",[]],
  ["pdb","Produk Domestik Bruto","PDB","nilai tambah|barang dan jasa",[]],
  ["angkatan_kerja","Angkatan Kerja","angkatan kerja","bekerja|pengangguran",[]],
  ["apm","Angka Partisipasi Murni","APM","usia|umur",[]],
  ["apk","Angka Partisipasi Kasar","APK","usia|umur",[]],
];
const cases = [];
export const counts = {indikator:100,publikasi:75,lanjutan:75,perbandingan:50,
  informal:75,konsep:50,peralihan:50,khusus:25};
function add(group, query, expected, history = []) {
  cases.push({id:"D"+String(cases.length+1).padStart(3,"0"), group, query, history, ...expected});
}
function label(t, r, year) {
  return {concept:"bps:"+t[0], domains:[r[0]], year:String(year)};
}
for (let i=0;i<20;i++) {
  const t=topics[i===19 ? 23 : i];
  for(let j=0;j<5;j++) {
    const r=regions[i===0 ? [0,1,1,5,5][j] : i>=15 ? [0,5,6,8,9][j] : (i+j)%10];
    const year=(i===0 ? [2024,2024,2023,2023,2024] : [2024,2024,2023,2022,2025])[j];
    const q=[`Berapa ${t[2]} ${r[2]} tahun ${year}?`,
      `Tampilkan data ${t[1]} di ${r[1]} tahun ${year}`,
      `${t[2]} ${r[2]} ${year}`,`Saya butuh angka ${t[1]} ${r[1]} periode ${year}`,
      `Carikan tabel ${t[2]} untuk ${r[2]} pada ${year}`][j];
    add("indikator",q,label(t,r,year));
  }
}
export function title(r,year) {
  return (r[1].startsWith("Kota ")||r[1].startsWith("Kabupaten ")?"":"Provinsi ")+r[1]+" Dalam Angka "+year;
}
const publicationRegions=regions.filter(r=>r[0]!=="0000");
for (const r of publicationRegions) {
  for(let j=0;j<5;j++){
    const year=2025-j, name=title(r,year);
    add("publikasi",[`Cari publikasi ${name}`,name,`Tolong carikan PDF ${name}`,
      `Di mana saya bisa mengunduh ${name}?`,`Saya perlu buku ${name}`][j],
      {title:name,domains:[r[0]],year:String(year)});
  }
}
for (let i=0;i<15;i++){
  const t=topics[i], r=regions[[0,2,5,6,3][i%5]], b=regions[[5,3,6,0,2][i%5]];
  const seed=`Berapa ${t[2]} ${r[1]} tahun 2024?`;
  for (const [query,region,year] of [
    ["Kalau tahun 2023?",r,2023],["Bagaimana dengan 2022?",r,2022],
    [`Kalau di ${b[1]}?`,b,2024],[`Dan ${b[2]} tahun 2023?`,b,2023],
    ["Tampilkan juga yang tahun 2021",b,2021],
  ]) add("lanjutan",query,label(t,region,year),year===2021?[seed,`Kalau di ${b[1]} tahun 2022?`]:[seed]);
}
for (const t of topics.slice(0,10)) {
  for(const [j,[a,b]] of [[0,5],[2,3],[6,7],[8,9],[3,4]].entries()){
    const r=regions[a],s=regions[b],year=2024-j%3;
    const q=[`Bandingkan ${t[2]} ${r[2]} dan ${s[2]} ${year}`,
      `${t[1]} ${r[1]} vs ${s[1]} ${year}`,
      `/banding ${t[2]} ${r[2]} dengan ${s[2]} ${year}`,
      `Mana lebih tinggi ${t[1]} di ${r[1]} atau ${s[1]} tahun ${year}?`,
      `Perbandingan ${t[2]} antara ${r[2]} dan ${s[2]} tahun ${year}`][j];
    add("perbandingan",q,{...label(t,r,year),domains:[r[0],s[0]]});
  }
}
for (const t of topics.slice(0,15)){
  for (let j=0;j<5;j++){
    const r=regions[[2,0,3,5,6][j]], year=2024-j%2;
    const q=[`${t[4][0]} ${r[2]} ${year}`,`${t[4][1]} di ${r[1]} ${year}`,
      `${t[4][2]} di ${r[2]} ${year}?`,`min info ${t[4][0]} di ${r[2]} thn ${year} dong`,
      `ada data ${t[4][1]} ${r[2]} ${year} gak?`][j];
    add("informal",q,label(t,r,year));
  }
}
for(const t of topics){
  for(const query of [`Apa itu ${t[2]}?`,`Jelaskan arti ${t[1]} dengan bahasa sederhana`])
    add("konsep",query,{concept:"bps:"+t[0],anchor:t[3]});
}
for(let i=0;i<25;i++){
  const t=topics[i%10], r=regions[[0,2,3,5,6][i%5]], b=regions[[3,5,6,0,2][i%5]];
  const seed=i===0?"Berapa jumlah penduduk Kabupaten Penajam Paser Utara tahun 2024?":
    `${topics[(i+1)%10][2]} ${r[1]} ${2024-Math.floor(i/10)}`;
  const history=[seed,"Kalau tahun 2023?"];
  const name=title(b,2025-Math.floor(i/5));
  add("peralihan",`Cari publikasi ${name}`,{title:name,domains:[b[0]],year:name.slice(-4)},history);
  add("peralihan",`Sekarang cari ${t[2]} di ${b[1]} tahun 2022`,label(t,b,2022),history);
}
for(const q of ["Halo","Selamat pagi","Hai Allstats","Assalamualaikum","Terima kasih"]) add("khusus",q,{kind:"sapaan"});
for(const q of ["Buat resep nasi goreng","Tulis puisi cinta","Bagaimana cara servis motor?","Buat kode game ular","Terjemahkan saya lapar ke bahasa Inggris"]) add("khusus",q,{kind:"luar"});
for(const q of ["","  ","\n\t","a".repeat(2001),"b".repeat(2050)]) add("khusus",q,{kind:"invalid"});
for(let i=0;i<10;i++) add("khusus",`Carikan ${topics[i][1]} di Jawa Timur tahun 2024`,{kind:"gangguan"});
export default cases;
