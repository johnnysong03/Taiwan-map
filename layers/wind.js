// ---------- 臺灣風能與建物地圖（taiwan-wind.html）專用圖層：在 app.js 之後、ui.js 之前載入 ----------
// 一、風能資源：Global Wind Atlas v4 100 m 年平均風速／風功率密度（wind/，tools/build_wind.py 產生的靜態檔）
// 二、即時風場：中央氣象署自動氣象站逐時風向風速（O-A0001-001，瀏覽器即時查詢）＋格點風場流線動畫（Open-Meteo，失敗時改用測站內插）
// 三、建物樓層：臺北市建築執照套繪圖（buildings/taipei.json，tools/build_buildings.py 產生）、OpenStreetMap 樓層／高度標註（Overpass 即時查詢）、國土測繪中心分棟建物框
// 用到 app.js 的全域：map、L2、sheet、MOBILE。
(()=>{
if(typeof APP==="undefined"||APP!=="wind") return;
const $=id=>document.getElementById(id);
const hesc=s=>String(s??"").replace(/[<>&"]/g,ch=>({"<":"&lt;",">":"&gt;","&":"&amp;",'"':"&quot;"}[ch]));
const fmt=(v,d=1)=>Number(v).toLocaleString(undefined,{minimumFractionDigits:d,maximumFractionDigits:d});
const pop=(title,meta,rows,src,extra="")=>`<div class="geopop"><h4>${title}</h4><div class="m">${meta}</div>`+
  (rows.length?`<table class="sitetab">${rows.map(([k,v])=>`<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>`:"")+extra+`<div class="src">${src}</div></div>`;
const legend=items=>items.map(([c,t,st])=>`<span><i style="background:${c};${st||""}"></i>${t}</span>`).join("");
const merc=lat=>Math.log(Math.tan(Math.PI/4+lat*Math.PI/360));
map.createPane("windimg"); map.getPane("windimg").style.zIndex=380; map.getPane("windimg").style.pointerEvents="none";
map.createPane("windflow"); map.getPane("windflow").style.zIndex=410; map.getPane("windflow").style.pointerEvents="none";
map.createPane("windst"); map.getPane("windst").style.zIndex=620;
map.createPane("bldfill"); map.getPane("bldfill").style.zIndex=390;

// ====================== 一、風能資源（Global Wind Atlas） ======================
(()=>{
  const box=$("gwabox"), M=window.GWA_META; if(!box||!M) return;
  const SRC=L2(`資料：<a href="https://globalwindatlas.info" target="_blank" rel="noopener">Global Wind Atlas</a> 3.x／4（丹麥科技大學 DTU Wind 與世界銀行 ESMAP，CC BY 4.0），100 m 高度、約 250 m 網格，${M.fetched} 擷取轉檔。`,
    `Data: <a href="https://globalwindatlas.info" target="_blank" rel="noopener">Global Wind Atlas</a> (DTU Wind and World Bank ESMAP, CC BY 4.0), 100 m height, ~250 m grid, retrieved ${M.fetched}.`);
  const NOTE=L2("模式推估的長期平均值，適合比較區域風況，不能取代現地測風；山區與海岸地形變化大的地方誤差較大。範圍為臺灣本島、澎湖、綠島、蘭嶼與西部近海，不含金門、馬祖。",
    "Long-term modelled means for comparing regions, not a substitute for on-site measurement; less reliable in complex terrain and along coasts. Covers Taiwan, Penghu, Green Island, Orchid Island and the western offshore area; Kinmen and Matsu are not included.");
  const KIND={ws:{t:L2("年平均風速","Mean wind speed"),u:"m/s",br:M.ws,img:"wind/ws100.png"},pd:{t:L2("風功率密度","Wind power density"),u:"W/m²",br:M.pd,img:"wind/pd100.png"}};
  let kind="ws", ov=null, on=false;
  const lab=(br,i)=>i===br.length-1?`≥ ${br[i].toLocaleString()}`:`${br[i].toLocaleString()}–${br[i+1].toLocaleString()}`;
  box.innerHTML=`<label class="qhead"><input type="checkbox" id="gwaon"> <span class="sw" style="background:conic-gradient(${M.colors.slice(1).join(",")})"></span>${L2("風能資源（100 m 高）","Wind resource (100 m)")}</label>
    <div id="gwapanel" hidden>
      <div class="fdmode"><label><input type="radio" name="gwakind" value="ws" checked> ${KIND.ws.t}</label><label><input type="radio" name="gwakind" value="pd"> ${KIND.pd.t}</label></div>
      <div class="qleg" id="gwaleg"></div>
      <label class="wop">${L2("透明度","Opacity")} <input type="range" id="gwaop" min="0.2" max="1" step="0.05" value="0.7"></label>
      <div class="src">${L2("點地圖上任一點可查該處的風速與風功率密度。","Click anywhere for the wind speed and power density there.")}</div>
      <div class="src">${NOTE}</div><div class="src">${SRC}</div>
    </div>`;
  const panel=$("gwapanel"), leg=$("gwaleg");
  const drawLeg=()=>{ const k=KIND[kind]; leg.innerHTML=`<b class="lt">${k.t}（${k.u}）</b>`+legend(k.br.map((b,i)=>[M.colors[i],lab(k.br,i),"border-radius:2px"])); };
  const show=()=>{ if(ov) map.removeLayer(ov); ov=L.imageOverlay(KIND[kind].img,M.bounds,{pane:"windimg",opacity:+$("gwaop").value,className:"gwaimg"}).addTo(map); drawLeg(); };
  // 點查：把數值圖畫到離屏 canvas，依座標取像素
  let val=null;
  const loadVal=()=>val??=new Promise((ok,fail)=>{ const im=new Image(); im.onload=()=>{ const c=document.createElement("canvas"); c.width=im.width; c.height=im.height;
      const g=c.getContext("2d",{willReadFrequently:true}); g.drawImage(im,0,0); ok({g,w:im.width,h:im.height}); }; im.onerror=()=>{val=null;fail(new Error("load"));}; im.src="wind/val100.png"; });
  const [[S,W],[N,E]]=M.bounds, yN=merc(N), yS=merc(S);
  async function query(ll){
    if(ll.lat<S||ll.lat>N||ll.lng<W||ll.lng>E) return null;
    const v=await loadVal(), px=Math.floor((ll.lng-W)/(E-W)*v.w), py=Math.floor((yN-merc(ll.lat))/(yN-yS)*v.h);
    const d=v.g.getImageData(Math.min(px,v.w-1),Math.min(py,v.h-1),1,1).data; if(d[3]<128) return null;
    return {ws:d[0]/20,pd:d[1]*256+d[2]}; }
  map.on("click",async e=>{ if(!on) return; let r; try{ r=await query(e.latlng); }catch(err){ r=undefined; }
    const rows=r?[[L2("年平均風速","Mean wind speed"),`<b>${r.ws>=12.75?"≥ 12.75":fmt(r.ws,2)} m/s</b>`],[L2("風功率密度","Wind power density"),`<b>${r.pd.toLocaleString()} W/m²</b>`],[L2("高度","Height"),"100 m"],
      [L2("位置","Location"),`${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`]]:[];
    L.popup().setLatLng(e.latlng).setContent(pop(L2("風能資源","Wind resource"),"Global Wind Atlas",rows,SRC,
      r?`<div class="m" style="margin-top:6px">${NOTE}</div>`:`<div class="m">${r===undefined?L2("數值圖載入失敗，請確認 wind 資料夾和網頁放在一起。","Could not load wind/val100.png."):L2("這裡不在資料範圍內。","Outside the data coverage.")}</div>`)).openOn(map); });
  $("gwaon").onchange=e=>{ on=e.target.checked; panel.hidden=!on; if(on) show(); else if(ov){ map.removeLayer(ov); ov=null; } };
  panel.querySelectorAll('input[name="gwakind"]').forEach(r=>r.onchange=()=>{ if(r.checked){ kind=r.value; if(on) show(); } });
  $("gwaop").oninput=e=>ov?.setOpacity(+e.target.value);
  drawLeg();
})();

// ====================== 二、即時風場 ======================
(()=>{
  const box=$("livebox"); if(!box) return;
  // data.gov.tw「氣象觀測站-全測站逐時氣象資料」（9176）頁面公開列出的共用授權碼；使用者在本站存過自己的授權碼時優先用自己的
  const PUBKEY="rdec-key-123-45678-011121314";
  const key=()=>{ try{ return localStorage.getItem("cwaKey")||PUBKEY; }catch(e){ return PUBKEY; } };
  const URL_CWA="https://opendata.cwa.gov.tw/api/v1/rest/datastore/O-A0001-001";
  const SRC=L2(`資料：交通部中央氣象署開放資料平臺「自動氣象站-氣象觀測資料」O-A0001-001（<a href="https://data.gov.tw/dataset/9176" target="_blank" rel="noopener">data.gov.tw 9176</a>，逐時更新，政府資料開放授權條款第 1 版），開啟時即時查詢。`,
    `Data: Central Weather Administration open data O-A0001-001, automatic weather stations (<a href="https://data.gov.tw/dataset/9176" target="_blank" rel="noopener">data.gov.tw 9176</a>, hourly, Open Government Data License v1), queried live.`);
  const SRC_OM=L2(`格點風場：<a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> 預報 API 的目前 10 m 風（整合多個數值預報模式，CC BY 4.0，非商業免費使用），0.5° 網格。`,
    `Gridded wind: <a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a> forecast API current 10 m wind (blend of NWP models, CC BY 4.0, free for non-commercial use), 0.5° grid.`);
  // 蒲福風級（m/s）
  const BF=[[0,"#c9c3b8",L2("0 級 無風","0 calm")],[0.3,"#8ec9e8","1–2"],[3.4,"#4fa3d1","3"],[5.5,"#2f9e6b","4"],[8,"#e0b032","5"],[10.8,"#ea7a2c","6"],[13.9,"#d33b2b","7"],[17.2,"#8e1f5e",L2("≥ 8 級","≥ 8")]];
  const bfOf=s=>{ let i=0; BF.forEach((b,j)=>{ if(s>=b[0]) i=j; }); return i; };
  const BFN=s=>{ const t=[0.3,1.6,3.4,5.5,8,10.8,13.9,17.2,20.8,24.5,28.5,32.7]; let n=0; t.forEach((v,i)=>{ if(s>=v) n=i+1; }); return n; };
  const DIR16=L2("北,北北東,東北,東北東,東,東南東,東南,南南東,南,南南西,西南,西南西,西,西北西,西北,北北西","N,NNE,NE,ENE,E,ESE,SE,SSE,S,SSW,SW,WSW,W,WNW,NW,NNW").split(",");
  const dirName=d=>DIR16[Math.round(d/22.5)%16];
  box.innerHTML=`<label class="qhead"><input type="checkbox" id="cwaon"> <span class="sw" style="background:conic-gradient(${BF.slice(1).map(b=>b[1]).join(",")})"></span>${L2("測站即時風向風速（氣象署）","Live station wind (CWA)")}<span class="count" id="cwacount"></span></label>
    <div id="cwapanel" hidden>
      <div class="qleg" id="cwaleg"><b class="lt">${L2("蒲福風級（箭頭指向風吹去的方向）","Beaufort scale (arrows point downwind)")}</b>${legend(BF.map(b=>[b[1],b[2],"border-radius:50%"]))}</div>
      <div class="src" id="cwastat"></div>
      <button type="button" class="linkbtn" id="cwareload">${L2("重新整理","Refresh")}</button>
      <div class="src">${SRC}</div>
    </div>
    <label class="qhead" style="margin-top:6px"><input type="checkbox" id="flowon"> <span class="sw" style="background:repeating-linear-gradient(90deg,#4fa3d1 0 3px,transparent 3px 5px)"></span>${L2("風場流線動畫","Animated wind flow")}</label>
    <div id="flowpanel" hidden>
      <div class="qleg" id="flowleg"><b class="lt">${L2("流線顏色＝風速（m/s）","Line colour = wind speed (m/s)")}</b>${legend(BF.slice(1).map(b=>[b[1],b[2],"border-radius:2px"]))}</div>
      <div class="src" id="flowstat"></div>
    </div>`;
  const panel=$("cwapanel"), stat=$("cwastat"), fpanel=$("flowpanel"), fstat=$("flowstat");
  let data=null, dataAt=0, loading=null, layer=null, on=false, timer=0;
  async function fetchStations(force){
    if(data&&!force&&Date.now()-dataAt<10*60e3) return data;
    if(loading) return loading;
    loading=(async()=>{ const r=await fetch(`${URL_CWA}?Authorization=${encodeURIComponent(key())}&format=JSON`);
      if(r.status===401||r.status===403) throw new Error("key"); if(!r.ok) throw new Error("http "+r.status);
      const j=await r.json(), st=j?.records?.Station||[];
      data=st.map(s=>{ const w=s.WeatherElement||{}, c=(s.GeoInfo?.Coordinates||[]).find(x=>x.CoordinateName==="WGS84")||{};
        const ws=+w.WindSpeed, wd=+w.WindDirection, g=+(w.GustInfo?.PeakGustSpeed);
        return {name:s.StationName,id:s.StationId,lat:+c.StationLatitude,lng:+c.StationLongitude,alt:s.GeoInfo?.StationAltitude,county:s.GeoInfo?.CountyName,town:s.GeoInfo?.TownName,
          t:s.ObsTime?.DateTime,ws,wd,gust:g>=0?g:null,gd:+(w.GustInfo?.Occurred_at?.WindDirection),temp:+w.AirTemperature}; })
        .filter(s=>isFinite(s.lat)&&isFinite(s.lng)&&s.ws>=0&&s.wd>=0&&s.wd<=360);
      dataAt=Date.now(); return data; })();
    try{ return await loading; } finally{ loading=null; } }
  const icon=s=>{ const i=bfOf(s.ws), c=BF[i][1];
    if(s.ws<0.3) return L.divIcon({className:"wdi",iconSize:[12,12],html:`<svg viewBox="0 0 12 12" width="12" height="12"><circle cx="6" cy="6" r="4" fill="none" stroke="${c}" stroke-width="2"/></svg>`});
    const len=Math.min(14+s.ws*1.6,34), rot=(s.wd+180)%360;
    return L.divIcon({className:"wdi",iconSize:[36,36],html:`<svg viewBox="-18 -18 36 36" width="36" height="36" style="transform:rotate(${rot}deg)"><line x1="0" y1="${len/2}" x2="0" y2="${-len/2+5}" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/><line x1="0" y1="${len/2}" x2="0" y2="${-len/2+5}" stroke="${c}" stroke-width="2.6" stroke-linecap="round"/><path d="M0 ${-len/2-1} L5 ${-len/2+7} L-5 ${-len/2+7} Z" fill="${c}" stroke="#fff" stroke-width="1"/></svg>`}); };
  const tfmt=t=>t?t.replace("T"," ").slice(0,16):"—";
  const stPop=s=>pop(hesc(s.name),`${L2("自動氣象站","Weather station")}・${hesc(s.county||"")}${hesc(s.town||"")}・${hesc(s.id)}`,[
    [L2("風速","Wind speed"),`<b style="color:${BF[bfOf(s.ws)][1]}">${fmt(s.ws)} m/s</b>（${L2(`蒲福 ${BFN(s.ws)} 級`,`Beaufort ${BFN(s.ws)}`)}）`],
    [L2("風向","Direction"),s.ws<0.3?L2("靜風","Calm"):`${L2("吹","from ")}${dirName(s.wd)}${L2("風","")}（${Math.round(s.wd)}°）`],
    ...(s.gust!=null?[[L2("當日最大陣風","Peak gust today"),`${fmt(s.gust)} m/s`]]:[]),
    ...(isFinite(s.temp)&&s.temp>-90?[[L2("氣溫","Temperature"),`${fmt(s.temp)} °C`]]:[]),
    [L2("觀測時間","Observed"),tfmt(s.t)],[L2("測站海拔","Altitude"),`${hesc(s.alt)} m`]],SRC);
  async function showStations(force){
    stat.textContent=L2("讀取測站資料中…","Loading stations…");
    let st; try{ st=await fetchStations(force); }catch(err){
      stat.textContent=err.message==="key"?L2("氣象署拒絕這組授權碼（共用授權碼可能已失效）。可到 opendata.cwa.gov.tw 申請自己的授權碼，在臺灣地熱地圖的「氣象測站」存入後，這裡也會使用。","The CWA rejected the key (the shared key may have expired). Get your own key at opendata.cwa.gov.tw and save it under Weather stations on the geothermal map; this page will use it too.")
        :L2("讀取失敗，請稍後再試。","Could not load the stations. Try again later."); return; }
    if(!on) return;
    if(layer) map.removeLayer(layer);
    layer=L.layerGroup(st.map(s=>L.marker([s.lat,s.lng],{icon:icon(s),pane:"windst",keyboard:false,title:`${s.name} ${fmt(s.ws)} m/s`}).bindPopup(()=>stPop(s)))).addTo(map);
    const t=st.map(s=>s.t).filter(Boolean).sort(), last=t[t.length-1];
    $("cwacount").textContent=st.length.toLocaleString();
    stat.textContent=L2(`${st.length.toLocaleString()} 站，觀測時間 ${tfmt(last)}（每小時更新，開著時每 10 分鐘重新查詢）。`,`${st.length.toLocaleString()} stations, observed ${tfmt(last)} (hourly; re-queried every 10 minutes while on).`);
    if(FLOW.on&&FLOW.src==="station") FLOW.build(); }
  $("cwaon").onchange=e=>{ on=e.target.checked; panel.hidden=!on; clearInterval(timer);
    if(on){ showStations(); timer=setInterval(()=>showStations(true),10*60e3); } else { if(layer) map.removeLayer(layer); layer=null; stat.textContent=""; } };
  $("cwareload").onclick=()=>showStations(true);

  // ---------- 流線動畫 ----------
  const FLOW={on:false,src:"",grid:null};
  const G0={lat0:21.5,lon0:119,d:0.5,ny:9,nx:8};   // Open-Meteo 0.5° 網格（72 點）
  async function gridOpenMeteo(){
    const la=[],lo=[]; for(let j=0;j<G0.ny;j++) for(let i=0;i<G0.nx;i++){ la.push(G0.lat0+j*G0.d); lo.push(G0.lon0+i*G0.d); }
    const r=await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${la.join(",")}&longitude=${lo.join(",")}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`);
    if(!r.ok) throw new Error("om "+r.status); const j=await r.json(), arr=Array.isArray(j)?j:[j];
    if(arr.length!==la.length) throw new Error("om size");
    const U=new Float32Array(la.length), V=new Float32Array(la.length); let t="";
    arr.forEach((p,k)=>{ const s=p.current?.wind_speed_10m, d=p.current?.wind_direction_10m; t=p.current?.time||t;
      if(s==null||d==null){U[k]=V[k]=NaN;return;} const a=d*Math.PI/180; U[k]=-s*Math.sin(a); V[k]=-s*Math.cos(a); });
    return {...G0,U,V,time:t}; }
  async function gridStations(){   // 備援：用測站風向風速做反距離加權內插到 0.1° 網格（60 km 內沒有測站的格點留空）
    const st=await fetchStations(); const g={lat0:21.8,lon0:119.3,d:0.1,ny:38,nx:30}; const n=g.nx*g.ny, U=new Float32Array(n), V=new Float32Array(n);
    const vs=st.map(s=>{ const a=s.wd*Math.PI/180; return [s.lat,s.lng,-s.ws*Math.sin(a),-s.ws*Math.cos(a)]; });
    for(let j=0;j<g.ny;j++) for(let i=0;i<g.nx;i++){ const la=g.lat0+j*g.d, lo=g.lon0+i*g.d; let su=0,sv=0,sw=0;
      for(const [a,b,u,v] of vs){ const dy=(a-la)*111, dx=(b-lo)*101, d2=dx*dx+dy*dy; if(d2>3600) continue; const w=1/(d2+4); su+=u*w; sv+=v*w; sw+=w; }
      const k=j*g.nx+i; if(sw){U[k]=su/sw;V[k]=sv/sw;} else U[k]=V[k]=NaN; }
    const t=st.map(s=>s.t).filter(Boolean).sort().pop(); return {...g,U,V,time:t}; }
  const sample=(g,lat,lng)=>{ const fx=(lng-g.lon0)/g.d, fy=(lat-g.lat0)/g.d, i=Math.floor(fx), j=Math.floor(fy);
    if(i<0||j<0||i>=g.nx-1||j>=g.ny-1) return null; const tx=fx-i, ty=fy-j, at=(a,b)=>(b*g.nx+a);
    let u=0,v=0,w=0; [[i,j,(1-tx)*(1-ty)],[i+1,j,tx*(1-ty)],[i,j+1,(1-tx)*ty],[i+1,j+1,tx*ty]].forEach(([a,b,ww])=>{ const k=at(a,b); if(isNaN(g.U[k])) return; u+=g.U[k]*ww; v+=g.V[k]*ww; w+=ww; });
    return w>0.3?[u/w,v/w]:null; };
  let cvs=null, ctx=null, parts=[], raf=0, moving=false;
  const RM=matchMedia("(prefers-reduced-motion: reduce)");
  function reset(){ if(!cvs) return; const sz=map.getSize(), dpr=window.devicePixelRatio||1; cvs.width=sz.x*dpr; cvs.height=sz.y*dpr; cvs.style.width=sz.x+"px"; cvs.style.height=sz.y+"px";
    L.DomUtil.setPosition(cvs,map.containerPointToLayerPoint([0,0])); ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,sz.x,sz.y);
    const n=Math.round(Math.min(2200,sz.x*sz.y/450)); parts=Array.from({length:n},()=>newP(sz)); cvs.style.opacity=1; }
  const newP=sz=>({x:Math.random()*sz.x,y:Math.random()*sz.y,age:Math.floor(Math.random()*80)});
  function step(){ const g=FLOW.grid, sz=map.getSize(); if(!g||!ctx) return;
    ctx.save(); ctx.globalCompositeOperation="destination-in"; ctx.fillStyle="rgba(0,0,0,.9)"; ctx.fillRect(0,0,sz.x,sz.y); ctx.restore();
    ctx.lineWidth=1.4; ctx.lineCap="round";
    for(const p of parts){ const ll=map.containerPointToLatLng([p.x,p.y]), uv=sample(g,ll.lat,ll.lng);
      if(!uv||p.age++>90){ Object.assign(p,newP(sz),{age:0}); continue; }
      const s=Math.hypot(uv[0],uv[1]), k=0.45, nx=p.x+uv[0]*k, ny=p.y-uv[1]*k;
      ctx.strokeStyle=BF[bfOf(s)][1]; ctx.beginPath(); ctx.moveTo(p.x,p.y); ctx.lineTo(nx,ny); ctx.stroke(); p.x=nx; p.y=ny;
      if(nx<0||ny<0||nx>sz.x||ny>sz.y) Object.assign(p,newP(sz),{age:0}); } }
  function loop(){ cancelAnimationFrame(raf); if(!FLOW.on||moving) return;
    if(RM.matches){ for(let i=0;i<60;i++) step(); return; }   // 減少動態：畫一張靜態流線
    if(!document.hidden) step(); raf=requestAnimationFrame(loop); }
  FLOW.build=async()=>{ fstat.textContent=L2("讀取格點風場中…","Loading gridded wind…");
    let g=null; try{ g=await gridOpenMeteo(); FLOW.src="om"; }catch(e){ try{ g=await gridStations(); FLOW.src="station"; }catch(e2){ g=null; } }
    if(!FLOW.on) return;
    if(!g){ fstat.textContent=L2("格點風場與測站資料都讀取失敗，請稍後再試。","Could not load gridded wind or station data."); return; }
    FLOW.grid=g; reset(); loop();
    fstat.innerHTML=FLOW.src==="om"?L2(`格點風場時間 ${tfmt(g.time)}（UTC）。`,`Grid time ${tfmt(g.time)} (UTC).`)+" "+SRC_OM
      :L2(`Open-Meteo 暫時無法使用，改用氣象署測站風向風速內插（離測站 60 km 以上的海面不畫），觀測時間 ${tfmt(g.time)}。測站風受局部地形影響大，流線只是示意。`,`Open-Meteo unavailable; interpolated from CWA stations instead (nothing drawn more than 60 km from a station), observed ${tfmt(g.time)}. Station winds are strongly affected by local terrain; the flow is schematic.`)+" "+SRC; };
  map.on("movestart zoomstart",()=>{ moving=true; cancelAnimationFrame(raf); if(cvs) cvs.style.opacity=0; });
  map.on("moveend zoomend resize",()=>{ moving=false; if(FLOW.on&&FLOW.grid){ reset(); loop(); } });
  document.addEventListener("visibilitychange",()=>{ if(!document.hidden&&FLOW.on) loop(); });
  $("flowon").onchange=e=>{ FLOW.on=e.target.checked; fpanel.hidden=!FLOW.on;
    if(FLOW.on){ cvs??=L.DomUtil.create("canvas","windcvs",map.getPane("windflow")); ctx=cvs.getContext("2d"); cvs.style.display=""; FLOW.build(); }
    else{ cancelAnimationFrame(raf); if(cvs){ cvs.style.display="none"; ctx.clearRect(0,0,cvs.width,cvs.height); } fstat.textContent=""; } };
  window._WIND=FLOW;
})();

// ====================== 三、建物樓層 ======================
(()=>{
  const box=$("bldbox"); if(!box) return;
  const FL=[[0,"#b9b2a6",L2("未填","n/a")],[1,"#fde0a5","1–3"],[4,"#f9b46b","4–5"],[6,"#ef7b45","6–9"],[10,"#d1453b","10–14"],[15,"#a32a4f","15–20"],[21,"#6b2a6e","21–30"],[31,"#2d1e5e","≥ 31"]];
  const col=f=>{ let c=FL[0][1]; if(f>0) FL.forEach(x=>{ if(f>=x[0]&&x[0]>0) c=x[1]; }); return c; };
  const SRC_TP=d=>L2(`資料：臺北市建築管理工程處「臺北市建築執照套繪圖」（<a href="https://data.gov.tw/dataset/151936" target="_blank" rel="noopener">data.gov.tw 151936</a>，政府資料開放授權條款第 1 版，${d} 版）。套繪圖僅供參考，不做任何證明之依據。`,
    `Data: Taipei City Construction Management Office, building permit outlines (<a href="https://data.gov.tw/dataset/151936" target="_blank" rel="noopener">data.gov.tw 151936</a>, Open Government Data License v1, ${d} edition). For reference only.`);
  const SRC_OSM=L2(`資料：© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> 貢獻者（ODbL），經 Overpass API 即時查詢 building:levels／height 標註。`,
    `Data: © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors (ODbL), building:levels / height tags queried live via the Overpass API.`);
  const SRC_BX=L2("資料：內政部國土測繪中心「臺灣通用電子地圖加值分棟建物框」WMTS（BUILDX），只有外框，沒有高度或樓層。","Data: NLSC Taiwan e-Map building footprints WMTS (BUILDX); outlines only, no height or floors.");
  const OSM_Z=16;
  box.innerHTML=`<label class="qhead"><input type="checkbox" id="bldtp"> <span class="sw" style="background:conic-gradient(${FL.slice(1).map(x=>x[1]).join(",")})"></span>${L2("臺北市建築執照套繪（樓層）","Taipei building permits (floors)")}<span class="count" id="bldtpn"></span></label>
    <div id="bldtppanel" hidden><div class="src" id="bldtpstat"></div><div class="src">${L2("只涵蓋臺北市、且以民國 91 年後核發的執照為主，不是每一棟建物都有；樓層「未填」表示套繪圖沒有這個欄位值。","Taipei City only, mostly permits issued after 2002; not every building is included. “n/a” means the floor count is blank in the source.")}</div><div class="src" id="bldtpsrc"></div></div>
    <label class="qhead" style="margin-top:6px"><input type="checkbox" id="bldosm"> <span class="sw" style="background:#7aa6c2"></span>${L2("OpenStreetMap 樓層／高度（全臺）","OpenStreetMap floors / height (all Taiwan)")}</label>
    <div id="bldosmpanel" hidden><div class="src" id="bldosmstat"></div><div class="src">${L2(`放大到縮放 ${OSM_Z} 以上才會查詢。OSM 是志工繪製，臺灣多數建物沒有標樓層或高度（灰框），有標的才上色；只有高度的以每層約 3 m 換算顏色，點開會註明。`,`Queried at zoom ${OSM_Z}+. OSM is volunteer-mapped and most buildings in Taiwan have no floor or height tag (grey outline); only tagged buildings are coloured. Height-only buildings are coloured at about 3 m per floor, as noted in the popup.`)}</div><div class="src">${SRC_OSM}</div></div>
    <label class="qhead" style="margin-top:6px"><input type="checkbox" id="bldx"> <span class="sw" style="background:#fff;border:1.5px solid #7a6447;border-radius:2px"></span>${L2("分棟建物框（國土測繪中心，全臺）","Building footprints (NLSC, all Taiwan)")}</label>
    <div id="bldxpanel" hidden><div class="src">${SRC_BX}</div></div>
    <div class="qleg" id="bldleg" hidden><b class="lt">${L2("樓層數","Floors")}</b>${legend(FL.map(x=>[x[1],x[2],"border-radius:2px"]))}</div>`;
  const rd=L.canvas({pane:"bldfill",padding:.3,tolerance:2});
  const legUpd=()=>{ $("bldleg").hidden=!($("bldtp").checked||$("bldosm").checked); };
  // --- 臺北市 ---
  let tp=null, tpLoading=null;
  const loadTp=()=>tpLoading??=fetch("buildings/taipei.json").then(r=>{ if(!r.ok) throw new Error(r.status); return r.json(); });
  const tpPop=(f,c,no,d)=>pop(L2(`${f>0?f+" 層":"樓層未填"}`,`${f>0?f+" floors":"Floors n/a"}`),L2("臺北市建築執照套繪圖","Taipei building permit outline"),
    [[L2("樓層數","Floors"),f>0?`<b style="color:${col(f)}">${f}</b>`:L2("未填","n/a")],[L2("構造","Structure"),hesc(c)||"—"],[L2("執照號碼","Permit no."),hesc(no)||"—"]],SRC_TP(d));
  $("bldtp").onchange=async e=>{ const on=e.target.checked; $("bldtppanel").hidden=!on; legUpd();
    if(!on){ if(tp) map.removeLayer(tp); return; }
    const st=$("bldtpstat"); st.textContent=L2("載入臺北市建物資料中（約 1.7 MB）…","Loading Taipei buildings (~1.7 MB)…");
    try{ const j=await loadTp(); if(!tp){ tp=L.layerGroup();
        for(const [f,c,no,rings] of j.f){ const ls=rings.map(a=>{ let x=a[0],y=a[1]; const out=[[ (y+2500000)/1e5,(x+12100000)/1e5 ]];
            for(let i=2;i<a.length;i+=2){ x+=a[i]; y+=a[i+1]; out.push([(y+2500000)/1e5,(x+12100000)/1e5]); } return out; });
          tp.addLayer(L.polygon(ls,{renderer:rd,color:"#5a4630",weight:.6,opacity:.8,fillColor:col(f),fillOpacity:.85}).bindPopup(()=>tpPop(f,c,no,j.date))); }
        $("bldtpn").textContent=j.n.toLocaleString(); $("bldtpsrc").innerHTML=SRC_TP(j.date); }
      if(!$("bldtp").checked) return; tp.addTo(map); st.textContent=L2("點建物外框看樓層與構造。","Click an outline for its floors and structure.");
      if(!map.getBounds().intersects(L.latLngBounds([24.96,121.45],[25.21,121.67]))) map.setView([25.04,121.54],14);
    }catch(err){ console.error(err); tpLoading=null; st.textContent=L2("載入失敗，請確認 buildings 資料夾和網頁放在一起。","Could not load buildings/taipei.json."); } };
  // --- OpenStreetMap ---
  const OVP=["https://overpass-api.de/api/interpreter","https://overpass.kumi.systems/api/interpreter","https://overpass.private.coffee/api/interpreter"];
  const osmG=L.layerGroup(), done=new Set(); let osmOn=false, busy=false;
  const lvOf=t=>{ const l=parseFloat(t["building:levels"]); if(isFinite(l)&&l>0) return {f:Math.round(l),src:"lv"};
    const h=parseFloat(t.height); if(isFinite(h)&&h>0) return {f:Math.max(1,Math.round(h/3)),src:"h"}; return null; };
  const osmPop=(t,lv,id)=>pop(hesc(t.name||t["addr:housename"]||L2("建物","Building")),`OpenStreetMap・way ${id}`,[
    [L2("樓層數（building:levels）","Floors (building:levels)"),t["building:levels"]?`<b>${hesc(t["building:levels"])}</b>`:L2("未標註","not tagged")],
    [L2("高度（height）","Height"),t.height?`${hesc(t.height)} m`:L2("未標註","not tagged")],
    ...(t["building:levels:underground"]?[[L2("地下樓層","Underground floors"),hesc(t["building:levels:underground"])]]:[]),
    [L2("類型","Type"),hesc(t.building)]],SRC_OSM,lv?.src==="h"?`<div class="m" style="margin-top:6px">${L2("沒有樓層標註，地圖顏色以高度每層約 3 m 換算，僅供參考。","No floor tag; map colour converted from height at ~3 m per floor.")}</div>`:"");
  async function osmLoad(){ const st=$("bldosmstat"); if(!osmOn) return;
    if(map.getZoom()<OSM_Z){ st.textContent=L2(`請放大到縮放 ${OSM_Z} 以上（目前 ${map.getZoom()}）。`,`Zoom in to level ${OSM_Z}+ (now ${map.getZoom()}).`); return; }
    if(busy) return; const b=map.getBounds(), cells=[];
    for(let y=Math.floor(b.getSouth()*100);y<=Math.floor(b.getNorth()*100);y++) for(let x=Math.floor(b.getWest()*100);x<=Math.floor(b.getEast()*100);x++){ const k=x+"_"+y; if(!done.has(k)) cells.push([x,y,k]); }
    if(!cells.length){ st.textContent=summary(); return; }
    const s=Math.min(...cells.map(c=>c[1]))/100, w=Math.min(...cells.map(c=>c[0]))/100, n=(Math.max(...cells.map(c=>c[1]))+1)/100, e=(Math.max(...cells.map(c=>c[0]))+1)/100;
    const q=`[out:json][timeout:25];way["building"](${s},${w},${n},${e});out tags geom;`;
    busy=true; st.textContent=L2("向 Overpass 查詢 OSM 建物中…","Querying OSM buildings via Overpass…"); let j=null;
    for(const u of OVP){ try{ const r=await fetch(u,{method:"POST",body:"data="+encodeURIComponent(q),headers:{"Content-Type":"application/x-www-form-urlencoded"}}); if(r.ok){ j=await r.json(); break; } }catch(err){} }
    busy=false;
    if(!j){ st.textContent=L2("Overpass 伺服器忙碌或無法連線，請稍後移動地圖再試。","Overpass is busy or unreachable; move the map to retry."); return; }
    cells.forEach(c=>done.add(c[2]));
    for(const el of j.elements||[]){ if(!el.geometry||el.geometry.length<3||OSM_SEEN.has(el.id)) continue; OSM_SEEN.add(el.id);
      const t=el.tags||{}, lv=lvOf(t); OSM_N.all++; if(lv) OSM_N.tag++;
      osmG.addLayer(L.polygon(el.geometry.map(p=>[p.lat,p.lon]),{renderer:rd,color:lv?"#5a4630":"#8f8676",weight:lv?.7:.8,opacity:lv?.8:.7,dashArray:lv?.src==="h"?"3 2":null,
        fillColor:lv?col(lv.f):"#b9b2a6",fillOpacity:lv?.85:.12}).bindPopup(()=>osmPop(t,lv,el.id))); }
    st.textContent=summary(); if(osmOn) osmLoad(); }
  const OSM_SEEN=new Set(), OSM_N={all:0,tag:0};
  const summary=()=>L2(`已載入 ${OSM_N.all.toLocaleString()} 棟 OSM 建物，其中 ${OSM_N.tag.toLocaleString()} 棟（${OSM_N.all?Math.round(OSM_N.tag/OSM_N.all*100):0}%）有樓層或高度標註。`,
    `${OSM_N.all.toLocaleString()} OSM buildings loaded; ${OSM_N.tag.toLocaleString()} (${OSM_N.all?Math.round(OSM_N.tag/OSM_N.all*100):0}%) have a floor or height tag.`);
  let osmT=0; map.on("moveend",()=>{ clearTimeout(osmT); if(osmOn) osmT=setTimeout(osmLoad,400); });
  $("bldosm").onchange=e=>{ osmOn=e.target.checked; $("bldosmpanel").hidden=!osmOn; legUpd(); if(osmOn){ osmG.addTo(map); osmLoad(); } else map.removeLayer(osmG); };
  // --- 國土測繪中心分棟建物框 ---
  const bx=L.tileLayer("https://wmts.nlsc.gov.tw/wmts/BUILDX/default/GoogleMapsCompatible/{z}/{y}/{x}",{pane:"otiles",maxZoom:20,maxNativeZoom:19,opacity:.9,attribution:L2("國土測繪中心","NLSC")});
  $("bldx").onchange=e=>{ $("bldxpanel").hidden=!e.target.checked; if(e.target.checked) bx.addTo(map); else map.removeLayer(bx); };
})();
})();
