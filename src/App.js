import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { initializeApp } from "firebase/app";
import { getFirestore, doc, getDoc, setDoc, onSnapshot } from "firebase/firestore";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import * as XLSX from "xlsx";

const firebaseConfig = {
  apiKey: "AIzaSyDvdroHh6ppTDpwC1LdFadgSaKRcz6zudE",
  authDomain: "shakebaby-work-board.firebaseapp.com",
  projectId: "shakebaby-work-board",
  storageBucket: "shakebaby-work-board.firebasestorage.app",
  messagingSenderId: "96467267724",
  appId: "1:96467267724:web:1cb536992f27428ad84ba9"
};
const fbApp = initializeApp(firebaseConfig);
const db = getFirestore(fbApp);
// eslint-disable-next-line no-restricted-globals
self.FIREBASE_APPCHECK_DEBUG_TOKEN = "4D46EC1A-A812-4798-B8B1-15F2A3B6F3C1";
initializeAppCheck(fbApp, {
  provider: new ReCaptchaV3Provider("6LfQLWktAAAAAJA3lO4WTSiZIi536uDGIQjVHmHo"),
  isTokenAutoRefreshEnabled: true,
});

/* ── AI 비서: Gemini 함수 선언 (조회 전용) ── */
const BOARD_REF = () => doc(db, "board", "main");
const ME_KEY = "wb-me";
const LOG_CAP = 400;

const COLUMNS = [
  { id: "todo", label: "대기" },
  { id: "doing", label: "진행중" },
  { id: "review", label: "검토·컨펌" },
  { id: "issuecol", label: "이슈" },
];
const CKTABS = [{id:"checklist",label:"체크리스트"},{id:"event",label:"행사 원복"},{id:"product",label:"상품 원복"}];
const DEFAULT_CHANNELS = [
  { id: "공통", color: "#7A8189" },
  { id: "자사몰", color: "#3355C9" },
  { id: "쿠팡", color: "#D14A4A" },
  { id: "네이버쇼핑", color: "#2E9E5B" },
  { id: "올리브영", color: "#87A82B" },
  { id: "마켓컬리", color: "#6B3FA0" },
  { id: "11번가", color: "#DE7A1C" },
];
const TYPES = ["상품기획","채널운영","마케팅","상세페이지","공급사","인플루언서","데이터분석","기타"];
const PRIORITIES = [{ id:"urgent",label:"가장 먼저",rank:0 },{ id:"high",label:"높음",rank:1 },{ id:"mid",label:"보통",rank:2 },{ id:"low",label:"낮음",rank:3 }];
const REPEATS = [{ id:"none",label:"반복 없음" },{ id:"daily",label:"매일" },{ id:"weekly",label:"매주" },{ id:"biweekly",label:"격주" },{ id:"monthly",label:"매월" }];
const ROLES = [{ id:"admin",label:"관리자" }];

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);

// 행사 가격표: 표(그룹)마다 상품 줄 — 행사가=판매가−쿠폰, 개당=행사가÷수량, 적립금=행사가×적립률, 할인율=1−행사가÷정상가
const newPriceRow=()=>({id:uid(),name:"",qty:"",list:"",sale:"",coupon:"",gift:""});
const PRICE_SAMPLE=[["대용량 1통",1,52800,27800,0],["대용량 3통",3,158400,69800,0],["대용량 5통",5,264000,108800,0]];
// 가격표 입력 칸: 컴포넌트가 다시 그려져도 포커스 유지, 금액은 쉼표 표시, 포커스를 잃거나 Enter 시 저장
function PCell({value,onSave,money,disabled}){
  const fmt=(v)=>{const d=String(v??"").replace(/[^\d]/g,"");return d?Number(d).toLocaleString():"";};
  const base=money?fmt(value):String(value??"");
  const [txt,setTxt]=useState(base);
  const [foc,setFoc]=useState(false);
  useEffect(()=>{if(!foc)setTxt(base);},[base,foc]);
  const commitV=()=>{const v=money?txt.replace(/[^\d]/g,""):txt;if(v!==String(value??""))onSave(v);};
  return <input disabled={disabled} value={txt} inputMode={money?"numeric":undefined}
    style={{width:"100%",border:foc?"1px solid #0C66E4":"1px solid transparent",background:foc?"#fff":"transparent",textAlign:"center",fontFamily:"inherit",fontSize:14,fontVariantNumeric:"tabular-nums",padding:"5px 4px",borderRadius:5}}
    onFocus={(e)=>{setFoc(true);e.target.select();}}
    onChange={(e)=>setTxt(money?fmt(e.target.value):e.target.value)}
    onBlur={()=>{setFoc(false);commitV();}}
    onKeyDown={(e)=>{if(e.key==="Enter")e.target.blur();}} />;
}
const PRICE_CATS=["대용량","파우치","애사비","쿠알로"];
function PriceView({tables:allTables,canEdit,commit,me}){
  const [cat,setCat]=useState(PRICE_CATS[0]);
  const catOf=(t)=>PRICE_CATS.includes(t.cat)?t.cat:PRICE_CATS[0];
  const tables=allTables.filter((t)=>catOf(t)===cat);
  const upd=(id,fn)=>commit((d)=>({...d,priceTables:(d.priceTables||[]).map((t)=>t.id===id?{...fn(t),updatedAt:Date.now()}:t),updatedAt:Date.now()}),[]);
  const add=(sample)=>commit((d)=>({...d,priceTables:[...(d.priceTables||[]),{id:uid(),cat,name:sample?"공동구매":"새 가격표",rate:"1",rows:sample?PRICE_SAMPLE.map(([name,qty,list,sale,coupon])=>({...newPriceRow(),name,qty:String(qty),list:String(list),sale:String(sale),coupon:String(coupon)})):[newPriceRow(),newPriceRow(),newPriceRow()],createdAt:Date.now(),updatedAt:Date.now(),createdBy:me||"익명"}],updatedAt:Date.now()}),[]);
  const copy=(t)=>commit((d)=>({...d,priceTables:[...(d.priceTables||[]),{...t,id:uid(),name:t.name+" (복사)",rows:(t.rows||[]).map((q)=>({...q,id:uid()})),createdAt:Date.now(),updatedAt:Date.now(),createdBy:me||"익명"}],updatedAt:Date.now()}),[]);
  const del=(t)=>{if(window.confirm(`"${t.name}" 표를 삭제할까요?`))upd(t.id,(x)=>({...x,deleted:true}));};
  const th={padding:"8px 10px",fontSize:13,fontWeight:800,borderBottom:"1.5px solid #111",textAlign:"center",whiteSpace:"nowrap"};
  const td={padding:"4px 6px",fontSize:14,textAlign:"center",borderBottom:"1px solid var(--line)"};
  const setRow=(t,r,k,v)=>upd(t.id,(x)=>({...x,rows:x.rows.map((q)=>q.id===r.id?{...q,[k]:v}:q)}));
  return(
    <div>
      <div className="ckpills">
        {PRICE_CATS.map((c)=><button key={c} className={"ckpill"+(cat===c?" on":"")} onClick={()=>setCat(c)}>{c}<em>{allTables.filter((t)=>catOf(t)===c).length}</em></button>)}
      </div>
      <div className="panel" style={{padding:"12px 16px",marginBottom:12,display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
        <b style={{fontSize:15}}>{cat} 행사 가격</b>
        {canEdit&&<button className="btn-save" onClick={()=>add(false)}>+ 가격표 추가</button>}
        <span style={{fontSize:12,color:"var(--ink3)"}}>정상가·판매가·쿠폰·수량만 넣으면 행사가·개당 가격·적립금·할인율이 자동 계산됩니다</span>
      </div>
      {tables.length===0&&<div className="panel" style={{padding:30,textAlign:"center",color:"var(--ink3)"}}>
        {cat}에 가격표가 없습니다.{canEdit&&<div style={{marginTop:12}}><button className="btn-save" onClick={()=>add(true)}>예시(공동구매)로 시작</button></div>}
      </div>}
      {tables.map((t)=>{
        const rows=t.rows||[],rate=pNum(t.rate);
        return(
        <div key={t.id} className="panel" style={{padding:"14px 16px",marginBottom:14}}>
          <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:8,flexWrap:"wrap"}}>
            <input key={t.id+"n"+t.name} disabled={!canEdit} defaultValue={t.name} onKeyDown={(e)=>{if(e.key==="Enter")e.target.blur();}} onBlur={(e)=>{const v=e.target.value.trim();if(v&&v!==t.name)upd(t.id,(x)=>({...x,name:v}));}}
              style={{fontSize:14,fontWeight:800,background:"#FFF2CC",border:"1.5px solid #111",borderRadius:4,padding:"5px 12px",minWidth:200,textAlign:"center"}} />
            <span style={{fontSize:12,color:"var(--ink3)"}}>적립률</span>
            <input key={t.id+"r"+t.rate} disabled={!canEdit} defaultValue={t.rate??"1"} style={{width:56,textAlign:"center",border:"1px solid var(--line)",borderRadius:6,padding:"4px 6px",fontSize:13}}
              onKeyDown={(e)=>{if(e.key==="Enter")e.target.blur();}} onBlur={(e)=>{if(e.target.value!==(t.rate??"1"))upd(t.id,(x)=>({...x,rate:e.target.value}));}} /><span style={{fontSize:12,color:"var(--ink3)"}}>%</span>
            <span style={{flex:1}} />
            {canEdit&&<select value={catOf(t)} onChange={(e)=>upd(t.id,(x)=>({...x,cat:e.target.value}))} title="다른 분류로 이동" style={{fontSize:12,border:"1px solid var(--line)",borderRadius:6,padding:"3px 6px"}}>{PRICE_CATS.map((c)=><option key={c} value={c}>{c}</option>)}</select>}
            {canEdit&&<button className="btn ghost" style={{fontSize:12,padding:"4px 10px"}} onClick={()=>upd(t.id,(x)=>({...x,rows:[...(x.rows||[]),newPriceRow()]}))}>+ 줄 추가</button>}
            {canEdit&&<button className="btn ghost" style={{fontSize:12,padding:"4px 10px"}} onClick={()=>copy(t)}>표 복사</button>}
            {canEdit&&<button style={{background:"none",border:"none",color:"var(--danger)",cursor:"pointer",fontSize:12,fontWeight:700}} onClick={()=>del(t)}>표 삭제</button>}
          </div>
          <div style={{overflowX:"auto"}}>
          <table style={{width:"100%",borderCollapse:"collapse",border:"2px solid #111",minWidth:900,tableLayout:"fixed",fontFamily:"inherit",fontVariantNumeric:"tabular-nums"}}>
            <colgroup>{Array.from({length:10}).map((_,i)=><col key={i} />)}<col style={{width:36}} /></colgroup>
            <thead><tr>{["상품명","수량","정상가","판매가","쿠폰","행사가","개당 가격","적립금","할인율","사은품",""].map((h,i)=><th key={i} style={h==="행사가"?{...th,background:"#FFE066",color:"#B42318",fontSize:14}:th}>{h}</th>)}</tr></thead>
            <tbody>{rows.map((r)=>{
              const list=pNum(r.list),sale=pNum(r.sale),coupon=pNum(r.coupon),qty=pNum(r.qty),act=sale-coupon,has=sale>0;
              return(<tr key={r.id}>
                <td style={td}><PCell disabled={!canEdit} money={false} value={r.name} onSave={(v)=>setRow(t,r,"name",v)} /></td>
                <td style={td}><PCell disabled={!canEdit} money={false} value={r.qty} onSave={(v)=>setRow(t,r,"qty",v)} /></td>
                <td style={td}><PCell disabled={!canEdit} money={true} value={r.list} onSave={(v)=>setRow(t,r,"list",v)} /></td>
                <td style={td}><PCell disabled={!canEdit} money={true} value={r.sale} onSave={(v)=>setRow(t,r,"sale",v)} /></td>
                <td style={td}><PCell disabled={!canEdit} money={true} value={r.coupon} onSave={(v)=>setRow(t,r,"coupon",v)} /></td>
                <td style={{...td,fontWeight:900,fontSize:17,background:"#FFF3B0",color:"#B42318"}}>{has?fWon(act):"-"}</td>
                <td style={td}>{has&&qty>0?fWon(act/qty):"-"}</td>
                <td style={td}>{has?fWon(act*rate/100):"-"}</td>
                <td style={{...td,fontWeight:800}}>{has&&list>0?Math.round((1-act/list)*100)+"%":"-"}</td>
                <td style={td}><PCell disabled={!canEdit} money={false} value={r.gift} onSave={(v)=>setRow(t,r,"gift",v)} /></td>
                <td style={td}>{canEdit&&<button title="줄 삭제" style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:14}} onClick={()=>upd(t.id,(x)=>({...x,rows:x.rows.filter((q)=>q.id!==r.id)}))}>×</button>}</td>
              </tr>);})}</tbody>
          </table>
          </div>
        </div>);})}
    </div>
  );
}
function ScheduleView({uid, saveBlocks: _save}) {
        const DAYS=["월","화","수","목","금"];
        const today=new Date();
        const dow=today.getDay();
        const defaultDay=dow>=1&&dow<=5?DAYS[dow-1]:"월";
        const [scDay,setScDay]=React.useState(defaultDay);
        const [scBlocks,setScBlocks]=React.useState(()=>{
          try{return JSON.parse(localStorage.getItem('wb_schedule')||'{}');}catch(e){return{};}
        });
        const [scAddOpen,setScAddOpen]=React.useState(false);
        const [scDraft,setScDraft]=React.useState(null);
        const [scCopyOpen,setScCopyOpen]=React.useState(false);
        const [scCopyTarget,setScCopyTarget]=React.useState("월");
        const [scViewMode,setScViewMode]=React.useState("circle");
        
        const copyToDay=(targetDay)=>{
          const src=scBlocks[scDay]||[];
          if(!src.length){alert("복사할 일정이 없습니다.");return;}
          const existing=scBlocks[targetDay]||[];
          const newBlocks=src.map((b)=>({...b,id:uid()}));
          // 기존 일정과 합치기
          const merged=[...existing,...newBlocks];
          saveBlocks(targetDay,merged);
          setScCopyOpen(false);
          alert(`${scDay}요일 일정 ${src.length}개를 ${targetDay}요일에 복사했습니다.`);
        };

        const START_H=9,START_M=30,END_H=18,END_M=30;
        const totalMin=(END_H-START_H)*60+(END_M-START_M);
        const COLORS=["#0C66E4","#1F845A","#E2483D","#F7B731","#8854D0","#2980B9","#E67E22"];



        const toMin=(h,m)=>h*60+m;
        const blockTop=(h,m)=>((toMin(h,m)-toMin(START_H,START_M))/totalMin)*100;
        const blockH=(sh,sm,eh,em)=>((toMin(eh,em)-toMin(sh,sm))/totalMin)*100;

        // ── 원형(24시간 시계방향) 차트용 헬퍼 ──
        const CX=170,CY=170,R_OUT=150,R_IN=95;
        const polarXY=(r,angleDeg)=>{
          const rad=angleDeg*Math.PI/180;
          return {x:CX+r*Math.sin(rad), y:CY-r*Math.cos(rad)};
        };
        const ringSlicePath=(rOuter,rInner,startAngle,endAngle)=>{
          let a1=startAngle,a2=endAngle;
          if(a2<=a1)a2=a1+0.01;
          const large=(a2-a1)>180?1:0;
          const p1=polarXY(rOuter,a1),p2=polarXY(rOuter,a2),p3=polarXY(rInner,a2),p4=polarXY(rInner,a1);
          return `M ${p1.x} ${p1.y} A ${rOuter} ${rOuter} 0 ${large} 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${rInner} ${rInner} 0 ${large} 0 ${p4.x} ${p4.y} Z`;
        };
        const S0=toMin(START_H,START_M),LUNCH_S=toMin(12,30),LUNCH_E=toMin(13,30);
        const minToAngle=(min)=>(Math.min(Math.max(min-S0,0),totalMin)/totalMin)*360;
        const handleRingClick=(e)=>{
          const svg=e.currentTarget;
          const rect=svg.getBoundingClientRect();
          const scale=340/rect.width;
          const px=(e.clientX-rect.left)*scale, py=(e.clientY-rect.top)*scale;
          const dx=px-CX, dy=py-CY;
          const dist=Math.sqrt(dx*dx+dy*dy);
          if(dist<R_IN-15||dist>R_OUT+15)return;
          let angleDeg=Math.atan2(dx,-dy)*180/Math.PI;
          if(angleDeg<0)angleDeg+=360;
          let snapped=S0+Math.round((angleDeg/360*totalMin)/30)*30;
          if(snapped>=S0+totalMin)snapped=S0+totalMin-30;
          if(snapped>=LUNCH_S&&snapped<LUNCH_E)return;
          const sh=Math.floor(snapped/60),sm=snapped%60;
          let endMin=Math.min(snapped+60,S0+totalMin);const eh=Math.floor(endMin/60),em=endMin%60;
          setScDraft({id:null,title:"",sh,sm,eh,em,color:COLORS[blocks.length%COLORS.length],memo:""});
          setScAddOpen(true);
        };

        const todayDate=(day)=>{
          const d=new Date();
          const cur=d.getDay()||7;
          const target=DAYS.indexOf(day)+1;
          const diff=target-cur;
          const dt=new Date(d);dt.setDate(d.getDate()+diff);
          return `${dt.getMonth()+1}/${dt.getDate()}`;
        };

  const saveBlocks=(day,blocks)=>{
    const next={...scBlocks,[day]:blocks};
    setScBlocks(next);
    localStorage.setItem('wb_schedule',JSON.stringify(next));
  };
  const blocks=scBlocks[scDay]||[];
  return(
        <div>
          {/* 요일 탭 */}
          <div style={{display:"flex",gap:0,marginBottom:16,border:"1px solid var(--line)",borderRadius:10,overflow:"hidden"}}>
            {DAYS.map((day)=>(
              <button key={day} onClick={()=>setScDay(day)}
                style={{flex:1,padding:"10px 0",border:"none",cursor:"pointer",fontSize:13,fontWeight:scDay===day?800:500,
                  background:scDay===day?"#0C66E4":"var(--card)",color:scDay===day?"#fff":"var(--ink2)",
                  borderRight:day!=="금"?"1px solid var(--line)":"none",transition:"all .15s"}}>
                <div>{day}</div>
                <div style={{fontSize:11,opacity:.7,marginTop:2}}>{todayDate(day)}</div>
              </button>
            ))}
          </div>

          {/* 보기 전환 */}
          <div style={{display:"flex",gap:6,marginBottom:12}}>
            <button onClick={()=>setScViewMode("bar")} style={{padding:"6px 14px",borderRadius:8,border:"1px solid var(--line)",fontSize:12,fontWeight:700,cursor:"pointer",background:scViewMode==="bar"?"#0C66E4":"var(--card)",color:scViewMode==="bar"?"#fff":"var(--ink2)"}}>막대형</button>
            <button onClick={()=>setScViewMode("circle")} style={{padding:"6px 14px",borderRadius:8,border:"1px solid var(--line)",fontSize:12,fontWeight:700,cursor:"pointer",background:scViewMode==="circle"?"#0C66E4":"var(--card)",color:scViewMode==="circle"?"#fff":"var(--ink2)"}}>🕐 원형(24시간)</button>
          </div>

          <div style={{display:"flex",gap:16}}>
            {scViewMode==="bar"&&(<>
            {/* 시간 눈금 + 블록 */}
            <div style={{flex:1,position:"relative",background:"var(--card)",borderRadius:12,boxShadow:"var(--sh)",padding:"0 0 0 56px",minHeight:520,overflow:"hidden"}}>
              {/* 시간 눈금 */}
              {Array.from({length:10},(_, i)=>{
                const h=START_H+i;const m=i===0?START_M:0;
                if(h>END_H||(h===END_H&&m>=END_M))return null;
                const top=blockTop(h,m);
                return(
                  <div key={i} style={{position:"absolute",left:0,top:`${top}%`,width:"100%",display:"flex",alignItems:"center",pointerEvents:"none"}}>
                    <span style={{width:50,fontSize:11,color:"var(--ink3)",textAlign:"right",paddingRight:8,flexShrink:0}}>{String(h).padStart(2,"0")}:{String(i===0?START_M:0).padStart(2,"0")}</span>
                    <div style={{flex:1,height:"1px",background:"var(--line)"}} />
                  </div>
                );
              })}
              {/* 현재 시각 표시 */}
              {scDay===defaultDay&&(()=>{
                const now=new Date();const top=blockTop(now.getHours(),now.getMinutes());
                if(top<0||top>100)return null;
                return<div style={{position:"absolute",left:56,right:0,top:`${top}%`,height:2,background:"#CA3521",zIndex:10,pointerEvents:"none"}}>
                  <div style={{position:"absolute",left:-6,top:-4,width:10,height:10,borderRadius:"50%",background:"#CA3521"}} />
                </div>;
              })()}
              <div style={{position:"absolute",left:60,right:8,top:`${blockTop(12,30)}%`,height:`${blockH(12,30,13,30)}%`,background:"repeating-linear-gradient(45deg,#DFE1E6,#DFE1E6 8px,#EBECF0 8px,#EBECF0 16px)",borderRadius:7,display:"flex",alignItems:"center",justifyContent:"center",fontSize:12,fontWeight:700,color:"#44546F",zIndex:2,pointerEvents:"none"}}>🍽 점심시간 12:30 ~ 13:30</div>
              {/* 블록 */}
              {blocks.map((b)=>{
                const top=blockTop(b.sh,b.sm);
                const h=blockH(b.sh,b.sm,b.eh,b.em);
                return(
                  <div key={b.id} style={{position:"absolute",left:60,right:8,top:`${top}%`,height:`${h}%`,background:b.color||"#0C66E4",borderRadius:7,padding:"10px 14px",cursor:"pointer",overflow:"hidden",boxSizing:"border-box",minHeight:24,zIndex:2}}
                    onClick={()=>{setScDraft({...b});setScAddOpen(true);}}>
                    <div style={{fontSize:12,fontWeight:700,color:"#fff",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{b.title}</div>
                    {h>5&&<div style={{fontSize:10,color:"rgba(255,255,255,.8)",marginTop:2}}>{String(b.sh).padStart(2,"0")}:{String(b.sm).padStart(2,"0")} ~ {String(b.eh).padStart(2,"0")}:{String(b.em).padStart(2,"0")}</div>}
                  </div>
                );
              })}
              {/* 빈 캔버스 클릭으로 추가 */}
              <div style={{position:"absolute",left:56,right:0,top:0,bottom:0,zIndex:1}}
                onClick={(e)=>{
                  const rect=e.currentTarget.getBoundingClientRect();
                  const pct=(e.clientY-rect.top)/rect.height;
                  const min=Math.round(pct*totalMin/30)*30;
                  const absMin=toMin(START_H,START_M)+min;
                  if(absMin>=LUNCH_S&&absMin<LUNCH_E)return;
                  const sh=Math.floor(absMin/60),sm=absMin%60;
                  const eh=Math.floor((absMin+60)/60),em=(absMin+60)%60;
                  setScDraft({id:null,title:"",sh,sm,eh:Math.min(eh,END_H),em:eh>=END_H?0:em,color:COLORS[blocks.length%COLORS.length],memo:""});
                  setScAddOpen(true);
                }} />
            </div>
            </>)}
            {scViewMode==="circle"&&(
              <div style={{flex:1,background:"var(--card)",borderRadius:12,boxShadow:"var(--sh)",padding:16,display:"flex",alignItems:"center",justifyContent:"center",minHeight:520}}>
                <svg viewBox="0 0 340 340" style={{width:"100%",maxWidth:400,height:"auto"}} onClick={handleRingClick}>
                  {/* 배경 링(빈 시간대, 클릭으로 추가) */}
                  <path d={ringSlicePath(R_OUT,R_IN,0,360)} fill="var(--bg)" stroke="var(--line)" strokeWidth={1} />
                  {/* 시간 눈금 */}
                  {Array.from({length:10},(_,i)=>{
                    const mn=S0+i*60,angle=minToAngle(mn);
                    const p1=polarXY(R_IN-2,angle),p2=polarXY(R_OUT+8,angle);
                    const lp=polarXY(R_OUT+24,angle);
                    return(
                      <g key={i}>
                        <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="var(--ink3)" strokeWidth={1.5} opacity={0.5} />
                        <text x={lp.x} y={lp.y} fontSize={10} fill="var(--ink3)" textAnchor="middle" dominantBaseline="middle">{Math.floor(mn/60)}:{String(mn%60).padStart(2,"0")}</text>
                      </g>
                    );
                  })}
                  {/* 점심시간 고정 */}
                  {(()=>{const a1=minToAngle(LUNCH_S),a2=minToAngle(LUNCH_E),mid=polarXY((R_OUT+R_IN)/2,(a1+a2)/2);return(
                    <g pointerEvents="none"><path d={ringSlicePath(R_OUT,R_IN,a1,a2)} fill="#C1C7D0" stroke="var(--card)" strokeWidth={2} />
                    <text x={mid.x} y={mid.y} fontSize={10} fontWeight={700} fill="#44546F" textAnchor="middle" dominantBaseline="middle">점심</text></g>);})()}
                  {/* 일정 블록 (원형 슬라이스) */}
                  {blocks.map((b)=>{
                    const a1=minToAngle(toMin(b.sh,b.sm)),a2=minToAngle(toMin(b.eh,b.em));
                    const mid=polarXY((R_OUT+R_IN)/2,(a1+(a2>a1?a2:a2+360))/2);
                    return(
                      <g key={b.id} style={{cursor:"pointer"}} onClick={(e)=>{e.stopPropagation();setScDraft({...b});setScAddOpen(true);}}>
                        <path d={ringSlicePath(R_OUT,R_IN,a1,a2>a1?a2:a2+360)} fill={b.color||"#0C66E4"} stroke="var(--card)" strokeWidth={2} />
                        <text x={mid.x} y={mid.y} fontSize={10} fontWeight={700} fill="#fff" textAnchor="middle" dominantBaseline="middle">{b.title.length>6?b.title.slice(0,6)+"…":b.title}</text>
                      </g>
                    );
                  })}
                  {/* 현재 시각 표시 */}
                  {scDay===defaultDay&&(()=>{
                    const now=new Date();const nm=toMin(now.getHours(),now.getMinutes());if(nm<S0||nm>S0+totalMin)return null;const angle=minToAngle(nm);
                    const p1=polarXY(R_IN-8,angle),p2=polarXY(R_OUT+8,angle),dot=polarXY(R_OUT+8,angle);
                    return(
                      <g pointerEvents="none">
                        <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#CA3521" strokeWidth={2} />
                        <circle cx={dot.x} cy={dot.y} r={4} fill="#CA3521" />
                      </g>
                    );
                  })()}
                  <text x={CX} y={CY} fontSize={13} fontWeight={700} fill="var(--ink2)" textAnchor="middle" dominantBaseline="middle">{scDay}요일</text>
                </svg>
              </div>
            )}
            {/* 사이드 */}
            <div style={{width:160,flexShrink:0}}>
              <button className="btn-save" style={{width:"100%",marginBottom:8}} onClick={()=>{setScDraft({id:null,title:"",sh:9,sm:30,eh:10,em:30,color:COLORS[0],memo:""});setScAddOpen(true);}}>+ 일정 추가</button>
              <button className="btn ghost" style={{width:"100%",marginBottom:12,fontSize:12}} onClick={()=>setScCopyOpen(true)}>📋 다른 요일로 복사</button>
              <div style={{fontSize:12,color:"var(--ink3)",marginBottom:8,fontWeight:700}}>{scDay}요일 일정 ({blocks.length})</div>
              {blocks.length===0&&<div style={{fontSize:12,color:"var(--ink3)"}}>일정이 없습니다</div>}
              {[...blocks].sort((a,b)=>toMin(a.sh,a.sm)-toMin(b.sh,b.sm)).map((b)=>(
                <div key={b.id} style={{background:b.color,borderRadius:7,padding:"10px 14px",marginBottom:10,cursor:"pointer"}} onClick={()=>{setScDraft({...b});setScAddOpen(true);}}>
                  <div style={{fontSize:12,fontWeight:700,color:"#fff"}}>{b.title}</div>
                  <div style={{fontSize:10,color:"rgba(255,255,255,.8)",marginTop:2}}>{String(b.sh).padStart(2,"0")}:{String(b.sm).padStart(2,"0")} ~ {String(b.eh).padStart(2,"0")}:{String(b.em).padStart(2,"0")}</div>
                </div>
              ))}
            </div>
          </div>

          {/* 복사 모달 */}
          {scCopyOpen&&(
            <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setScCopyOpen(false)}>
              <div className="modal" style={{maxWidth:340}} onClick={(e)=>e.stopPropagation()}>
                <div className="modal-head"><h3>📋 일정 복사</h3><button className="x" onClick={()=>setScCopyOpen(false)}>×</button></div>
                <div className="modal-body" style={{display:"flex",flexDirection:"column",gap:14}}>
                  <div style={{fontSize:13,color:"var(--ink2)"}}>
                    <b>{scDay}요일</b> 일정 <b>{(scBlocks[scDay]||[]).length}개</b>를 복사할 요일을 선택하세요.
                  </div>
                  <div className="fld"><label>복사할 요일</label>
                    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:4}}>
                      {DAYS.filter((d)=>d!==scDay).map((d)=>(
                        <button key={d} onClick={()=>setScCopyTarget(d)}
                          style={{padding:"8px 16px",borderRadius:8,border:"1.5px solid",fontSize:13,fontWeight:700,cursor:"pointer",
                            borderColor:scCopyTarget===d?"#0C66E4":"var(--line)",
                            background:scCopyTarget===d?"#0C66E4":"var(--bg)",
                            color:scCopyTarget===d?"#fff":"var(--ink2)"}}>
                          {d}요일
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{padding:"10px 12px",background:"#F4F5F7",borderRadius:8,fontSize:12,color:"var(--ink3)"}}>
                    ⚠ 기존 {scCopyTarget}요일 일정에 <b>추가</b>됩니다. (덮어쓰기 아님)
                    {(scBlocks[scCopyTarget]||[]).length>0&&<span> 현재 {(scBlocks[scCopyTarget]||[]).length}개 있음.</span>}
                  </div>
                </div>
                <div className="modal-foot">
                  <button className="btn ghost" style={{fontSize:12}} onClick={()=>{
                    if(window.confirm(`${scCopyTarget}요일 기존 일정을 모두 지우고 복사할까요?`)){
                      saveBlocks(scCopyTarget,(scBlocks[scDay]||[]).map((b)=>({...b,id:uid()})));
                      setScCopyOpen(false);
                      alert(`${scDay}요일 → ${scCopyTarget}요일 덮어쓰기 완료`);
                    }
                  }}>덮어쓰기</button>
                  <span className="spacer"/>
                  <button className="btn ghost" onClick={()=>setScCopyOpen(false)}>취소</button>
                  <button className="btn-save" onClick={()=>copyToDay(scCopyTarget)}>추가 복사</button>
                </div>
              </div>
            </div>
          )}

          {/* 일정 추가/수정 모달 */}
          {scAddOpen&&scDraft&&(
            <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setScAddOpen(false)}>
              <div className="modal" style={{maxWidth:420}} onClick={(e)=>e.stopPropagation()}>
                <div className="modal-head"><h3>{scDraft.id?"일정 수정":"일정 추가"}</h3><button className="x" onClick={()=>setScAddOpen(false)}>×</button></div>
                <div className="modal-body" style={{display:"flex",flexDirection:"column",gap:22,padding:"22px 24px"}}>
                  <div className="fld"><label>제목</label><input value={scDraft.title} onChange={(e)=>setScDraft({...scDraft,title:e.target.value})} placeholder="회의, 업무, 점심..." autoFocus /></div>
                  <div className="r3">
                    <div className="fld"><label>시작</label>
                      <input type="time" value={`${String(scDraft.sh).padStart(2,"0")}:${String(scDraft.sm).padStart(2,"0")}`}
                        onChange={(e)=>{const [h,m]=e.target.value.split(":").map(Number);setScDraft({...scDraft,sh:h,sm:m});}} />
                    </div>
                    <div className="fld"><label>종료</label>
                      <input type="time" value={`${String(scDraft.eh).padStart(2,"0")}:${String(scDraft.em).padStart(2,"0")}`}
                        onChange={(e)=>{const [h,m]=e.target.value.split(":").map(Number);setScDraft({...scDraft,eh:h,em:m});}} />
                    </div>
                    <div className="fld"><label>색상</label>
                      <div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:4}}>
                        {COLORS.map((c)=>(
                          <div key={c} onClick={()=>setScDraft({...scDraft,color:c})}
                            style={{width:22,height:22,borderRadius:"50%",background:c,cursor:"pointer",border:scDraft.color===c?"3px solid #172B4D":"2px solid transparent"}} />
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="fld"><label>메모</label><textarea value={scDraft.memo||""} onChange={(e)=>setScDraft({...scDraft,memo:e.target.value})} style={{height:60}} placeholder="참고사항..." /></div>
                </div>
                <div className="modal-foot">
                  {scDraft.id&&<button className="del" onClick={()=>{saveBlocks(scDay,blocks.filter((b)=>b.id!==scDraft.id));setScAddOpen(false);}}>삭제</button>}
                  <span className="spacer"/>
                  <button className="btn ghost" onClick={()=>setScAddOpen(false)}>취소</button>
                  <button className="btn-save" onClick={()=>{
                    if(!scDraft.title.trim())return;
                    const b={...scDraft,id:scDraft.id||uid()};
                    const next=scDraft.id?blocks.map((x)=>x.id===b.id?b:x):[...blocks,b];
                    saveBlocks(scDay,next);setScAddOpen(false);
                  }}>저장</button>
                </div>
              </div>
            </div>
          )}
        </div>
        
  );
}


function IssueInput({planId,onAdd}){
  const [text,setText]=React.useState("");
  const [images,setImages]=React.useState([]);
  const [open,setOpen]=React.useState(false);
  const addImg=async(file)=>{const b64=await resizeImage(file,800,800,0.8);setImages((p)=>[...p,b64]);};
  if(!open)return<button style={{marginTop:6,background:"none",border:"none",color:"var(--ink3)",fontSize:12,cursor:"pointer",padding:0}} onClick={()=>setOpen(true)}>+ 이슈 등록</button>;
  return(
    <div style={{marginTop:8,background:"#FFF8E1",border:"1px solid #F7B731",borderRadius:8,padding:"10px 12px"}}>
      <div style={{fontSize:12,fontWeight:700,color:"#7A5F00",marginBottom:6}}>⚠ 이슈 내용</div>
      <textarea value={text} onChange={(e)=>setText(e.target.value)} placeholder={"이슈 내용 입력\n(Shift+Enter 줄바꿈)"}
        style={{width:"100%",minHeight:72,border:"1px solid var(--line2)",borderRadius:6,padding:"7px 10px",fontSize:13,resize:"vertical",fontFamily:"inherit"}}
        onPaste={async(e)=>{const items=Array.from(e.clipboardData.items||[]);const img=items.find((i)=>i.type.startsWith("image/"));if(!img)return;e.preventDefault();await addImg(img.getAsFile());}} />
      {images.length>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:6}}>{images.map((src,i)=>(
        <div key={i} style={{position:"relative"}}><img src={src} alt="" style={{width:72,height:54,objectFit:"cover",borderRadius:5}} />
          <button onClick={()=>setImages((p)=>p.filter((_,j)=>j!==i))} style={{position:"absolute",top:1,right:1,background:"rgba(0,0,0,.6)",color:"#fff",border:"none",borderRadius:"50%",width:16,height:16,cursor:"pointer",fontSize:10,padding:0}}>×</button>
        </div>
      ))}</div>}
      <div style={{display:"flex",gap:8,marginTop:8,alignItems:"center"}}>
        <label style={{fontSize:12,color:"#0C66E4",fontWeight:700,cursor:"pointer",border:"1px solid #0C66E4",borderRadius:6,padding:"4px 10px"}}>
          📎 이미지 추가<input type="file" accept="image/*" multiple style={{display:"none"}} onChange={async(e)=>{for(const f of Array.from(e.target.files))await addImg(f);e.target.value="";}} />
        </label>
        <span style={{fontSize:11,color:"var(--ink3)"}}>Ctrl+V 붙여넣기 가능</span>
        <span style={{flex:1}} />
        <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:12,cursor:"pointer"}} onClick={()=>{setOpen(false);setText("");setImages([]);}}>취소</button>
        <button className="btn-save" style={{fontSize:12,padding:"4px 14px"}} onClick={()=>{if(!text.trim()&&!images.length)return;onAdd(planId,text,images);setText("");setImages([]);setOpen(false);}}>등록</button>
      </div>
    </div>
  );
}
// 큰 base64 이미지는 구글 드라이브에 올리고 문서에는 URL만 저장 (Firestore 1MiB 한도 대응). 실패하면 base64 그대로 두고 1분 뒤 재시도
const IMG_RE=/data:image\/[a-z]+;base64,[A-Za-z0-9+/=]{8000,}/g;
const hasBigImg=(d)=>(JSON.stringify(d).match(IMG_RE)||[]).length>0;
const driveCache=new Map();let driveDownUntil=0;
const externalizeImages=async(d)=>{
  const found=[...new Set(JSON.stringify(d).match(IMG_RE)||[])];
  if(!found.length||Date.now()<driveDownUntil)return d;
  let t=JSON.stringify(d);
  for(const u of found){
    if(!driveCache.has(u)){
      try{
        const r=await fetch("/api/drive-upload",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({dataUrl:u})});
        const j=await r.json();if(!r.ok||!j.url)throw new Error(j.error||r.status);
        driveCache.set(u,j.url);
      }catch(e){driveDownUntil=Date.now()+60000;break;}
    }
    t=t.split(u).join(driveCache.get(u));
  }
  return JSON.parse(t);
};
const resizeImage=(file,maxW=800,maxH=800,quality=0.75)=>new Promise((resolve)=>{
  const reader=new FileReader();
  if(file.type==="image/gif"){ // GIF는 캔버스를 거치면 정지 이미지가 되므로 원본 유지 (드라이브 업로드 한도 3MB)
    if(file.size<=3*1024*1024){reader.onload=(e)=>resolve(e.target.result);reader.readAsDataURL(file);return;}
    alert("GIF가 3MB를 넘어 정지 이미지로 저장됩니다. 3MB 이하로 줄여서 올려주세요.");
  }
  reader.onload=(e)=>{
    const img=new Image();
    img.onload=()=>{
      let {width:w,height:h}=img;
      if(w>maxW){h=Math.round(h*maxW/w);w=maxW;}
      if(h>maxH){w=Math.round(w*maxH/h);h=maxH;}
      const canvas=document.createElement("canvas");
      canvas.width=w;canvas.height=h;
      const cx=canvas.getContext("2d");cx.fillStyle="#fff";cx.fillRect(0,0,w,h);cx.drawImage(img,0,0,w,h);
      resolve(canvas.toDataURL("image/jpeg",quality)); // PNG는 용량이 5~10배라 JPEG로 통일 (Firestore 문서 1MiB 한도)
    };
    img.src=e.target.result;
  };
  reader.readAsDataURL(file);
});

// 원본 품질 유지 (카페24 상세이미지용)
const readFileAsBase64=(file)=>new Promise((resolve)=>{
  const reader=new FileReader();
  reader.onload=(e)=>resolve(e.target.result);
  reader.readAsDataURL(file);
});
const REF_DEFAULT_CATS = ["디자인","마케팅","경쟁사","콘텐츠"];
const effRefCats = (c) => (c && c.length ? c : REF_DEFAULT_CATS); // 저장된 분류가 비어 있으면 기본 분류 사용
const chipStyle = (on, sm) => ({padding:sm?"3px 10px":"5px 12px",borderRadius:20,border:"1.5px solid",fontSize:sm?11:12,fontWeight:700,cursor:"pointer",borderColor:on?"#0C66E4":"var(--line)",background:on?"#0C66E4":"var(--bg)",color:on?"#fff":"var(--ink2)"});
const todayStr = () => { const d=new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
// ── 메모 서식: **굵게** {r}빨강{/r} {c}가운데  "• " "- " "1. " 목록(탭=들여쓰기)  | 표 | ──
const renderNoteInline = (t) => t.split(/(\*\*.+?\*\*|\{r\}.+?\{\/r\})/g).map((p, i) => {
  if (p.length > 4 && p.startsWith("**") && p.endsWith("**")) return <b key={i}>{renderNoteInline(p.slice(2, -2))}</b>;
  if (p.startsWith("{r}") && p.endsWith("{/r}")) return <span key={i} style={{ color: "#CA3521", fontWeight: 700 }}>{renderNoteInline(p.slice(3, -4))}</span>;
  return <React.Fragment key={i}>{p}</React.Fragment>;
});
const renderNoteText = (text) => {
  const lines = (text || "").replace(/\r/g, "").split("\n");
  const isRow = (l) => /^\s*\|.*\|\s*$/.test(l || "");
  const cells = (l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (isRow(lines[i]) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || "")) {
      const head = cells(lines[i]), rows = [];
      i += 2;
      while (i < lines.length && isRow(lines[i])) { rows.push(cells(lines[i])); i++; }
      i--;
      out.push(
        <div key={i} className="note-tbl-wrap"><table className="note-tbl">
          <thead><tr>{head.map((c, k) => <th key={k}>{renderNoteInline(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r, a) => <tr key={a}>{r.map((c, k) => <td key={k}>{renderNoteInline(c)}</td>)}</tr>)}</tbody>
        </table></div>
      );
      continue;
    }
    let line = lines[i], center = false;
    if (line.startsWith("{c}")) { center = true; line = line.slice(3); }
    if (!line.trim()) { out.push(<div key={i} style={{ height: 8 }} />); continue; }
    const lead = line.match(/^[\t ]*/)[0];
    const level = (lead.match(/\t/g) || []).length + Math.floor(lead.replace(/\t/g, "").length / 2);
    const rest = line.slice(lead.length);
    const m = rest.match(/^(•|-|\d+\.)\s+(.*)$/);
    if (m) {
      out.push(
        <div key={i} style={{ paddingLeft: level * 18, display: "flex", gap: 6, lineHeight: 1.6 }}>
          <span style={{ flexShrink: 0, color: "var(--ink3)" }}>{/^\d/.test(m[1]) ? m[1] : level % 2 ? "◦" : "•"}</span>
          <span style={{ minWidth: 0 }}>{renderNoteInline(m[2])}</span>
        </div>
      );
      continue;
    }
    const isHead = /^\*\*[^*]+\*\*$/.test(rest.trim());
    out.push(<div key={i} style={{ lineHeight: 1.6, textAlign: center ? "center" : "left", paddingLeft: level * 18, ...(isHead ? { marginTop: 6, fontSize: "1.05em" } : null) }}>{renderNoteInline(rest)}</div>);
  }
  return out;
};
// 입력 단축키: Tab/Shift+Tab = 줄 들여쓰기·내어쓰기, 목록 줄에서 Enter = 같은 기호 이어쓰기(빈 목록 줄이면 종료)
const noteKeyDown = (e, val, set) => {
  if (e.nativeEvent.isComposing) return;
  const ta = e.target, pos = ta.selectionStart;
  const put = (next, p) => { set(next); setTimeout(() => ta.setSelectionRange(p, p), 0); };
  const ls = val.lastIndexOf("\n", pos - 1) + 1;
  if (e.key === "Tab") {
    e.preventDefault();
    if (!e.shiftKey) put(val.slice(0, ls) + "\t" + val.slice(ls), pos + 1);
    else if (val[ls] === "\t") put(val.slice(0, ls) + val.slice(ls + 1), Math.max(ls, pos - 1));
    return;
  }
  if (e.key === "Enter" && !e.shiftKey && pos === ta.selectionEnd) {
    const m = val.slice(ls, pos).match(/^(\t*)(•|-)\s(.*)$/);
    if (!m) return;
    e.preventDefault();
    if (!m[3].trim()) put(val.slice(0, ls) + "\n" + val.slice(pos), ls + 1);
    else { const ins = "\n" + m[1] + m[2] + " "; put(val.slice(0, pos) + ins + val.slice(pos), pos + ins.length); }
  }
};
const dayDiff = (d) => !d ? null : Math.round((new Date(d+"T00:00:00") - new Date(todayStr()+"T00:00:00")) / 86400000);
const fmtTs = (ts) => { const d=new Date(ts),p=(n)=>String(n).padStart(2,"0"); return `${String(d.getFullYear()).slice(2)}.${p(d.getMonth()+1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`; };
const nextDue = (due, repeat) => { const b=due?new Date(due+"T00:00:00"):new Date(); if(repeat==="daily")b.setDate(b.getDate()+1); else if(repeat==="weekly")b.setDate(b.getDate()+7); else if(repeat==="biweekly")b.setDate(b.getDate()+14); else if(repeat==="monthly")b.setMonth(b.getMonth()+1); else return due; return b.toISOString().slice(0,10); };
const emptyData = () => ({ priceTables:[],promos:[],promoProducts:[],promoDefaults:null,todos:[],tasks:[],routines:[],checkitems:[],members:[],channels:DEFAULT_CHANNELS,channelsUpdatedAt:0,types:TYPES,typesUpdatedAt:0,monthlies:[],routineCats:["오전","오후"],routineCatsUpdatedAt:0,rItems:[],colLabels:{},colLabelsUpdatedAt:0,boardTabs:null,boardTabsUpdatedAt:0,memoItems:[],reportItems:[],notifications:[],mindmaps:[],refs:[],refCats:["디자인","마케팅","경쟁사","콘텐츠"],stockData:{naver:[],coupang:[]},stockOrderTs:{naver:0,coupang:0},stockSafe:{},reorderRequests:[],inboundPlans:[],tabOrder:[],hiddenTabs:[],tabFolders:[],tabConfigUpdatedAt:0,edProducts:{보틀:[],대용량:[],파우치:[]},edMasterImages:{보틀:[],대용량:[],파우치:[]},edSavedSummaries:[],edUpdatedAt:0,log:[],updatedAt:0 });
// Firestore 문서 1MiB 한도 대응: 삭제된 항목은 내용을 비우고 id/deleted/시각만 남긴다.
// (묘비는 유지 → 다른 기기의 오래된 사본이 병합 때 되살아나지 않음. 원본 내용은 일일 백업에 남아 있음)
// 행사 손익 자동 계산. ov[k]에 값이 있으면 그 값을 우선(직접 수정), 없으면 자동값
const pNum=(v)=>{const n=parseFloat(String(v??"").replace(/,/g,""));return isFinite(n)?n:0;};
const PROMO_PCT=["openRate","ctr","ctor","cvr","buyRate"];
const DEF_COSTS=["바이럴","스튜디오","쇼호스트","촬영비","모델비"];
 const DEF_CHECKS=["목적이 한 줄로 설명되는가?","이 문구를 고객이 이해할까?","지금 이 정보가 ‘지금’ 필요한가?","상사가 지적했던 포인트가 반영됐는가?","이전 반려 사유를 다시 밟고 있진 않은가?","새로움 또는 기존에서 업그레이드가 되었는가?"];
const DEF_COLS=["판관비","광고비","찜쿠폰","파우치","보틀","매출VAT"];
// 상품별 비용 열: 기본 제품가·배송비 + 사용자가 추가한 열 (세트당 금액 × 판매수량)
const colVal=(it,c)=>pNum(c.id==="cost"?it.cost:c.id==="ship"?it.ship:(it.cv||{})[c.id]);
// 총 결과 행의 빈 칸은 ① 구성에 연결된 상품 값을 자동으로 따름 (직접 넣으면 그 값 우선)
const rowSrc=(row,items)=>(items||[]).find((i)=>i.id===row.srcId)||null;
const resolveRow=(row,src)=>{
  if(!src)return row;
  const g=(k)=>String(row[k]??"")!==""?row[k]:src[k];
  const cv={...(src.cv||{})};
  Object.entries(row.cv||{}).forEach(([k,v])=>{if(String(v??"")!=="")cv[k]=v;});
  return {...row,name:row.name||src.name,sale:g("sale"),qty:g("qty"),coupon:g("coupon"),cost:g("cost"),ship:g("ship"),cv};
};
const promoSales=(p)=>p.sales||(p.items||[]).filter((i)=>pNum(i.sold)>0);
const promoCols=(p)=>(p&&p.cols)||[{id:"cost",name:"제품가"},{id:"ship",name:"배송비"},{id:"gift",name:"사은품"},{id:"cpn",name:"쿠폰"}];
// 상품 한 줄: 매출 = 행사가×판매수량, 비용 = 제품가·배송비(수량분) + 수수료(매출×수수료율)
// 쇼핑몰별 수수료율(%) — 행사 채널명이 일치하면 수수료율 자동 입력
const MALL_FEES=[["GSSHOP",30],["에이블리",17.5],["지그재그-포스티",27],["CJ온스타일",25],["카페24(신)",3.63],["카카오톡 스토어",10],["스마트스토어",7.63],["11번가",13],["쿠팡",11.66],["토스 쇼핑",11],["스마트스토어-B",5.63],["그립",17],["무신사",30],["카카오 선물하기",20],["CJ온스타일 (15%)",15]];
const itemCalc=(it,feeRate,cols)=>{
  const has=String(it.sale??"")!=="";
  const promo=has?pNum(it.sale)-pNum(it.coupon):null,q=pNum(it.qty),l=pNum(it.list),sold=pNum(it.sold);
  const o=(k)=>String(it[k]??"")!=="";
  const autoRev=has&&sold>0?promo*sold:null;
  const rev=o("revOv")?pNum(it.revOv):autoRev;
  const cs=cols||promoCols();
  const each={}; let colSum=0;
  cs.forEach((c)=>{const v=colVal(it,c)*sold;each[c.id]=v;colSum+=v;});
  const cost=each.cost||0,ship=each.ship||0;
  const autoFee=rev!=null?rev*pNum(feeRate)/100:0;
  const fee=o("feeOv")?pNum(it.feeOv):autoFee;
  const base=rev!=null?rev-colSum-fee:null;
  const vat=base!=null?Math.max(0,base)/11:0;
  const autoProfit=base!=null?base-vat:null;
  const profit=o("profitOv")?pNum(it.profitOv):autoProfit;
  return {promo,per:has&&q>0?promo/q:null,point:has&&String(it.pr??"")!==""?promo*pNum(it.pr)/100:null,disc:has&&l>0?(l-promo)/l:null,
    sold,rev,cost,ship,each,colSum,fee,vat,profit,margin:rev>0&&profit!=null?profit/rev:null,autoRev,autoFee,autoProfit};
};
const promoCalc=(p)=>{
  const sent=pNum(p.sent),read=pNum(p.read),click=pNum(p.click),extra=pNum(p.extraCost);
  const cols=promoCols(p);
  const sales=promoSales(p).map((r)=>resolveRow(r,rowSrc(r,p.items)));
  const ics=sales.map((i)=>itemCalc(i,p.feeRate,cols));
  const itemsRev=ics.reduce((a,i)=>a+(i.rev||0),0);
  const rev=String(p.revenue??"")!==""?pNum(p.revenue):itemsRev;
  const colTot={};cols.forEach((c)=>{colTot[c.id]=ics.reduce((a,i)=>a+(i.each[c.id]||0),0);});
  const colSum=ics.reduce((a,i)=>a+i.colSum,0);
  const soldQty=ics.reduce((a,i)=>a+i.sold,0);
  const orders=String(p.orders??"")!==""?pNum(p.orders):soldQty;
  const feeCost=rev*pNum(p.feeRate)/100;
  const lines=(p.costs||[]).reduce((a,c)=>a+pNum(c.amt),0);
  const fields=(p.fields||[]).map((f)=>({...f,amount:f.unit==="%"?rev*pNum(f.val)/100:pNum(f.val)}));
  const fieldCost=fields.filter((f)=>f.deduct&&f.unit!=="개").reduce((a,f)=>a+f.amount,0);
  const autoVat=String(p.vatRate??"")!==""?rev*pNum(p.vatRate)/100:ics.reduce((a,i)=>a+i.vat,0);
  const vat=String(p.vatAmt??"")!==""?pNum(p.vatAmt):autoVat;
  const div=(a,b)=>b>0?a/b:null;
  const ov=p.ov||{},has=(k)=>ov[k]!==undefined&&ov[k]!=="";
  const auto={openRate:div(read,sent),ctr:div(click,sent),ctor:div(click,read),cvr:div(orders,click),buyRate:div(orders,sent),aov:div(rev,orders),sendCost:p.noSend?0:sent*pNum(p.unitCost)};
  const v={};
  Object.keys(auto).forEach((k)=>{v[k]=has(k)?pNum(ov[k])/(PROMO_PCT.includes(k)?100:1):auto[k];});
  const detail=colSum+feeCost+lines+vat+fieldCost;
  const totalCost=v.sendCost+extra+detail;
  auto.profit=detail>0?rev-totalCost:(String(p.marginRate??"")===""?null:rev*pNum(p.marginRate)/100-v.sendCost-extra);
  v.profit=has("profit")?pNum(ov.profit):auto.profit;
  v.roas=div(rev,totalCost);
  return {...v,auto,autoVat,fields,fieldCost,ics,sales,cols,colTot,colSum,soldQty,orders,itemsRev,rev,feeCost,lines,vat,extra,totalCost,margin:rev>0&&v.profit!=null?v.profit/rev:null};
};
// 총 결과에 합쳐 보여줄 CRM(푸시) 지표
const crmRows=(p,c)=>[...(p.noSend?[]:[["발송",fWon(pNum(p.sent))],["읽음",fWon(pNum(p.read))],["클릭",fWon(pNum(p.click))],["오픈율 (발송 대비 읽음)",fPct(c.openRate)],["CTR (발송 대비 클릭)",fPct(c.ctr)],["CTOR (읽음 대비 클릭)",fPct(c.ctor)],["CVR (클릭 대비 주문)",fPct(c.cvr)],["구매전환율 (발송 대비 주문)",fPct(c.buyRate)]]),["주문고객",fWon(c.orders)+"명"],["객단가 (매출÷주문고객)",fWon(c.aov)],["ROAS (매출÷총비용)",c.roas==null?"-":Math.round(c.roas*100)+"%"]];
// 전략 트리: 노드 {id,label,text,children}. fn은 노드를 받아 교체할 노드(배열이면 여러 개)나 null(삭제)을 반환
const tUpd=(ns,id,fn)=>ns.flatMap((n)=>n.id===id?[].concat(fn(n)||[]):[{...n,children:tUpd(n.children||[],id,fn)}]);
const tHas=(n)=>!n.skip&&(!!(n.text||"").trim()||(n.children||[]).some(tHas)||(n.chk&&n.done));
const tNew=(label,text="",children=[])=>({id:Math.random().toString(36).slice(2,10),label,text,children});
const tH=(label,hint,children=[])=>({...tNew(label,"",children),hint});
const tC=(label)=>({...tNew(label),chk:true,done:false});
// 기획양식 전체 틀 (hint는 입력칸 안내 문구)
const tForm=()=>[
  tH("세그먼트","예) 락토컷 2회 이상 구매 / A그룹"),
  tH("타겟","어떤 고객이 구매했으면 좋겠는가? 예) 최근 90일 구매 고객"),
  tH("현재 고객 문제","현재 고객이 느끼고 있는 문제점이 무엇인가?"),
  tH("베네핏","이 행사에서 제품을 사면 고객의 삶이 어떻게 달라질까 (무엇이 좋은가)?"),
  tH("명분","행사를 진행하기 위한 이유 · 예) 연말 재고 소진 + 신규 고객 첫 구매 유도",[
    tH("목적","이 기획을 왜 하고 있는지 · 예) 가입만 하고 구매하지 않은 고객의 첫 구매 장벽을 낮춘다"),
    tH("목표","무엇을 얻고 싶은지, 숫자로 · 예) 첫 주문 300건, 객단가 7~8만원, 공헌이익 500만원"),
    tH("전략","어느 전장에서 싸울지 (어떤 고객·채널·메시지에 집중할지) · 예) 가격 할인 경쟁 대신 ‘첫 구매 체험’으로 승부 · 예) 신규 고객에게만 알림톡 집중, 기존 고객은 제외"),
    tH("전술","그 전장에서 어떻게 싸울지 (실제로 하는 행동) · 예) 7만원 이상 구매 시 쉐이커 증정 · 예) 발송 2일 뒤 미구매자에게 리마인드 1회 · 예) 상세페이지 첫 화면에 할인율 먼저 노출"),
  ]),
  tH("세부 혜택 구성안","",["혜택01","혜택02","혜택03"].map((l)=>tH(l,"혜택 내용"))),
];
// 구성(상품) 행 계산: 행사가=판매가−쿠폰, 개당=행사가÷수량, 적립금=행사가×적립률, 할인율=(정상가−행사가)÷정상가

// 검색 대상 텍스트(기획 트리 포함)
const promoText=(x)=>{const t=(n)=>`${n.label||""} ${n.text||""} ${(n.children||[]).map(t).join(" ")}`;
  return `${x.name||""} ${x.channel||""} ${x.cat||""} ${x.note||""} ${x.feedback||""} ${x.contentsText||""} ${(x.contents||[]).map((k)=>k.text||"").join(" ")} ${x.comp||""} ${[...(x.items||[]),...(x.sales||[])].map((i)=>i.name||"").join(" ")} ${(x.tree||[]).map(t).join(" ")}`.toLowerCase();};
const fPct=(x)=>x==null?"-":(x*100).toFixed(1)+"%";
const fPct0=(x)=>x==null?"-":Math.round(x*100)+"%";
const fWon=(x)=>x==null?"-":Math.round(x).toLocaleString();
const UNSAVED_KEY="wb_unsaved",LASTGOOD_KEY="wb_last_good",BK_KEEP=2;
const stripImgs=(obj)=>JSON.parse(JSON.stringify(obj).replace(/"data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+"/g,'"[img]"'));
// 일일 백업은 최신 BK_KEEP개만 남긴다 (예전엔 계속 쌓여 저장 공간이 차서 새 백업이 기록되지 않았음)
const pruneBackups=(keep=BK_KEEP)=>{
  try{
    const ks=Object.keys(localStorage).filter((k)=>k.startsWith("wb_daily_backup_")).sort();
    ks.slice(0,Math.max(0,ks.length-keep)).forEach((k)=>localStorage.removeItem(k));
    return ks.length;
  }catch(e){return 0;}
};
// 용량이 부족하면 오래된 백업부터 지우고 다시 시도
const lsSet=(key,val)=>{
  for(let i=0;i<4;i++){
    try{localStorage.setItem(key,val);return true;}
    catch(e){if(pruneBackups(Math.max(0,BK_KEEP-1-i))===0)return false;}
  }
  return false;
};
// 저장 실패분을 브라우저에 보관 (이미지 base64는 제외해 용량 초과 방지)
const stashUnsaved=(data)=>{
  try{
    const t=JSON.stringify(stripImgs(data));
    lsSet(UNSAVED_KEY,JSON.stringify({ts:Date.now(),json:t}));
    return JSON.parse(t);
  }catch(e){return null;}
};
// 저장에 성공할 때마다 마지막 정상 상태를 보관 (5분에 한 번)
let lastGoodAt=0;
const keepLastGood=(data)=>{
  if(Date.now()-lastGoodAt<300000)return;
  lastGoodAt=Date.now();
  try{lsSet(LASTGOOD_KEY,JSON.stringify({ts:Date.now(),json:JSON.stringify(stripImgs(data))}));}catch(e){}
};
const downloadJson=(obj,name)=>{
  try{
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:"application/json"}));
    a.download=name;document.body.appendChild(a);a.click();
    setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},2000);
  }catch(e){}
};
const SLIM_KEYS = ["priceTables","tasks","routines","checkitems","rItems","memoItems","todos","monthlies","reportItems","mindmaps","refs","promos","promoProducts","inboundPlans","reorderRequests","cafe24_schedules","cafe24_schedules_kualo"];
const TOMB_KEYS = ["id","deleted","updatedAt","createdAt"];
const slimDeleted = (d) => {
  let n = d;
  SLIM_KEYS.forEach((k) => {
    const a = d[k];
    const fat = (x) => x && x.deleted && Object.keys(x).some((f) => !TOMB_KEYS.includes(f));
    if (!Array.isArray(a) || !a.some(fat)) return;
    if (n === d) n = { ...d };
    n[k] = a.map((x) => !fat(x) ? x : TOMB_KEYS.reduce((o, f) => (x[f] !== undefined ? { ...o, [f]: x[f] } : o), {}));
  });
  return n;
};
function mergeData(r,l) {
  r=r||emptyData(); l=l||emptyData();
  const map=new Map(); [...(r.tasks||[]),...(l.tasks||[])].forEach(t=>{const p=map.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))map.set(t.id,t);});
  const rm=new Map(); [...(r.routines||[]),...(l.routines||[])].forEach(t=>{const p=rm.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))rm.set(t.id,t);});
  const cm=new Map(); [...(r.checkitems||[]),...(l.checkitems||[])].forEach(t=>{const p=cm.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))cm.set(t.id,t);});
  const mm2=new Map(); [...(r.monthlies||[]),...(l.monthlies||[])].forEach(t=>{const p=mm2.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))mm2.set(t.id,t);});
  const ri=new Map(); [...(r.rItems||[]),...(l.rItems||[])].forEach(t=>{const p=ri.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))ri.set(t.id,t);});
  const td=new Map(); [...(r.todos||[]),...(l.todos||[])].forEach(t=>{const p=td.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))td.set(t.id,t);});
  const mi=new Map(); [...(r.memoItems||[]),...(l.memoItems||[])].forEach(t=>{const p=mi.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))mi.set(t.id,t);});
  const rpi=new Map(); [...(r.reportItems||[]),...(l.reportItems||[])].forEach(t=>{const p=rpi.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))rpi.set(t.id,t);});
  const mmi=new Map(); [...(r.mindmaps||[]),...(l.mindmaps||[])].forEach(t=>{const p=mmi.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))mmi.set(t.id,t);});
  const lm=new Map(); [...(r.log||[]),...(l.log||[])].forEach(e=>lm.set(e.id,e));
  const mm=new Map(); [...(r.members||[]),...(l.members||[])].forEach(m=>{const p=mm.get(m.name);if(!p||(m.updatedAt||0)>=(p.updatedAt||0))mm.set(m.name,m);});
  const inbMap=new Map(); [...(r.inboundPlans||[]),...(l.inboundPlans||[])].forEach(t=>{const p=inbMap.get(t.id);if(!p||(t.updatedAt||t.createdAt||0)>=(p.updatedAt||p.createdAt||0))inbMap.set(t.id,t);});
  const roMap=new Map(); [...(r.reorderRequests||[]),...(l.reorderRequests||[])].forEach(t=>{const p=roMap.get(t.id);if(!p||(t.updatedAt||t.createdAt||0)>=(p.updatedAt||p.createdAt||0))roMap.set(t.id,t);});
  const refMap=new Map(); [...(r.refs||[]),...(l.refs||[])].forEach(t=>{const p=refMap.get(t.id);if(!p||(t.updatedAt||t.createdAt||0)>=(p.updatedAt||p.createdAt||0))refMap.set(t.id,t);});
  const promoMap=new Map(); [...(r.promos||[]),...(l.promos||[])].forEach(t=>{const p=promoMap.get(t.id);if(!p||(t.updatedAt||t.createdAt||0)>=(p.updatedAt||p.createdAt||0))promoMap.set(t.id,t);});
  const ptMap=new Map(); [...(r.priceTables||[]),...(l.priceTables||[])].forEach(t=>{const p=ptMap.get(t.id);if(!p||(t.updatedAt||t.createdAt||0)>=(p.updatedAt||p.createdAt||0))ptMap.set(t.id,t);});
  const ppMap=new Map(); [...(r.promoProducts||[]),...(l.promoProducts||[])].forEach(t=>{const p=ppMap.get(t.id);if(!p||(t.updatedAt||0)>=(p.updatedAt||0))ppMap.set(t.id,t);});
  const c24kMap=new Map(); [...(r.cafe24_schedules_kualo||[]),...(l.cafe24_schedules_kualo||[])].forEach(t=>{const p=c24kMap.get(t.id);if(!p||(t.updatedAt||t.createdAt||0)>=(p.updatedAt||p.createdAt||0))c24kMap.set(t.id,t);});
  const c24Map=new Map(); [...(r.cafe24_schedules||[]),...(l.cafe24_schedules||[])].forEach(t=>{const p=c24Map.get(t.id);if(!p||(t.updatedAt||t.createdAt||0)>=(p.updatedAt||p.createdAt||0))c24Map.set(t.id,t);});
  const notifMap=new Map(); [...(r.notifications||[]),...(l.notifications||[])].forEach(t=>{const p=notifMap.get(t.id);if(!p||(t.updatedAt||t.ts||0)>=(p.updatedAt||p.ts||0))notifMap.set(t.id,t);});
  const uc=(l.channelsUpdatedAt||0)>=(r.channelsUpdatedAt||0);
  return { tasks:[...map.values()],routines:[...rm.values()],checkitems:[...cm.values()],monthlies:[...mm2.values()],rItems:[...ri.values()],memoItems:[...mi.values()],todos:[...td.values()],reportItems:[...rpi.values()],mindmaps:[...mmi.values()],members:[...mm.values()],channels:(uc?l.channels:r.channels)||DEFAULT_CHANNELS,channelsUpdatedAt:Math.max(l.channelsUpdatedAt||0,r.channelsUpdatedAt||0),types:((l.typesUpdatedAt||0)>=(r.typesUpdatedAt||0)?l.types:r.types)||TYPES,typesUpdatedAt:Math.max(l.typesUpdatedAt||0,r.typesUpdatedAt||0),
    routineCats:((l.routineCatsUpdatedAt||0)>=(r.routineCatsUpdatedAt||0)?l.routineCats:r.routineCats)||["오전","오후"],routineCatsUpdatedAt:Math.max(l.routineCatsUpdatedAt||0,r.routineCatsUpdatedAt||0),
    boardTabs:((l.boardTabsUpdatedAt||0)>=(r.boardTabsUpdatedAt||0)?l.boardTabs:r.boardTabs)||null,boardTabsUpdatedAt:Math.max(l.boardTabsUpdatedAt||0,r.boardTabsUpdatedAt||0),
    colLabels:((l.colLabelsUpdatedAt||0)>=(r.colLabelsUpdatedAt||0)?l.colLabels:r.colLabels)||{},colLabelsUpdatedAt:Math.max(l.colLabelsUpdatedAt||0,r.colLabelsUpdatedAt||0),
    log:[...lm.values()].sort((a,b)=>b.ts-a.ts).slice(0,LOG_CAP),
    tabOrder:((l.tabConfigUpdatedAt||0)>=(r.tabConfigUpdatedAt||0))?l.tabOrder||[]:r.tabOrder||[],
    hiddenTabs:((l.tabConfigUpdatedAt||0)>=(r.tabConfigUpdatedAt||0))?l.hiddenTabs||[]:r.hiddenTabs||[],
    tabFolders:((l.tabConfigUpdatedAt||0)>=(r.tabConfigUpdatedAt||0))?l.tabFolders||[]:r.tabFolders||[],
    tabConfigUpdatedAt:Math.max(l.tabConfigUpdatedAt||0,r.tabConfigUpdatedAt||0),
    refs:[...refMap.values()],
    promos:[...promoMap.values()],
    promoProducts:[...ppMap.values()],
    priceTables:[...ptMap.values()],
    promoDefaults:((l.promoDefaults?.updatedAt||0)>=(r.promoDefaults?.updatedAt||0)?l.promoDefaults:r.promoDefaults)||null,
    refCats:((l.updatedAt||0)>=(r.updatedAt||0)?l.refCats:r.refCats)||["디자인","마케팅","경쟁사","콘텐츠"],
    stockData:(()=>{
      const mergeStockArr=(rArr,lArr,rOrderTs,lOrderTs)=>{
        const m=new Map();
        [...(rArr||[]),...(lArr||[])].forEach((it)=>{
          const p=m.get(it.id);
          const itKey=it.updatedAt||(it.date?new Date(it.date).getTime():0);
          const pKey=p?(p.updatedAt||(p.date?new Date(p.date).getTime():0)):-1;
          if(!p||itKey>=pKey)m.set(it.id,it);
        });
        // 순서는 값 최신순과 별개로, 더 최근에 순서가 바뀐 쪽을 따라감
        const orderTemplate=(lOrderTs||0)>=(rOrderTs||0)?(lArr||[]):(rArr||[]);
        const ordered=orderTemplate.map((it)=>m.get(it.id)).filter(Boolean);
        const orderedIds=new Set(orderTemplate.map((it)=>it.id));
        const rest=[...m.values()].filter((it)=>!orderedIds.has(it.id));
        return [...ordered,...rest];
      };
      return {
        naver:mergeStockArr(r.stockData?.naver,l.stockData?.naver,r.stockOrderTs?.naver,l.stockOrderTs?.naver),
        coupang:mergeStockArr(r.stockData?.coupang,l.stockData?.coupang,r.stockOrderTs?.coupang,l.stockOrderTs?.coupang),
      };
    })(),
    stockOrderTs:{
      naver:Math.max(l.stockOrderTs?.naver||0,r.stockOrderTs?.naver||0),
      coupang:Math.max(l.stockOrderTs?.coupang||0,r.stockOrderTs?.coupang||0),
    },
    stockSafe:{...(r.stockSafe||{}),...(l.stockSafe||{})},
    reorderRequests:[...roMap.values()],
    inboundPlans:[...inbMap.values()],
    cafe24_schedules:[...c24Map.values()],
    cafe24_schedules_kualo:[...c24kMap.values()],
    cafe24_token_data_kualo:((l.cafe24_token_data_kualo?.expiry||0)>=(r.cafe24_token_data_kualo?.expiry||0)?l.cafe24_token_data_kualo:r.cafe24_token_data_kualo)||{},
    cafe24_token_data:((l.cafe24_token_data?.expiry||0)>=(r.cafe24_token_data?.expiry||0)?l.cafe24_token_data:r.cafe24_token_data)||{},
    notifications:[...notifMap.values()],
    edProducts:((l.edUpdatedAt||0)>=(r.edUpdatedAt||0))?l.edProducts||{보틀:[],대용량:[],파우치:[]}:r.edProducts||{보틀:[],대용량:[],파우치:[]},
    edMasterImages:((l.edUpdatedAt||0)>=(r.edUpdatedAt||0))?l.edMasterImages||{보틀:[],대용량:[],파우치:[]}:r.edMasterImages||{보틀:[],대용량:[],파우치:[]},
    edSavedSummaries:((l.edUpdatedAt||0)>=(r.edUpdatedAt||0))?l.edSavedSummaries||[]:r.edSavedSummaries||[],
    edUpdatedAt:Math.max(l.edUpdatedAt||0,r.edUpdatedAt||0),
    updatedAt:Date.now() };
}

const CSS = `
@import url('https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css');

.wb{
  --grad:#F4F5F7;
  --col:#EBECF0; --card:#FFFFFF;
  --ink:#172B4D; --ink2:#44546F; --ink3:#626F86;
  --line:#DFE1E6; --line2:#C1C7D0;
  --pri:#0C66E4; --pri-d:#0055CC;
  --ok:#1F845A; --danger:#C9372C; --warn:#B65C02;
  --sans:'Pretendard',-apple-system,BlinkMacSystemFont,system-ui,sans-serif;
  --mono:ui-monospace,SFMono-Regular,Menlo,monospace;
  --r:10px; --sh:0 1px 1px rgba(9,30,66,.25),0 0 1px rgba(9,30,66,.13);
  --sh2:0 8px 16px -4px rgba(9,30,66,.25),0 0 1px rgba(9,30,66,.31);
  background:var(--grad); background-attachment:fixed;
  color:var(--ink); font-family:var(--sans); font-size:15px;
  min-height:100vh; padding:0 0 60px; box-sizing:border-box;
}
.wb *,.wb *::before,.wb *::after{box-sizing:border-box;}
.wb button{font-family:inherit;cursor:pointer;border:none;background:none;}
.wb input,.wb select,.wb textarea{font-family:inherit;}
.wb p,.wb h1,.wb h2,.wb h3,.wb h4{margin:0;}
.spacer{flex:1;}
.wb ::selection{background:#B3D4FF;}

/* ── 상단 바 ── */
.topbar{background:#fff;border-bottom:1px solid #DFE1E6;padding:12px 20px;display:flex;align-items:center;gap:14px;flex-wrap:wrap;}
.brand{font-size:19px;font-weight:800;color:var(--ink);letter-spacing:-.02em;display:flex;align-items:center;gap:8px;}
.brand .logo{width:26px;height:26px;border-radius:6px;background:#fff;color:#6E5AE6;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:900;}
.who{display:inline-flex;align-items:center;gap:8px;background:#EBECF0;color:var(--ink2);padding:6px 12px;border-radius:20px;font-size:13.5px;font-weight:600;}
.who:hover{background:#DFE1E6;}
.who .av{width:24px;height:24px;border-radius:50%;background:#fff;color:#6E5AE6;font-size:12px;font-weight:800;display:flex;align-items:center;justify-content:center;}
.who .role{font-size:11px;opacity:.85;font-weight:500;}
.save{font-size:12.5px;color:var(--ink3);display:inline-flex;align-items:center;gap:6px;}
.dot{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.5);}
.dot.on{background:#57D9A3;} .dot.err{background:#FF8F73;}
.ghostw{background:#EBECF0;color:var(--ink2);padding:6px 12px;border-radius:6px;font-size:13px;font-weight:600;}
.ghostw:hover{background:#DFE1E6;}

/* ── 탭 ── */
.tabs{display:flex;gap:4px;padding:12px 20px 0;flex-wrap:wrap;}
.tab{padding:8px 16px;border-radius:8px 8px 0 0;font-size:14px;font-weight:600;color:var(--ink3);}
.tab:hover{background:#DFE1E6;color:var(--ink);}
.tab.sel{background:#fff;color:var(--ink);}
.tab em{font-style:normal;font-size:12px;margin-left:6px;background:#DFE1E6;padding:1px 7px;border-radius:10px;}
.tab.sel em{background:#DFE1E6;color:var(--ink2);}

.page{background:#F7F8F9;border-radius:0 12px 12px 12px;margin:0 16px;padding:18px;min-height:60vh;}

/* ── 지표 ── */
.todobox{background:var(--card);border-radius:var(--r);box-shadow:var(--sh);padding:14px 16px;margin-bottom:14px;}
.todohd{font-weight:800;font-size:15px;margin-bottom:8px;} .todohd em{font-style:normal;color:var(--ink3);font-size:12px;margin-left:6px;font-weight:600;}
.todorow{display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--line);}
.todorow input{width:auto;} .todotx{flex:1;font-size:14px;} .todotx small{color:var(--ink3);font-size:11px;}
.todorow.done .todotx{text-decoration:line-through;color:var(--ink3);}
.todox{background:none;border:none;color:var(--ink3);cursor:pointer;font-size:16px;}
.todoin{width:100%;margin-top:8px;}
.tdbadge{background:#0C66E4;color:#fff;border-radius:4px;padding:1px 6px;font-size:10.5px;font-weight:800;margin-right:4px;}
.todotog{float:right;font-size:12px;color:var(--ink3);font-weight:600;}
.todoitem{border-bottom:1px solid var(--line);} .todoitem.dragging{opacity:.4;} .todoitem .todorow{border-bottom:none;cursor:grab;}
.todorank{width:22px;height:22px;border-radius:50%;background:#0C66E4;color:#fff;font-size:12px;font-weight:800;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.todopr{color:var(--warn)!important;font-weight:700;}
.wb .todoexp{background:#EBECF0;border-radius:6px;padding:2px 8px;font-size:12px;font-weight:600;color:var(--ink2);}
.todocks{padding:2px 0 8px 34px;display:flex;flex-direction:column;gap:5px;} .todock{display:flex;align-items:center;gap:8px;font-size:13.5px;} .todock input{width:auto;}
.todobox.over{outline:2px dashed #0C66E4;background:#EEF4FF;}
.metrics{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-bottom:14px;}
.metric{background:var(--card);border-radius:var(--r);box-shadow:var(--sh);padding:12px 14px;text-align:left;}
.metric.cl:hover{box-shadow:var(--sh2);transform:translateY(-1px);}
.metric .k{font-size:12px;font-weight:600;color:var(--ink3);display:block;margin-bottom:5px;}
.metric .v{font-size:26px;font-weight:800;line-height:1;letter-spacing:-.02em;}
.metric .v.al{color:var(--danger);} .metric .v.wa{color:var(--warn);}

.strip{display:flex;height:10px;border-radius:6px;overflow:hidden;background:#DFE1E6;margin-bottom:9px;}
.strip i{display:block;height:100%;}
.legend{display:flex;flex-wrap:wrap;gap:8px 14px;margin-bottom:16px;}
.leg{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--ink2);font-weight:500;}
.leg b{width:9px;height:9px;border-radius:3px;}

/* ── 툴바 ── */
.tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding-bottom:14px;margin-bottom:16px;border-bottom:2px solid var(--line);}
.inp,.sel{background:var(--card);border:1px solid var(--line2);color:var(--ink);padding:7px 11px;font-size:14px;border-radius:6px;}
.inp:focus,.sel:focus{outline:2px solid var(--pri);outline-offset:-1px;border-color:var(--pri);}
.inp::placeholder{color:var(--ink3);}
.chip{background:var(--card);border:1px solid var(--line2);color:var(--ink2);padding:6px 12px;font-size:13.5px;font-weight:600;border-radius:20px;display:inline-flex;align-items:center;gap:7px;}
.chip:hover{border-color:var(--ink3);}
.chip b{width:9px;height:9px;border-radius:3px;}
.chip.sel{background:var(--pri);color:#fff;border-color:var(--pri);}
.chip.tog.sel{background:var(--ok);border-color:var(--ok);}
.chip.back{background:var(--ink2);color:#fff;border-color:var(--ink2);}
.btn{background:#0C66E4;color:#fff;padding:8px 16px;font-size:14px;font-weight:700;border-radius:6px;}
.btn:hover{background:#0055CC;}
.btn:disabled{opacity:.4;cursor:default;}
.btn.ghost{background:#EBECF0;color:var(--ink2);font-weight:600;}
.btn.ghost:hover{background:#DFE1E6;}
.btn.warn{background:var(--danger);}

/* ── 보드 ── */
.board{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:12px;align-items:start;}
.colwrap{background:var(--col);border-radius:12px;padding:10px;}
.colhead{display:flex;align-items:center;justify-content:space-between;padding:2px 6px 10px;}
.colhead span{font-size:14.5px;font-weight:700;letter-spacing:-.01em;}
.colhead em{font-style:normal;font-size:12.5px;color:var(--ink3);background:#DFE1E6;padding:1px 8px;border-radius:10px;font-weight:600;}
.colbody{display:flex;flex-direction:column;gap:8px;min-height:60px;}
.colbody.over{background:#D0D4DB;border-radius:8px;outline:2px dashed var(--pri);}

/* ── 카드 ── */
.card{position:relative;background:var(--card);border-radius:8px;box-shadow:var(--sh);padding:9px 11px 10px;cursor:pointer;}
.card:hover{box-shadow:var(--sh2);}
.card.late{box-shadow:0 0 0 2px #FF8F73,var(--sh);}
.card.drag{opacity:.4;transform:rotate(2deg);}
.clabel{height:8px;border-radius:4px;margin-bottom:8px;}
.cmeta{display:flex;align-items:center;gap:6px;margin-bottom:6px;font-size:11.5px;color:var(--ink3);flex-wrap:wrap;font-weight:600;}
.cmeta .ch{color:var(--ch);font-weight:700;}
.ctitle{font-size:16px;font-weight:700;line-height:1.45;margin-bottom:9px;word-break:keep-all;color:var(--ink);}
.ctags{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:8px;}
.tag{font-size:11.5px;font-weight:600;background:#E9F2FF;color:#0055CC;padding:2px 8px;border-radius:4px;display:inline-flex;align-items:center;}
.cbar{height:6px;background:#DFE1E6;border-radius:3px;margin-bottom:8px;overflow:hidden;}
.cbar i{display:block;height:100%;background:var(--ok);border-radius:3px;}
.cfoot{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--ink2);font-weight:500;}
.avm{display:none;}
.ownerchip{background:#E9F2FF;color:#0055CC;font-size:12px;font-weight:700;padding:3px 10px;border-radius:10px;white-space:nowrap;}
.ownerchip.me{background:#F1E9FF;color:#6B3FA0;}
.due{display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:4px;background:#EBECF0;font-size:11.5px;font-weight:600;}
.due.late{background:#FFECEB;color:var(--danger);}
.due.soon{background:#FFF7D6;color:var(--warn);}
.pri{font-size:11px;font-weight:700;padding:2px 7px;border-radius:4px;background:#EBECF0;color:var(--ink2);}
.pri.high{background:#FFECEB;color:var(--danger);}
.pri.urgent{background:#CA3521;color:#fff;animation:urgentPulse 1.8s ease-in-out infinite;}
@keyframes urgentPulse{0%,100%{opacity:1;}50%{opacity:.7;}}
.card.urgent{border:2px solid #CA3521;box-shadow:0 0 0 2px rgba(202,53,33,.18),var(--sh);}
.card.high{border-left:3px solid #CA3521;}
.card.low{opacity:.85;}
.wb .pinbtn{position:absolute;top:6px;right:6px;background:none;border:none;cursor:pointer;font-size:13px;opacity:.25;padding:2px;filter:grayscale(1);}
.wb .pinbtn:hover{opacity:.7;} .wb .pinbtn.on{opacity:1;filter:none;}
.card.today{border:2px solid #F5A623;box-shadow:0 0 0 3px rgba(245,166,35,.25),var(--sh);}
.card.late{border:3px solid #CA3521;box-shadow:0 0 0 4px rgba(202,53,33,.3),var(--sh);background:#FFF5F3;}
.wb .ckpill.over{outline:2px dashed #0C66E4;background:#EEF4FF;}
.icons{display:inline-flex;gap:8px;color:var(--ink3);font-size:11.5px;font-weight:600;}
.empty{border:2px dashed var(--line2);border-radius:8px;padding:16px 10px;text-align:center;font-size:13px;color:var(--ink3);font-weight:500;}
.addbtn{width:100%;background:transparent;color:var(--ink2);padding:8px;font-size:13.5px;font-weight:600;border-radius:6px;text-align:left;}
.addbtn:hover{background:#DFE1E6;}

/* ── 표 ── */
.tbl{width:100%;border-collapse:separate;border-spacing:0;background:var(--card);border-radius:var(--r);box-shadow:var(--sh);font-size:14px;overflow:hidden;}
.tbl th{font-size:12px;font-weight:700;color:var(--ink3);text-align:left;padding:11px 14px;background:#F1F2F4;border-bottom:1px solid var(--line);white-space:nowrap;}
.tbl td{padding:11px 14px;border-bottom:1px solid var(--line);vertical-align:middle;}
.tbl tr:last-child td{border-bottom:none;}
.tbl tr.cl:hover{background:#F7F8F9;cursor:pointer;}
.m{font-size:13px;color:var(--ink2);white-space:nowrap;font-weight:500;}
.chdot{display:inline-flex;align-items:center;gap:7px;}
.chdot b{width:10px;height:10px;border-radius:3px;}

/* ── 이력 ── */
.logrow{display:grid;grid-template-columns:130px 90px 1fr;gap:12px;padding:11px 14px;background:var(--card);border-bottom:1px solid var(--line);font-size:14px;align-items:baseline;}
.logrow:first-of-type{border-radius:var(--r) var(--r) 0 0;}
.logrow .t{font-size:12px;color:var(--ink3);font-weight:500;}
.logrow .w{font-size:12.5px;color:var(--ink2);font-weight:700;}

/* ── 패널 ── */
.panel{background:var(--card);border-radius:var(--r);box-shadow:var(--sh);padding:20px;margin-bottom:14px;}
.panel h3{font-size:16px;font-weight:800;margin-bottom:5px;letter-spacing:-.01em;}
.sub{font-size:13px;color:var(--ink3);line-height:1.65;margin-bottom:16px;}
.mrow{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line);}

/* ── 모달 ── */
.mask{position:fixed;inset:0;background:rgba(9,30,66,.54);display:flex;align-items:center;justify-content:center;padding:40px 20px;overflow-y:auto;z-index:50;}
.mask:has(>.modal.promo){padding:10px;}
.modal{background:var(--card);border-radius:12px;box-shadow:var(--sh2);width:100%;max-width:580px;padding:0;display:flex;flex-direction:column;max-height:90vh;}
.modal-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:20px 24px;border-bottom:1px solid var(--line);}
.modal-head h3{margin:0;font-size:17px;font-weight:800;letter-spacing:-.02em;}
.modal-head .x{background:none;border:none;cursor:pointer;color:var(--ink3);font-size:28px;line-height:1;padding:0;width:32px;height:32px;flex-shrink:0;display:flex;align-items:center;justify-content:center;border-radius:8px;}
.modal-head .x:hover{background:var(--bg);color:var(--danger);}
.modal h2{font-size:19px;font-weight:800;margin:0;padding:24px 28px 18px;border-bottom:1px solid var(--line);letter-spacing:-.02em;}
.modal-body{flex:1;overflow-y:auto;padding:24px 28px;}
.modal-foot{padding:18px 28px;border-top:1px solid var(--line);display:flex;gap:8px;align-items:center;}
.modal.sm{max-width:520px;}
.modal.sm h2{padding:36px 40px 16px;font-size:22px;text-align:center;border-bottom:none;}
.modal.sm .modal-body{padding:0 40px 8px;text-align:center;font-size:15px;color:var(--ink2);line-height:1.8;}
.modal.sm .modal-body .fld{text-align:left;}
.modal.sm .modal-foot{padding:24px 40px 36px;justify-content:center;gap:12px;}
.modal.sm .modal-foot .spacer{display:none;}
.modal.sm p{padding:0 40px;margin:0 0 4px;}
.modal.sm .mfoot{padding:20px 40px 32px;margin-top:8px;justify-content:center;gap:12px;border-top:1px solid var(--line);}
.modal.sm .mfoot .spacer{display:none;}
.fld{margin-bottom:14px;}
.fld label{display:block;font-size:12.5px;font-weight:700;color:var(--ink3);margin-bottom:6px;}
.fld input,.fld select,.fld textarea{width:100%;background:#F7F8F9;border:1px solid var(--line2);border-radius:6px;padding:9px 11px;font-size:14.5px;color:var(--ink);}
.fld input:focus,.fld select:focus,.fld textarea:focus{outline:2px solid var(--pri);outline-offset:-1px;background:#fff;}
.fld textarea{resize:vertical;min-height:72px;line-height:1.55;}
.r2{display:grid;grid-template-columns:1fr 1fr;gap:11px;}
.r3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:11px;}
.mfoot{display:flex;gap:8px;align-items:center;margin-top:20px;padding-top:16px;border-top:1px solid var(--line);}
.del{color:var(--danger);font-size:13.5px;font-weight:600;padding:8px 0;}

.sect{border-top:1px solid var(--line);margin-top:18px;padding-top:15px;}
.sect h4{font-size:12.5px;font-weight:700;color:var(--ink3);margin-bottom:10px;}
.item{display:flex;align-items:center;gap:10px;padding:6px 0;font-size:14px;}
.item .x{color:var(--ink3);font-size:16px;padding:0 4px;line-height:1;}
.item .x:hover{color:var(--danger);}
.item a{color:var(--pri);text-decoration:none;word-break:break-all;font-weight:500;}
.item a:hover{text-decoration:underline;}
.addrow{display:flex;gap:7px;margin-top:8px;}
.addrow input{flex:1;background:#F7F8F9;border:1px solid var(--line2);border-radius:6px;padding:8px 10px;font-size:14px;}
.hinput{flex:1;background:#F7F8F9;border:1px solid var(--line2);border-radius:6px;padding:8px 10px;font-size:14px;font-family:inherit;resize:vertical;min-height:38px;max-height:160px;line-height:1.5;}
.modal.mly{max-width:760px;}
.modal.promo{max-width:none;width:99vw;max-height:97vh;}
.modal.promo.full{max-width:100vw;width:100vw;max-height:100vh;height:100vh;border-radius:0;}
.modal.promo .modal-body{padding:22px 32px 28px;}
.modal.promo.full .modal-body{padding:22px 40px 28px;}
.modal.promo .pres,.modal.promo .pbreak{font-size:14px;}
.modal.promo h2{display:flex;align-items:center;gap:10px;padding:18px 28px 16px;}
.modal.promo .itbl{min-width:0;}
.modal.promo .itbl input{min-width:56px;}
@media(min-width:1100px){.modal.promo .fld textarea{min-height:60px;}}
.inp-auto{background:#E9F2FF!important;border-color:#B3D4FF!important;color:#0055CC;font-weight:700;}
.inp-auto::placeholder{color:#0C66E4;opacity:.85;font-weight:700;}
.inp-ov{background:#FFF7D6!important;border-color:#F0B429!important;font-weight:800;color:#7A4100;}
.plegend{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--ink3);margin:0 0 12px;}
.plegend i{width:13px;height:13px;border-radius:3px;display:inline-block;margin-right:5px;vertical-align:-2px;}
.lg-in{background:#F7F8F9;border:1px solid var(--line2);}
.lg-au{background:#E9F2FF;border:1px solid #B3D4FF;}
.lg-ov{background:#FFF7D6;border:1px solid #F0B429;}
.modal.promo .modal-body{background:#F4F5F7;}
.modal.promo .psec{font-size:15.5px;font-weight:800;margin:24px 0 14px;padding:11px 16px;border-top:0;border-left:5px solid #0C66E4;background:#fff;border-radius:8px;box-shadow:0 1px 2px rgba(9,30,66,.08);letter-spacing:-.02em;}
.modal.promo .psec:first-child{margin-top:0;}
.modal.promo>.modal-body>.fld,.modal.promo .plegend{background:#fff;border-radius:10px;padding:14px 16px;box-shadow:0 1px 2px rgba(9,30,66,.08);}
.modal.promo>.modal-body>div[style*="grid"]{background:#fff;border-radius:10px;padding:14px 16px 2px;box-shadow:0 1px 2px rgba(9,30,66,.08);margin-bottom:12px;}
.modal.promo .plegend{padding:9px 16px;}
.pbox>label{font-size:14px!important;font-weight:800!important;color:var(--ink)!important;display:flex!important;align-items:center;gap:7px;flex-wrap:wrap;padding-bottom:9px;margin-bottom:12px;border-bottom:1px solid var(--line);}
.pb-ic{font-size:15px;}
.pbox .pchk-row input[type=text],.pbox .pchk-row input:not([type]){background:#fff;border:1px solid var(--line2);}
.pbox .pchk-row{padding:3px 0;border-radius:6px;}
.pbox .pchk-row:hover{background:#F7F8F9;}
.rt-row input[list]{background:#E9F2FF!important;border:1px solid #B3D4FF!important;border-radius:14px!important;text-align:center;padding:7px 8px!important;}
.rt.sub .rt-row input[list]{background:#FFF4E5!important;border-color:#FFD9A6!important;}
.rt-row textarea{background:#fff!important;}
.modal.promo .psec:first-child{margin-top:0;}
.modal.promo .fld{margin-bottom:12px;}
.modal.promo .fld label{font-size:12px;}
.itbl tbody tr:nth-child(even){background:#FAFBFC;}
.itbl tbody tr:hover{background:#F4F8FF;}
.itbl th{position:sticky;top:0;z-index:2;border-bottom:2px solid var(--line);}
.itbl td:first-child,.itbl th:first-child{position:sticky;left:0;background:#fff;z-index:1;box-shadow:1px 0 0 var(--line);}
.itbl th:first-child{z-index:3;background:#F1F2F4;}
.itbl tbody tr:nth-child(even) td:first-child{background:#FAFBFC;}
.pfull{margin-left:auto;background:#EBECF0;border:none;border-radius:6px;padding:6px 12px;font-size:13px;font-weight:700;color:var(--ink2);cursor:pointer;}
.pfull:hover{background:#DFE1E6;}
.itbl{border-collapse:collapse;font-size:13px;width:100%;min-width:760px;}
.itbl th{background:#F1F2F4;padding:6px 6px;font-size:12px;text-align:center;white-space:nowrap;}
.itbl td{padding:4px 3px;}
.itbl input{width:100%;min-width:62px;background:#F7F8F9;border:1px solid var(--line2);border-radius:6px;padding:6px 7px;font-size:13px;}
.itbl td.calc{text-align:right;font-weight:700;background:#F1F2F4;padding:4px 8px;white-space:nowrap;}
.poverall{border:1px solid var(--line);border-radius:12px;padding:14px 18px 18px;margin-bottom:16px;background:var(--card);}
.poh{display:flex;align-items:center;gap:8px;cursor:pointer;margin-bottom:12px;}
.poh>b{font-size:15px;}
.pohs{margin-left:auto;font-size:13px;color:var(--ink3);}
.psum{display:flex;flex-wrap:wrap;gap:8px;}
.psum i{display:block;font-style:normal;font-size:11px;color:var(--ink3);margin-top:2px;}
.pbreak{display:flex;flex-wrap:wrap;gap:6px;align-items:stretch;}
.pbreak>div{flex:1;min-width:92px;background:#F7F8F9;border:1px solid var(--line);border-radius:8px;padding:8px 11px;}
.pbreak.crm{margin-bottom:6px;}
.pbreak.crm>div{background:#E9F2FF;min-width:84px;}
.pbreak.crm span{white-space:normal;}
.pbreak>div.hi{background:#FFF7D6;}
.pbreak>div.pf{background:#E3FCEF;min-width:120px;}
.pbreak span{display:block;font-size:11.5px;color:var(--ink3);}
.pbreak b{font-size:15px;font-weight:800;}
.pbreak i{display:block;font-style:normal;font-size:11px;color:var(--ink3);}
.pcost{display:flex;flex-direction:column;gap:6px;}
.pcost-row{display:flex;gap:8px;align-items:center;}
.pcost-row input{background:#F7F8F9;border:1px solid var(--line2);border-radius:6px;padding:7px 10px;font-size:14px;}
.pcost-row input:first-child{flex:1;}
.pcost-row input:nth-child(2){width:150px;text-align:right;}
.pchk{display:flex;flex-direction:column;gap:6px;}
.pchk label{display:flex;gap:9px;align-items:flex-start;font-size:14.5px;cursor:pointer;line-height:1.5;}
.pchk label input{width:17px;height:17px;flex:none;margin-top:2px;}
.pchk label.on span{text-decoration:line-through;color:var(--ink3);}
.pchk-row{display:flex;gap:8px;align-items:center;}
.pchk-row input[type=checkbox]{width:17px;height:17px;flex:none;}
.pchk-row input[type=text],.pchk-row input:not([type]){flex:1;background:#F7F8F9;border:1px solid var(--line2);border-radius:6px;padding:7px 10px;font-size:14px;}
.pbars{display:flex;flex-direction:column;gap:7px;}
.pbar-row{display:flex;align-items:center;gap:10px;font-size:13px;}
.pbn{flex:none;width:150px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.pbt{flex:1;min-width:80px;height:16px;background:#EBECF0;border-radius:8px;overflow:hidden;}
.pbt>div{height:100%;background:#0C66E4;border-radius:8px;}
.pbv{flex:none;width:190px;text-align:right;color:var(--ink3);}
@media(max-width:720px){.pbn{width:100px}.pbv{width:130px;font-size:12px}}
.psum>div{flex:1;min-width:110px;background:#F1F2F4;border-radius:10px;padding:10px 14px;}
.psum span{display:block;font-size:12px;color:var(--ink3);margin-bottom:2px;}
.psum b{font-size:17px;font-weight:800;}
.pcards{display:flex;flex-direction:column;gap:14px;}
.pcard{border:1px solid var(--line);border-radius:12px;background:var(--card);transition:box-shadow .15s;overflow:hidden;}
.pcard.open{box-shadow:0 3px 14px rgba(0,0,0,.08);border-color:#B3D4FF;}
.pcard .phead{padding:14px 18px;cursor:pointer;align-items:center;justify-content:flex-start;}
.pcard .phead:hover{background:#F7F8F9;}
.pchev{color:var(--ink3);font-size:14px;width:14px;}
.pcard .pdate{margin:0 0 0 auto;white-space:nowrap;}
.pbody{padding:2px 22px 20px;border-top:1px solid var(--line);}
.pbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:13.5px;color:var(--ink2);padding:12px 0 14px;}
.pbc{display:inline-flex;align-items:baseline;gap:7px;background:#fff;border:1px solid var(--line);border-radius:8px;padding:6px 12px;}
.pbc em{font-style:normal;font-size:11.5px;color:var(--ink3);font-weight:700;}
.pbc b{font-size:14px;font-weight:800;}
.pbody{background:#F4F5F7;margin:0 -22px -20px;padding:2px 22px 20px;}
.pcard.open .phead{background:#fff;border-bottom:1px solid var(--line);}
.psc{background:#fff;border-radius:10px;padding:14px 16px;box-shadow:0 1px 2px rgba(9,30,66,.07);margin-top:12px;}
.psc h4{margin:0 0 12px;}
.rt-l{display:inline-block;background:#E9F2FF;color:#0055CC;border-radius:12px;padding:3px 11px;font-size:12.5px;font-weight:800;min-width:78px;text-align:center;}
.rt.sub>.rt-row>.rt-l{background:#FFF4E5;color:#9E4C00;}
.rt-row{align-items:center;padding:3px 0;}
.rt-row p{color:var(--ink);}
.pmemo{background:#F7F8F9;border-left:3px solid var(--line2);}
.psc{margin-top:16px;}
.psc h4{margin:0 0 10px;font-size:13px;font-weight:800;color:#0C66E4;letter-spacing:-.01em;padding-bottom:6px;border-bottom:2px solid #E9F2FF;}
.rt{margin-bottom:9px;}
.rt-row{display:flex;gap:12px;align-items:baseline;}
.rt-l{flex:none;min-width:84px;font-size:12.5px;font-weight:700;color:var(--ink3);}
.rt-l.grp{font-size:14px;font-weight:800;color:var(--ink);}
.rt-row p{margin:0;font-size:14.5px;line-height:1.6;white-space:pre-line;}
.rt-kids{margin:6px 0 0 6px;padding-left:14px;border-left:2px solid var(--line);}
.rt-chk{font-size:14px;margin:3px 0;}
.rtbl{border-collapse:collapse;font-size:13.5px;width:100%;min-width:640px;}
.rtbl th{background:#F1F2F4;padding:7px 10px;font-size:12px;text-align:right;}
.rtbl td{padding:8px 10px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap;}
.rtbl th:first-child,.rtbl td.l{text-align:left;}
.pmemo{margin:10px 0 0;font-size:14px;line-height:1.6;white-space:pre-line;background:#F7F8F9;border-radius:8px;padding:9px 12px;}

.pcard:hover{box-shadow:0 3px 14px rgba(0,0,0,.1);}
.phead{display:flex;justify-content:space-between;gap:12px;align-items:flex-start;}
.pname{font-size:17px;font-weight:800;display:flex;align-items:center;gap:8px;flex-wrap:wrap;}
.pch{font-size:12px;font-weight:700;background:#E9F2FF;color:#0C66E4;border-radius:10px;padding:2px 9px;}
.pst{font-size:12px;font-weight:700;background:#EBECF0;color:var(--ink3);border-radius:10px;padding:2px 9px;}
.pst.on{background:#DFFCF0;color:#1F845A;}
.pdate{font-size:13px;color:var(--ink3);margin-top:4px;}
.pprofit{text-align:right;}
.pprofit span{display:block;font-size:12px;color:var(--ink3);}
.pprofit b{font-size:20px;font-weight:800;}
.pplan{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px 20px;margin-top:14px;padding-top:14px;border-top:1px solid var(--line);}
.pplan span{display:block;font-size:12px;font-weight:700;color:var(--ink3);margin-bottom:3px;}
.pplan p{margin:0;font-size:14px;line-height:1.55;white-space:pre-line;}
.pkpis{margin-top:14px;padding-top:14px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:10px;}
.pgrp{display:flex;flex-wrap:wrap;gap:8px;align-items:stretch;}
.pgrp em{font-style:normal;font-size:12px;font-weight:800;color:#0C66E4;width:64px;align-self:center;}
.pk{background:#F7F8F9;border-radius:8px;padding:8px 12px;min-width:92px;}
.pk span{display:block;font-size:11.5px;color:var(--ink3);}
.pk b{font-size:15px;font-weight:800;}
.pnote{margin-top:12px;font-size:13.5px;color:var(--ink2);background:#FFF7D6;border-radius:8px;padding:8px 12px;white-space:pre-line;}
.psec{font-size:13.5px;font-weight:800;margin:18px 0 12px;padding-top:14px;border-top:1px solid var(--line);}
.psec:first-child{margin-top:0;padding-top:0;border-top:0;}
.pres{display:flex;flex-wrap:wrap;gap:6px 16px;background:#F1F2F4;border-radius:8px;padding:12px 14px;font-size:13.5px;}
.ptbl{border-collapse:collapse;font-size:13px;white-space:nowrap;width:100%;}
.ptbl th{background:#F1F2F4;padding:8px 10px;font-size:12px;text-align:right;border-bottom:1px solid var(--line);}
.ptbl td{padding:9px 10px;border-bottom:1px solid var(--line);text-align:right;}
.ptbl td.l{text-align:left;max-width:220px;overflow:hidden;text-overflow:ellipsis;}
.ptbl th:nth-child(-n+8),.ptbl td:nth-child(-n+8),.ptbl th:last-child{text-align:left;}
.ptbl tbody tr{cursor:pointer;}
.ptbl tbody tr:hover{background:#F7F8F9;}
.ptbl tfoot td{font-weight:800;background:#FAFBFC;}
.mly .hinput{min-height:140px;max-height:480px;}
.mly .fld textarea{min-height:140px;}
.addrow button{background:var(--pri);color:#fff;padding:8px 14px;font-size:13.5px;font-weight:600;border-radius:6px;}
.cmt{border-left:3px solid var(--line2);padding:5px 0 5px 11px;margin-bottom:10px;}
.cmt .ch2{font-size:12px;color:var(--ink3);margin-bottom:4px;font-weight:500;}
.cmt .ch2 b{color:var(--ink2);font-weight:700;}
.cmt p{font-size:14px;line-height:1.55;white-space:pre-wrap;word-break:break-word;}
.hint{font-size:13px;color:var(--ink3);}

/* ── 진행률 ── */
.prow{display:flex;align-items:center;gap:8px;}
.ppct{font-size:18px;font-weight:800;color:var(--ok);min-width:44px;letter-spacing:-.02em;text-align:right;}
.prange{flex:1;-webkit-appearance:none;appearance:none;width:100%;height:6px;background:transparent;outline:none;padding:0;margin:0;box-sizing:border-box;display:block;}
.prange::-webkit-slider-runnable-track{-webkit-appearance:none;width:100%;height:6px;background:#DFE1E6;border-radius:4px;border:none;}
.prange::-moz-range-track{width:100%;height:6px;background:#DFE1E6;border-radius:4px;border:none;}
.prange::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#fff;border:3px solid var(--ok);cursor:pointer;box-shadow:var(--sh);margin-top:-6px;}
.prange::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:#fff;border:3px solid var(--ok);cursor:pointer;box-sizing:border-box;}
.prange::-moz-range-progress{background:transparent;height:6px;border-radius:4px;}
.pticks{display:flex;justify-content:space-between;font-size:11px;color:var(--ink3);margin-top:4px;font-weight:600;}
.pbadge{font-size:12.5px;font-weight:700;border-radius:20px;padding:5px 12px;background:#EBECF0;color:var(--ink2);white-space:nowrap;}
.pticks{display:flex;justify-content:space-between;font-size:11.5px;color:var(--ink3);margin-top:5px;padding-left:58px;font-weight:600;}

/* ── 반복 업무 ── */
.rwrap{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:14px;align-items:start;}
.wkstrip{display:grid;grid-template-columns:repeat(7,1fr);gap:7px;}
.wkday{background:var(--card);border:2px solid var(--line);border-radius:10px;padding:9px 2px 11px;display:flex;flex-direction:column;align-items:center;gap:5px;}
.wkday:hover{border-color:var(--line2);}
.wkday.sel{border-color:var(--pri);background:#E9F2FF;}
.wkday .dw{font-size:12px;color:var(--ink3);font-weight:600;}
.wkday .dn{font-size:19px;font-weight:800;line-height:1;}
.wkday .dn.td{color:var(--pri);}
.ring{width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;}
.ring i{width:13px;height:13px;border-radius:50%;background:var(--card);display:block;}
.wkday.sel .ring i{background:#E9F2FF;}
.rrow{display:flex;align-items:center;gap:12px;background:var(--card);border-radius:8px;box-shadow:var(--sh);padding:12px 14px;margin-bottom:8px;cursor:pointer;}
.rrow:hover{box-shadow:var(--sh2);}
.rrow.sel{box-shadow:0 0 0 2px var(--pri),var(--sh);}
.rrow.on{background:#E3FCEF;}
.rtitle{font-size:14.5px;font-weight:600;margin-bottom:5px;word-break:keep-all;}
.rrow.on .rtitle{color:var(--ink2);}
.rmeta{display:flex;gap:10px;flex-wrap:wrap;font-size:12px;color:var(--ink3);font-weight:500;}
.rcheck{width:32px;height:32px;border-radius:50%;border:2px solid var(--line2);background:var(--card);color:transparent;font-size:16px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-weight:900;}
.rcheck:hover{border-color:var(--ok);}
.rcheck.on{background:var(--ok);border-color:var(--ok);color:#fff;}
.rcheck:disabled{opacity:.4;cursor:default;}
.rside{position:sticky;top:14px;}
.rstats{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-bottom:16px;}
.rstat{background:#F1F2F4;border-radius:8px;padding:11px 13px;}
.rstat .k{font-size:11.5px;font-weight:600;color:var(--ink3);display:block;margin-bottom:4px;}
.rstat .v{font-size:21px;font-weight:800;line-height:1;letter-spacing:-.02em;}
.calhead{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;}
.calhead span{font-size:14px;font-weight:700;}
.calhead button{background:#EBECF0;border-radius:6px;width:28px;height:28px;font-size:14px;color:var(--ink2);font-weight:700;}
.calhead button:hover{background:#DFE1E6;}
.cal{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;}
.cdw{font-size:11.5px;color:var(--ink3);text-align:center;padding-bottom:4px;font-weight:700;}
.ccell{aspect-ratio:1;border:1px solid var(--line);border-radius:6px;background:var(--card);font-size:12.5px;color:var(--ink2);padding:0;display:flex;align-items:center;justify-content:center;font-weight:600;}
.ccell:hover{border-color:var(--pri);}
.ccell.mute{border:none;background:transparent;}
.ccell.on{background:var(--ok);border-color:var(--ok);color:#fff;font-weight:800;}
.ccell.td{box-shadow:inset 0 0 0 2px var(--warn);}
.ccell.sel{border-color:var(--pri);border-width:2px;}
.iss,.issrow{display:flex;align-items:flex-start;gap:11px;padding:10px 0;border-bottom:1px solid var(--line);}
.issrow{background:var(--card);border-radius:8px;box-shadow:var(--sh);border:none;padding:13px 15px;margin-bottom:8px;align-items:center;}
.iss.done .isstext,.issrow.done .isstext{color:var(--ink3);text-decoration:line-through;}
.issck{width:22px;height:22px;border:2px solid var(--line2);border-radius:5px;background:var(--card);font-size:12px;color:var(--ok);flex-shrink:0;padding:0;display:flex;align-items:center;justify-content:center;font-weight:900;}
.issck:hover{border-color:var(--ok);}
.iss.done .issck,.issrow.done .issck{background:#E3FCEF;border-color:var(--ok);}
.isstext{font-size:14px;line-height:1.5;word-break:break-word;font-weight:500;}
.issmeta{font-size:12px;color:var(--ink3);margin-top:4px;font-weight:500;}
.note{margin-top:28px;font-size:12.5px;color:var(--ink3);line-height:1.75;border-top:1px solid var(--line);padding-top:14px;}

/* ── 채널 트리 ── */
.chnode{border-top:1px solid var(--line);padding-top:6px;margin-top:6px;}
.chsub{padding-left:26px;}
.chsub .mrow{border-top:none;padding:6px 0;}
.subhint{font-size:12px;color:var(--ink3);font-weight:600;}

@media(max-width:1100px){.board{grid-template-columns:repeat(3,minmax(0,1fr));}.metrics{grid-template-columns:repeat(3,1fr);}.rwrap{grid-template-columns:1fr;}.rside{position:static;}}
@media(max-width:680px){.board{grid-template-columns:1fr;}.metrics{grid-template-columns:repeat(2,1fr);}.r3{grid-template-columns:1fr;}.page{margin:0 8px;padding:12px;}}
/* ══ Monday 스타일 테이블 ══ */
.mdtoolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-bottom:14px;margin-bottom:8px;border-bottom:1px solid var(--line);}
.mdsep{width:1px;height:22px;background:var(--line);margin:0 4px;}
.mdlbl{font-size:13px;color:var(--ink3);font-weight:600;}
.mdgroup{margin-bottom:26px;}
.mdghead{display:flex;align-items:center;gap:8px;padding:6px 2px 8px;background:none;}
.mdarrow{font-size:13px;line-height:1;}
.mdgtitle{font-size:16px;font-weight:800;letter-spacing:-.01em;}
.mdgcount{font-size:13px;color:var(--ink3);font-weight:600;}
.mdtblwrap{background:var(--card);border-radius:8px;box-shadow:var(--sh);overflow-x:auto;}
.mdtbl{width:100%;border-collapse:separate;border-spacing:0;font-size:14px;}
.mdtbl th{font-size:13px;font-weight:600;color:var(--ink3);text-align:center;padding:9px 10px;background:#F5F6F8;border-bottom:1px solid var(--line);border-right:1px solid var(--line);white-space:nowrap;}
.mdtbl th:last-child{border-right:none;}
.mdtbl td{padding:0;border-bottom:1px solid var(--line);border-right:1px solid var(--line);height:38px;text-align:center;vertical-align:middle;}
.mdtbl td:last-child{border-right:none;}
.mdtbl tr:last-child td{border-bottom:none;}
.mdspine{width:6px!important;min-width:6px;padding:0!important;background:var(--gc);border-right:none!important;}
.mdtbl thead th.mdspine{background:var(--gc);}
.mdname{position:relative;text-align:left!important;}
.mdname input{width:100%;border:none;background:transparent;padding:8px 30px 8px 12px;font-size:14px;font-weight:600;color:var(--ink);font-family:inherit;}
.mdname input:focus{outline:2px solid var(--pri);outline-offset:-2px;background:#fff;border-radius:4px;}
.mdopen{position:absolute;right:6px;top:50%;transform:translateY(-50%);color:var(--ink3);font-size:13px;opacity:0;padding:2px 4px;}
.mdname:hover .mdopen{opacity:1;}
.mdopen:hover{color:var(--pri);}
.mdplain{width:100%;border:none;background:transparent;padding:8px 9px;font-size:13.5px;color:var(--ink2);font-family:inherit;text-align:center;}
.mdplain:focus{outline:2px solid var(--pri);outline-offset:-2px;background:#fff;border-radius:4px;}
.mdcell{padding:0!important;}
.mdcolorsel{width:100%;height:38px;border:none;background:transparent;color:#fff;font-size:13.5px;font-weight:600;text-align:center;text-align-last:center;font-family:inherit;cursor:pointer;-webkit-appearance:none;appearance:none;}
.mdcolorsel option{color:var(--ink);background:#fff;}
.mdcolorsel:focus{outline:2px solid rgba(255,255,255,.7);outline-offset:-3px;}
.mddue{display:flex;align-items:center;justify-content:center;gap:3px;padding:0 4px;}
.mdwarn{width:16px;height:16px;border-radius:50%;background:#E2445C;color:#fff;font-size:11px;font-weight:900;display:inline-flex;align-items:center;justify-content:center;flex-shrink:0;}
.mdok{color:#00C875;font-size:14px;font-weight:900;flex-shrink:0;}
.mddue input{padding:6px 2px;font-size:12.5px;}
.mdpg{display:flex;align-items:center;gap:7px;padding:0 10px;}
.mdpgbar{flex:1;height:7px;background:#E6E9EF;border-radius:4px;overflow:hidden;}
.mdpgbar i{display:block;height:100%;background:#00C875;border-radius:4px;}
.mdpg span{font-size:12px;color:var(--ink2);font-weight:700;min-width:32px;}
.mdempty{color:var(--ink3);font-size:13px;padding:14px!important;}
.mdaddrow td{height:34px;text-align:left!important;background:#FCFCFD;}
.mdadd{color:var(--ink3);font-size:13.5px;font-weight:600;padding:8px 12px;width:100%;text-align:left;}
.mdadd:hover{color:var(--pri);}
.mdsum td{height:32px;background:#F5F6F8;border-bottom:none;padding:0 8px!important;}
.mdstack{display:flex;height:9px;border-radius:5px;overflow:hidden;background:#E6E9EF;}
.mdstack i{display:block;height:100%;}
.mdrange{font-size:12px;color:var(--ink2);font-weight:600;background:#E6E9EF;border-radius:12px;padding:3px 10px;display:inline-block;}

/* ══ 신규 기능 CSS ══ */
.boardtabs{display:flex;gap:6px;margin-bottom:14px;}
.boardtab{background:var(--card);border:1px solid var(--line2);border-radius:8px;padding:8px 16px;font-size:14px;font-weight:700;color:var(--ink2);display:inline-flex;align-items:center;gap:7px;}
.boardtab:hover{border-color:var(--pri);}
.boardtab.sel{background:var(--pri);color:#fff;border-color:var(--pri);}
.boardtab em{font-style:normal;font-size:12px;background:rgba(0,0,0,.12);padding:1px 7px;border-radius:9px;}
.boardtab.sel em{background:rgba(255,255,255,.25);}
.datefilt{display:inline-flex;align-items:center;gap:6px;}
.datefilt input[type=date]{font-size:13px;padding:6px 8px;}
.rfilters{display:flex;gap:7px;margin-bottom:12px;flex-wrap:wrap;}
.issbtn{border:1px solid var(--line2);background:var(--card);color:var(--ink2);font-size:12.5px;font-weight:700;padding:6px 13px;border-radius:16px;white-space:nowrap;}
.issbtn.active{background:#FFECEB;color:#C9372C;border-color:#F2C0BC;}
.btn-save{background:#0C66E4!important;color:#fff!important;padding:8px 16px;font-size:14px;font-weight:700;border-radius:6px;}
.btn-save:hover{background:#0055CC!important;}
.issbtn:hover{border-color:var(--ink3);}
.fcitem{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:8px;border:1px solid var(--line);margin-bottom:6px;background:var(--bg);}
.fcitem.dragging{opacity:.4;}
.wb .fccheck{width:22px;height:22px;border:2px solid #44546F;border-radius:5px;background:#fff;font-size:11px;color:var(--ok);flex-shrink:0;font-weight:900;display:flex;align-items:center;justify-content:center;}
.wb .fccheck:hover{border-color:var(--ok);background:#F5FBF7;}
.wb .fccheck.on{background:var(--ok);border-color:var(--ok);color:#fff;}
.fccheck:disabled{opacity:.4;}


/* ══ 체크리스트 탭 ══ */
.ckcols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;align-items:start;}
.ckpills{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;}
.wb .ckpill{border:1px solid #C1C7D0;background:#fff;color:#44546F;border-radius:999px;padding:8px 18px;font-size:14px;font-weight:600;cursor:pointer;}
.wb .ckpill:hover{background:#F1F2F4;}
.wb .ckpill.on{background:#0C66E4;border-color:#0C66E4;color:#fff;}
.ckpill em{font-style:normal;margin-left:6px;opacity:.75;font-size:12px;}
.ckcol{background:#EBECF0;border-radius:12px;padding:12px;}
.ckcolhead{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 4px 12px;min-height:44px;}
.ckcoltitle{font-size:15px;font-weight:800;display:inline-flex;align-items:center;gap:8px;letter-spacing:-.01em;}
.ckcoltitle em{font-style:normal;font-size:12.5px;color:var(--ink3);background:#DFE1E6;padding:1px 8px;border-radius:10px;font-weight:700;}
.ckplus{width:30px;height:30px;border-radius:7px;background:#0C66E4!important;color:#fff!important;font-size:19px;font-weight:700;line-height:1;display:flex;align-items:center;justify-content:center;}
.ckplus:hover{background:#0055CC!important;}
.ckclear{font-size:11.5px;color:var(--danger);font-weight:700;padding:0 6px;background:none;}
.ckclear:hover{text-decoration:underline;}
.ckcolbody{display:flex;flex-direction:column;gap:8px;min-height:40px;}
.ckgrp{font-size:12.5px;font-weight:800;color:#0C66E4;margin:10px 2px 2px;padding-bottom:4px;border-bottom:2px solid #0C66E4;display:flex;align-items:center;gap:6px;}
.ckgrp em{font-style:normal;font-weight:700;color:var(--ink3);background:#DFE1E6;border-radius:10px;padding:0 7px;font-size:11.5px;}
.ckempty{text-align:center;font-size:12.5px;color:var(--ink3);padding:20px 8px;}
.ckrow{background:var(--card);border-radius:8px;box-shadow:var(--sh);padding:11px 13px;border:2px solid transparent;}
.ckrow:hover{box-shadow:var(--sh2);}
.ckrow.over{border-color:#E2445C;background:#FFF6F5;}
.ckrow.done{opacity:.6;}
.ckrow[draggable=true]{cursor:grab;}
.ckrow.dragging{opacity:.4;cursor:grabbing;box-shadow:0 0 0 2px var(--pri),var(--sh);}
.ckrowmain{display:flex;align-items:flex-start;gap:11px;}
.wb .ckbox{width:24px;height:24px;border:2px solid #44546F;border-radius:6px;background:#fff;box-shadow:0 1px 2px rgba(9,30,66,.2);font-size:12px;color:var(--ok);flex-shrink:0;font-weight:900;display:flex;align-items:center;justify-content:center;margin-top:1px;}
.ccklist{display:flex;flex-direction:column;gap:4px;}
.ccklist-wrap{margin-bottom:9px;}
.ccktoggle{background:none;border:none;color:var(--ink3);font-size:10.5px;cursor:pointer;padding:0 0 4px;display:block;}
.ccktoggle:hover{color:var(--pri);}
.ccklitem{display:flex;align-items:center;gap:6px;font-size:12px;}
.wb .ccklitem .ckbox.sm{width:15px;height:15px;font-size:9px;border-radius:4px;}
.wb .ckbox:hover{border-color:var(--ok);background:#F5FBF7;}
.wb .ckbox.on{background:var(--ok);border-color:var(--ok);color:#fff;}
.wb .ckbox.sm{width:20px;height:20px;font-size:11px;}
.ckbox:disabled{opacity:.5;}
.cktitle{font-size:15.5px;font-weight:700;line-height:1.4;word-break:keep-all;margin-bottom:4px;}
.ckrow.done .cktitle{text-decoration:line-through;color:var(--ink3);}
.cktitle.red{color:#E2445C;}
.ckmeta{display:flex;gap:5px;flex-wrap:wrap;font-size:12.5px;color:var(--ink3);font-weight:600;}
.ckmeta.red{color:#E2445C;font-weight:800;}
.ckunderline{height:2px;background:linear-gradient(90deg,var(--line2),transparent);border-radius:2px;margin-top:8px;width:70%;}
.ckexp{background:none;color:var(--ink3);font-size:11px;padding:2px 5px;flex-shrink:0;}
.ckexp:hover{color:var(--pri);}
.cksubs{margin-top:10px;padding-top:10px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:7px;padding-left:33px;}
.cksub{display:flex;align-items:center;gap:10px;font-size:14.5px;}
.cksubsubs{margin-left:24px;padding-left:12px;border-left:2px solid var(--line2);display:flex;flex-direction:column;gap:5px;margin-top:5px;margin-bottom:5px;}
.cksubsub{display:flex;align-items:center;gap:7px;font-size:12px;color:var(--ink3);}
@media(max-width:1100px){.ckcols{grid-template-columns:1fr;}}

/* ══ AI 비서 ══ */
.aiwrap{max-width:720px;margin:0 auto;}
.aichat{background:var(--card);border-radius:12px;box-shadow:var(--sh);padding:20px;min-height:360px;max-height:520px;overflow-y:auto;margin-bottom:12px;}
.aiempty{text-align:center;padding:30px 10px;color:var(--ink3);}
.aiempty p{font-size:13.5px;margin-bottom:14px;font-weight:600;}
.aisugg{display:flex;flex-direction:column;gap:8px;max-width:320px;margin:0 auto;}
.aisugg button{background:#F1F2F4;border-radius:8px;padding:9px 14px;font-size:13px;color:var(--ink2);text-align:left;}
.aisugg button:hover{background:#E4E6E9;}
.aimsg{display:flex;margin-bottom:12px;}
.aimsg.user{justify-content:flex-end;}
.aimsg.ai{justify-content:flex-start;}
.aibubble{max-width:78%;padding:10px 14px;border-radius:14px;font-size:14px;line-height:1.55;white-space:pre-wrap;word-break:break-word;}
.aimsg.user .aibubble{background:var(--pri);color:#fff;border-bottom-right-radius:4px;}
.aimsg.ai .aibubble{background:#F1F2F4;color:var(--ink);border-bottom-left-radius:4px;}
.aithink{color:var(--ink3);font-style:italic;}
.aiinput{display:flex;gap:8px;}
.aiinput input{flex:1;background:var(--card);border:1px solid var(--line2);border-radius:8px;padding:11px 14px;font-size:14.5px;}
.aiinput input:focus{outline:2px solid var(--pri);outline-offset:-1px;}

/* ══ 반복업무 3단 구조 ══ */
.ritop{background:var(--card);border-radius:10px;box-shadow:var(--sh);margin-bottom:12px;overflow:hidden;}
.rihead{display:flex;align-items:center;gap:9px;padding:13px 16px;cursor:pointer;background:#F5F6F5;}
.rihead:hover{background:#EFF1EE;}
.ricatname{font-size:15px;font-weight:800;flex:1;}
.ricount{font-size:12px;color:var(--ink3);font-weight:700;font-family:monospace;}
.richev{font-size:11px;color:var(--ink3);width:14px;text-align:center;}
.richev.sm{font-size:10px;}
.risub{border-top:1px solid var(--line);}
.risubhead{display:flex;align-items:center;gap:8px;padding:10px 16px 10px 32px;cursor:pointer;}
.risubhead:hover{background:#FAFBFA;}
.risubname{font-size:13.5px;font-weight:700;flex:1;color:var(--ink2);}
.rirow{display:flex;align-items:center;gap:10px;padding:8px 16px 8px 52px;border-top:1px solid #F0F1EF;}
.rirow[draggable=true]{cursor:grab;}
.rirow.dragging{opacity:.4;cursor:grabbing;}
.iss[draggable=true]{cursor:grab;}
.iss.dragging{opacity:.4;cursor:grabbing;}
.rirow:hover{background:#FAFBFA;}
.riedit{background:#EBECF0;border:none;color:var(--ink2);font-size:11.5px;font-weight:700;cursor:pointer;padding:4px 10px;border-radius:6px;}
.riedit:hover{background:#DFE1E6;}

/* ══ 재고관리 ══ */
.stock-tabs{display:flex;gap:0;border-bottom:2px solid var(--line);margin-bottom:16px;}
.stock-tab{padding:8px 22px;font-size:13px;font-weight:700;cursor:pointer;border:none;background:none;color:var(--ink3);border-bottom:3px solid transparent;margin-bottom:-2px;transition:all .15s;}
.stock-tab.on{color:#0C66E4;border-bottom-color:#0C66E4;}
.stock-table{width:100%;border-collapse:collapse;font-size:13px;}
.stock-table th{background:#F4F5F7;font-weight:700;padding:10px 12px;text-align:left;border-bottom:2px solid var(--line);white-space:nowrap;}
.stock-table td{padding:9px 12px;border-bottom:1px solid var(--line);vertical-align:middle;}
.stock-table tr:hover td{background:#F8F9FC;}
.stock-row-drag{opacity:.4;}
.stock-row-dragover td{border-top:3px solid #0C66E4;}
.stock-row-alert td:first-child{border-left:4px solid #CA3521;}
.stock-row-alert{background:#FFFBF9;}
.stock-row-soldout{box-shadow:inset 0 0 0 2px #CA3521;}
.stock-row-soldout td:first-child{border-left:4px solid #CA3521;}
.stock-badge-soldout{background:#CA3521;color:#fff;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:800;white-space:nowrap;}
.stock-badge-alert{background:#FFECEB;color:#CA3521;border:1px solid #CA3521;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:800;white-space:nowrap;}
.stock-badge-ok{background:#DCFFF1;color:#1F845A;border-radius:6px;padding:2px 8px;font-size:11px;font-weight:700;}
.stock-safe-input{width:70px;border:1px solid var(--line2);border-radius:6px;padding:4px 7px;font-size:12px;text-align:right;}
.stock-safe-input:focus{border-color:#0C66E4;outline:none;}
.stock-upload-zone{border:2.5px dashed var(--line2);border-radius:10px;padding:32px;text-align:center;cursor:pointer;color:var(--ink3);transition:all .15s;}
.stock-upload-zone:hover{border-color:#0C66E4;background:#E9F2FF;color:#0C66E4;}
.stock-delta-up{color:#CA3521;font-weight:700;}
.stock-delta-down{color:#1F845A;font-weight:700;}
.stock-delta-zero{color:var(--ink3);}
.reorder-card{border:1.5px solid #CA3521;background:#FFECEB;border-radius:10px;padding:12px 16px;margin-bottom:8px;display:flex;align-items:center;justify-content:space-between;}
.inbound-card{border-radius:10px;padding:14px 16px;margin-bottom:10px;border:1.5px solid var(--line);}
.inbound-step{display:flex;align-items:center;gap:0;margin-bottom:10px;}
.inbound-step-btn{padding:5px 14px;border:1.5px solid var(--line);background:var(--bg);color:var(--ink3);font-size:12px;font-weight:700;cursor:pointer;transition:all .15s;}
.inbound-step-btn:first-child{border-radius:7px 0 0 7px;}
.inbound-step-btn:last-child{border-radius:0 7px 7px 0;}
.inbound-step-btn.on{background:#0C66E4;color:#fff;border-color:#0C66E4;}
.inbound-step-btn.done{background:#1F845A;color:#fff;border-color:#1F845A;}
.inbound-step-btn.issue{background:#CA3521;color:#fff;border-color:#CA3521;}
/* ══ 래퍼런스 ══ */
.refgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:14px;}
.refcard{background:var(--card);border-radius:10px;box-shadow:var(--sh);overflow:hidden;cursor:pointer;transition:transform .15s,box-shadow .15s;position:relative;}
.refcard:hover{transform:translateY(-2px);box-shadow:0 4px 16px rgba(0,0,0,.13);}
.refcard.fav{box-shadow:0 0 0 2px #F7B731,0 2px 8px rgba(0,0,0,.1);}
.refcard img{width:100%;height:140px;object-fit:cover;display:block;}
.refcard .refbody{padding:10px 12px;}
.refcard .refcat{font-size:10px;font-weight:800;color:#0C66E4;margin-bottom:4px;text-transform:uppercase;}
.refcard .reftitle{font-size:13px;font-weight:700;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.refcard .refmemo{font-size:11.5px;color:var(--ink3);line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
.refcard .reffoot{display:flex;align-items:center;justify-content:space-between;margin-top:8px;font-size:11px;color:var(--ink3);}
.refpaste{border:2.5px dashed var(--line2);border-radius:10px;padding:28px;text-align:center;color:var(--ink3);font-size:13px;cursor:pointer;transition:border-color .15s,background .15s;}
.refpaste:hover,.refpaste.active{border-color:#0C66E4;background:#E9F2FF;color:#0C66E4;}
/* ══ 메모 ══ */
.memocard{background:var(--card);border-radius:10px;box-shadow:var(--sh);padding:13px 16px;}
.memocard[draggable=true]{cursor:grab;}
.memocard.dragging{opacity:.4;cursor:grabbing;}
.memohead{display:flex;align-items:flex-start;gap:10px;}
.memopath{font-size:11px;color:var(--ink3);font-weight:700;margin-bottom:3px;}
.memotitle{font-size:14.5px;font-weight:800;margin-bottom:4px;}
.memotext{font-size:13.5px;color:var(--ink2);line-height:1.55;white-space:pre-wrap;word-break:break-word;}
.note-tbl-wrap{overflow-x:auto;margin:4px 0;white-space:normal;}
.note-tbl{border-collapse:collapse;font-size:13px;}
.note-tbl th,.note-tbl td{border:1px solid var(--line2);padding:5px 10px;text-align:left;vertical-align:top;}
.note-tbl th{background:#F1F2F4;font-weight:700;}
.note-preview{border:1px dashed var(--line2);border-radius:8px;padding:10px 12px;margin-top:8px;font-size:13.5px;color:var(--ink);word-break:break-word;}
.memosubs{margin-top:10px;padding-top:10px;border-top:1px solid var(--line);display:flex;flex-direction:column;gap:10px;}

`;

const NAVER_KEEP_SKUS=new Set(["NS1uPBOcsQM1MT","NS1vpdLRzsy8Xr","NS1vf86aATxYqZ","NS1uPBO2exBRia","NS1uPBOJrgQhYF","NS1vfsnpPCxncZ","NS1uPBNotHhmLJ","NS1vpdMwo7GMGg","NS1uPBP1uITAvC","NS1wfXZeeKDZK5","NS1vpdMajlycY5","NS1vpdKMb0EHPS","NS1vf85vJ0gaCk","NS1uZ5gbN1DYgz","NS1vCCaENFVoHW","NS1vpdLykuN57H","NS1vf87gHK12ua","NS1vf7i4FBUwVF","NS1vf87BDpVYh7","NS1vf7hOtYoah7","NS1wfXZfzJe2wn","NS1vCCZIMYAdxL","NS1vf88E4xCOjU","NS1uPBMG0OxYHu","NS1vf7ibqnFnqJ","NS1vpdL6IsADzi","NS1uPBNex4R4Wk","NS1uPBLUnWSDV7","NS1x6LJcJoImlX","NS1x6LKEMQ5nww"]);
const COUPANG_KEEP_SKUS=new Set(["70646963","70867985","69981721","72573108","72583287","72583187","72583693","70649996","70649822","73242551","72584751","70649974","70649928","72583070","64809040","79698189","79698894"]);
const ALL_TABS=[
  {id:"board",label:"보드"},
  {id:"routine",label:"반복업무"},
  {id:"monthly",label:"월간 업무"},
  {id:"checklist",label:"체크리스트"},
  {id:"memo",label:"메모"},
  {id:"mindmap",label:"마인드맵"},
  {id:"ref",label:"기획실"},
  {id:"price",label:"행사 가격"},
  {id:"schedule",label:"시간표"},
  {id:"issue",label:"이슈"},
  {id:"archive",label:"보관함"},
  {id:"log",label:"변경 이력"},
  {id:"ai",label:"AI비서"},
  {id:"cafe24",label:"상품스케줄"},
  {id:"stock",label:"재고관리"},
  {id:"team",label:"팀·설정"},
];
export default function App() {
  return <Board />;
}

function Board() {
  const [data, setData] = useState(emptyData());
  const [me, setMe] = useState("");
  const [ready, setReady] = useState(false);
  const [saveState, setSaveState] = useState("idle");
  const [view, setView] = useState("board");
  const tabOrder=useMemo(()=>data.tabOrder||ALL_TABS.map((t)=>t.id),[data.tabOrder]); // eslint-disable-line react-hooks/exhaustive-deps
  const hiddenTabs=useMemo(()=>data.hiddenTabs||[],[data.hiddenTabs]);
  const folderTabIds=useMemo(()=>(data.tabFolders||[]).flatMap((f)=>f.tabs||[]),[data.tabFolders]);
  const visibleTabs=useMemo(()=>{
    const hidden=[...(data.hiddenTabs||[]),...folderTabIds];
    const ordered=tabOrder.filter((id)=>!hidden.includes(id));
    const rest=ALL_TABS.map((t)=>t.id).filter((id)=>!ordered.includes(id)&&!hidden.includes(id));
    return [...ordered,...rest].map((id)=>ALL_TABS.find((t)=>t.id===id)).filter(Boolean);
  },[tabOrder,data.hiddenTabs,folderTabIds]); // eslint-disable-line react-hooks/exhaustive-deps
  const [tabMgr, setTabMgr] = useState(false);
  const [tabDragId, setTabDragId] = useState(null);
  const tabFolders=useMemo(()=>data.tabFolders||[],[data.tabFolders]);
  const saveTabConfig=(patch)=>commit((d)=>({...d,...patch,tabConfigUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
  const saveTabFolders=(folders)=>saveTabConfig({tabFolders:folders});
  // 탭 바 순서: 탭 id + 폴더("f:id")를 한 줄로 섞어서 관리 → 폴더 위치도 드래그/▲▼로 변경
  const barIds=useMemo(()=>{
    const vis=visibleTabs.map((t)=>t.id),fids=tabFolders.map((f)=>"f:"+f.id),seen=new Set(),out=[];
    tabOrder.forEach((id)=>{if((vis.includes(id)||fids.includes(id))&&!seen.has(id)){seen.add(id);out.push(id);}});
    [...vis,...fids].forEach((id)=>{if(!seen.has(id)){seen.add(id);out.push(id);}});
    return out;
  },[tabOrder,visibleTabs,tabFolders]);
  const moveBar=(fromId,toId)=>{
    const fi=barIds.indexOf(fromId),ti=barIds.indexOf(toId);if(fi<0||ti<0||fi===ti)return;
    const next=[...barIds];const [m]=next.splice(fi,1);next.splice(ti,0,m);
    saveTabConfig({tabOrder:[...next,...hiddenTabs]});
  };
  const shiftBar=(id,dir)=>{const i=barIds.indexOf(id),j=i+dir;if(i<0||j<0||j>=barIds.length)return;moveBar(id,barIds[j]);};
  const [q, setQ] = useState("");
  const [fCh] = useState("전체");
  const [fOwner, setFOwner] = useState("전체");
  const [fTag] = useState("전체");
  const [onlyMine] = useState(false);
  const [onlyLate] = useState(false);
  const [sortBy] = useState("pri");
  const [draft, setDraft] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [overCol, setOverCol] = useState(null);
  const [askName, setAskName] = useState(false);
  const [nameInput, setNameInput] = useState("");
  const [loginPw, setLoginPw] = useState("");
  const [signupMode, setSignupMode] = useState(false);
  const [signupPw2, setSignupPw2] = useState("");
  const [pwChange, setPwChange] = useState(null);
  const [aiMessages, setAiMessages] = useState([]);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [newType, setNewType] = useState("");
  const [newRcat, setNewRcat] = useState("");
  const [riDate, setRiDate] = useState(todayStr());
  const [riCollapse, setRiCollapse] = useState({});
  const [riAdd, setRiAdd] = useState(null);
  const [riIssueOpen, setRiIssueOpen] = useState(true);
  const [riIssueFilter, setRiIssueFilter] = useState("open");
  const [riIssueQuery, setRiIssueQuery] = useState("");
  const [riIssueItem, setRiIssueItem] = useState("");
  const [riIssueText, setRiIssueText] = useState("");
  const [riItemDrag, setRiItemDrag] = useState(null);
  const [riCatDrag, setRiCatDrag] = useState(null);
  const [riSubDrag, setRiSubDrag] = useState(null);
  const [riIssueDrag, setRiIssueDrag] = useState(null);
  const [riIssueExpand, setRiIssueExpand] = useState({});
  const [riIssueEditId, setRiIssueEditId] = useState(null);
  const [riIssueSubText, setRiIssueSubText] = useState({});
  const [riIssueSubEditId, setRiIssueSubEditId] = useState(null);
  const [riQuickIssueId, setRiQuickIssueId] = useState(null);
  const [riQuickIssueText, setRiQuickIssueText] = useState("");
  const [cardCkHidden, setCardCkHidden] = useState({});
  const [edUrlInput, setEdUrlInput] = useState("");
  const [memoQuery, setMemoQuery] = useState("");
  const [memoCatFilter, setMemoCatFilter] = useState("전체");
  const [memoDraft, setMemoDraft] = useState(null);
  const [memoExpand, setMemoExpand] = useState({});
  const [memoDrag, setMemoDrag] = useState(null);
  const [memoSubText, setMemoSubText] = useState({});
  const [memoSubEditId, setMemoSubEditId] = useState(null);
  const [notifOn, setNotifOn] = useState(typeof Notification !== "undefined" && Notification.permission === "granted");
  const [notifBoxOpen, setNotifBoxOpen] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [lbZoom, setLbZoom] = useState(1);
  const [lbPan, setLbPan] = useState({x:0,y:0});
  const lbDragRef = useRef(null);
  // 카페24 브랜드: slowrocket(기본) / kualo — 로그인·토큰·스케줄 저장소를 브랜드별로 분리 (키 뒤에 _kualo)
  const [c24Brand, setC24Brand] = useState(()=>{try{return localStorage.getItem('c24_brand')==='kualo'?'kualo':'slowrocket';}catch(e){return 'slowrocket';}});
  const c24Sfx=c24Brand==='kualo'?'_kualo':'';
  const [c24Token, setC24Token] = useState(()=>localStorage.getItem('c24_token'+c24Sfx)||'');
  const [c24Expiry, setC24Expiry] = useState(()=>parseInt(localStorage.getItem('c24_expiry'+c24Sfx)||'0'));
  const [c24RefreshToken, setC24RefreshToken] = useState(()=>localStorage.getItem('c24_refresh_token'+c24Sfx)||'');
  const [c24Schedules, setC24Schedules] = useState(()=>{try{return JSON.parse(localStorage.getItem('c24_schedules'+c24Sfx)||'[]');}catch(e){return[];}});
  const [c24SelProduct, setC24SelProduct] = useState(null);
  const [c24SearchResult, setC24SearchResult] = useState([]);
  const [c24SearchLoading, setC24SearchLoading] = useState(false);
  const [c24ProductCode, setC24ProductCode] = useState('');
  const [c24OpenAt, setC24OpenAt] = useState('');
  const [c24CloseAt, setC24CloseAt] = useState('');
  const [c24OpenSelling, setC24OpenSelling] = useState('T');
  const [c24OpenDisplay, setC24OpenDisplay] = useState('T');
  const [c24CloseAction, setC24CloseAction] = useState('soldout');
  const [c24Log, setC24Log] = useState(()=>{try{return JSON.parse(localStorage.getItem('c24_log'+c24Sfx)||'[]');}catch(e){return[];}});
  const [c24EditSchedule, setC24EditSchedule] = useState(null);
  const [c24SubTab, setC24SubTab] = useState('schedule');
  // 상품 편집기
  const [edCat, setEdCat] = useState('보틀');
  const [edMsg, setEdMsg] = useState('');
  const [edSending, setEdSending] = useState(false);
  const [edChecked, setEdChecked] = useState({});
  const [edAddCode, setEdAddCode] = useState('');
  const [edAddName, setEdAddName] = useState('');
  const [edChanged, setEdChanged] = useState({}); // {idx: true} 변경된 이미지
  const [edSendLog, setEdSendLog] = useState([]); // 전송 이력
  const [edSubTab, setEdSubTab] = useState('master'); // 'master'|'products'|'history'
  const [edSummary, setEdSummary] = useState({}); // {분류: '요약설명'}
  const [edSummaryEditId, setEdSummaryEditId] = useState(null);
  const [edSumLabel, setEdSumLabel] = useState('');
  const ED_CATS = ['보틀','대용량','파우치'];
  const c24TimerRef = useRef(null);
  const c24TokenRef = useRef('');
  const [mmId, setMmId] = useState(null);
  const [mmTree, setMmTree] = useState(null);
  const [mmSel, setMmSel] = useState(null);
  const [mmEditId, setMmEditId] = useState(null);
  const [mmScroll, setMmScroll] = useState({x:0,y:0});
  const [mmPan, setMmPan] = useState(null);
  const prevTasksRef = useRef(null);
  const notifiedRef = useRef(null);
  const getNotified = useCallback(() => {
    if(notifiedRef.current) return notifiedRef.current;
    try { const s=localStorage.getItem("wb-notified"); notifiedRef.current=new Set(s?JSON.parse(s):[]); }
    catch(e) { notifiedRef.current=new Set(); }
    return notifiedRef.current;
  }, []);
  const markNotified = useCallback((id) => {
    const set = getNotified();
    set.add(id);
    try { localStorage.setItem("wb-notified",JSON.stringify([...set].slice(-500))); } catch(e) {}
  }, [getNotified]);
  const [mlyDraft, setMlyDraft] = useState(null);
  const [mlyHistEditId, setMlyHistEditId] = useState(null);
  const [mlySubHistOpen, setMlySubHistOpen] = useState({});
  const [mlySubHistText, setMlySubHistText] = useState({});
  const [mlySubHistEditId, setMlySubHistEditId] = useState(null);
  const [mlySubEditId, setMlySubEditId] = useState(null);
  const [mlySubEditText, setMlySubEditText] = useState("");
  const [mlySubsubOpen, setMlySubsubOpen] = useState({});
  const [mlyDate, setMlyDate] = useState(()=>{const n=new Date();return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,"0")}`;});
  const [confirmBox, setConfirmBox] = useState(null);
  const [newChannel, setNewChannel] = useState("");
  const [newSub, setNewSub] = useState("");
  const [subTarget, setSubTarget] = useState(null);
  const [grpBy, setGrpBy] = useState("status");
  const [collapsed, setCollapsed] = useState({});
  const curBoard = "김현민"; // 공용 보드는 제거됨 (공용 업무 데이터는 그대로 보존, 화면에서만 숨김)
  const [dateFrom] = useState("");
  const [dateTo] = useState("");
  const [issueDetail, setIssueDetail] = useState(null);
  const [ckDraft, setCkDraft] = useState(null);
  const [ckExpand, setCkExpand] = useState({});
  const [listDateFrom, setListDateFrom] = useState("");
  const [listDateTo, setListDateTo] = useState("");
  const [issueFilter, setIssueFilter] = useState("open");
  const dataRef = useRef(data); dataRef.current = data;
  const busyRef = useRef(false);
  const errShownRef = useRef(false);
  const pendingRef = useRef(0);          // 진행 중인 저장 요청 수
  const queueRef = useRef(Promise.resolve()); // 저장 요청 직렬화 큐
  const addingRef = useRef(false);
  const importRef = useRef(null);

  const myRole = useMemo(() => { const m=data.members.find((x)=>x.name===me); if(m)return m.role; return data.members.length===0?"admin":"member"; }, [data.members, me]);
  const canEdit = myRole==="admin"||myRole==="member";
  const isAdmin = myRole==="admin";
  const chColor = useCallback((name)=>(data.channels.find((c)=>c.id===name)||{color:"#7A8189"}).color, [data.channels]);

  const load = useCallback(async (silent) => {
    if (!silent) setSaveState("loading");
    try {
      const snap=await getDoc(BOARD_REF());
      if(snap.exists()){
        const p=snap.data();
        if(p&&Array.isArray(p.tasks)){
          // 하루 1회 localStorage 자동 백업 (이미지 제외하여 용량 절약)
          try{
            const bkKey=`wb_daily_backup_${todayStr()}`;
            if(!localStorage.getItem(bkKey)){
              const bkData=JSON.parse(JSON.stringify(p));
              // refs 이미지 제외
              if(Array.isArray(bkData.refs))bkData.refs=bkData.refs.map((r)=>({...r,images:(r.images||[]).map((img)=>({...img,src:'[img]'}))}));
              pruneBackups(BK_KEEP-1);
              lsSet(bkKey,JSON.stringify(bkData));
            }
          }catch(e){}
          const merged=mergeData(p,emptyData());
          // SKU 필터 적용
          if(merged.stockData){
            merged.stockData={
              naver:(merged.stockData.naver||[]).filter((e)=>NAVER_KEEP_SKUS.has(e.id)),
              coupang:(merged.stockData.coupang||[]).filter((e)=>COUPANG_KEEP_SKUS.has(e.id)),
            };
          }
          setData(merged);
        }
      }
    } catch(e) {}
    if (!silent) setSaveState("idle");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    (async()=>{
      await load();
      try { const n=localStorage.getItem(ME_KEY)||""; if(n)setMe(n); } catch(e){}
      setReady(true);
    })();
  }, [load]);

  useEffect(() => {
    return onSnapshot(BOARD_REF(),(snap)=>{
      if(busyRef.current)return;
      if(snap.exists()){
        const r=snap.data();
        if(r&&(r.updatedAt||0)>(dataRef.current.updatedAt||0)){
          const m=mergeData(r,dataRef.current);dataRef.current=m;setData(m);
        }
      }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 저장: 요청을 큐로 직렬화하고, 항상 "가장 최신 로컬 상태"를 기준으로 서버와 병합한다.
  // (예전엔 체크박스를 연속으로 누르면 저장이 겹쳐서 먼저 끝난 저장이 나중 변경을 덮어써 원래대로 돌아왔음)
  const commit = useCallback((mutator, logEntries) => {
    pendingRef.current++; busyRef.current=true; setSaveState("saving");
    // ref를 동기적으로 갱신해야 연속 클릭도 서로의 변경을 누적한다
    const optimistic=mutator(dataRef.current); dataRef.current=optimistic; setData(optimistic);
    const job=async()=>{
    try {
      // 서버 읽기 실패 시 로컬 데이터로 문서 전체를 덮어쓰지 않도록 재시도 후 중단
      let remote=null,readOk=false,readErr=null;
      for(let i=0;i<3&&!readOk;i++){
        try{const snap=await getDoc(BOARD_REF());remote=snap.exists()?snap.data():null;readOk=true;}
        catch(e){readErr=e;await new Promise((r)=>setTimeout(r,600*(i+1)));}
      }
      if(!readOk)throw readErr||new Error("read failed");
      const base=remote&&Array.isArray(remote.tasks)?{...emptyData(),...remote,checkitems:Array.isArray(remote.checkitems)?remote.checkitems:[],monthlies:Array.isArray(remote.monthlies)?remote.monthlies:[],routineCats:Array.isArray(remote.routineCats)?remote.routineCats:["오전","오후"],rItems:Array.isArray(remote.rItems)?remote.rItems:[],colLabels:remote.colLabels||{},memoItems:Array.isArray(remote.memoItems)?remote.memoItems:[],reportItems:Array.isArray(remote.reportItems)?remote.reportItems:[],mindmaps:Array.isArray(remote.mindmaps)?remote.mindmaps:[],refs:Array.isArray(remote.refs)?remote.refs:[],refCats:Array.isArray(remote.refCats)?remote.refCats:["디자인","마케팅","경쟁사","콘텐츠"],stockData:remote.stockData||{naver:[],coupang:[]},stockSafe:remote.stockSafe||{},reorderRequests:Array.isArray(remote.reorderRequests)?remote.reorderRequests:[],inboundPlans:Array.isArray(remote.inboundPlans)?remote.inboundPlans:[],tabOrder:Array.isArray(remote.tabOrder)?remote.tabOrder:[],hiddenTabs:Array.isArray(remote.hiddenTabs)?remote.hiddenTabs:[],tabFolders:Array.isArray(remote.tabFolders)?remote.tabFolders:[],edProducts:remote.edProducts||{보틀:[],대용량:[],파우치:[]},edMasterImages:remote.edMasterImages||{보틀:[],대용량:[],파우치:[]},edSavedSummaries:Array.isArray(remote.edSavedSummaries)?remote.edSavedSummaries:[]}:emptyData();
      const merged=mergeData(base,dataRef.current);
      if(logEntries&&logEntries.length)merged.log=[...logEntries,...(merged.log||[])].slice(0,LOG_CAP);
      merged.updatedAt=Date.now();
      // 안전망: remote에 있지만 merged에 없는 필드는 보존 (구버전 코드가 알 수 없는 필드를 지우는 것 방지)
      if(remote){Object.keys(remote).forEach((k)=>{if(!(k in merged))merged[k]=remote[k];});}
      // JSON 왕복으로 undefined 필드 제거 (Firestore가 undefined를 거부함) + 삭제 항목 비우기 + 큰 이미지는 드라이브로
      const out=JSON.parse(JSON.stringify(await externalizeImages(slimDeleted(merged))));
      // 안전장치: 서버에 있던 항목보다 줄어드는 저장은 거부 (버그로 인한 대량 유실 방지)
      if(remote){
        const lost=SLIM_KEYS.filter((k)=>Array.isArray(remote[k])&&Array.isArray(out[k])&&out[k].length<remote[k].length);
        if(lost.length)throw new Error(`안전장치가 저장을 막았습니다 (${lost.join(", ")} 항목이 줄어듦). 새로고침 후 다시 시도해 주세요.`);
      }
      await setDoc(BOARD_REF(),out);
      // 뒤따르는 저장이 남아 있으면 화면을 덮어쓰지 않는다 (마지막 저장이 최신 상태로 반영)
      try{localStorage.removeItem(UNSAVED_KEY);}catch(_){}
      keepLastGood(out);
      if(pendingRef.current===1){errShownRef.current=false;setUnsaved(null);dataRef.current=out;setData(out);setSaveState("saved");setTimeout(()=>setSaveState("idle"),1500);}
    } catch(e){
      setSaveState("error");
      const snap=stashUnsaved(dataRef.current);   // 새로고침해도 남도록 브라우저에 보관
      if(!errShownRef.current){
        errShownRef.current=true;
        if(snap)downloadJson(snap,`work-board-미저장-${new Date().toISOString().slice(0,16).replace(/[:T]/g,"")}.json`);
        let kb="?";try{kb=Math.round(new Blob([JSON.stringify(dataRef.current)]).size/1024);}catch(_){}
        alert(`⚠ 저장에 실패했습니다. 이 화면의 변경 내용은 서버에 저장되지 않았고, 새로고침하면 사라집니다.\n\n원인: ${e?.code||""} ${e?.message||e}\n현재 데이터 크기: 약 ${kb}KB (Firestore 문서 한도 1,024KB)\n\n변경 내용을 이 브라우저에 자동 보관했고 백업 파일도 내려받았습니다.\n새로고침해도 상단에 [복구하기] 버튼이 나옵니다.`);
      }
    } finally{pendingRef.current=Math.max(0,pendingRef.current-1);if(pendingRef.current===0)busyRef.current=false;}
    };
    queueRef.current=queueRef.current.then(job,job);
    return queueRef.current;
  }, []);

  const mkLog=(action,task,detail)=>({id:uid(),ts:Date.now(),who:me||"익명",taskId:task?.id||null,taskTitle:task?.title||"",action,detail:detail||""});

  // 로그인 후 1회: 삭제된 항목이 내용을 들고 있으면 비워서 저장 (문서 용량 확보)
  useEffect(()=>{
    if(!ready||!me||!canEdit)return;
    if(slimDeleted(dataRef.current)!==dataRef.current||hasBigImg(dataRef.current))commit((d)=>d,[]);
  },[ready,me]); // eslint-disable-line react-hooks/exhaustive-deps

  const live=useMemo(()=>data.tasks.filter((t)=>!t.deleted&&!t.archived&&(t.boardId||"공용")===curBoard),[data.tasks,curBoard]);
  const archived=useMemo(()=>data.tasks.filter((t)=>!t.deleted&&t.archived&&(t.boardId||"공용")===curBoard),[data.tasks,curBoard]);
  const owners=useMemo(()=>[...new Set(data.tasks.filter((t)=>!t.deleted).map((t)=>t.owner).filter(Boolean))].sort(),[data.tasks]);

  const topChannels=useMemo(()=>data.channels.filter((c)=>!c.parent),[data.channels]);
  const subsOf=useCallback((pid)=>data.channels.filter((c)=>c.parent===pid),[data.channels]);
  const parentOf=useCallback((id)=>(data.channels.find((c)=>c.id===id)||{}).parent||null,[data.channels]);
  const inChannel=useCallback((tc,fc)=>tc===fc||parentOf(tc)===fc,[parentOf]);

  const applyFilters=useCallback((list)=>{
    const kw=q.trim().toLowerCase();
    return list.filter((t)=>{
      if(fCh!=="전체"&&!inChannel(t.channel,fCh))return false;
      if(fOwner!=="전체"&&t.owner!==fOwner)return false;
      if(fTag!=="전체"&&!(t.tags||[]).includes(fTag))return false;
      if(onlyMine&&t.owner!==me)return false;
      if(onlyLate){const d=dayDiff(t.due);if(!(d!==null&&d<0&&t.status!=="done"))return false;}
      if(dateFrom&&(!t.due||t.due<dateFrom))return false;
      if(dateTo&&(!t.due||t.due>dateTo))return false;
      if(kw){const h=`${t.title} ${t.memo||""} ${t.type} ${t.owner||""} ${(t.tags||[]).join(" ")}`.toLowerCase();if(!h.includes(kw))return false;}
      return true;
    });
  },[q,fCh,fOwner,fTag,onlyMine,onlyLate,me,inChannel,dateFrom,dateTo]);

  const sortFn=useCallback((a,b)=>{ if(sortBy==="due"){if(!a.due&&!b.due)return 0;if(!a.due)return 1;if(!b.due)return -1;return a.due<b.due?-1:1;} if(sortBy==="pri"){const r=(t)=>PRIORITIES.find((p)=>p.id===t.priority)?.rank??2;const rd=r(a)-r(b);if(rd!==0)return rd;if(!a.due&&!b.due)return 0;if(!a.due)return 1;if(!b.due)return -1;return a.due<b.due?-1:1;} return(b.updatedAt||0)-(a.updatedAt||0); },[sortBy]);
  const [bScope, setBScope] = useState("in");
  const [tabEdit, setTabEdit] = useState(false);
  const [tabOver, setTabOver] = useState(null);
  const bTabs=useMemo(()=>{const bt=data.boardTabs||{};const names={in:"사내 업무",ext:"외부채널",...(bt.names||{})};const ord=(bt.order&&bt.order.length===2)?bt.order:["in","ext"];return ord.map((id)=>({id,label:names[id]}));},[data.boardTabs]);
  const saveBTabs=(names,order)=>{const now=Date.now();commit((d)=>({...d,boardTabs:{names,order},boardTabsUpdatedAt:now}),[]);};
  const PIN={id:"__pin",label:"📌 고정 업무"};
  const setPinned=(t,v)=>{if(!canEdit)return;const now=Date.now();commit((d)=>({...d,tasks:d.tasks.map((x)=>x.id===t.id?{...x,pinned:v,updatedAt:now,updatedBy:me}:x),updatedAt:now}),[mkLog(v?"업무 고정":"고정 해제",t)]);};
  const pinDrop=(t,colId)=>{if(colId===PIN.id){if(!t.pinned)setPinned(t,true);return;}const now=Date.now();commit((d)=>({...d,tasks:d.tasks.map((x)=>x.id===t.id?{...x,pinned:false,status:colId,doneAt:null,updatedAt:now,updatedBy:me}:x),updatedAt:now}),[mkLog("고정 해제·상태 변경",t,cols.find((c)=>c.id===colId)?.label||colId)]);};
  const moveToScope=(taskId,scope)=>{const t=data.tasks.find((x)=>x.id===taskId);if(!t||!canEdit)return;const inside=(t.channel||"공통")==="공통";if((scope==="in")===inside)return;const ch=scope==="in"?"공통":(data.channels.find((c)=>c.id!=="공통")?.id||"공통");const now=Date.now();commit((d)=>({...d,tasks:d.tasks.map((x)=>x.id===taskId?{...x,channel:ch,updatedAt:now,updatedBy:me}:x),updatedAt:now}),[mkLog("탭 이동",t,ch)]);};
  const isInternal=(t)=>(t.channel||"공통")==="공통";
  const scopeCnt={in:live.filter(isInternal).length,ext:live.filter((t)=>!isInternal(t)).length};
  const visible=useMemo(()=>applyFilters(live).filter((t)=>(bScope==="in")===((t.channel||"공통")==="공통")).slice().sort(sortFn),[live,applyFilters,sortFn,bScope]);

  const saveMe=async(name)=>{const n=name.trim();if(!n)return;setMe(n);setAskName(false);try{localStorage.setItem(ME_KEY,n);}catch(e){}if(!dataRef.current.members.find((m)=>m.name===n)){const role=dataRef.current.members.length===0?"admin":"member";commit((d)=>({...d,members:[...d.members,{name:n,role,updatedAt:Date.now()}]}),[{id:uid(),ts:Date.now(),who:n,taskId:null,taskTitle:"",action:"팀 합류",detail:ROLES.find((r)=>r.id===role).label}]);}};

  const doLogin=()=>{
    const n=nameInput.trim();if(!n){alert("이름을 입력하세요.");return;}
    const mem=dataRef.current.members.find((m)=>m.name===n);
    if(!mem){alert("등록되지 않은 이름입니다. 신규 등록을 눌러 계정을 만드세요.");return;}
    if(mem.pw&&mem.pw!==loginPw){alert("비밀번호가 틀렸습니다.");setLoginPw("");return;}
    if(!mem.pw){alert("비밀번호가 설정되지 않은 계정입니다. 신규 등록에서 비밀번호를 먼저 설정하세요.");return;}
    setMe(n);try{localStorage.setItem(ME_KEY,n);}catch(e){}
    setLoginPw("");setNameInput("");
  };
  const doSignup=()=>{
    const n=nameInput.trim();if(!n){alert("이름을 입력하세요.");return;}
    if(loginPw.length<4){alert("비밀번호는 4자 이상으로 설정하세요.");return;}
    if(loginPw!==signupPw2){alert("비밀번호가 일치하지 않습니다.");return;}
    const exist=dataRef.current.members.find((m)=>m.name===n);
    if(exist&&exist.pw){alert("이미 비밀번호가 설정된 이름입니다. 로그인을 사용하세요.");return;}
    const role=dataRef.current.members.length===0?"admin":(exist?exist.role:"viewer");
    commit((d)=>{const list=d.members||[];const ex=list.find((m)=>m.name===n);
      return{...d,members:ex?list.map((m)=>m.name===n?{...m,pw:loginPw,updatedAt:Date.now()}:m):[...list,{name:n,role,pw:loginPw,updatedAt:Date.now()}]};},
      [{id:uid(),ts:Date.now(),who:n,taskId:null,taskTitle:"",action:exist?"비밀번호 설정":"계정 생성",detail:ROLES.find((r)=>r.id===role).label}]);
    setMe(n);try{localStorage.setItem(ME_KEY,n);}catch(e){}
    setLoginPw("");setSignupPw2("");setNameInput("");setSignupMode(false);
  };
  const logout=()=>{setMe("");try{localStorage.removeItem(ME_KEY);}catch(e){}};
  const changePw=()=>{
    if(!pwChange)return;
    const {cur,next,next2}=pwChange;
    const mem=dataRef.current.members.find((m)=>m.name===me);
    if(!mem){setPwChange(null);return;}
    if(mem.pw&&mem.pw!==cur){alert("현재 비밀번호가 틀렸습니다.");return;}
    if(next.length<4){alert("새 비밀번호는 4자 이상으로 설정하세요.");return;}
    if(next!==next2){alert("새 비밀번호가 일치하지 않습니다.");return;}
    commit((d)=>({...d,members:d.members.map((m)=>m.name===me?{...m,pw:next,updatedAt:Date.now()}:m)}),[{id:uid(),ts:Date.now(),who:me,taskId:null,taskTitle:"",action:"비밀번호 변경",detail:""}]);
    setPwChange(null);alert("비밀번호가 변경되었습니다.");
  };
  const openNew=(status)=>setDraft({_new:true,id:uid(),boardId:curBoard,title:"",channel:bScope==="in"?"공통":(data.channels.find((c)=>c.id!=="공통")?.id||"공통"),brand:"",type:"채널운영",owner:me,start:"",due:"",priority:"mid",memo:"",progress:0,status:status||"todo",tags:[],checklist:[],links:[],comments:[],issues:[],repeat:"none",archived:false,deleted:false});
  const openTask=(t)=>setDraft({...t,boardId:t.boardId||"공용",brand:t.brand||"",start:t.start||"",tags:[...(t.tags||[])],checklist:[...(t.checklist||[])],links:[...(t.links||[])],comments:[...(t.comments||[])],issues:[...(t.issues||[])]});

  const duplicateTask=(t)=>{
    const now=Date.now();
    const copy={...t,id:uid(),title:t.title+" (복사)",status:"todo",progress:0,comments:[],
      checklist:(t.checklist||[]).map((c)=>({...c,id:uid(),done:false})),
      links:(t.links||[]).map((l)=>({...l,id:uid()})),
      createdAt:now,createdBy:me,updatedAt:now,doneAt:null,archived:false,deleted:false};
    delete copy._new;
    commit((d)=>({...d,tasks:[copy,...d.tasks]}),[mkLog("업무 복사",copy,`원본: ${t.title}`)]);
    setDraft(null);
  };

  const saveDraft=(close=true)=>{
    if(!draft.title.trim()){alert("업무명을 입력하세요.");return;}
    const now=Date.now(),isNew=draft._new,clean={...draft};delete clean._new;
    const before=data.tasks.find((t)=>t.id===draft.id),logs=[];
    if(isNew)logs.push(mkLog("업무 생성",clean,`${clean.channel} · ${clean.type}`));
    else{const diffs=[];if(before){if(before.title!==clean.title)diffs.push("업무명");if(before.status!==clean.status)diffs.push(`상태 -> ${cols.find((c)=>c.id===clean.status)?.label}`);if(before.owner!==clean.owner)diffs.push(`담당자 -> ${clean.owner||"미지정"}`);if(before.due!==clean.due)diffs.push(`마감 -> ${clean.due||"없음"}`);if(before.priority!==clean.priority)diffs.push("우선순위");if(before.channel!==clean.channel)diffs.push(`채널 -> ${clean.channel}`);if((before.comments||[]).length!==(clean.comments||[]).length)diffs.push("댓글");}logs.push(mkLog("업무 수정",clean,diffs.join(", ")||"내용 변경"));}
    let spawn=null;
    if(clean.status==="done"&&before?.status!=="done"&&clean.repeat!=="none"){spawn={...clean,remindAt:"",id:uid(),status:"todo",due:nextDue(clean.due,clean.repeat),checklist:(clean.checklist||[]).map((c)=>({...c,id:uid(),done:false})),comments:[],createdAt:now,createdBy:me,updatedAt:now,doneAt:null};logs.push(mkLog("반복 생성",spawn,`다음 마감 ${spawn.due}`));}
    commit((d)=>{const ex=d.tasks.some((t)=>t.id===clean.id);const rec={...clean,createdAt:before?.createdAt||now,createdBy:before?.createdBy||me,updatedAt:now,updatedBy:me,doneAt:clean.status==="done"?(before?.doneAt||now):null};let tasks=ex?d.tasks.map((t)=>t.id===rec.id?rec:t):[rec,...d.tasks];if(spawn)tasks=[spawn,...tasks];return{...d,tasks};},logs);
    // 중간 저장: 창을 유지하고 신규 → 기존 업무로 전환 (이후 저장은 수정으로 처리)
    if(close)setDraft(null);else setDraft({...clean,createdAt:before?.createdAt||now,createdBy:before?.createdBy||me,updatedAt:now,updatedBy:me});
  };

  const moveTask=(task,statusId)=>{if(!canEdit||task.status===statusId)return;const now=Date.now();const logs=[mkLog("상태 변경",task,`${cols.find((c)=>c.id===task.status)?.label} -> ${cols.find((c)=>c.id===statusId)?.label}`)];let spawn=null;if(statusId==="done"&&task.repeat&&task.repeat!=="none"){spawn={...task,id:uid(),status:"todo",due:nextDue(task.due,task.repeat),checklist:(task.checklist||[]).map((c)=>({...c,id:uid(),done:false})),comments:[],createdAt:now,createdBy:me,updatedAt:now,doneAt:null};logs.push(mkLog("반복 생성",spawn,`다음 마감 ${spawn.due}`));}commit((d)=>{let tasks=d.tasks.map((t)=>t.id===task.id?{...t,status:statusId,updatedAt:now,updatedBy:me,doneAt:statusId==="done"?(t.doneAt||now):null}:t);if(spawn)tasks=[spawn,...tasks];return{...d,tasks};},logs);if(statusId==="done"&&task.status!=="done"){}};
  const toggleCardCk=(t,ckId)=>{if(!canEdit)return;commit((d)=>({...d,tasks:d.tasks.map((x)=>x.id===t.id?{...x,checklist:(x.checklist||[]).map((c)=>c.id===ckId?{...c,done:!c.done}:c),updatedAt:Date.now(),updatedBy:me}:x)}),[mkLog("체크 항목",t,"토글")]);};
  const removeTask=(task)=>{commit((d)=>({...d,tasks:d.tasks.map((t)=>t.id===task.id?{...t,deleted:true,updatedAt:Date.now(),updatedBy:me}:t)}),[mkLog("업무 삭제",task)]);setDraft(null);};
  const setArchivedFlag=(task,flag)=>commit((d)=>({...d,tasks:d.tasks.map((t)=>t.id===task.id?{...t,archived:flag,updatedAt:Date.now(),updatedBy:me}:t)}),[mkLog(flag?"아카이브":"아카이브 해제",task)]);
  const archiveDone=()=>{const targets=live.filter((t)=>t.status==="done");if(!targets.length){setConfirmBox(null);return;}const ids=new Set(targets.map((t)=>t.id));commit((d)=>({...d,tasks:d.tasks.map((t)=>ids.has(t.id)?{...t,archived:true,updatedAt:Date.now(),updatedBy:me}:t)}),[mkLog("완료 일괄 보관",null,`${targets.length}건`)]);setConfirmBox(null);};
  const purgeArchive=()=>{const ids=new Set(archived.map((t)=>t.id));commit((d)=>({...d,tasks:d.tasks.filter((t)=>!ids.has(t.id))}),[mkLog("보관함 영구 삭제",null,`${ids.size}건`)]);setConfirmBox(null);};
  const addChannel=(parent)=>{
    if(addingRef.current)return;
    const id=(parent?newSub:newChannel).trim();
    if(!id)return;
    if((dataRef.current.channels||[]).some((c)=>c.id===id)){alert("이미 있는 채널명입니다.");return;}
    addingRef.current=true;
    if(parent){setNewSub("");setSubTarget(null);}else{setNewChannel("");}
    const pc=parent?(dataRef.current.channels.find((c)=>c.id===parent)||{}).color:null;
    commit((d)=>{
      if((d.channels||[]).some((c)=>c.id===id))return d;
      return{...d,channels:[...d.channels,{id,color:pc||"#7A8189",parent:parent||null}],channelsUpdatedAt:Date.now()};
    },[mkLog(parent?"하위 채널 추가":"채널 추가",null,parent?`${parent} > ${id}`:id)]);
    setTimeout(()=>{addingRef.current=false;},600);
  };
  /* ── 반복 업무 (구버전 데이터, AI비서 조회용으로만 유지) ── */
  const cols = useMemo(()=>COLUMNS.map((c)=>({...c,label:(data.colLabels||{})[c.id]||c.label})),[data.colLabels]);
  const routines = useMemo(()=>(data.routines||[]).filter((r)=>!r.deleted),[data.routines]);

  const toggleIssue=(rid,iid)=>{
    commit((d)=>({...d,routines:(d.routines||[]).map((x)=>x.id!==rid?x:{...x,issues:(x.issues||[]).map((i)=>i.id===iid?{...i,resolved:!i.resolved,resolvedBy:me}:i),updatedAt:Date.now()})}),[]);
  };

  const allIssues=useMemo(()=>{
    const out=[];
    routines.forEach((r)=>(r.issues||[]).forEach((i)=>out.push({...i,routineId:r.id,routineTitle:r.title,owner:r.owner,src:"반복"})));
    data.tasks.filter((t)=>!t.deleted&&!t.archived).forEach((t)=>(t.issues||[]).forEach((i)=>out.push({...i,taskId:t.id,routineTitle:t.title,owner:t.owner,src:"업무"})));
    return out.sort((a,b)=>b.ts-a.ts);
  },[routines,data.tasks]);

  /* ── 체크리스트 ── */
  const checkitems=useMemo(()=>(data.checkitems||[]).filter((c)=>!c.deleted),[data.checkitems]);
  const ckByTab=useCallback((tab)=>checkitems.filter((c)=>c.tab===tab).slice().sort((a,b)=>{
    if(a.done!==b.done)return a.done?1:-1;
    const ao=a.order,bo=b.order;
    if(ao!=null&&bo!=null)return ao-bo;
    if(ao!=null)return -1;
    if(bo!=null)return 1;
    const da=a.due||"9999",db=b.due||"9999";
    return da<db?-1:da>db?1:0;
  }),[checkitems]);

  const saveCk=()=>{
    if(!ckDraft.title.trim())return;
    const now=Date.now();const isNew=!!ckDraft._new;
    const rec={...ckDraft,updatedAt:now,updatedBy:me,createdAt:ckDraft.createdAt||now,subs:ckDraft.subs||[],history:ckDraft.history||[]};
    delete rec._new;
    commit((d)=>{const list=d.checkitems||[];const ex=list.some((c)=>c.id===rec.id);
      return{...d,checkitems:ex?list.map((c)=>c.id===rec.id?rec:c):[...list,rec]};},
      [{id:uid(),ts:now,who:me||"익명",taskId:rec.id,taskTitle:rec.title,action:isNew?"체크항목 생성":"체크항목 수정",detail:CKTABS.find((t)=>t.id===rec.tab)?.label||""}]);
    setCkDraft(null);
  };
  const [ckDrag, setCkDrag] = useState(null);
  const [ckGrpDrag, setCkGrpDrag] = useState(null);
  const [ckSubDrag, setCkSubDrag] = useState(null);
  const toggleCk=(c)=>{if(!canEdit)return;const willDone=!c.done;commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.id===c.id?{...x,done:willDone,doneAt:willDone?Date.now():null,updatedAt:Date.now()}:x)}),[{id:uid(),ts:Date.now(),who:me||"익명",taskId:c.id,taskTitle:c.title,action:c.done?"체크 해제":"체크 완료",detail:""}]);};
  const reorderCk=(tab,fromId,toId)=>{if(!canEdit||fromId===toId)return;const ordered=ckByTab(tab).filter((x)=>!x.done);const fi=ordered.findIndex((x)=>x.id===fromId);const ti=ordered.findIndex((x)=>x.id===toId);if(fi<0||ti<0)return;const tg=ordered[ti].group||"";const arr=[...ordered];const[moved]=arr.splice(fi,1);arr.splice(ti,0,moved);const now=Date.now();commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>{const pos=arr.findIndex((a)=>a.id===x.id);return pos>=0?{...x,order:pos,group:x.id===fromId?tg:x.group,updatedAt:now}:x;})}),[])};
  const ckGroupsOf=(items)=>{const m=new Map();items.forEach((c)=>{const g=c.group||"";const o=c.gorder==null?1e9:c.gorder;m.set(g,Math.min(m.has(g)?m.get(g):1e9,o));});return [...m.entries()].map(([g,o],i)=>({g,o,i})).sort((a,b)=>(a.o-b.o)||(a.i-b.i)).map((x)=>x.g);};
  const reorderCkGroups=(tab,fromG,toG)=>{if(!canEdit||fromG===toG)return;const all=ckByTab(tab);const arr=ckGroupsOf(all);const fi=arr.indexOf(fromG),ti=arr.indexOf(toG);if(fi<0||ti<0)return;const[m]=arr.splice(fi,1);arr.splice(ti,0,m);const now=Date.now();commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.tab===tab&&!x.deleted?{...x,gorder:arr.indexOf(x.group||""),updatedAt:now}:x)}),[]);};
  const moveCkToGroup=(id,g)=>{if(!canEdit)return;const now=Date.now();commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.id===id?{...x,group:g,updatedAt:now}:x)}),[]);};
  const removeCk=(c)=>{commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.id===c.id?{...x,deleted:true,updatedAt:Date.now()}:x)}),[{id:uid(),ts:Date.now(),who:me||"익명",taskId:c.id,taskTitle:c.title,action:"체크항목 삭제",detail:""}]);setCkDraft(null);};
  const duplicateCk=(c)=>{
    const now=Date.now();
    const copy={...c,id:uid(),title:c.title+" (복사)",done:false,doneAt:null,order:null,
      subs:(c.subs||[]).map((s)=>({...s,id:uid(),done:false})),
      history:[],createdAt:now,updatedAt:now};
    delete copy._new;
    commit((d)=>({...d,checkitems:[...(d.checkitems||[]),copy]}),[{id:uid(),ts:now,who:me||"익명",taskId:copy.id,taskTitle:copy.title,action:"체크항목 복사",detail:`원본: ${c.title}`}]);
    setCkDraft(null);
  };
  const clearCkItem=(c)=>{commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.id===c.id?{...x,subs:(x.subs||[]).map((s)=>({...s,done:false})),updatedAt:Date.now()}:x)}),[{id:uid(),ts:Date.now(),who:me||"익명",taskId:c.id,taskTitle:c.title,action:"체크 해제",detail:""}]);};
  const toggleSub=(c,subId)=>{if(!canEdit)return;commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.id===c.id?{...x,subs:(x.subs||[]).map((s)=>s.id===subId?{...s,done:!s.done}:s),updatedAt:Date.now()}:x)}),[]);};
  const toggleSubSub=(c,subId,subsubId)=>{if(!canEdit)return;commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.id===c.id?{...x,subs:(x.subs||[]).map((s)=>s.id===subId?{...s,subsubs:(s.subsubs||[]).map((y)=>y.id===subsubId?{...y,done:!y.done}:y)}:s),updatedAt:Date.now()}:x)}),[]);};

  /* ── AI 비서 ── */

  const sendAiMessage = async () => {
    const q = aiInput.trim();
    if (!q || aiLoading) return;
    setAiInput("");
    setAiMessages((m) => [...m, { role: "user", text: q }]);
    setAiLoading(true);
    try {
      const d = dataRef.current;
      const today = todayStr();
      const tasks = d.tasks.filter((t) => !t.deleted && !t.archived).slice(0, 60).map((t) => ({
        title: t.title, board: t.boardId || "공용", channel: t.channel, owner: t.owner || "미지정",
        status: t.status, due: t.due || null, priority: t.priority, progress: t.progress || 0,
        memo: t.memo || "", history: (t.history || []).slice(-3).map((h) => h.text),
        issues: (t.issues || []).filter((i) => !i.resolved).map((i) => i.text),
      }));
      const rItems = (d.rItems || []).filter((x) => !x.deleted).slice(0, 40).map((r) => ({
        cat: r.cat, sub: r.sub, title: r.title, checkedToday: !!(r.checkins || {})[today],
        issues: (r.issues || []).filter((i) => !i.resolved).map((i) => i.text),
      }));
      const checks = (d.checkitems || []).filter((c) => !c.deleted).slice(0, 30).map((c) => ({
        title: c.title, tab: c.tab, done: c.done, due: c.due || null,
      }));
      const dataCtx = `[오늘: ${today}]\n\n## 업무 목록\n${JSON.stringify(tasks, null, 1)}\n\n## 반복업무\n${JSON.stringify(rItems, null, 1)}\n\n## 체크리스트\n${JSON.stringify(checks, null, 1)}`;
      const systemPrompt = `당신은 ShakeBaby 팀의 업무보드 AI 비서입니다. 아래 실제 데이터를 바탕으로 한국어로 간결하고 정확하게 답하세요. 데이터에 없는 내용은 추측하지 마세요.\n\n${dataCtx}`;

      const ai = getAI(fbApp, { backend: new GoogleAIBackend() });
      const model = getGenerativeModel(ai, {
        model: "gemini-3.1-flash-lite",
        systemInstruction: systemPrompt,
      });
      const chat = model.startChat();
      const result = await chat.sendMessage(q);
      setAiMessages((m) => [...m, { role: "ai", text: result.response.text() || "답변을 만들지 못했습니다." }]);
    } catch (e) {
      setAiMessages((m) => [...m, { role: "ai", text: "오류가 발생했습니다: " + (e.message || "알 수 없는 오류") }]);
    }
    setAiLoading(false);
  };

  /* ── 월간 체크리스트 ── */
  const monthlies=useMemo(()=>(data.monthlies||[]).filter((m)=>!m.deleted),[data.monthlies]);
  const mlyByMonth=(ym)=>monthlies.filter((m)=>m.month===ym).slice().sort((a,b)=>{if(a.done!==b.done)return a.done?1:-1;return(a.order??999)-(b.order??999);});
  const saveMly=()=>{
    if(!mlyDraft.title.trim())return;
    const now=Date.now();const isNew=!!mlyDraft._new;
    const rec={...mlyDraft,updatedAt:now,updatedBy:me,createdAt:mlyDraft.createdAt||now,subs:mlyDraft.subs||[],history:mlyDraft.history||[]};
    delete rec._new;
    commit((d)=>{const list=d.monthlies||[];const ex=list.some((x)=>x.id===rec.id);
      return{...d,monthlies:ex?list.map((x)=>x.id===rec.id?rec:x):[...list,rec]};},
      [{id:uid(),ts:now,who:me||"익명",taskId:rec.id,taskTitle:rec.title,action:isNew?"월간항목 생성":"월간항목 수정",detail:rec.month}]);
    setMlyDraft(null);
  };
  const toggleMly=(m)=>{if(!canEdit)return;const willDone=!m.done;commit((d)=>({...d,monthlies:(d.monthlies||[]).map((x)=>x.id===m.id?{...x,done:willDone,doneAt:willDone?Date.now():null,updatedAt:Date.now()}:x)}),[]);};
  const toggleMlySub=(m,sid)=>{if(!canEdit)return;commit((d)=>({...d,monthlies:(d.monthlies||[]).map((x)=>x.id===m.id?{...x,subs:(x.subs||[]).map((s)=>s.id===sid?{...s,done:!s.done}:s),updatedAt:Date.now()}:x)}),[]);};
  const removeMly=(m)=>{commit((d)=>({...d,monthlies:(d.monthlies||[]).map((x)=>x.id===m.id?{...x,deleted:true,updatedAt:Date.now()}:x)}),[]);setMlyDraft(null);};
  const duplicateMlyToNextMonth=(m)=>{
    const [y,mo]=m.month.split("-").map(Number);
    const nd=new Date(y,mo,1);
    const nextMonth=`${nd.getFullYear()}-${String(nd.getMonth()+1).padStart(2,"0")}`;
    const now=Date.now();
    const copy={id:uid(),month:nextMonth,title:m.title,desc:m.desc||"",done:false,doneAt:null,
      subs:(m.subs||[]).map((s)=>({id:uid(),text:s.text,done:false,history:[]})),
      history:[],createdAt:now,updatedAt:now,createdBy:me};
    commit((d)=>({...d,monthlies:[...(d.monthlies||[]),copy]}),[mkLog("월간항목 복사",null,`${copy.title} -> ${nextMonth}`)]);
    setMlyDraft(null);
    setMlyDate(nextMonth);
  };
  const editMlyHistory=(hid,text)=>{
    const t=text.trim();if(!t)return;
    setMlyDraft((d)=>({...d,history:(d.history||[]).map((h)=>h.id===hid?{...h,text:t,edited:true}:h)}));
  };
  const removeMlyHistory=(hid)=>{
    setMlyDraft((d)=>({...d,history:(d.history||[]).filter((h)=>h.id!==hid)}));
  };
  const addMlySubHistory=(subId,text)=>{
    const t=text.trim();if(!t)return;
    const entry={id:uid(),text:t,author:me||"익명",ts:Date.now()};
    setMlyDraft((d)=>({...d,subs:d.subs.map((s)=>s.id===subId?{...s,history:[...(s.history||[]),entry]}:s)}));
  };
  const editMlySubHistory=(subId,hid,text)=>{
    const t=text.trim();if(!t)return;
    setMlyDraft((d)=>({...d,subs:d.subs.map((s)=>s.id===subId?{...s,history:(s.history||[]).map((h)=>h.id===hid?{...h,text:t,edited:true}:h)}:s)}));
  };
  const removeMlySubHistory=(subId,hid)=>{
    setMlyDraft((d)=>({...d,subs:d.subs.map((s)=>s.id===subId?{...s,history:(s.history||[]).filter((h)=>h.id!==hid)}:s)}));
  };
  const addMlySubHistoryDirect=(monthlyId,subId,text)=>{
    const t=text.trim();if(!t)return;
    const entry={id:uid(),text:t,author:me||"익명",ts:Date.now()};
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).map((s)=>s.id===subId?{...s,history:[...(s.history||[]),entry]}:s),updatedAt:Date.now()}:m)}),[]);
  };
  const editMlySubHistoryDirect=(monthlyId,subId,hid,text)=>{
    const t=text.trim();if(!t)return;
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).map((s)=>s.id===subId?{...s,history:(s.history||[]).map((h)=>h.id===hid?{...h,text:t,edited:true}:h)}:s),updatedAt:Date.now()}:m)}),[]);
  };
  const removeMlySubHistoryDirect=(monthlyId,subId,hid)=>{
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).map((s)=>s.id===subId?{...s,history:(s.history||[]).filter((h)=>h.id!==hid)}:s),updatedAt:Date.now()}:m)}),[]);
  };
  const addMlySubDirect=(monthlyId,text)=>{
    const t=text.trim();if(!t)return;
    const sub={id:uid(),text:t,done:false,history:[],subsubs:[]};
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:[...(m.subs||[]),sub],updatedAt:Date.now()}:m)}),[]);
  };
  const editMlySubDirect=(monthlyId,subId,text)=>{
    const t=text.trim();if(!t)return;
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).map((s)=>s.id===subId?{...s,text:t,updatedAt:Date.now()}:s),updatedAt:Date.now()}:m)}),[]);
  };
  const removeMlySubDirect=(monthlyId,subId)=>{
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).filter((s)=>s.id!==subId),updatedAt:Date.now()}:m)}),[]);
  };
  const addMlySubsubDirect=(monthlyId,subId,text)=>{
    const t=text.trim();if(!t)return;
    const item={id:uid(),text:t,done:false};
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).map((s)=>s.id===subId?{...s,subsubs:[...(s.subsubs||[]),item]}:s),updatedAt:Date.now()}:m)}),[]);
  };
  const toggleMlySubsubDirect=(monthlyId,subId,subsubId)=>{
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).map((s)=>s.id===subId?{...s,subsubs:(s.subsubs||[]).map((x)=>x.id===subsubId?{...x,done:!x.done}:x)}:s),updatedAt:Date.now()}:m)}),[]);
  };
  const removeMlySubsubDirect=(monthlyId,subId,subsubId)=>{
    commit((d)=>({...d,monthlies:(d.monthlies||[]).map((m)=>m.id===monthlyId?{...m,subs:(m.subs||[]).map((s)=>s.id===subId?{...s,subsubs:(s.subsubs||[]).filter((x)=>x.id!==subsubId)}:s),updatedAt:Date.now()}:m)}),[]);
  };

  /* ── 반복업무 3단(대분류>중분류>소분류) ── */
  const rItems=useMemo(()=>(data.rItems||[]).filter((x)=>!x.deleted),[data.rItems]);
  const riTree=useMemo(()=>{
    const cats=[];
    rItems.forEach((it)=>{
      let cat=cats.find((c)=>c.name===it.cat);
      if(!cat){cat={name:it.cat,subs:[]};cats.push(cat);}
      let sub=cat.subs.find((s)=>s.name===it.sub);
      if(!sub){sub={name:it.sub,items:[]};cat.subs.push(sub);}
      sub.items.push(it);
    });
    cats.forEach((c)=>c.subs.forEach((s)=>s.items.sort((a,b)=>(a.order??999)-(b.order??999))));
    const mn=(arr,k)=>Math.min(...arr.map((x)=>x[k]??1e9));
    cats.forEach((c)=>c.subs.sort((a,b)=>mn(a.items,"sorder")-mn(b.items,"sorder")));
    cats.sort((a,b)=>mn(a.subs.flatMap((s)=>s.items),"corder")-mn(b.subs.flatMap((s)=>s.items),"corder"));
    return cats;
  },[rItems]);
  const riCatNames=useMemo(()=>[...new Set(rItems.map((x)=>x.cat))].filter(Boolean).sort(),[rItems]);
  const riSubNames=useMemo(()=>(cat)=>[...new Set(rItems.filter((x)=>x.cat===cat).map((x)=>x.sub))].filter(Boolean).sort(),[rItems]);
  const saveRi=()=>{
    const {cat,sub,title}=riAdd;
    if(!cat?.trim()||!sub?.trim()||!title?.trim()){alert("대분류·중분류·소분류를 모두 입력하세요.");return;}
    const now=Date.now();
    if(riAdd.id){
      commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id===riAdd.id?{...x,cat:cat.trim(),sub:sub.trim(),title:title.trim(),updatedAt:now}:x)}),[mkLog("반복항목 수정",null,title)]);
    }else{
      const rec={id:uid(),cat:cat.trim(),sub:sub.trim(),title:title.trim(),checkins:{},createdAt:now,updatedAt:now,createdBy:me};
      commit((d)=>({...d,rItems:[...(d.rItems||[]),rec]}),[mkLog("반복항목 추가",null,title)]);
    }
    setRiAdd(null);
  };
  const toggleRi=(it,date)=>{
    if(!canEdit)return;
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>{
      if(x.id!==it.id)return x;
      const ck={...(x.checkins||{})};
      if(ck[date])delete ck[date]; else ck[date]={by:me||"익명",ts:Date.now()};
      return {...x,checkins:ck,updatedAt:Date.now()};
    })}),[]);
  };
  const removeRi=(it)=>{commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id===it.id?{...x,deleted:true,updatedAt:Date.now()}:x)}),[mkLog("반복항목 삭제",null,it.title)]);setRiAdd(null);};
  const duplicateRi=(it)=>{
    const now=Date.now();
    const copy={id:uid(),cat:it.cat,sub:it.sub,title:it.title+" (복사)",checkins:{},issues:[],createdAt:now,updatedAt:now,createdBy:me};
    commit((d)=>({...d,rItems:[...(d.rItems||[]),copy]}),[mkLog("반복항목 복사",null,copy.title)]);
  };
  const reorderRi=(cat,sub,fromId,toId)=>{
    if(!canEdit||fromId===toId)return;
    let group=riTree.find((c)=>c.name===cat)?.subs.find((s)=>s.name===sub)?.items||[];
    let fi=group.findIndex((x)=>x.id===fromId);
    const ti=group.findIndex((x)=>x.id===toId);
    if(ti<0)return;
    if(fi<0){const src=rItems.find((x)=>x.id===fromId);if(!src)return;group=[...group,{...src,cat,sub}];fi=group.length-1;}
    const arr=[...group];
    const [moved]=arr.splice(fi,1);
    arr.splice(ti,0,moved);
    const now=Date.now();
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>{
      const pos=arr.findIndex((a)=>a.id===x.id);
      return pos>=0?{...x,order:pos,cat:x.id===fromId?cat:x.cat,sub:x.id===fromId?sub:x.sub,updatedAt:now}:x;
    })}),[]);
  };
  const reorderRiCats=(fromCat,toCat)=>{
    if(!canEdit||fromCat===toCat)return;
    const arr=riTree.map((c)=>c.name);const fi=arr.indexOf(fromCat),ti=arr.indexOf(toCat);if(fi<0||ti<0)return;
    const [m]=arr.splice(fi,1);arr.splice(ti,0,m);const now=Date.now();
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.deleted?x:{...x,corder:arr.indexOf(x.cat),updatedAt:now})}),[]);
  };
  const reorderRiSubs=(cat,fromSub,toSub)=>{
    if(!canEdit||fromSub===toSub)return;
    const arr=(riTree.find((c)=>c.name===cat)?.subs||[]).map((s)=>s.name);const fi=arr.indexOf(fromSub),ti=arr.indexOf(toSub);if(fi<0||ti<0)return;
    const [m]=arr.splice(fi,1);arr.splice(ti,0,m);const now=Date.now();
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.cat===cat&&!x.deleted?{...x,sorder:arr.indexOf(x.sub),updatedAt:now}:x)}),[]);
  };
  const moveRiToSub=(id,cat,sub)=>{if(!canEdit)return;const now=Date.now();commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id===id?{...x,cat,sub,updatedAt:now}:x)}),[]);};

  const riIssues=useMemo(()=>{
    const out=[];
    rItems.forEach((it)=>(it.issues||[]).forEach((i)=>out.push({...i,itemId:it.id,path:`${it.cat} > ${it.sub} > ${it.title}`})));
    return out.sort((a,b)=>{
      if(!!a.resolved!==!!b.resolved)return a.resolved?1:-1;
      const ao=a.order,bo=b.order;
      if(ao!=null&&bo!=null)return ao-bo;
      if(ao!=null)return -1;
      if(bo!=null)return 1;
      return b.ts-a.ts;
    });
  },[rItems]);
  const addRiIssue=(itemId,text)=>{
    const t=text.trim();if(!t)return;
    const iss={id:uid(),text:t,author:me||"익명",ts:Date.now(),resolved:false,subs:[]};
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id===itemId?{...x,issues:[iss,...(x.issues||[])],updatedAt:Date.now()}:x)}),[mkLog("반복항목 이슈 등록",null,t.slice(0,30))]);
  };
  const toggleRiIssue=(itemId,issueId)=>{
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id!==itemId?x:{...x,issues:(x.issues||[]).map((i)=>i.id===issueId?{...i,resolved:!i.resolved,resolvedBy:me}:i),updatedAt:Date.now()})}),[]);
  };
  const removeRiIssue=(itemId,issueId)=>{
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id!==itemId?x:{...x,issues:(x.issues||[]).filter((i)=>i.id!==issueId),updatedAt:Date.now()})}),[]);
  };
  const duplicateRiIssue=(itemId,issue)=>{
    const copy={id:uid(),text:issue.text+" (복사)",author:me||"익명",ts:Date.now(),resolved:false,subs:[]};
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id===itemId?{...x,issues:[copy,...(x.issues||[])],updatedAt:Date.now()}:x)}),[mkLog("반복항목 이슈 복사",null,copy.text.slice(0,30))]);
  };
  const editRiIssueText=(itemId,issueId,text)=>{
    const t=text.trim();if(!t)return;
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id!==itemId?x:{...x,issues:(x.issues||[]).map((i)=>i.id===issueId?{...i,text:t,edited:true}:i),updatedAt:Date.now()})}),[]);
  };
  const addRiIssueSub=(itemId,issueId,text)=>{
    const t=text.trim();if(!t)return;
    const sub={id:uid(),text:t,author:me||"익명",ts:Date.now()};
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id!==itemId?x:{...x,issues:(x.issues||[]).map((i)=>i.id===issueId?{...i,subs:[...(i.subs||[]),sub]}:i),updatedAt:Date.now()})}),[]);
  };
  const removeRiIssueSub=(itemId,issueId,subId)=>{
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id!==itemId?x:{...x,issues:(x.issues||[]).map((i)=>i.id===issueId?{...i,subs:(i.subs||[]).filter((s)=>s.id!==subId)}:i),updatedAt:Date.now()})}),[]);
  };
  const editRiIssueSub=(itemId,issueId,subId,text)=>{
    const t=text.trim();if(!t)return;
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>x.id!==itemId?x:{...x,issues:(x.issues||[]).map((i)=>i.id===issueId?{...i,subs:(i.subs||[]).map((s)=>s.id===subId?{...s,text:t,edited:true}:s)}:i),updatedAt:Date.now()})}),[]);
  };
  const reorderRiIssue=(fromId,toId)=>{
    if(!canEdit||fromId===toId)return;
    const ordered=riIssues.filter((i)=>!i.resolved);
    const fi=ordered.findIndex((i)=>i.id===fromId);
    const ti=ordered.findIndex((i)=>i.id===toId);
    if(fi<0||ti<0)return;
    const arr=[...ordered];
    const [moved]=arr.splice(fi,1);
    arr.splice(ti,0,moved);
    const now=Date.now();
    const orderMap=new Map(arr.map((i,idx)=>[i.id,idx]));
    commit((d)=>({...d,rItems:(d.rItems||[]).map((x)=>{
      if(!(x.issues||[]).length)return x;
      let changed=false;
      const issues=x.issues.map((i)=>{
        if(orderMap.has(i.id)){changed=true;return {...i,order:orderMap.get(i.id)};}
        return i;
      });
      return changed?{...x,issues,updatedAt:now}:x;
    })}),[]);
  };

  /* ── 메모 ── */
  const memoItems=useMemo(()=>(data.memoItems||[]).filter((x)=>!x.deleted),[data.memoItems]);
  const memoCatNames=useMemo(()=>[...new Set(memoItems.map((x)=>x.cat).filter(Boolean))].sort(),[memoItems]);
  const memoSubNames=useMemo(()=>(cat)=>[...new Set(memoItems.filter((x)=>x.cat===cat).map((x)=>x.sub).filter(Boolean))].sort(),[memoItems]);
  const memoFiltered=useMemo(()=>{
    let list=memoItems;
    if(memoCatFilter!=="전체")list=list.filter((x)=>(x.cat||"미분류")===memoCatFilter);
    const q=memoQuery.trim().toLowerCase();
    if(q)list=list.filter((x)=>`${x.cat||""} ${x.sub||""} ${x.title||""} ${x.text||""} ${(x.subs||[]).map((s)=>s.text).join(" ")}`.toLowerCase().includes(q));
    return list.slice().sort((a,b)=>(a.order??999)-(b.order??999));
  },[memoItems,memoCatFilter,memoQuery]);
  const memoCatOptions=useMemo(()=>["전체",...new Set(memoItems.map((x)=>x.cat||"미분류"))],[memoItems]);
  const saveMemo=()=>{
    const text=(memoDraft.text||"").trim();
    if(!text){alert("메모 내용을 입력하세요.");return;}
    const now=Date.now();
    if(memoDraft.id){
      commit((d)=>({...d,memoItems:(d.memoItems||[]).map((x)=>x.id===memoDraft.id?{...x,cat:(memoDraft.cat||"").trim(),sub:(memoDraft.sub||"").trim(),title:(memoDraft.title||"").trim(),text,updatedAt:now}:x)}),[mkLog("메모 수정",null,text.slice(0,30))]);
    }else{
      const rec={id:uid(),cat:(memoDraft.cat||"").trim(),sub:(memoDraft.sub||"").trim(),title:(memoDraft.title||"").trim(),text,subs:[],createdAt:now,updatedAt:now,createdBy:me};
      commit((d)=>({...d,memoItems:[...(d.memoItems||[]),rec]}),[mkLog("메모 생성",null,text.slice(0,30))]);
    }
    setMemoDraft(null);
  };
  const removeMemo=(m)=>{commit((d)=>({...d,memoItems:(d.memoItems||[]).map((x)=>x.id===m.id?{...x,deleted:true,updatedAt:Date.now()}:x)}),[mkLog("메모 삭제",null,(m.text||"").slice(0,30))]);setMemoDraft(null);};
  const duplicateMemo=(m)=>{
    const now=Date.now();
    const copy={id:uid(),cat:m.cat,sub:m.sub,title:m.title?m.title+" (복사)":"",text:m.text,subs:[],order:null,createdAt:now,updatedAt:now,createdBy:me};
    commit((d)=>({...d,memoItems:[...(d.memoItems||[]),copy]}),[mkLog("메모 복사",null,(copy.text||"").slice(0,30))]);
  };
  const reorderMemo=(fromId,toId)=>{
    if(!canEdit||fromId===toId)return;
    const arr=[...memoFiltered];
    const fi=arr.findIndex((x)=>x.id===fromId);
    const ti=arr.findIndex((x)=>x.id===toId);
    if(fi<0||ti<0)return;
    const [moved]=arr.splice(fi,1);
    arr.splice(ti,0,moved);
    const now=Date.now();
    commit((d)=>({...d,memoItems:(d.memoItems||[]).map((x)=>{
      const pos=arr.findIndex((a)=>a.id===x.id);
      return pos>=0?{...x,order:pos,updatedAt:now}:x;
    })}),[]);
  };
  const addMemoSub=(memoId,text)=>{
    const t=text.trim();if(!t)return;
    const sub={id:uid(),text:t,author:me||"익명",ts:Date.now()};
    commit((d)=>({...d,memoItems:(d.memoItems||[]).map((x)=>x.id===memoId?{...x,subs:[...(x.subs||[]),sub],updatedAt:Date.now()}:x)}),[]);
  };
  const editMemoSub=(memoId,subId,text)=>{
    const t=text.trim();if(!t)return;
    commit((d)=>({...d,memoItems:(d.memoItems||[]).map((x)=>x.id===memoId?{...x,subs:(x.subs||[]).map((s)=>s.id===subId?{...s,text:t,edited:true}:s),updatedAt:Date.now()}:x)}),[]);
  };
  const removeMemoSub=(memoId,subId)=>{
    commit((d)=>({...d,memoItems:(d.memoItems||[]).map((x)=>x.id===memoId?{...x,subs:(x.subs||[]).filter((s)=>s.id!==subId),updatedAt:Date.now()}:x)}),[]);
  };


  /* ── 마인드맵 (계층형) ── */
  const mindmaps=useMemo(()=>(data.mindmaps||[]).filter((m)=>!m.deleted),[data.mindmaps]);
  const mmMakeNode=(text,color)=>({id:uid(),text:text||"노드",color:color||null,children:[],collapsed:false});
  const mmSaveToDB=(id,tree,title)=>{
    const now=Date.now();
    const exists=(data.mindmaps||[]).find((m)=>m.id===id);
    if(exists){commit((d)=>({...d,mindmaps:(d.mindmaps||[]).map((m)=>m.id===id?{...m,tree,title:title||m.title,updatedAt:now}:m)}),[]);}
    else{commit((d)=>({...d,mindmaps:[...(d.mindmaps||[]),{id,title:title||"새 마인드맵",tree,createdAt:now,updatedAt:now,createdBy:me}]}),[]);}
  };
  const loadMm=(mm)=>{setMmId(mm.id);setMmTree(JSON.parse(JSON.stringify(mm.tree||mmMakeNode("중심"))));setMmSel(null);setMmEditId(null);};
  const deleteMm=(id)=>{
    commit((d)=>({...d,mindmaps:(d.mindmaps||[]).map((m)=>m.id===id?{...m,deleted:true,updatedAt:Date.now()}:m)}),[]);
    if(mmId===id){setMmId(null);setMmTree(null);}
  };
  const duplicateMm=(mm)=>{
    const id=uid();const now=Date.now();
    const deepCopy=(node)=>({...node,id:uid(),children:(node.children||[]).map(deepCopy)});
    commit((d)=>({...d,mindmaps:[...(d.mindmaps||[]),{id,title:(mm.title||"맵")+" (복사)",tree:deepCopy(mm.tree||{}),createdAt:now,updatedAt:now,createdBy:me}]}),[]);
  };
  // 트리 조작 헬퍼
  const mmUpdateNode=(tree,targetId,updater)=>{
    if(!tree)return tree;
    if(tree.id===targetId)return updater(tree);
    return {...tree,children:(tree.children||[]).map((c)=>mmUpdateNode(c,targetId,updater))};
  };
  const mmDeleteNode=(tree,targetId)=>{
    if(!tree)return tree;
    return {...tree,children:(tree.children||[]).filter((c)=>c.id!==targetId).map((c)=>mmDeleteNode(c,targetId))};
  };

  /* ── 카페24 상품 스케줄러 ── */
  const C24_MALL='slowrocket';
  const C24_CLIENT_ID='XUlWW7h7N9claZtHu37zhA';
  const C24_REDIRECT='https://work-board-one.vercel.app';
  const c24AddLog=(msg)=>setC24Log((l)=>{const t=new Date().toLocaleTimeString();const next=[...l,`[${t}] ${msg}`].slice(-100);try{localStorage.setItem('c24_log'+c24Sfx,JSON.stringify(next));}catch(e){}return next;});
  // 다른 컴퓨터/GitHub Actions가 갱신한 스케줄을 Firestore에서 받아와 반영 (localStorage는 최초 로딩용 캐시일 뿐)
  useEffect(()=>{
    if(Array.isArray(data['cafe24_schedules'+c24Sfx])){
      const list=data['cafe24_schedules'+c24Sfx].filter((s)=>!s.deleted);
      setC24Schedules(list);
      try{localStorage.setItem('c24_schedules'+c24Sfx,JSON.stringify(list));}catch(e){}
    }
  },[data['cafe24_schedules'+c24Sfx],c24Brand]); // eslint-disable-line react-hooks/exhaustive-deps
  const c24TokenValid=()=>c24TokenRef.current&&c24Expiry>Date.now();
  // 토큰 state가 바뀔 때 ref도 동기화
  useEffect(()=>{c24TokenRef.current=c24Token;},[c24Token]);
  // 다른 컴퓨터/세션에서 인증한 토큰을 Firestore에서 받아와 반영 (localStorage는 최초 로딩용 캐시일 뿐)
  useEffect(()=>{
    const td=data['cafe24_token_data'+c24Sfx];
    if(td&&td.access_token&&td.expiry&&td.expiry>c24Expiry){
      setC24Token(td.access_token);
      setC24Expiry(td.expiry);
      if(td.refresh_token)setC24RefreshToken(td.refresh_token);
      try{
        localStorage.setItem('c24_token'+c24Sfx,td.access_token);
        localStorage.setItem('c24_expiry'+c24Sfx,td.expiry);
        if(td.refresh_token)localStorage.setItem('c24_refresh_token'+c24Sfx,td.refresh_token);
      }catch(e){}
    }
  },[data['cafe24_token_data'+c24Sfx],c24Brand]); // eslint-disable-line react-hooks/exhaustive-deps
  const c24SaveSchedules=(list)=>{
    setC24Schedules(list);
    localStorage.setItem('c24_schedules'+c24Sfx,JSON.stringify(list));
    // Firebase에 동기화 (GitHub Actions에서 사용)
    commit((d)=>({...d,['cafe24_schedules'+c24Sfx]:list,updatedAt:Date.now()}),[]);
  };
  const c24StartOAuth=async()=>{
    let mall=C24_MALL,cid=C24_CLIENT_ID,redir=C24_REDIRECT;
    if(c24Brand==='kualo'){
      try{
        const r=await fetch('/api/cafe24-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'config',brand:'kualo'})});
        const c=await r.json();
        if(!c.client_id){alert(c.message||'쿠알로 인증 설정을 불러오지 못했습니다.');return;}
        mall=c.mall;cid=c.client_id;redir=c.redirect_uri;
      }catch(e){alert('쿠알로 인증 설정 조회 실패: '+e.message);return;}
    }
    try{localStorage.setItem('c24_brand',c24Brand);}catch(e){}
    window.location.href=`https://${mall}.cafe24api.com/api/v2/oauth/authorize?response_type=code&client_id=${cid}&redirect_uri=${encodeURIComponent(redir)}&scope=mall.read_product%2Cmall.write_product&state=${c24Brand}`;
  };
  // 브랜드 전환: 해당 브랜드의 토큰/스케줄/로그로 화면 상태 교체 (이후 Firestore 값은 동기화 effect가 반영)
  const c24SwitchBrand=(b)=>{
    if(b===c24Brand)return;
    const sx=b==='kualo'?'_kualo':'';
    const ls=(k)=>{try{return localStorage.getItem(k+sx);}catch(e){return null;}};
    try{localStorage.setItem('c24_brand',b);}catch(e){}
    const td=data['cafe24_token_data'+sx]||{};
    const fl=data['cafe24_schedules'+sx];
    let sch=[];try{sch=JSON.parse(ls('c24_schedules')||'[]');}catch(e){}
    if(Array.isArray(fl))sch=fl.filter((x)=>!x.deleted);
    let lg=[];try{lg=JSON.parse(ls('c24_log')||'[]');}catch(e){}
    setC24Brand(b);
    setC24Token(ls('c24_token')||td.access_token||'');
    setC24Expiry(parseInt(ls('c24_expiry')||td.expiry||'0'));
    setC24RefreshToken(ls('c24_refresh_token')||td.refresh_token||'');
    setC24Schedules(sch);setC24Log(lg);
    setC24SubTab('schedule');setC24SelProduct(null);setC24SearchResult([]);
  };
  const c24SaveToken=(access,expiry,refresh)=>{
    setC24Token(access);setC24Expiry(expiry);
    localStorage.setItem('c24_token'+c24Sfx,access);
    localStorage.setItem('c24_expiry'+c24Sfx,expiry);
    if(refresh){setC24RefreshToken(refresh);localStorage.setItem('c24_refresh_token'+c24Sfx,refresh);}
    // Firebase에 토큰 동기화 (GitHub Actions에서 사용)
    commit((d)=>({...d,['cafe24_token_data'+c24Sfx]:{access_token:access,expiry,refresh_token:refresh||localStorage.getItem('c24_refresh_token'+c24Sfx)||''},updatedAt:Date.now()}),[]);
  };
  const c24ExchangeCode=async(code)=>{
    c24AddLog('🔄 인증 코드 수신, 토큰 교환 중...');
    try{
      const res=await fetch('/api/cafe24-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,grant_type:'authorization_code',brand:c24Brand})});
      const data=await res.json();
      if(data.access_token){
        const expiry=Date.now()+(data.expires_in||7200)*1000;
        c24SaveToken(data.access_token,expiry,data.refresh_token);
        c24AddLog('✅ 인증 성공! 토큰 발급 완료 (만료: '+Math.round((expiry-Date.now())/60000)+'분 후)');
      }else{c24AddLog('❌ 토큰 교환 실패: '+JSON.stringify(data));}
    }catch(e){c24AddLog('❌ 오류: '+e.message);}
  };
  const c24RefreshAccessToken=async()=>{
    // refresh token은 서버(GitHub Actions)와 공유하는 일회용 값 → 낡은 localStorage 대신 Firestore 최신 값 기준으로 갱신
    let td=null;try{const snap=await getDoc(BOARD_REF());td=snap.exists()?snap.data()['cafe24_token_data'+c24Sfx]:null;}catch(e){}
    if(td&&td.access_token&&td.expiry-Date.now()>600000){ // 서버가 이미 갱신해 둠 → 그대로 사용
      setC24Token(td.access_token);setC24Expiry(td.expiry);
      try{localStorage.setItem('c24_token'+c24Sfx,td.access_token);localStorage.setItem('c24_expiry'+c24Sfx,td.expiry);if(td.refresh_token)localStorage.setItem('c24_refresh_token'+c24Sfx,td.refresh_token);}catch(e){}
      return true;
    }
    const refresh=td?.refresh_token||localStorage.getItem('c24_refresh_token'+c24Sfx);
    if(!refresh){c24AddLog('⚠ Refresh Token 없음 - 재로그인 필요');return false;}
    c24AddLog('🔄 토큰 자동 갱신 중...');
    try{
      const res=await fetch('/api/cafe24-token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'refresh_token',refresh_token:refresh,brand:c24Brand})});
      const data=await res.json();
      if(data.access_token){
        const expiry=Date.now()+(data.expires_in||7200)*1000;
        c24SaveToken(data.access_token,expiry,data.refresh_token||refresh);
        c24AddLog('✅ 토큰 자동 갱신 완료 (만료: '+Math.round((expiry-Date.now())/60000)+'분 후)');
        return true;
      }else{c24AddLog('❌ 토큰 갱신 실패 - 재로그인 필요: '+JSON.stringify(data));return false;}
    }catch(e){c24AddLog('❌ 갱신 오류: '+e.message);return false;}
  };
  const c24ManualToken=()=>{
    const t=prompt('Access Token 입력:');
    if(!t)return;
    const expiry=Date.now()+7200000;
    setC24Token(t.trim());setC24Expiry(expiry);
    localStorage.setItem('c24_token'+c24Sfx,t.trim());localStorage.setItem('c24_expiry'+c24Sfx,expiry);
    c24AddLog('✅ 토큰 수동 입력 완료');
  };
  const c24SearchProduct=async()=>{
    if(!c24TokenValid()){alert('먼저 카페24 인증을 완료해주세요.');return;}
    if(!c24ProductCode.trim()){alert('상품코드를 입력해주세요. (예: P0000BBC)');return;}
    setC24SearchLoading(true);setC24SearchResult([]);
    try{
      const res=await fetch('/api/cafe24-product',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'search',brand:c24Brand,token:c24Token,productCode:c24ProductCode.trim().toUpperCase()})});
      const data=await res.json();
      const product=data.product;
      if(product){
        setC24SearchResult([product]);
        c24AddLog(`🔍 상품 조회 완료: #${product.product_no} ${product.product_name}`);
      }else{c24AddLog('❌ 상품을 찾을 수 없습니다: '+c24ProductCode);}
    }catch(e){c24AddLog('❌ 조회 오류: '+e.message);}
    setC24SearchLoading(false);
  };
  // 마스터 이미지 추가 - 카페24에 즉시 업로드 후 URL만 저장
  const c24Api=async(body)=>{
    const res=await fetch('/api/cafe24-product',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,brand:c24Brand,token:c24TokenRef.current})});
    return res.json();
  };

  const c24SearchByCode=async(code)=>{
    const d=await c24Api({action:'search',productCode:code});
    return d.product||null;
  };

  const c24GetProduct=async(no)=>{
    const d=await c24Api({action:'get',productNo:no});
    return d.product||null;
  };

  const addMasterImages=async(files)=>{
    if(!c24TokenValid()){setEdMsg("❌ 카페24 로그인 필요 — 이미지를 저장하려면 먼저 로그인하세요");return;}
    setEdMsg('이미지 업로드 중...');
    const cur=(data.edMasterImages||{})[edCat]||[];
    const newImgs=[];
    for(let i=0;i<files.length;i++){
      const f=files[i];
      setEdMsg(`이미지 업로드 중... (${i+1}/${files.length})`);
      const b64full=await readFileAsBase64(f);
      const base64=b64full.split(',')[1];
      // 카페24에 업로드
      const upR=await c24Api({action:'uploadImage',imageBase64:base64,imageName:f.name});
      const url=upR?.images?.[0]?.path||upR?.images?.[0]?.image_path||upR?.images?.[0]?.url;
      if(!url){setEdMsg(`❌ ${f.name} 업로드 실패: `+JSON.stringify(upR));return;}
      newImgs.push({id:uid(),url,name:f.name,createdAt:Date.now()});
    }
    commit((d)=>({...d,edMasterImages:{...(d.edMasterImages||{}),[edCat]:[...cur,...newImgs]},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
    setEdMsg(`✅ ${newImgs.length}장 업로드 완료`);
  };

  // 링크(URL)로 마스터 이미지 추가 — 용량 제한 없이 카페24가 서버에서 직접 가져옴
  const addMasterImageFromUrl=async(url)=>{
    const u=(url||"").trim();
    if(!u){setEdMsg("❌ 이미지 링크를 입력하세요");return;}
    if(!c24TokenValid()){setEdMsg("❌ 카페24 로그인 필요 — 이미지를 저장하려면 먼저 로그인하세요");return;}
    setEdMsg('링크에서 이미지 가져오는 중...');
    const cur=(data.edMasterImages||{})[edCat]||[];
    const upR=await c24Api({action:'uploadImageFromUrl',imageUrl:u});
    const resultUrl=upR?.images?.[0]?.path||upR?.images?.[0]?.image_path||upR?.images?.[0]?.url;
    if(!resultUrl){setEdMsg("❌ 링크 업로드 실패: "+JSON.stringify(upR));return;}
    const fname=u.split('/').pop().split('?')[0]||'img.jpg';
    commit((d)=>({...d,edMasterImages:{...(d.edMasterImages||{}),[edCat]:[...cur,{id:uid(),url:resultUrl,name:decodeURIComponent(fname),createdAt:Date.now()}]},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
    setEdMsg(`✅ 링크에서 이미지 추가 완료`);
  };

  const replaceMasterImage=async(idx,file)=>{
    if(!c24TokenValid()){setEdMsg("❌ 카페24 로그인 필요");return;}
    setEdMsg(`${idx+1}번 이미지 교체 중...`);
    const b64full=await readFileAsBase64(file);
    const base64=b64full.split(',')[1];
    const upR=await c24Api({action:'uploadImage',imageBase64:base64,imageName:file.name});
    const url=upR?.images?.[0]?.path||upR?.images?.[0]?.image_path||upR?.images?.[0]?.url;
    if(!url){setEdMsg("❌ 업로드 실패: "+JSON.stringify(upR));return;}
    const imgs=[...((data.edMasterImages||{})[edCat]||[])];
    imgs[idx]={...imgs[idx],url,name:file.name,updatedAt:Date.now()};
    commit((d)=>({...d,edMasterImages:{...(d.edMasterImages||{}),[edCat]:imgs},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
    setEdChanged((prev)=>({...prev,[idx]:true}));
    setEdMsg(`✅ ${idx+1}번 이미지 교체 완료`);
  };

  const replaceMasterImageFromUrl=async(idx,url)=>{
    const u=(url||"").trim();
    if(!u)return;
    if(!c24TokenValid()){setEdMsg("❌ 카페24 로그인 필요");return;}
    setEdMsg(`${idx+1}번 이미지 링크로 교체 중...`);
    const upR=await c24Api({action:'uploadImageFromUrl',imageUrl:u});
    const resultUrl=upR?.images?.[0]?.path||upR?.images?.[0]?.image_path||upR?.images?.[0]?.url;
    if(!resultUrl){setEdMsg("❌ 업로드 실패: "+JSON.stringify(upR));return;}
    const fname=decodeURIComponent(u.split('/').pop().split('?')[0]||'img.jpg');
    const imgs=[...((data.edMasterImages||{})[edCat]||[])];
    imgs[idx]={...imgs[idx],url:resultUrl,name:fname,updatedAt:Date.now()};
    commit((d)=>({...d,edMasterImages:{...(d.edMasterImages||{}),[edCat]:imgs},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
    setEdChanged((prev)=>({...prev,[idx]:true}));
    setEdMsg(`✅ ${idx+1}번 이미지 링크로 교체 완료`);
  };

  const sendImages=async(imgIdxs)=>{
    if(!c24TokenValid()){setEdMsg("❌ 카페24 로그인 필요");return;}
    const checkedCodes=Object.entries(edChecked).filter(([,v])=>v).map(([k])=>k);
    if(!checkedCodes.length){setEdMsg("❌ [상품 목록] 탭에서 상품을 먼저 체크하세요");setEdSubTab('products');return;}
    const masterImgs=(data.edMasterImages||{})[edCat]||[];
    if(!masterImgs.length){setEdMsg("❌ 마스터 이미지가 없습니다");return;}
    setEdSending(true);
    const log={ts:Date.now(),cat:edCat,codes:checkedCodes,imgIdxs,ok:false,msg:''};
    try{
      // 이미지가 카페24에 이미 업로드돼 URL로 저장됨 — 업로드 불필요
      const uploadedUrls={};
      for(const idx of imgIdxs){
        const img=masterImgs[idx];if(!img)continue;
        if(img.url){uploadedUrls[idx]=img.url;}
        else{setEdMsg(`❌ ${idx+1}번 이미지 URL 없음 — 이미지를 다시 추가해주세요`);setEdSending(false);return;}
      }
      // 2) 각 상품에 상세설명 적용
      // 기존 상세설명에서 마스터 이미지 URL만 교체하는 방식
      // 전체 전송이면 전체 HTML 재구성, 부분이면 기존 HTML에서 해당 img만 교체
      const isFullSend=imgIdxs.length===masterImgs.length;
      let successCount=0;
      for(const code of checkedCodes){
        setEdMsg(`상품 처리 중... ${code}`);
        const found=await c24SearchByCode(code);
        if(!found){setEdMsg(`❌ ${code} 상품 조회 실패`);continue;}
        let descHtml='';
        if(isFullSend){
          // 전체: 마스터 이미지 순서대로 HTML 구성
          for(let i=0;i<masterImgs.length;i++){
            const url=uploadedUrls[i]||masterImgs[i].lastUrl||'';
            if(url)descHtml+=`<div style="width:100%;text-align:center;"><img src="${url}" style="max-width:100%;display:block;margin:0 auto;" /></div>\n`;
          }
        }else{
          // 부분: 기존 상세에서 변경된 번호의 img만 교체
          const detail=await c24GetProduct(found.product_no);
          descHtml=detail?.description||'';
          // img 태그 순서대로 파싱해서 해당 인덱스만 교체
          const imgTags=[...descHtml.matchAll(/<div[^>]*><img[^>]*><\/div>/g)];
          for(const idx of imgIdxs){
            const url=uploadedUrls[idx];if(!url)continue;
            const newTag=`<div style="width:100%;text-align:center;"><img src="${url}" style="max-width:100%;display:block;margin:0 auto;" /></div>`;
            if(imgTags[idx])descHtml=descHtml.replace(imgTags[idx][0],newTag);
            else descHtml+=newTag+'\n';
          }
        }
        const d=await c24Api({action:'update',productNo:found.product_no,payload:{
          description:descHtml,
          ...(edSummary[edCat]?{summary_description:edSummary[edCat]}:{})
        }});
        if(d.product){
          successCount++;
          // lastSentAt 업데이트
          await commit((dd)=>({...dd,edProducts:{...(dd.edProducts||{}),[edCat]:(dd.edProducts||{})[edCat]?.map((p)=>p.code===code?{...p,lastSentAt:Date.now()}:p)||[]},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
        }
      }
      // 마스터 이미지에 lastUrl 저장
      const updatedMaster=masterImgs.map((img,i)=>uploadedUrls[i]?{...img,lastUrl:uploadedUrls[i]}:img);
      await commit((dd)=>({...dd,edMasterImages:{...(dd.edMasterImages||{}),[edCat]:updatedMaster},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
      setEdChanged({});
      log.ok=true;log.msg=`${successCount}/${checkedCodes.length}개 상품 전송 완료`;
      setEdMsg(`✅ ${successCount}/${checkedCodes.length}개 상품 전송 완료!`);
    }catch(e){
      log.msg='오류: '+e.message;
      setEdMsg("❌ 오류: "+e.message);
    }
    setEdSendLog((p)=>[...p,log]);
    setEdSending(false);
  };
  const c24UpdateProduct=async(productNo,payload)=>{
    const res=await c24Api({action:'update',productNo,payload});
    if(!res||!res.product)c24AddLog(`❌ 상품 ${productNo} 수정 실패: `+JSON.stringify(res).slice(0,150));
    return !!(res&&res.product);
  };
  // 진짜 "품절" 처리: 상품의 모든 품목(옵션) 재고를 0으로 만들고 품절표시를 켠 뒤 판매도 중지
  const c24MarkSoldout=async(productNo)=>{
    const vRes=await c24Api({action:'getVariants',productNo});
    const variants=vRes?.variants||[];
    if(!variants.length){
      c24AddLog(`⚠ 품목을 찾을 수 없음: #${productNo} — 판매중지만 처리`);
      return await c24UpdateProduct(productNo,{selling:'F'});
    }
    let allOk=true;
    for(const v of variants){
      const code=v.variant_code;
      const r=await c24Api({action:'updateVariantInventory',productNo,variantCode:code,payload:{use_inventory:'T',display_soldout:'T',quantity:0}});
      if(r?.error){allOk=false;c24AddLog(`❌ 품목 ${code} 품절처리 실패: `+JSON.stringify(r).slice(0,120));}
    }
    await c24UpdateProduct(productNo,{selling:'F'});
    return allOk;
  };
  const c24AddSchedule=()=>{
    if(!c24SelProduct){alert('상품을 먼저 선택해주세요.');return;}
    if(!c24OpenAt&&!c24CloseAt){alert('오픈 또는 종료 일시를 입력해주세요.');return;}
    if(c24OpenAt&&c24CloseAt&&new Date(c24OpenAt)>=new Date(c24CloseAt)){alert('오픈 일시가 종료 일시보다 앞이어야 합니다.');return;}
    const s={id:Date.now().toString(36),productNo:c24SelProduct.no,productName:c24SelProduct.name,openAt:c24OpenAt||null,closeAt:c24CloseAt||null,openSelling:c24OpenSelling,openDisplay:c24OpenDisplay,closeAction:c24CloseAction,openDone:false,closeDone:false};
    const next=[...c24Schedules,s];
    c24SaveSchedules(next);
    c24AddLog(`✅ 스케줄 등록: #${s.productNo} ${s.productName} | 오픈:${s.openAt||'없음'} | 종료:${s.closeAt||'없음'}`);
  };
  const c24DeleteSchedule=(id)=>{c24SaveSchedules(c24Schedules.map((s)=>s.id===id?{...s,deleted:true,updatedAt:Date.now()}:s));c24AddLog('🗑 스케줄 삭제');};
  const c24UpdateSchedule=(updated)=>{
    c24SaveSchedules(c24Schedules.map((s)=>s.id===updated.id?{...updated,openDone:false,closeDone:false,error:null}:s));
    c24AddLog(`✏ 스케줄 수정: #${updated.productNo} ${updated.productName}`);
    setC24EditSchedule(null);
  };
  const c24CheckSchedules=useCallback(async()=>{
    // 토큰 만료 10분 전이면 자동 갱신
    if(c24Expiry&&c24Expiry-Date.now()<600000&&c24Expiry>Date.now()){
      await c24RefreshAccessToken();
    }
    if(!c24TokenValid())return;
    const now=new Date();let changed=false;
    const next=await Promise.all(c24Schedules.map(async(s)=>{
      let updated={...s};
      if(s.openAt&&!s.openDone&&new Date(s.openAt)<=now){
        c24AddLog(`🟢 오픈 실행: #${s.productNo}`);
        const ok=await c24UpdateProduct(s.productNo,{display:s.openDisplay,selling:s.openSelling});
        if(ok){updated.openDone=true;c24AddLog(`✅ 오픈 완료: #${s.productNo}`);changed=true;}
        else{updated.error='오픈 실패';changed=true;}
      }
      if(s.closeAt&&!s.closeDone&&new Date(s.closeAt)<=now){
        c24AddLog(`🔴 종료 실행: #${s.productNo} (처리: ${s.closeAction||'soldout'})`);
        let ok;
        if(s.closeAction==='hide')ok=await c24UpdateProduct(s.productNo,{display:'F',selling:'F'});
        else if(s.closeAction==='selling_off')ok=await c24UpdateProduct(s.productNo,{selling:'F'});
        else ok=await c24MarkSoldout(s.productNo);
        if(ok){updated.closeDone=true;c24AddLog(`✅ 종료 완료: #${s.productNo}`);changed=true;}
        else{updated.error='종료 실패';changed=true;}
      }
      return updated;
    }));
    if(changed)c24SaveSchedules(next);
  },[c24Schedules,c24Token,c24Expiry,c24RefreshToken]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const code=params.get('code');
    const error=params.get('error');
    if(error){
      window.history.replaceState({},'',window.location.pathname);
      setView('cafe24');
      setC24Log((l)=>[...l,`❌ 인증 오류: ${error} - ${params.get('error_description')||''}`]);
      return;
    }
    if(code){
      const st=params.get('state')==='kualo'?'kualo':'slowrocket';
      if(st!==c24Brand){ // 다른 브랜드로 인증하고 돌아온 경우: 브랜드를 맞춘 뒤 같은 주소로 다시 로드
        try{localStorage.setItem('c24_brand',st);}catch(e){}
        window.location.reload();
        return;
      }
      setView('cafe24');
      window.history.replaceState({},'',window.location.pathname);
      c24ExchangeCode(code);
    }
  },[]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(()=>{
    if(c24TimerRef.current)clearInterval(c24TimerRef.current);
    c24TimerRef.current=setInterval(c24CheckSchedules,30000);
    return()=>clearInterval(c24TimerRef.current);
  },[c24CheckSchedules]);

  /* ── 래퍼런스 ── */
  const refs=useMemo(()=>(data.refs||[]).filter((r)=>!r.deleted),[data.refs]);
  const refCats=useMemo(()=>effRefCats(data.refCats),[data.refCats]);
  const [refCatFilter, setRefCatFilter] = useState("전체");
  const [refSubFilter, setRefSubFilter] = useState("전체");
  const [refSub2Filter, setRefSub2Filter] = useState("전체");
  const [refQuery, setRefQuery] = useState("");
  const [refImgDrag,setRefImgDrag]=useState(null);
  const [refAddOpen, setRefAddOpen] = useState(false);
  const [refDraft, setRefDraft] = useState(null);
  const [refPasteActive, setRefPasteActive] = useState(false);
  const [refCatEdit, setRefCatEdit] = useState(false);
  const [refNewCat, setRefNewCat] = useState("");
  const refFiltered=useMemo(()=>{
    let list=refs;
    if(refCatFilter==="즐겨찾기")list=list.filter((r)=>r.fav);
    else if(refCatFilter!=="전체")list=list.filter((r)=>r.cat===refCatFilter);
    if(refSubFilter!=="전체")list=list.filter((r)=>(r.sub||"")===refSubFilter);
    if(refSub2Filter!=="전체")list=list.filter((r)=>(r.sub2||"")===refSub2Filter);
    const q=refQuery.trim().toLowerCase();
    if(q)list=list.filter((r)=>`${r.title||""} ${r.memo||""} ${r.cat||""} ${r.sub||""} ${r.sub2||""}`.toLowerCase().includes(q));
    return list;
  },[refs,refCatFilter,refSubFilter,refSub2Filter,refQuery]);
  const refSubOf=(cat)=>[...new Set(refs.filter((r)=>r.cat===cat).map((r)=>r.sub).filter(Boolean))].sort();
  const refSub2Of=(cat,sub)=>[...new Set(refs.filter((r)=>r.cat===cat&&r.sub===sub).map((r)=>r.sub2).filter(Boolean))].sort();
  const [refTab, setRefTab] = useState("ref");
  const [promoDraft, setPromoDraft] = useState(null);
  const [promoFull, setPromoFull] = useState(true);
  const [unsaved, setUnsaved] = useState(()=>{try{const v=localStorage.getItem(UNSAVED_KEY);return v?JSON.parse(v):null;}catch(e){return null;}});
  const dlLastGood=()=>{
    try{const v=JSON.parse(localStorage.getItem(LASTGOOD_KEY)||"null");
      if(!v){alert("보관된 백업이 아직 없습니다.");return;}
      downloadJson(JSON.parse(v.json),`work-board-백업-${new Date(v.ts).toISOString().slice(0,16).replace(/[:T]/g,"")}.json`);
    }catch(e){alert("백업을 읽지 못했습니다.");}
  };
  const restoreUnsaved=()=>{
    if(!unsaved)return;
    let snap=null;try{snap=JSON.parse(unsaved.json);}catch(e){alert("보관된 내용을 읽지 못했습니다.");return;}
    if(!window.confirm(`${new Date(unsaved.ts).toLocaleString()} 에 저장되지 못한 변경 내용을 지금 서버에 반영할까요?\n(현재 서버 내용과 합쳐지며, 지워지는 항목은 없습니다)`))return;
    commit((d)=>mergeData(d,snap),[mkLog("미저장 변경 복구",null,new Date(unsaved.ts).toLocaleString())]);
  };
  const [promoOpen, setPromoOpen] = useState({});
  const [promoQ, setPromoQ] = useState("");
  const [promoCat, setPromoCat] = useState("전체");
  const [promoSt, setPromoSt] = useState("전체");
  const promos=useMemo(()=>(data.promos||[]).filter((x)=>!x.deleted).sort((a,b)=>(b.date||"").localeCompare(a.date||"")||(b.createdAt||0)-(a.createdAt||0)),[data.promos]);
  const promoCats=useMemo(()=>[...new Set(promos.map((x)=>(x.cat||"").trim()).filter(Boolean))].sort(),[promos]);
  const PST=[["before","진행 전","#EBECF0","#626F86"],["doing","진행 중","#E9F2FF","#0C66E4"],["done","완료","#DFFCF0","#1F845A"]];
  const stageOf=(x)=>{if(x.pstage)return x.pstage;const c=promoCalc(x);if(pNum(x.sent)>0||c.rev>0||c.orders>0)return "done";return (x.date||"")>todayStr()?"before":"doing";};
  const promoList=useMemo(()=>{
    let l=promos;
    if(promoSt!=="전체")l=l.filter((x)=>stageOf(x)===promoSt);
    if(promoCat!=="전체")l=l.filter((x)=>(x.cat||"").trim()===promoCat);
    const q=promoQ.trim().toLowerCase();
    if(q){
      l=l.filter((x)=>promoText(x).includes(q));
    }
    return l;
  },[promos,promoCat,promoQ,promoSt]);
  const savedProducts=useMemo(()=>(data.promoProducts||[]).filter((x)=>!x.deleted),[data.promoProducts]);
  const saveProduct=(it)=>{const nm=(it.name||"").trim();if(!nm){alert("상품명을 먼저 입력해 주세요.");return;}
    commit((d)=>{const ex=(d.promoProducts||[]).filter((x)=>!x.deleted&&x.name===nm);
      const row={id:ex[0]?.id||uid(),name:nm,qty:it.qty,list:it.list,sale:it.sale,coupon:it.coupon,pr:it.pr,updatedAt:Date.now()};
      return {...d,promoProducts:ex.length?(d.promoProducts||[]).map((x)=>x.id===row.id?row:x):[...(d.promoProducts||[]),row],updatedAt:Date.now()};},[]);};
  const deleteProduct=(id)=>{if(!window.confirm("저장된 상품을 삭제할까요?"))return;commit((d)=>({...d,promoProducts:(d.promoProducts||[]).map((x)=>x.id===id?{...x,deleted:true,updatedAt:Date.now()}:x),updatedAt:Date.now()}),[]);};
  const copyPromo=(x)=>{const strip=(ns)=>ns.map((n)=>({...n,id:uid(),done:false,children:strip(n.children||[])}));
    setPromoDraft({_new:true,name:(x.name||"")+" (복사)",cat:x.cat,channel:x.channel,date:todayStr(),endDate:"",noSend:x.noSend,
      tree:strip(x.tree||[]),cols:x.cols,feeRate:x.feeRate,vatRate:x.vatRate,costs:(x.costs||[]).map((z)=>({...z,id:uid(),amt:""})),fields:(x.fields||[]).map((f)=>({...f,id:uid(),val:""})),items:(x.items||[]).map((i)=>({...i,id:uid()})),sales:[],comp:x.comp,
      unitCost:x.unitCost,marginRate:x.marginRate,checks:(x.checks||[]).map((c)=>({...c,id:uid(),done:false})),contents:(x.contents||[]).map((c)=>({...c,id:uid(),done:false})),contentsText:x.contentsText||"",ov:{}});};
  const promoDefaults=data.promoDefaults||null;
  const newPromo=()=>{const t=promoDefaults;
    return {_new:true,date:todayStr(),name:"",ov:{},tree:t?.tree?JSON.parse(JSON.stringify(t.tree)):tForm(),
      checks:(t?.checks?.length?t.checks.map((k)=>({...k,id:uid(),done:false})):DEF_CHECKS.map((x)=>({id:uid(),text:x,done:false}))),
      contents:(t?.contents||[]).map((k)=>({...k,id:uid(),done:false})),contentsText:t?.contentsText||"",costs:(t?.costs||[]).map((k)=>({...k,id:uid()})),
      cat:t?.cat||"",channel:t?.channel||"",feeRate:t?.feeRate||"",vatRate:t?.vatRate||"",unitCost:t?.unitCost||"",marginRate:t?.marginRate||"",
      ...(t?.cols?{cols:JSON.parse(JSON.stringify(t.cols))}:{}),sales:[],fields:(t?.fields||[]).map((f)=>({...f,id:uid(),val:""})),
      items:(t?.items||[]).map((i)=>({...i,id:uid(),sold:"",revOv:"",feeOv:"",profitOv:""}))};};
  const saveDefaults=(x)=>{
    if(!window.confirm("지금 화면의 기획양식·체크리스트·비용 항목·요율·구성 상품을 다음 행사부터 기본으로 사용할까요?\n(이 행사 내용은 그대로 유지됩니다)"))return;
    const strip=(ns)=>(ns||[]).map((n)=>({...n,done:false,children:strip(n.children)}));
    commit((d)=>({...d,promoDefaults:{tree:strip(x.tree),checks:(x.checks||[]).map((k)=>({...k,done:false})),contents:(x.contents||[]).map((k)=>({...k,done:false})),contentsText:x.contentsText||"",
      costs:(x.costs||[]).map((k)=>({name:k.name,amt:""})),fields:(x.fields||[]).map((f)=>({...f,val:""})),cat:x.cat||"",channel:x.channel||"",
      feeRate:x.feeRate||"",vatRate:x.vatRate||"",unitCost:x.unitCost||"",marginRate:x.marginRate||"",
      cols:promoCols(x),items:(x.items||[]).map((i)=>({name:i.name,qty:i.qty,list:i.list,sale:i.sale,coupon:i.coupon,pr:i.pr,cost:i.cost,ship:i.ship,cv:i.cv})),
      updatedAt:Date.now()},updatedAt:Date.now()}),[]);
    alert("저장했어요. 다음 [+ 행사 추가]부터 이 양식으로 시작합니다.");};
  const clearDefaults=()=>{if(!window.confirm("저장된 기본 양식을 지울까요? 다음 행사부터 처음 양식으로 돌아갑니다."))return;
    commit((d)=>({...d,promoDefaults:null,updatedAt:Date.now()}),[]);};
  const [promoSaved, setPromoSaved] = useState(0);
  const savePromoKeep=()=>{
    const {_new,...item}=promoDraft;
    if(!(item.name||"").trim()){alert("행사명을 입력해 주세요.");return;}
    const id=item.id||uid();
    if(_new)commit((dd)=>({...dd,promos:[{...item,id,createdAt:Date.now(),createdBy:me||"익명"},...(dd.promos||[])],updatedAt:Date.now()}),[]);
    else commit((dd)=>({...dd,promos:(dd.promos||[]).map((x)=>x.id===item.id?{...item,updatedAt:Date.now()}:x),updatedAt:Date.now()}),[]);
    setPromoDraft({...item,id,_new:false});
    setPromoSaved(Date.now());setTimeout(()=>setPromoSaved(0),2200);
  };
  const savePromo=()=>{
    const {_new,...item}=promoDraft;
    if(!(item.name||"").trim()){alert("행사명을 입력해 주세요.");return;}
    if(_new)commit((d)=>({...d,promos:[{...item,id:uid(),createdAt:Date.now(),createdBy:me||"익명"},...(d.promos||[])],updatedAt:Date.now()}),[]);
    else commit((d)=>({...d,promos:(d.promos||[]).map((x)=>x.id===item.id?{...item,updatedAt:Date.now()}:x),updatedAt:Date.now()}),[]);
    setPromoDraft(null);
  };
  const deletePromo=(id)=>{if(!window.confirm("이 행사 기록을 삭제할까요?"))return;commit((d)=>({...d,promos:(d.promos||[]).map((x)=>x.id===id?{...x,deleted:true,updatedAt:Date.now()}:x),updatedAt:Date.now()}),[]);setPromoDraft(null);};
  const addRef=(item)=>{commit((d)=>({...d,refs:[{...item,id:uid(),createdAt:Date.now(),createdBy:me||"익명"},...(d.refs||[])],updatedAt:Date.now()}),[]);};
  const updateRef=(id,patch)=>{commit((d)=>({...d,refs:(d.refs||[]).map((r)=>r.id===id?{...r,...patch,updatedAt:Date.now()}:r),updatedAt:Date.now()}),[]);};
  const deleteRef=(id)=>{commit((d)=>({...d,refs:(d.refs||[]).map((r)=>r.id===id?{...r,deleted:true}:r),updatedAt:Date.now()}),[]);};
  const addRefCat=(name)=>{const t=name.trim();if(!t||refCats.includes(t))return;commit((d)=>({...d,refCats:[...effRefCats(d.refCats),t],updatedAt:Date.now()}),[]);};
  const deleteRefCat=(name)=>{commit((d)=>({...d,refCats:effRefCats(d.refCats).filter((c)=>c!==name),updatedAt:Date.now()}),[]);};
  const handleRefImages=async(files)=>{
    const imgs=await Promise.all(Array.from(files).map((f)=>resizeImage(f,1600,1600,0.9)));
    imgs.forEach((src)=>setRefDraft((d)=>({...d,images:[...(d?.images||[]),{id:uid(),src}]})));
  };

  // 래퍼런스 화면: 클릭/포커스 없이 어디서든 Ctrl+V로 이미지 붙여넣기
  useEffect(()=>{
    if(view!=="ref"||refTab!=="ref"||!canEdit)return;
    const h=async(e)=>{
      if(e.defaultPrevented)return;
      const it=Array.from(e.clipboardData?.items||[]).find((i)=>i.type.startsWith("image/"));
      if(!it)return;
      e.preventDefault();
      const src=await resizeImage(it.getAsFile(),1600,1600,0.9);
      if(refAddOpen)setRefDraft((d)=>({...d,images:[...(d?.images||[]),{id:uid(),src}]}));
      else{setRefDraft({title:"",cat:refCats[0]||"",memo:"",images:[{id:uid(),src}],fav:false});setRefAddOpen(true);}
    };
    document.addEventListener("paste",h);return()=>document.removeEventListener("paste",h);
  });

  /* ── 재고관리 ── */
  const [todoOver, setTodoOver] = useState(false);
  const [todoDrag, setTodoDrag] = useState(null);
  const [todoOpen, setTodoOpen] = useState(true);
  const [todoExp, setTodoExp] = useState({});
  const [ckSel, setCkSel] = useState("checklist");
  const [stockTab, setStockTab] = useState("naver");
  const [stockSafeEdit, setStockSafeEdit] = useState({});
  const [stockDragId, setStockDragId] = useState(null);
  const [stockViewDate, setStockViewDate] = useState("");
  const [stockHistModal, setStockHistModal] = useState(null);
  const [inboundModal, setInboundModal] = useState(null); // 입고 예정 등록/수정 모달
  const [inboundDraft, setInboundDraft] = useState(null);
  const INBOUND_STEPS=["입고 준비 중","입고중","재고 확인 중","입고 완료"];
  const stockSafe=useMemo(()=>data.stockSafe||{},[data.stockSafe]);
  // 네이버+쿠팡 전체에서 안전재고 미달 항목 (입고 요청 패널용)
  const allAlertItems=useMemo(()=>{
    const result=[];
    const naverRaw=((data.stockData||{}).naver||[]).filter((e)=>NAVER_KEEP_SKUS.has(e.id));
    const coupangRaw=((data.stockData||{}).coupang||[]).filter((e)=>COUPANG_KEEP_SKUS.has(e.id));
    naverRaw.forEach((item)=>{const safe=stockSafe[`naver_${item.id}`];if(safe&&item.stock<safe)result.push({...item,channel:"naver",safe});});
    coupangRaw.forEach((item)=>{const safe=stockSafe[`coupang_${item.id}`];if(safe&&item.stock<safe)result.push({...item,channel:"coupang",safe});});
    return result;
  },[data.stockData,stockSafe]); // eslint-disable-line react-hooks/exhaustive-deps
  const stockItems=useMemo(()=>{
    const raw=(data.stockData||{})[stockTab]||[];
    let filtered;
    if(stockTab==="naver")filtered=raw.filter((e)=>NAVER_KEEP_SKUS.has(e.id));
    else if(stockTab==="coupang")filtered=COUPANG_KEEP_SKUS.size?raw.filter((e)=>COUPANG_KEEP_SKUS.has(e.id)):raw;
    else filtered=raw;
    // 안전재고 미달 항목을 상단에 표시
    const alertSkus=new Set(allAlertItems.filter((a)=>a.channel===stockTab).map((a)=>a.id));
    return [...filtered.filter((e)=>alertSkus.has(e.id)),...filtered.filter((e)=>!alertSkus.has(e.id))];
  },[data.stockData,stockTab,allAlertItems]); // eslint-disable-line react-hooks/exhaustive-deps
  const inboundPlans=useMemo(()=>(data.inboundPlans||[]).filter((p)=>!p.deleted),[data.inboundPlans]);
  const activeInbounds=useMemo(()=>inboundPlans.filter((p)=>p.status!=="입고 완료"),[inboundPlans]);
  // 재고 표의 입고 예정일 매칭: SKU 우선, SKU가 없는 상품(네이버)은 상품명으로 매칭
  const normName=(n)=>(n||"").replace(/\s+/g," ").trim().toLowerCase();
  const findInboundPlan=(item,channel)=>{
    const list=activeInbounds.filter((p)=>p.channel===channel);
    if(item.sku){const bySku=list.find((p)=>p.sku&&p.sku===item.sku);if(bySku)return bySku;}
    const nm=normName(item.name);
    return nm?list.find((p)=>normName(p.productName)===nm)||null:null;
  };
  const addInboundPlan=(plan)=>{commit((d)=>({...d,inboundPlans:[...(d.inboundPlans||[]),{...plan,id:uid(),createdAt:Date.now(),createdBy:me||"익명",logs:[{ts:Date.now(),text:"입고 예정 등록",by:me||"익명"}]}],updatedAt:Date.now()}),[]);};
  const updateInboundPlan=(id,patch)=>{commit((d)=>({...d,inboundPlans:(d.inboundPlans||[]).map((p)=>p.id===id?{...p,...patch,updatedAt:Date.now()}:p),updatedAt:Date.now()}),[]);};
  const deleteInboundPlan=(id)=>{commit((d)=>({...d,inboundPlans:(d.inboundPlans||[]).map((p)=>p.id===id?{...p,deleted:true,updatedAt:Date.now()}:p),updatedAt:Date.now()}),[]);};
  const changeInboundStatus=(id,status)=>{
    commit((d)=>({...d,inboundPlans:(d.inboundPlans||[]).map((p)=>p.id===id?{...p,status,logs:[...(p.logs||[]),{ts:Date.now(),text:`상태 변경: ${status}`,by:me||"익명"}],updatedAt:Date.now()}:p),updatedAt:Date.now()}),[]);
  };
  const addInboundIssue=(id,text,images=[])=>{
    const issue={id:uid(),text,images,ts:Date.now(),by:me||"익명",resolved:false};
    commit((d)=>({...d,inboundPlans:(d.inboundPlans||[]).map((p)=>p.id===id?{...p,issues:[...(p.issues||[]),issue],updatedAt:Date.now()}:p),updatedAt:Date.now()}),[]);
  };
  // 평일 기준 일별 소진율 계산 (주말 제외)
  const calcDailyRate=(rows)=>{
    if(rows.length<2)return null;
    const sorted=[...rows].sort((a,b)=>new Date(a.date)-new Date(b.date));
    const latest=sorted[sorted.length-1];const prev=sorted[sorted.length-2];
    const d1=new Date(prev.date);const d2=new Date(latest.date);
    let weekdays=0;let cur=new Date(d1);
    while(cur<=d2){const dow=cur.getDay();if(dow!==0&&dow!==6)weekdays++;cur.setDate(cur.getDate()+1);}
    if(weekdays<1)weekdays=1;
    return Math.round((prev.stock-latest.stock)/weekdays);
  };

  const parseStockExcel=async(file,channel)=>{
    const buf=await file.arrayBuffer();
    const wb=XLSX.read(buf,{type:'array'});
    const ws=wb.Sheets[wb.SheetNames[0]];
    const today=todayStr();

    if(channel==="naver"){
      // 네이버 양식: 1~2행 안내문, 3행 헤더, 4행부터 데이터
      // 컬럼: SKU ID(0), 바코드(1), SKU 명(2), 보관온도(3), 물류사(4), 물류센터(5), 판매가능 재고수량(6)
      const rows=XLSX.utils.sheet_to_json(ws,{defval:"",header:1});
      // 헤더 행 찾기 (SKU ID가 있는 행)
      let headerIdx=rows.findIndex((r)=>r[0]==="SKU ID");
      if(headerIdx<0){alert("네이버 재고 파일 형식이 맞지 않습니다. (SKU ID 컬럼 없음)");return;}
      // SKU별 재고 합산
      const skuMap={}; // skuId → {name, barcode, stock}
      for(let i=headerIdx+1;i<rows.length;i++){
        const r=rows[i];
        const skuId=String(r[0]||"").trim();
        if(!skuId||!NAVER_KEEP_SKUS.has(skuId))continue;
        const stock=parseInt(r[6]||0,10)||0;
        if(skuMap[skuId]){
          skuMap[skuId].stock+=stock;
        }else{
          skuMap[skuId]={id:skuId,sku:skuId,barcode:String(r[1]||""),name:String(r[2]||""),stock};
        }
      }
      const items=Object.values(skuMap).map((item)=>({...item,date:today}));
      // 기존 히스토리 병합 — existing 순서 기준으로 정렬 유지
      const existing=(data.stockData||{}).naver||[];
      // NAVER_KEEP_SKUS에 없는 항목은 기존 목록에서도 완전 제거
      const filteredExisting=existing.filter((e)=>NAVER_KEEP_SKUS.has(e.id));
      const uploadTs=Date.now();
      // 1) 기존에 있던 항목은 기존 순서 그대로, 재고만 업데이트 (업로드에 없으면 0으로)
      const orderedMerged=filteredExisting.map((e)=>{
        const newItem=skuMap[e.id];
        const prevHistory=e.history||[];
        if(newItem){
          return{...e,stock:newItem.stock,name:newItem.name||e.name,date:today,updatedAt:uploadTs,
            history:[...prevHistory.filter((h)=>h.date!==today),{date:today,stock:newItem.stock}].slice(-30)};
        }
        // 이번 업로드에 없는 항목 → 재고 0으로 기록
        return{...e,stock:0,date:today,updatedAt:uploadTs,
          history:[...prevHistory.filter((h)=>h.date!==today),{date:today,stock:0}].slice(-30)};
      });
      // 2) 기존에 없던 새 항목은 맨 뒤에 추가
      const existingIds=new Set(filteredExisting.map((e)=>e.id));
      const newItems=items.filter((item)=>!existingIds.has(item.id)).map((item)=>({
        ...item,updatedAt:uploadTs,history:[{date:today,stock:item.stock}]
      }));
      const finalMerged=[...orderedMerged,...newItems];
      await commit((d)=>({...d,stockData:{...(d.stockData||{}),naver:finalMerged},updatedAt:Date.now()}),[]);
      alert(`✅ 네이버 재고 업로드 완료 (${items.length}개 SKU)`);

    }else{
      // 쿠팡: D열=SKU ID, E열=상품명, F열=옵션명, H열=판매가능재고
      // 헤더 2행, 데이터 3행부터
      const rows=XLSX.utils.sheet_to_json(ws,{defval:"",header:1});
      let headerIdx=rows.findIndex((r)=>r[0]==="No."||r[3]==="SKU ID"||String(r[0]).trim()==="No.");
      if(headerIdx<0)headerIdx=1; // 기본 2행 헤더
      const skuMap={};
      for(let i=headerIdx+1;i<rows.length;i++){
        const r=rows[i];
        if(!r[0])continue; // 빈 행 스킵
        const skuId=String(r[3]||"").trim();
        if(!skuId||!COUPANG_KEEP_SKUS.has(skuId))continue;
        const stock=parseInt(r[7]||0,10)||0;
        const name=`${String(r[4]||"").trim()} ${String(r[5]||"").trim()}`.trim();
        if(skuMap[skuId]){skuMap[skuId].stock+=stock;}
        else{skuMap[skuId]={id:skuId,sku:skuId,name,stock};}
      }
      const items=Object.values(skuMap).map((item)=>({...item,date:today}));
      const existing=(data.stockData||{}).coupang||[];
      const filteredExisting=existing.filter((e)=>COUPANG_KEEP_SKUS.has(e.id));
      const uploadTs=Date.now();
      const orderedMerged=filteredExisting.map((e)=>{
        const newItem=skuMap[e.id];
        const prevHistory=e.history||[];
        if(newItem){
          return{...e,stock:newItem.stock,name:newItem.name,date:today,updatedAt:uploadTs,
            history:[...prevHistory.filter((h)=>h.date!==today),{date:today,stock:newItem.stock}].slice(-30)};
        }
        return{...e,stock:0,date:today,updatedAt:uploadTs,
          history:[...prevHistory.filter((h)=>h.date!==today),{date:today,stock:0}].slice(-30)};
      });
      const existingIds=new Set(filteredExisting.map((e)=>e.id));
      const newItems=items.filter((item)=>!existingIds.has(item.id)).map((item)=>({
        ...item,updatedAt:uploadTs,history:[{date:today,stock:item.stock}]
      }));
      const finalMerged=[...orderedMerged,...newItems];
      await commit((d)=>({...d,stockData:{...(d.stockData||{}),coupang:finalMerged},updatedAt:Date.now()}),[]);
      alert(`✅ 쿠팡 재고 업로드 완료 (${items.length}개 SKU)`);
    }
  };
  const saveSafeStock=(channel,itemId,val)=>{
    const key=`${channel}_${itemId}`;
    commit((d)=>({...d,stockSafe:{...(d.stockSafe||{}),[key]:parseInt(val,10)||0},updatedAt:Date.now()}),[]);
  };

  const exportJson=()=>{const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(dataRef.current,null,2)],{type:"application/json"}));a.download=`work-board-${todayStr()}.json`;a.click();};
  const importJson=async(file)=>{try{const p=JSON.parse(await file.text());if(!Array.isArray(p.tasks))throw new Error();commit((d)=>mergeData(d,{...emptyData(),...p}),[mkLog("백업 가져오기",null,`${p.tasks.length}건`)]);} catch(e){alert("읽을 수 없는 파일입니다.");}};

  /* 오늘 할 일 (내 것, 오늘 + 지난 미완료 이월) */
  const todoDone=(x)=>{const t=x.taskId?data.tasks.find((k)=>k.id===x.taskId&&!k.deleted):null;return t?(t.status==="done"||!!t.archived):!!x.done;};
  const todayTodos=useMemo(()=>{const t=todayStr();return (data.todos||[]).filter((x)=>!x.deleted&&!(x.taskId&&data.tasks.some((k)=>k.id===x.taskId&&(k.archived||k.status==="done")))&&(x.owner||me)===me&&(x.date===t||(!todoDone(x)&&x.date<t))).sort((a,b)=>((a.rank??1e12)-(b.rank??1e12))||((a.createdAt||0)-(b.createdAt||0)));},[data.todos,data.tasks,me]); // eslint-disable-line react-hooks/exhaustive-deps
  const todayTaskIds=useMemo(()=>new Set(todayTodos.map((x)=>x.taskId).filter(Boolean)),[todayTodos]);
  const addTodo=(text,taskId)=>{const v=(text||"").trim();if(!v)return;if(taskId&&todayTaskIds.has(taskId))return;const now=Date.now();commit((d)=>({...d,todos:[...(d.todos||[]),{id:uid(),text:v,taskId:taskId||"",rank:Math.max(0,...(d.todos||[]).map((x)=>x.rank||0))+1,date:todayStr(),done:false,owner:me||"",createdAt:now,updatedAt:now}],updatedAt:now}),[]);};
  const reorderTodo=(fromId,toId)=>{
    if(!fromId||fromId===toId)return;
    const arr=todayTodos.slice();const fi=arr.findIndex((x)=>x.id===fromId),ti=arr.findIndex((x)=>x.id===toId);
    if(fi<0||ti<0)return;
    const [m]=arr.splice(fi,1);arr.splice(ti,0,m);
    const rk=new Map(arr.map((x,i)=>[x.id,i+1]));const now=Date.now();
    commit((d)=>({...d,todos:(d.todos||[]).map((x)=>rk.has(x.id)?{...x,rank:rk.get(x.id),updatedAt:now}:x),updatedAt:now}),[]);
  };
  const toggleTaskCk=(taskId,ckId)=>{const now=Date.now();commit((d)=>({...d,tasks:d.tasks.map((t)=>t.id===taskId?{...t,checklist:(t.checklist||[]).map((c)=>c.id===ckId?{...c,done:!c.done}:c),updatedAt:now,updatedBy:me}:t),updatedAt:now}),[]);};
  const todoToTask=(td,status)=>{const nid=uid();openNew(status);setDraft((d)=>({...d,id:nid,title:td.text}));patchTodo(td.id,{taskId:nid});};
  const toggleTodo=(x)=>{
    const tk=x.taskId?data.tasks.find((k)=>k.id===x.taskId&&!k.deleted):null;
    if(!tk){patchTodo(x.id,{done:!x.done});return;}
    const now=Date.now(),isDone=tk.status==="done"||!!tk.archived;
    if(!isDone&&!window.confirm(`"${tk.title}" 업무를 완료 처리하고 보관함으로 보낼까요?`))return;
    commit((d)=>({...d,
      todos:(d.todos||[]).map((y)=>y.id===x.id?{...y,prevStatus:isDone?y.prevStatus:tk.status,updatedAt:now}:y),
      tasks:d.tasks.map((t)=>t.id===tk.id?{...t,archived:!isDone,status:isDone?(x.prevStatus&&x.prevStatus!=="done"?x.prevStatus:"todo"):"done",doneAt:isDone?null:now,updatedAt:now,updatedBy:me}:t),
      updatedAt:now}),[mkLog(isDone?"아카이브 해제":"업무 완료·보관",tk,"오늘 할 일에서 "+(isDone?"되돌림":"체크"))]);
  };
  const patchTodo=(id,p)=>{const now=Date.now();commit((d)=>({...d,todos:(d.todos||[]).map((x)=>x.id===id?{...x,...p,updatedAt:now}:x),updatedAt:now}),[]);};

  /* ── 알림 (공용 보드 전용, 탭 열려있을 때만) ── */
  const notify=useCallback((title,body)=>{
    if(!notifOn||typeof Notification==="undefined")return;
    try{const n=new Notification(title,{body,icon:"/favicon.ico"});n.onclick=()=>{window.focus();n.close();};}catch(e){}
  },[notifOn]);

  const myNotifs=useMemo(()=>(data.notifications||[]).filter((n)=>n.to===me).slice().sort((a,b)=>b.ts-a.ts),[data.notifications,me]);
  const unreadNotifs=useMemo(()=>myNotifs.filter((n)=>!n.read),[myNotifs]);
  const markAllNotifsRead=()=>{
    if(!unreadNotifs.length)return;
    commit((d)=>({...d,notifications:(d.notifications||[]).map((n)=>n.to===me?{...n,read:true}:n),updatedAt:Date.now()}),[]);
  };
  const sendManualNotif=(task,targetOwner,msg)=>{
    if(!task||!targetOwner)return;
    const notif={id:uid(),from:me||"익명",to:targetOwner,taskId:task.id,taskTitle:task.title,msg:msg||(me||"팀원")+"님이 \""+task.title+"\" 업무를 업데이트했습니다.",ts:Date.now(),read:false};
    commit((d)=>({...d,notifications:[...(d.notifications||[]),notif],updatedAt:Date.now()}),[]);
  };

  const prevNotifsLen = useRef(null);
  useEffect(()=>{
    if(!notifOn||!me)return;
    const myNotifs=(data.notifications||[]).filter((n)=>n.to===me&&!n.read);
    if(prevNotifsLen.current===null){prevNotifsLen.current=myNotifs.length;return;}
    if(myNotifs.length>prevNotifsLen.current){
      const newOnes=myNotifs.slice(prevNotifsLen.current);
      newOnes.forEach((n)=>{
        const key=`manualnotif:${n.id}`;
        if(!getNotified().has(key)){notify("📬 "+n.taskTitle,n.msg);markNotified(key);}
      });
    }
    prevNotifsLen.current=myNotifs.length;
  },[data.notifications,notifOn,me,notify,getNotified,markNotified]);

  const enableNotif=()=>{
    if(typeof Notification==="undefined"){alert("이 브라우저는 알림을 지원하지 않습니다.");return;}
    if(Notification.permission==="granted"){setNotifOn(true);return;}
    Notification.requestPermission().then((p)=>{setNotifOn(p==="granted");if(p!=="granted")alert("알림이 차단됐습니다. 브라우저 주소창 왼쪽 자물쇠 아이콘에서 알림을 허용해주세요.");});
  };

  useEffect(()=>{
    if(!notifOn){prevTasksRef.current=data.tasks;return;}
    const prev=prevTasksRef.current;
    if(prev&&prev.length){
      const prevMap=new Map(prev.map((t)=>[t.id,t]));
      data.tasks.forEach((t)=>{
        if((t.boardId||"공용")!=="공용"||t.deleted)return;
        const p=prevMap.get(t.id);
        if(!p){
          const k=`new:${t.id}`;
          if(t.owner===me&&t.createdBy&&t.createdBy!==me&&!getNotified().has(k)){notify("새 업무가 배정됐어요",`${t.createdBy}님이 "${t.title}" 업무를 배정했습니다.`);markNotified(k);}
          return;
        }
        if(t.updatedBy===me)return;
        if(t.owner===me&&p.owner!==me)notify("새 업무가 배정됐어요",`${t.updatedBy||"팀원"}님이 "${t.title}" 업무를 배정했습니다.`);
        if(t.status==="doing"&&p.status!=="doing"&&t.createdBy===me)notify("업무가 시작됐어요",`${t.owner||"담당자"}님이 "${t.title}"를 진행중으로 옮겼습니다.`);
        if((t.memo||"").trim()&&(t.memo||"")!==(p.memo||"")&&(t.owner===me||t.createdBy===me))notify("메모가 등록됐어요",`"${t.title}": ${t.memo.slice(0,50)}`);
      });
    }
    prevTasksRef.current=data.tasks;
  },[data.tasks,notifOn,me,notify,getNotified,markNotified]);

  useEffect(()=>{
    if(!notifOn)return;
    const check=()=>{
      data.tasks.forEach((t)=>{
        if((t.boardId||"공용")!=="공용"||t.deleted||t.archived||t.status==="done"||t.owner!==me||!t.due)return;
        const dd=dayDiff(t.due);if(dd===null)return;
        let key=null,ttl=null,body=null;
        if(dd<0){key=`overdue:${t.id}:${t.due}`;ttl="마감이 지났어요";body=`"${t.title}" 마감 ${Math.abs(dd)}일 지남`;}
        else if(dd===0){key=`due0:${t.id}:${t.due}`;ttl="오늘 마감이에요";body=`"${t.title}"`;}
        else if(dd===1){key=`due1:${t.id}:${t.due}`;ttl="마감이 임박했어요";body=`"${t.title}" 내일 마감`;}
        if(key&&!getNotified().has(key)){notify(ttl,body);markNotified(key);}
      });
    };
    check();
    const iv=setInterval(check,5*60*1000);
    return()=>clearInterval(iv);
  },[notifOn,data.tasks,me,notify,getNotified,markNotified]);
  /* 업무별 지정 시각 알림 (탭이 열려있을 때) */
  useEffect(()=>{
    if(!notifOn||!me)return;
    const check=()=>{
      const now=Date.now();
      data.tasks.forEach((t)=>{
        if(t.deleted||t.archived||t.status==="done"||!t.remindAt)return;
        if(t.owner!==me&&t.createdBy!==me)return;
        const at=new Date(t.remindAt).getTime();
        if(isNaN(at)||at>now)return;
        const key=`${t.id}:${t.remindAt}`;
        let seen=[];try{seen=JSON.parse(localStorage.getItem("wb-reminded")||"[]");}catch(e){}
        if(!seen.includes(key)){
          notify("⏰ 알림",`"${t.title}"${t.due?` (마감 ${t.due.slice(5)})`:""}`);
          try{localStorage.setItem("wb-reminded",JSON.stringify([...seen,key].slice(-300)));}catch(e){}
        }
      });
    };
    check();
    const iv=setInterval(check,30*1000);
    return()=>clearInterval(iv);
  },[notifOn,data.tasks,me,notify,getNotified,markNotified]);
  useEffect(()=>{const h=(e)=>{if(e.key==="Escape"){setDraft(null);setConfirmBox(null);}};window.addEventListener("keydown",h);return()=>window.removeEventListener("keydown",h);},[]);

  const renderCard=(t)=>{
    const d=dayDiff(t.due),late=d!==null&&d<0&&t.status!=="done",today=d===0&&t.status!=="done",soon=d!==null&&d>=0&&d<=2&&t.status!=="done";
    const ck=t.checklist||[],ckDone=ck.filter((c)=>c.done).length;
    return(
      <div key={t.id} className={"card"+(late?" late":"")+(today?" today":"")+(t.status==="done"?" done":"")+(dragId===t.id?" drag":"")+(t.priority==="urgent"?" urgent":t.priority==="high"?" high":t.priority==="low"?" low":"")} style={{"--ch":chColor(t.channel)}}
        draggable={canEdit} onDragStart={(e)=>{setDragId(t.id);e.dataTransfer.effectAllowed="move";}} onDragEnd={()=>{setDragId(null);setOverCol(null);}} onClick={()=>openTask(t)}>
        {(todayTaskIds.has(t.id)||(t.repeat&&t.repeat!=="none"))&&<div className="cmeta">{todayTaskIds.has(t.id)&&<span className="tdbadge">오늘</span>}{t.repeat&&t.repeat!=="none"&&<span>↻{REPEATS.find((r)=>r.id===t.repeat)?.label}</span>}</div>}
        {canEdit&&<button className={"pinbtn"+(t.pinned?" on":"")} title={t.pinned?"고정 해제":"고정"} onClick={(e)=>{e.stopPropagation();setPinned(t,!t.pinned);}}>📌</button>}
        <p className="ctitle">{t.title}</p>
        {!!(t.tags||[]).length&&<div className="ctags">{t.tags.map((g)=><span key={g} className="tag">{g}</span>)}</div>}
        {(t.progress>0||ck.length>0)&&(()=>{
          const pct=t.progress!=null&&t.progress>0?t.progress:(ck.length?Math.round(ckDone/ck.length*100):0);
          return <div className="cbar" title={`진행률 ${pct}%`}><i style={{width:pct+"%"}} /></div>;
        })()}
        {ck.length>0&&(
          <div className="ccklist-wrap">
            <button className="ccktoggle" onClick={(e)=>{e.stopPropagation();setCardCkHidden({...cardCkHidden,[t.id]:!cardCkHidden[t.id]});}}>{cardCkHidden[t.id]?`체크리스트 보기 (${ckDone}/${ck.length})`:"체크리스트 숨김"}</button>
            {!cardCkHidden[t.id]&&(
              <div className="ccklist" onClick={(e)=>e.stopPropagation()}>
                {ck.map((c)=>(
                  <div key={c.id} className="ccklitem">
                    <button className={"ckbox sm"+(c.done?" on":"")} disabled={!canEdit} onClick={()=>toggleCardCk(t,c.id)}>{c.done?"✓":""}</button>
                    <span style={{textDecoration:c.done?"line-through":"none",color:c.done?"var(--ink3)":"inherit"}}>{c.text}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <div className="cfoot">
          <span style={{display:"inline-flex",alignItems:"center",gap:7}}>
            {t.owner?<span className={"ownerchip"+(t.owner===me?" me":"")}>{t.owner}</span>:<span style={{color:"var(--ink3)"}}>미지정</span>}
            {t.due&&<span className={"due"+(late?" late":soon?" soon":"")}>{t.start?t.start.slice(5)+"~":""}{t.due.slice(5)}{late?` +${Math.abs(d)}d`:""}</span>}
            {(t.images||[]).length>0&&<span style={{fontSize:11,color:"var(--ink3)"}}>🖼 {t.images.length}</span>}
          </span>
          <span style={{display:"flex",gap:6,alignItems:"center"}}>
            <span className="icons">{ck.length>0&&<span>☑{ckDone}/{ck.length}</span>}{!!(t.comments||[]).length&&<span>💬{t.comments.length}</span>}{!!(t.links||[]).length&&<span>🔗{t.links.length}</span>}</span>
            <span className={"pri"+(t.priority==="urgent"?" urgent":t.priority==="high"?" high":"")}>{PRIORITIES.find((p)=>p.id===t.priority)?.label}</span>
          </span>
        </div>
      </div>
    );
  };

  if(!ready)return<div className="wb"><style>{CSS}</style><div className="eyebrow">Team Work Board</div><p style={{fontFamily:"monospace",fontSize:12,color:"#8F959C"}}>보드를 불러오는 중</p></div>;

  if(!me){
    return (
      <div className="wb"><style>{CSS}</style>
        <div style={{display:"flex",alignItems:"center",justifyContent:"center",minHeight:"100vh",padding:20}}>
          <div className="modal" style={{maxWidth:400,margin:0}}>
            <h2>{signupMode?"신규 계정 등록":"로그인"}</h2>
            <div className="modal-body">
              <div className="fld"><label>이름</label>
                <input list="wb-memlist" autoFocus value={nameInput} onChange={(e)=>setNameInput(e.target.value)}
                  onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"&&!signupMode)doLogin();}}
                  placeholder="예) 김현민" />
                <datalist id="wb-memlist">{data.members.map((m)=><option key={m.name} value={m.name} />)}</datalist>
              </div>
              <div className="fld"><label>비밀번호</label>
                <input type="password" value={loginPw} onChange={(e)=>setLoginPw(e.target.value)}
                  onKeyDown={(e)=>{if(e.key==="Enter"&&!signupMode)doLogin();}}
                  placeholder="비밀번호" />
              </div>
              {signupMode&&(
                <div className="fld"><label>비밀번호 확인</label>
                  <input type="password" value={signupPw2} onChange={(e)=>setSignupPw2(e.target.value)}
                    onKeyDown={(e)=>{if(e.key==="Enter")doSignup();}}
                    placeholder="비밀번호 다시 입력" />
                </div>
              )}
              {data.members.length===0&&!signupMode&&<p className="hint" style={{color:"var(--pri)"}}>첫 사용자입니다. 신규 등록으로 관리자 계정을 만드세요.</p>}
            </div>
            <div className="modal-foot">
              <button className="btn ghost" onClick={()=>{setSignupMode(!signupMode);setLoginPw("");setSignupPw2("");}}>{signupMode?"← 로그인으로":"신규 등록"}</button>
              <span className="spacer" />
              {signupMode
                ? <button className="btn-save" onClick={doSignup}>계정 만들기</button>
                : <button className="btn-save" onClick={doLogin}>로그인</button>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return(
    <div className="wb">
      <style>{CSS}</style>
      <div className="topbar">
        <div className="brand"><span className="logo">W</span>김현민 업무</div>
        <span className="spacer" />
        <button className="who" onClick={()=>setPwChange({cur:"",next:"",next2:""})} title="비밀번호 변경">
          <span className="av">{(me||"?").slice(0,1)}</span>
          {me||"이름 설정"}
        </button>
        <span className="save"><i className={"dot "+(saveState==="error"?"err":saveState==="idle"?"":"on")} />{saveState==="saving"?"저장 중":saveState==="saved"?"저장됨":saveState==="error"?"저장 실패":saveState==="loading"?"불러오는 중":"동기화됨"}</span>
        <button className="ghostw" onClick={()=>load()}>새로고침</button>
        {!notifOn&&<button className="ghostw" onClick={enableNotif}>🔔 알림 켜기</button>}
        {notifOn&&<span style={{fontSize:12,color:"var(--ok)",fontWeight:700,display:"inline-flex",alignItems:"center",gap:4}}>🔔 알림 켜짐</span>}
        <div style={{position:"relative"}}>
          <button className="ghostw" style={{position:"relative"}} onClick={()=>{setNotifBoxOpen(!notifBoxOpen);if(!notifBoxOpen)markAllNotifsRead();}}>
            📬{unreadNotifs.length>0&&<span style={{position:"absolute",top:-4,right:-4,background:"#C9372C",color:"#fff",borderRadius:"50%",fontSize:10,width:16,height:16,display:"flex",alignItems:"center",justifyContent:"center",fontWeight:900}}>{unreadNotifs.length}</span>}
          </button>
          {notifBoxOpen&&(
            <div style={{position:"absolute",right:0,top:"calc(100% + 6px)",width:300,background:"var(--card)",boxShadow:"0 4px 20px rgba(0,0,0,.15)",borderRadius:10,zIndex:999,overflow:"hidden"}}>
              <div style={{padding:"10px 14px",borderBottom:"1px solid var(--line)",fontWeight:700,fontSize:13,display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                <span>받은 알림</span>
                <button style={{background:"none",border:"none",fontSize:11,color:"var(--ink3)",cursor:"pointer"}} onClick={()=>setNotifBoxOpen(false)}>닫기</button>
              </div>
              {myNotifs.length===0&&<div style={{padding:16,fontSize:13,color:"var(--ink3)"}}>받은 알림이 없습니다</div>}
              {myNotifs.slice(0,20).map((n)=>(
                <div key={n.id} style={{padding:"10px 14px",borderBottom:"1px solid var(--line)",background:n.read?"var(--bg)":"#F0F7FF"}}>
                  <div style={{fontSize:13,fontWeight:n.read?400:700,color:"var(--ink1)"}}>{n.msg}</div>
                  <div style={{fontSize:11,color:"var(--ink3)",marginTop:3}}>{fmtTs(n.ts)} · {n.from}</div>
                </div>
              ))}
            </div>
          )}
        </div>
        <button className="ghostw" onClick={logout}>로그아웃</button>
      </div>
      <div className="tabs">
        {barIds.map((bid)=>{
          if(bid.startsWith("f:")){const folder=tabFolders.find((f)=>"f:"+f.id===bid);if(!folder)return null;return(
            <div key={bid} style={{position:"relative",opacity:tabDragId===bid?.4:1}} className="tab-folder-wrap" draggable onDragStart={()=>setTabDragId(bid)} onDragOver={(e)=>e.preventDefault()} onDrop={()=>{if(tabDragId)moveBar(tabDragId,bid);setTabDragId(null);}} onDragEnd={()=>setTabDragId(null)}>
            <button className={"tab"} style={{display:"flex",alignItems:"center",gap:4}}
              onClick={(e)=>{e.currentTarget.nextSibling.style.display=e.currentTarget.nextSibling.style.display==="block"?"none":"block";}}>
              📁 {folder.name} <span style={{fontSize:10}}>▾</span>
            </button>
            <div style={{display:"none",position:"absolute",top:"100%",left:0,background:"var(--card)",boxShadow:"0 4px 16px rgba(0,0,0,.12)",borderRadius:9,zIndex:200,minWidth:140,padding:6}}>
              {(folder.tabs||[]).map((tabId)=>{const t=ALL_TABS.find((x)=>x.id===tabId);if(!t)return null;return(
                <button key={tabId} className={"tab"+(view===tabId?" sel":"")} style={{display:"block",width:"100%",textAlign:"left",borderRadius:6,marginBottom:2}} onClick={()=>setView(tabId)}>{t.label}</button>
              );})}
            </div>
          </div>);}
          const t=ALL_TABS.find((x)=>x.id===bid);if(!t)return null;

          const badgeMap={board:live.length,routine:rItems.filter((it)=>!(it.checkins||{})[riDate]).length,monthly:mlyByMonth(mlyDate).filter((m)=>!m.done).length,checklist:checkitems.filter((c)=>!c.done).length,memo:memoItems.length,issue:allIssues.filter((i)=>!i.resolved).length,archive:archived.length};
          const n=badgeMap[t.id]??null;
          return(
          <button key={t.id}
            draggable
            onDragStart={()=>setTabDragId(t.id)}
            onDragOver={(e)=>e.preventDefault()}
            onDrop={()=>{if(tabDragId)moveBar(tabDragId,t.id);setTabDragId(null);}}
            onDragEnd={()=>setTabDragId(null)}
            className={"tab"+(view===t.id?" sel":"")} onClick={()=>setView(t.id)}>
            {t.label}{n!==null&&<em>{n}</em>}
          </button>
        );})}
        <button title="탭 관리" onClick={()=>setTabMgr(true)} style={{background:"none",border:"none",cursor:"pointer",fontSize:16,color:"var(--ink3)",padding:"0 6px",flexShrink:0}}>⚙</button>
      </div>
      <div className="page">

      {unsaved&&(
        <div style={{background:"#FFF7D6",border:"1.5px solid #F0B429",borderRadius:10,padding:"12px 16px",marginBottom:14,display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
          <b style={{fontSize:14}}>⚠ 저장되지 못한 변경 내용이 있습니다</b>
          <span style={{fontSize:13,color:"var(--ink2)"}}>{new Date(unsaved.ts).toLocaleString()}</span>
          <button className="btn" style={{marginLeft:"auto"}} onClick={restoreUnsaved}>복구하기</button>
          <button className="btn ghost" onClick={()=>{try{downloadJson(JSON.parse(unsaved.json),"work-board-미저장.json");}catch(e){}}}>파일로 내려받기</button>
          <button className="btn ghost" onClick={()=>{if(window.confirm("보관된 미저장 내용을 지울까요? 되돌릴 수 없습니다."))
            {try{localStorage.removeItem(UNSAVED_KEY);}catch(e){}setUnsaved(null);}}}>지우기</button>
        </div>)}

      {view==="board"&&(<>
        <div className={"todobox"+(todoOver?" over":"")} onDragOver={(e)=>{if(dragId&&!todoDrag){e.preventDefault();setTodoOver(true);}}} onDragLeave={()=>setTodoOver(false)} onDrop={(e)=>{e.preventDefault();setTodoOver(false);if(todoDrag){setTodoDrag(null);setDragId(null);return;}const t=data.tasks.find((x)=>x.id===dragId);if(t)addTodo(t.title,t.id);setDragId(null);}}>
          <div className="todohd" style={{cursor:"pointer"}} onClick={()=>setTodoOpen((v)=>!v)}>📝 오늘 할 일 <em>{todayTodos.filter((x)=>!todoDone(x)).length}/{todayTodos.length}</em><span className="todotog">{todoOpen?"숨기기 ▲":"펼치기 ▼"}</span></div>
          {todoOpen&&<>
          {todayTodos.map((x,idx)=>{
            const tk=x.taskId?data.tasks.find((t)=>t.id===x.taskId&&!t.deleted):null;
            const ck=tk?(tk.checklist||[]):[];const ckd=ck.filter((c)=>c.done).length;const open=!!todoExp[x.id];
            const pr=tk?PRIORITIES.find((p)=>p.id===tk.priority):null;
            return (
            <div key={x.id} className={"todoitem"+(todoDrag===x.id?" dragging":"")} draggable={canEdit}
              onDragStart={(e)=>{e.stopPropagation();setTodoDrag(x.id);if(tk)setDragId(tk.id);e.dataTransfer.effectAllowed="move";}}
              onDragEnd={()=>{setTodoDrag(null);setDragId(null);setOverCol(null);}}
              onDragOver={(e)=>{if(todoDrag)e.preventDefault();}}
              onDrop={(e)=>{if(!todoDrag)return;e.preventDefault();e.stopPropagation();reorderTodo(todoDrag,x.id);setTodoDrag(null);setDragId(null);}}>
              <div className={"todorow"+(todoDone(x)?" done":"")}>
                <span className="todorank">{idx+1}</span>
                <input type="checkbox" checked={todoDone(x)} disabled={!canEdit} onChange={()=>toggleTodo(x)} />
                <span className="todotx" style={{cursor:tk?"pointer":"default"}} onClick={()=>tk&&openTask(tk)}>{tk?tk.title:x.text}{pr&&<small className="todopr"> · {pr.label}</small>}{x.date<todayStr()&&<small> · {x.date.slice(5)} 이월</small>}</span>
                {ck.length>0&&<button className="todoexp" onClick={()=>setTodoExp({...todoExp,[x.id]:!open})}>체크 {ckd}/{ck.length} {open?"▲":"▼"}</button>}
                {canEdit&&<button className="todox" onClick={()=>patchTodo(x.id,{deleted:true})}>×</button>}
              </div>
              {open&&ck.length>0&&<div className="todocks">{ck.map((c)=>(
                <label key={c.id} className="todock"><input type="checkbox" checked={!!c.done} disabled={!canEdit} onChange={()=>toggleTaskCk(tk.id,c.id)} /><span style={{textDecoration:c.done?"line-through":"none",color:c.done?"var(--ink3)":"inherit"}}>{c.text}</span></label>
              ))}</div>}
            </div>
            );
          })}
          {todayTodos.length===0&&<span className="hint">{dragId?"여기로 놓아 오늘 할 일에 추가":"아래 업무 카드를 끌어다 놓거나 직접 입력하세요"}</span>}
          {canEdit&&<input className="inp todoin" placeholder="오늘 할 일 입력 후 Enter" onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;addTodo(e.target.value);e.target.value="";}} />}
          </>}
        </div>
      </>)}

      {view==="board"&&(<>
        <div className="ckpills">
          {bTabs.map((t,i)=>tabEdit?(
            <span key={t.id} className="ckpill on" style={{display:"inline-flex",alignItems:"center",gap:4,padding:"4px 8px"}}>
              <button className="btn ghost" disabled={i===0} onClick={()=>saveBTabs({...(data.boardTabs?.names||{})},[bTabs[1].id,bTabs[0].id])}>◀</button>
              <input defaultValue={t.label} style={{width:110,padding:"4px 6px"}} onBlur={(e)=>{const v=e.target.value.trim();if(v&&v!==t.label)saveBTabs({...(data.boardTabs?.names||{}),[t.id]:v},bTabs.map((x)=>x.id));}} onKeyDown={(e)=>{if(e.key==="Enter")e.target.blur();}} />
              <button className="btn ghost" disabled={i===bTabs.length-1} onClick={()=>saveBTabs({...(data.boardTabs?.names||{})},[bTabs[1].id,bTabs[0].id])}>▶</button>
            </span>
          ):(
            <button key={t.id} className={"ckpill"+(bScope===t.id?" on":"")+(tabOver===t.id?" over":"")} onClick={()=>setBScope(t.id)}
              onDragOver={(e)=>{if(dragId){e.preventDefault();setTabOver(t.id);}}} onDragLeave={()=>setTabOver(null)}
              onDrop={(e)=>{e.preventDefault();setTabOver(null);if(dragId)moveToScope(dragId,t.id);setDragId(null);}}>{t.label}<em>{scopeCnt[t.id]}</em></button>
          ))}
          {canEdit&&<button className="ckpill" onClick={()=>setTabEdit(!tabEdit)}>{tabEdit?"완료":"✎ 탭 편집"}</button>}
        </div>
        <div className="board">{[PIN,...cols].map((col)=>{const items=col.id===PIN.id?visible.filter((t)=>t.pinned):visible.filter((t)=>!t.pinned&&t.status===col.id);return(
          <div key={col.id} className="colwrap">
            <div className="colhead"><span>{col.label}</span><em>{items.length}</em></div>
            <div className={"colbody"+(overCol===col.id?" over":"")} onDragOver={(e)=>{if(dragId||todoDrag){e.preventDefault();setOverCol(col.id);}}} onDragLeave={()=>setOverCol((c)=>c===col.id?null:c)} onDrop={(e)=>{e.preventDefault();const pt=data.tasks.find((x)=>x.id===dragId);if(pt&&!pt.archived&&(col.id===PIN.id||pt.pinned)){pinDrop(pt,col.id);setDragId(null);setTodoDrag(null);setOverCol(null);return;}const t=data.tasks.find((x)=>x.id===dragId);if(t&&t.archived){const now=Date.now();commit((d)=>({...d,tasks:d.tasks.map((k)=>k.id===t.id?{...k,archived:false,status:col.id,doneAt:null,updatedAt:now,updatedBy:me}:k),updatedAt:now}),[mkLog("아카이브 해제",t,"오늘 할 일에서 보드로")]);}else if(t)moveTask(t,col.id);else{const td=(data.todos||[]).find((x)=>x.id===todoDrag);if(td)todoToTask(td,col.id);}setDragId(null);setTodoDrag(null);setOverCol(null);}}>
              {items.length===0&&<div className="empty">{dragId?"여기로 놓기":col.id==="todo"?"업무를 추가해 시작하세요":"비어 있음"}</div>}
              {items.map(renderCard)}
              {canEdit&&<button className="addbtn" onClick={()=>{if(col.id===PIN.id){openNew(cols[0].id);setDraft((d)=>({...d,pinned:true}));}else openNew(col.id);}}>+ 카드 추가</button>}
            </div>
          </div>
        );})}</div>
      </>)}

      {view==="routine"&&(()=>{
        const toggleCollapse=(key)=>setRiCollapse((p)=>({...p,[key]:!p[key]}));
        const totalToday=rItems.length;
        const doneToday=rItems.filter((it)=>(it.checkins||{})[riDate]).length;
        return (
        <div>
          <div className="panel" style={{padding:14,marginBottom:12}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
              <div>
                <div style={{fontSize:14,fontWeight:800}}>반복 업무</div>
                <div style={{fontFamily:"monospace",fontSize:11,color:"#8F959C",marginTop:3}}>{riDate.replace(/-/g,".")} · {doneToday}/{totalToday}</div>
              </div>
              <div style={{display:"flex",gap:6,alignItems:"center"}}>
                <input type="date" className="sel" value={riDate} onChange={(e)=>e.target.value&&setRiDate(e.target.value)} />
                <button className="btn ghost" onClick={()=>setRiDate(todayStr())}>오늘</button>
                {canEdit&&<button className="btn-save" onClick={()=>setRiAdd({cat:"",sub:"",title:""})}>+ 항목 추가</button>}
              </div>
            </div>
          </div>

          <div className="panel" style={{padding:14,marginBottom:12}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",cursor:"pointer"}} onClick={()=>setRiIssueOpen(!riIssueOpen)}>
              <div style={{display:"flex",alignItems:"center",gap:8}}>
                <span className="richev">{riIssueOpen?"▾":"▸"}</span>
                <span style={{fontSize:14,fontWeight:800}}>이슈</span>
                <span className="ricount">{riIssues.filter((i)=>!i.resolved).length}건 미해결</span>
              </div>
            </div>
            {riIssueOpen&&(
              <div style={{marginTop:12}} onClick={(e)=>e.stopPropagation()}>
                <div style={{display:"flex",gap:7,marginBottom:10,flexWrap:"wrap"}}>
                  {[{id:"open",label:`미해결 ${riIssues.filter((i)=>!i.resolved).length}`},{id:"done",label:`해결 ${riIssues.filter((i)=>i.resolved).length}`},{id:"all",label:`전체 ${riIssues.length}`}].map((f)=>(
                    <button key={f.id} className={"chip"+(riIssueFilter===f.id?" sel":"")} onClick={()=>setRiIssueFilter(f.id)}>{f.label}</button>
                  ))}
                  <input className="inp" style={{flex:1,minWidth:140}} placeholder="이슈 검색 (내용·항목명)" value={riIssueQuery} onChange={(e)=>setRiIssueQuery(e.target.value)} />
                </div>
                {riIssues.filter((i)=>(riIssueFilter==="all"?true:riIssueFilter==="open"?!i.resolved:i.resolved)&&(!riIssueQuery.trim()||`${i.text} ${i.path}`.toLowerCase().includes(riIssueQuery.trim().toLowerCase()))).length===0&&<div className="hint" style={{marginBottom:10}}>해당하는 이슈가 없습니다</div>}
                {riIssues.filter((i)=>(riIssueFilter==="all"?true:riIssueFilter==="open"?!i.resolved:i.resolved)&&(!riIssueQuery.trim()||`${i.text} ${i.path}`.toLowerCase().includes(riIssueQuery.trim().toLowerCase()))).map((i)=>{
                  const expanded=!!riIssueExpand[i.id];
                  const editing=riIssueEditId===i.id;
                  return (
                  <div key={i.id} draggable={canEdit&&!i.resolved}
                    onDragStart={(e)=>{setRiIssueDrag(i.id);e.dataTransfer.effectAllowed="move";try{e.dataTransfer.setData("text/plain",i.id);}catch(err){}}}
                    onDragOver={(e)=>{e.preventDefault();e.dataTransfer.dropEffect="move";}}
                    onDrop={()=>{if(riIssueDrag)reorderRiIssue(riIssueDrag,i.id);setRiIssueDrag(null);}}
                    onDragEnd={()=>setRiIssueDrag(null)}
                    className={"iss"+(i.resolved?" done":"")+(riIssueDrag===i.id?" dragging":"")} style={{marginBottom:6,flexDirection:"column",alignItems:"stretch"}}>
                    <div style={{display:"flex",alignItems:"flex-start",gap:9}}>
                      <button className="issck" onClick={()=>toggleRiIssue(i.itemId,i.id)}>{i.resolved?"✓":""}</button>
                      <div style={{flex:1,minWidth:0}}>
                        {editing
                          ? <textarea className="hinput" defaultValue={i.text} autoFocus style={{width:"100%"}}
                              onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();editRiIssueText(i.itemId,i.id,e.target.value);setRiIssueEditId(null);}}
                              onBlur={(e)=>{editRiIssueText(i.itemId,i.id,e.target.value);setRiIssueEditId(null);}} />
                          : <div className="isstext" style={{whiteSpace:"pre-wrap"}}>{i.text}{i.edited&&<span style={{fontSize:10,color:"var(--ink3)"}}> (수정됨)</span>}</div>}
                        <div className="issmeta">{i.path} · {i.author} · {fmtTs(i.ts)}</div>
                      </div>
                      <button className="riedit" onClick={()=>setRiIssueExpand({...riIssueExpand,[i.id]:!expanded})}>{(i.subs||[]).length>0?`하위 ${(i.subs||[]).length}`:"+하위"}</button>
                      {canEdit&&!editing&&<button className="riedit" onClick={()=>setRiIssueEditId(i.id)}>수정</button>}
                      {canEdit&&<button className="riedit" onClick={()=>duplicateRiIssue(i.itemId,i)}>복사</button>}
                      {canEdit&&<button style={{background:"none",border:"none",color:"#8F959C",cursor:"pointer"}} onClick={()=>removeRiIssue(i.itemId,i.id)}>×</button>}
                    </div>
                    {expanded&&(
                      <div style={{marginTop:8,paddingLeft:33,borderTop:"1px solid var(--line)",paddingTop:8}}>
                        {(i.subs||[]).length===0&&<span className="hint">히스토리가 없습니다</span>}
                        {(i.subs||[]).map((s)=>(
                          <div key={s.id} className="cmt">
                            <div className="ch2"><b>{s.author}</b> · {fmtTs(s.ts)}{s.edited&&<span style={{color:"var(--ink3)"}}> (수정됨)</span>}</div>
                            {riIssueSubEditId===s.id
                              ? <div style={{display:"flex",gap:6,marginTop:4}}>
                                  <textarea className="hinput" defaultValue={s.text} autoFocus style={{flex:1}}
                                    onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();editRiIssueSub(i.itemId,i.id,s.id,e.target.value);setRiIssueSubEditId(null);}}
                                    onBlur={(e)=>{editRiIssueSub(i.itemId,i.id,s.id,e.target.value);setRiIssueSubEditId(null);}} />
                                </div>
                              : <p>{s.text}</p>}
                            {canEdit&&riIssueSubEditId!==s.id&&<div style={{display:"flex",gap:10}}>
                              <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>setRiIssueSubEditId(s.id)}>수정</button>
                              <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>removeRiIssueSub(i.itemId,i.id,s.id)}>삭제</button>
                            </div>}
                          </div>
                        ))}
                        {canEdit&&<div className="addrow">
                          <textarea className="hinput" placeholder="히스토리 입력 (Enter 전송, Shift+Enter 줄바꿈)"
                            value={riIssueSubText[i.id]||""} onChange={(e)=>setRiIssueSubText({...riIssueSubText,[i.id]:e.target.value})}
                            onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();addRiIssueSub(i.itemId,i.id,riIssueSubText[i.id]||"");setRiIssueSubText({...riIssueSubText,[i.id]:""});}} />
                        </div>}
                      </div>
                    )}
                  </div>
                  );
                })}
                {canEdit&&rItems.length>0&&(
                  <div style={{display:"flex",gap:7,marginTop:10}}>
                    <select className="sel" value={riIssueItem} onChange={(e)=>setRiIssueItem(e.target.value)} style={{maxWidth:220}}>
                      <option value="">항목 선택</option>
                      {rItems.map((it)=><option key={it.id} value={it.id}>{it.cat} &gt; {it.sub} &gt; {it.title}</option>)}
                    </select>
                    <textarea className="hinput" style={{flex:1}} placeholder="이슈 입력 (Enter 추가, Shift+Enter 줄바꿈)" value={riIssueText} onChange={(e)=>setRiIssueText(e.target.value)}
                      onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();if(!riIssueItem){alert("항목을 먼저 선택하세요.");return;}addRiIssue(riIssueItem,riIssueText);setRiIssueText("");}} />
                    <button className="btn-save" onClick={()=>{if(!riIssueItem){alert("항목을 먼저 선택하세요.");return;}if(!riIssueText.trim()){alert("이슈 내용을 입력하세요.");return;}addRiIssue(riIssueItem,riIssueText);setRiIssueText("");}}>추가</button>
                  </div>
                )}
              </div>
            )}
          </div>

          {riTree.length===0&&<div className="empty">등록된 항목이 없습니다. + 항목 추가로 시작하세요.</div>}

          {riTree.map((cat)=>{
            const catKey=`c:${cat.name}`;
            const catItems=cat.subs.flatMap((s)=>s.items);
            const catDone=catItems.filter((it)=>(it.checkins||{})[riDate]).length;
            const catOpen=!riCollapse[catKey];
            return (
              <div key={cat.name} className="ritop">
                <div className="rihead" onClick={()=>toggleCollapse(catKey)} draggable={canEdit} style={{cursor:canEdit?"grab":"pointer"}}
                  onDragStart={(e)=>{setRiCatDrag(cat.name);try{e.dataTransfer.setData("text/plain","cat");}catch(err){}}} onDragEnd={()=>setRiCatDrag(null)}
                  onDragOver={(e)=>{if(riCatDrag!==null)e.preventDefault();}} onDrop={(e)=>{e.preventDefault();if(riCatDrag!==null){reorderRiCats(riCatDrag,cat.name);setRiCatDrag(null);}}}>
                  <span className="richev">{catOpen?"▾":"▸"}</span>
                  <span className="ricatname">{cat.name}</span>
                  <span className="ricount">{catDone}/{catItems.length}</span>
                </div>
                {catOpen&&cat.subs.map((sub)=>{
                  const subKey=`s:${cat.name}:${sub.name}`;
                  const subOpen=!riCollapse[subKey];
                  const subDone=sub.items.filter((it)=>(it.checkins||{})[riDate]).length;
                  return (
                    <div key={sub.name} className="risub">
                      <div className="risubhead" onClick={()=>toggleCollapse(subKey)} draggable={canEdit} style={{cursor:canEdit?"grab":"pointer"}}
                        onDragStart={(e)=>{e.stopPropagation();setRiSubDrag({cat:cat.name,sub:sub.name});try{e.dataTransfer.setData("text/plain","sub");}catch(err){}}} onDragEnd={()=>setRiSubDrag(null)}
                        onDragOver={(e)=>{if(riSubDrag||riItemDrag)e.preventDefault();}}
                        onDrop={(e)=>{e.preventDefault();e.stopPropagation();if(riSubDrag){if(riSubDrag.cat===cat.name)reorderRiSubs(cat.name,riSubDrag.sub,sub.name);setRiSubDrag(null);}else if(riItemDrag){moveRiToSub(riItemDrag,cat.name,sub.name);setRiItemDrag(null);}}}>
                        <span className="richev sm">{subOpen?"▾":"▸"}</span>
                        <span className="risubname">{sub.name}</span>
                        <span className="ricount">{subDone}/{sub.items.length}</span>
                      </div>
                      {subOpen&&sub.items.map((it)=>{
                        const checked=!!(it.checkins||{})[riDate];
                        return (
                          <div key={it.id}>
                          <div draggable={canEdit&&!checked}
                            onDragStart={(e)=>{setRiItemDrag(it.id);e.dataTransfer.effectAllowed="move";try{e.dataTransfer.setData("text/plain",it.id);}catch(err){}}}
                            onDragOver={(e)=>{e.preventDefault();e.dataTransfer.dropEffect="move";}}
                            onDrop={()=>{if(riItemDrag)reorderRi(cat.name,sub.name,riItemDrag,it.id);setRiItemDrag(null);}}
                            onDragEnd={()=>setRiItemDrag(null)}
                            className={"rirow"+(riItemDrag===it.id?" dragging":"")}>
                            <button className={"ckbox"+(checked?" on":"")} disabled={!canEdit} onClick={()=>toggleRi(it,riDate)}>{checked?"✓":""}</button>
                            <span style={{flex:1,fontSize:13.5,textDecoration:checked?"line-through":"none",color:checked?"var(--ink3)":"inherit"}}>{it.title}</span>
                            {(it.issues||[]).filter((i)=>!i.resolved).length>0&&<span style={{fontSize:11,color:"#C9372C",fontWeight:700}}>⚠ {(it.issues||[]).filter((i)=>!i.resolved).length}</span>}
                            {checked&&it.checkins[riDate].by&&<span style={{fontSize:11,color:"var(--ink3)"}}>{it.checkins[riDate].by}</span>}
                            {canEdit&&<button className="riedit" onClick={()=>{setRiQuickIssueId(riQuickIssueId===it.id?null:it.id);setRiQuickIssueText("");}}>이슈</button>}
                            {canEdit&&<button className="riedit" onClick={()=>duplicateRi(it)}>복사</button>}
                            {canEdit&&<button className="riedit" onClick={()=>setRiAdd({id:it.id,cat:it.cat,sub:it.sub,title:it.title})}>수정</button>}
                          </div>
                          {riQuickIssueId===it.id&&(
                            <div style={{display:"flex",gap:7,padding:"6px 16px 10px 52px"}}>
                              <textarea className="hinput" autoFocus placeholder="이슈 입력 (Enter 추가, Shift+Enter 줄바꿈)" value={riQuickIssueText} onChange={(e)=>setRiQuickIssueText(e.target.value)}
                                onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();if(!riQuickIssueText.trim())return;addRiIssue(it.id,riQuickIssueText);setRiQuickIssueId(null);setRiQuickIssueText("");}} />
                              <button className="btn-save" onClick={()=>{if(!riQuickIssueText.trim())return;addRiIssue(it.id,riQuickIssueText);setRiQuickIssueId(null);setRiQuickIssueText("");}}>추가</button>
                              <button className="btn ghost" onClick={()=>setRiQuickIssueId(null)}>취소</button>
                            </div>
                          )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
        );
      })()}

      {view==="monthly"&&(
        <div>
          <div className="panel" style={{marginBottom:12}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
              <div>
                <h3 style={{margin:0}}>월간 업무</h3>
                <p className="sub" style={{margin:"4px 0 0"}}>월별로 해야 할 항목을 관리합니다. 하위 항목을 넣을 수 있습니다.</p>
              </div>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <input type="month" className="sel" value={mlyDate} onChange={(e)=>setMlyDate(e.target.value)} />
                {canEdit&&<button className="btn-save" onClick={()=>setMlyDraft({_new:true,id:uid(),month:mlyDate,title:"",desc:"",done:false,subs:[],history:[]})}>+ 추가</button>}
              </div>
            </div>
          </div>
          {mlyByMonth(mlyDate).length===0&&<div className="empty">{mlyDate} 항목이 없습니다. + 추가로 만들어보세요.</div>}
          <div style={{display:"flex",flexDirection:"column",gap:8}}>
            {mlyByMonth(mlyDate).map((m)=>{
              const subs=m.subs||[];const subDone=subs.filter((s)=>s.done).length;
              return (
                <div key={m.id} style={{background:"var(--card)",borderRadius:10,boxShadow:"var(--sh)",padding:"13px 16px",opacity:m.done?.65:1}}>
                  <div style={{display:"flex",alignItems:"flex-start",gap:11}}>
                    <button className={"ckbox"+(m.done?" on":"")} disabled={!canEdit} onClick={()=>toggleMly(m)}>{m.done?"✓":""}</button>
                    <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>setMlyDraft({...m,subs:[...m.subs||[]],history:[...m.history||[]]})}>
                      <div style={{fontSize:15,fontWeight:700,textDecoration:m.done?"line-through":"none",color:m.done?"var(--ink3)":"inherit"}}>{m.title}</div>
                      {m.desc&&<div style={{fontSize:12.5,color:"var(--ink3)",marginTop:3}}>{m.desc}</div>}
                      {subs.length>0&&<div style={{fontSize:12,color:"var(--ink3)",marginTop:4,fontWeight:600}}>하위 {subDone}/{subs.length}</div>}
                    </div>
                    {canEdit&&<button className="riedit" onClick={()=>setMlyDraft({...m,subs:[...m.subs||[]],history:[...m.history||[]]})}>수정</button>}
                    {canEdit&&isAdmin&&<button className="riedit" style={{color:"var(--danger)"}} onClick={()=>{if(window.confirm(`"${m.title}" 항목을 삭제할까요?`))removeMly(m);}}>삭제</button>}
                  </div>
                  {(subs.length>0||canEdit)&&(
                    <div style={{marginTop:10,paddingTop:10,borderTop:"1px solid var(--line)",display:"flex",flexDirection:"column",gap:6,paddingLeft:35}}>
                      {subs.map((s)=>{
                        const subOpen=!!mlySubHistOpen[s.id];
                        const subsubOpen=!!mlySubsubOpen[s.id];
                        const subsubs=s.subsubs||[];
                        return (
                        <div key={s.id}>
                          <div style={{display:"flex",alignItems:"flex-start",gap:8}}>
                            <button className={"ckbox sm"+(s.done?" on":"")} disabled={!canEdit} style={{marginTop:2}} onClick={()=>toggleMlySub(m,s.id)}>{s.done?"✓":""}</button>
                            {mlySubEditId===s.id
                              ? <div style={{flex:1,display:"flex",gap:6}}>
                                  <textarea className="hinput" autoFocus style={{flex:1}} value={mlySubEditText} onChange={(e)=>setMlySubEditText(e.target.value)}
                                    onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();editMlySubDirect(m.id,s.id,mlySubEditText);setMlySubEditId(null);}}
                                    onBlur={()=>{editMlySubDirect(m.id,s.id,mlySubEditText);setMlySubEditId(null);}} />
                                </div>
                              : <span style={{fontSize:13,textDecoration:s.done?"line-through":"none",color:s.done?"var(--ink3)":"inherit",flex:1,whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{s.text}</span>}
                            <button className="riedit" onClick={()=>setMlySubsubOpen({...mlySubsubOpen,[s.id]:!subsubOpen})}>{subsubs.length>0?`하위목록 ${subsubs.filter((x)=>x.done).length}/${subsubs.length}`:"+하위목록"}</button>
                            <button className="riedit" onClick={()=>setMlySubHistOpen({...mlySubHistOpen,[s.id]:!subOpen})}>{(s.history||[]).length>0?`히스토리 ${s.history.length}`:"+히스토리"}</button>
                            {canEdit&&mlySubEditId!==s.id&&<button className="riedit" onClick={()=>{setMlySubEditId(s.id);setMlySubEditText(s.text);}}>수정</button>}
                            {canEdit&&<button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:14,flexShrink:0}} onClick={()=>removeMlySubDirect(m.id,s.id)}>×</button>}
                          </div>
                          {subsubOpen&&(
                            <div style={{paddingLeft:31,marginTop:6,marginBottom:8}}>
                              {subsubs.length===0&&<span className="hint">하위 목록이 없습니다</span>}
                              {subsubs.map((x)=>(
                                <div key={x.id} style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
                                  <button className={"ckbox sm"+(x.done?" on":"")} disabled={!canEdit} onClick={()=>toggleMlySubsubDirect(m.id,s.id,x.id)}>{x.done?"✓":""}</button>
                                  <span style={{fontSize:12.5,textDecoration:x.done?"line-through":"none",color:x.done?"var(--ink3)":"inherit",flex:1}}>{x.text}</span>
                                  {canEdit&&<button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:14}} onClick={()=>removeMlySubsubDirect(m.id,s.id,x.id)}>×</button>}
                                </div>
                              ))}
                              {canEdit&&<div className="addrow">
                                <input className="inp" placeholder="하위목록 항목 입력 후 Enter" onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;addMlySubsubDirect(m.id,s.id,e.target.value);e.target.value="";}} />
                              </div>}
                            </div>
                          )}
                          {subOpen&&(
                            <div style={{paddingLeft:31,marginTop:6,marginBottom:8}}>
                              {(s.history||[]).length===0&&<span className="hint">기록이 없습니다</span>}
                              {(s.history||[]).map((h)=>(
                                <div key={h.id} className="cmt">
                                  <div className="ch2"><b>{h.author}</b> · {fmtTs(h.ts)}{h.edited&&<span style={{color:"var(--ink3)"}}> (수정됨)</span>}</div>
                                  {mlySubHistEditId===h.id
                                    ? <textarea className="hinput" defaultValue={h.text} autoFocus style={{width:"100%",marginTop:4}}
                                        onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();editMlySubHistoryDirect(m.id,s.id,h.id,e.target.value);setMlySubHistEditId(null);}}
                                        onBlur={(e)=>{editMlySubHistoryDirect(m.id,s.id,h.id,e.target.value);setMlySubHistEditId(null);}} />
                                    : <p>{h.text}</p>}
                                  {canEdit&&mlySubHistEditId!==h.id&&<div style={{display:"flex",gap:10}}>
                                    <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>setMlySubHistEditId(h.id)}>수정</button>
                                    <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>removeMlySubHistoryDirect(m.id,s.id,h.id)}>삭제</button>
                                  </div>}
                                </div>
                              ))}
                              {canEdit&&<div className="addrow">
                                <textarea className="hinput" placeholder="히스토리 입력 (Enter 추가, Shift+Enter 줄바꿈)"
                                  value={mlySubHistText[s.id]||""} onChange={(e)=>setMlySubHistText({...mlySubHistText,[s.id]:e.target.value})}
                                  onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();addMlySubHistoryDirect(m.id,s.id,mlySubHistText[s.id]||"");setMlySubHistText({...mlySubHistText,[s.id]:""});}} />
                              </div>}
                            </div>
                          )}
                        </div>
                        );
                      })}
                      {canEdit&&<div className="addrow" style={{marginTop:4}}>
                        <textarea className="hinput" placeholder="하위 항목 입력 (Enter 추가, Shift+Enter 줄바꿈)" onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();addMlySubDirect(m.id,e.target.value);e.target.value="";}} />
                      </div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view==="checklist"&&(<>
        <div className="ckpills">
          {CKTABS.map((t)=>(
            <button key={t.id} className={"ckpill"+(ckSel===t.id?" on":"")} onClick={()=>setCkSel(t.id)}>{t.label}<em>{ckByTab(t.id).filter((c)=>!c.done).length}</em></button>
          ))}
        </div>
        <div className="ckcols" style={{gridTemplateColumns:"minmax(0,1fr)"}}>
          {CKTABS.filter((t)=>t.id===ckSel).map((tab)=>{
            const isCL=tab.id==="checklist";
            const items=ckByTab(tab.id);
            return (
              <div key={tab.id} className="ckcol">
                <div className="ckcolhead">
                  <div className="ckcoltitle">{tab.label}<em>{items.filter((c)=>!c.done).length}</em></div>
                  <div style={{display:"flex",gap:5}}>
                    {canEdit&&<button className="ckplus" style={{background:"#0C66E4",color:"#fff"}} onClick={()=>setCkDraft({_new:true,id:uid(),tab:tab.id,title:"",start:"",due:"",desc:"",done:false,subs:isCL?[]:undefined})}>+</button>}                  </div>
                </div>
                <div className="ckcolbody">
                  {items.length===0&&<div className="ckempty">항목이 없습니다</div>}
                  {(()=>{const rc=(c)=>{
                    const dd=dayDiff(c.due);const over=dd!==null&&dd<0&&!c.done;
                    const subs=c.subs||[];const subDone=subs.filter((s)=>s.done).length;
                    const exp=ckExpand[c.id]===true;
                    return (
                      <div key={c.id} draggable={canEdit&&!c.done}
                        onDragStart={(e)=>{setCkDrag(c.id);e.dataTransfer.effectAllowed="move";try{e.dataTransfer.setData("text/plain",c.id);}catch(err){}}}
                        onDragOver={(e)=>{e.preventDefault();e.dataTransfer.dropEffect="move";}}
                        onDrop={()=>{if(ckDrag)reorderCk(tab.id,ckDrag,c.id);setCkDrag(null);}} onDragEnd={()=>setCkDrag(null)}
                        className={"ckrow"+(c.done?" done":"")+(over?" over":"")+(ckDrag===c.id?" dragging":"")}>
                        <div className="ckrowmain">
                          <button className={"ckbox"+(c.done?" on":"")} disabled={!canEdit} onClick={()=>toggleCk(c)}>{c.done?"✓":""}</button>
                          <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>setCkDraft({...c,subs:c.subs?[...c.subs]:(isCL?[]:undefined)})}>
                            <div className={"cktitle"+(over?" red":"")}>{c.title}</div>
                            <div className={"ckmeta"+(over?" red":"")}>
                              {!isCL&&<>
                              {c.start&&<span>{c.start.slice(5).replace("-","월 ")}일</span>}
                              {(c.start&&c.due)&&<span>~</span>}
                              {c.due&&<span>{c.due.slice(5).replace("-","월 ")}일{over?` (${Math.abs(dd)}일 지남)`:""}</span>}
                              {!c.start&&!c.due&&<span style={{color:"var(--ink3)"}}>기한 없음</span>}
                              </>}
                              {isCL&&subs.length>0&&<span>· {subDone}/{subs.length}</span>}
                            </div>
                            {!isCL&&<div className="ckunderline" />}
                          </div>
                          {isCL&&subs.length>0&&<button className="ckexp" onClick={(e)=>{e.stopPropagation();setCkExpand({...ckExpand,[c.id]:!exp});}}>{exp?"▲":"▼"}</button>}
                          {isCL&&(c.subs||[]).some((s)=>s.done)&&<button className="riedit" onClick={(e)=>{e.stopPropagation();clearCkItem(c);}}>체크 해제</button>}
                          {canEdit&&<button className="riedit" onClick={(e)=>{e.stopPropagation();duplicateCk(c);}}>복사</button>}
                        </div>
                        {isCL&&exp&&subs.length>0&&(
                          <div className="cksubs">
                            {subs.map((s)=>(
                              <React.Fragment key={s.id}>
                                <div className="cksub">
                                  <button className={"ckbox sm"+(s.done?" on":"")} disabled={!canEdit} onClick={()=>toggleSub(c,s.id)}>{s.done?"✓":""}</button>
                                  <span style={{textDecoration:s.done?"line-through":"none",color:s.done?"var(--ink3)":"inherit"}}>{s.text}</span>
                                </div>
                                {(s.subsubs||[]).length>0&&(
                                  <div className="cksubsubs">
                                    {(s.subsubs||[]).map((ss)=>(
                                      <div key={ss.id} className="cksubsub">
                                        <button className={"ckbox sm"+(ss.done?" on":"")} disabled={!canEdit} onClick={()=>toggleSubSub(c,s.id,ss.id)}>{ss.done?"✓":""}</button>
                                        <span style={{textDecoration:ss.done?"line-through":"none",color:ss.done?"var(--ink3)":"inherit"}}>{ss.text}</span>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  };
                  const gs=ckGroupsOf(items);
                  return gs.map((g)=>(
                    <React.Fragment key={"g"+g}>
                      {(gs.length>1||g)&&<div className="ckgrp" draggable={canEdit} style={{cursor:canEdit?"grab":"default"}} onDragStart={(e)=>{setCkGrpDrag(g);try{e.dataTransfer.setData("text/plain","grp");}catch(err){}}} onDragEnd={()=>setCkGrpDrag(null)} onDragOver={(e)=>{if(ckGrpDrag!==null||ckDrag)e.preventDefault();}} onDrop={(e)=>{e.preventDefault();if(ckGrpDrag!==null){reorderCkGroups(tab.id,ckGrpDrag,g);setCkGrpDrag(null);}else if(ckDrag){moveCkToGroup(ckDrag,g);setCkDrag(null);}}}>{canEdit&&gs.length>1&&<span style={{opacity:.5,marginRight:2}}>⠿</span>}{g||"분류 없음"}<em>{items.filter((c)=>(c.group||"")===g&&!c.done).length}</em></div>}
                      {items.filter((c)=>(c.group||"")===g).map(rc)}
                    </React.Fragment>
                  ));
                  })()}
                </div>
              </div>
            );
          })}
        </div>
      </>)}


      {view==="ai"&&(
        <div className="aiwrap">
          <div className="panel" style={{marginBottom:12}}>
            <h3>AI 비서</h3>
            <p className="sub">보드·반복업무·체크리스트·이슈 데이터를 조회해서 답합니다. 데이터를 바꾸지는 못합니다.</p>
          </div>
          <div className="aichat">
            {aiMessages.length===0&&(
              <div className="aiempty">
                <p>예시로 이렇게 물어보세요</p>
                <div className="aisugg">
                  {["오늘 마감인 업무 뭐 있어?","김현민 담당 업무 진행중인 거 알려줘","반복업무 중에 오늘 체크 안 한 거 있어?","미해결 이슈 몇 개야?"].map((s)=>(
                    <button key={s} onClick={()=>setAiInput(s)}>{s}</button>
                  ))}
                </div>
              </div>
            )}
            {aiMessages.map((m,i)=>(
              <div key={i} className={"aimsg "+m.role}>
                <div className="aibubble">{m.text}</div>
              </div>
            ))}
            {aiLoading&&<div className="aimsg ai"><div className="aibubble aithink">생각 중…</div></div>}
          </div>
          <div className="aiinput">
            <input placeholder="질문을 입력하세요" value={aiInput} onChange={(e)=>setAiInput(e.target.value)}
              onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;sendAiMessage();}} disabled={aiLoading} />
            <button className="btn-save" onClick={sendAiMessage} disabled={aiLoading||!aiInput.trim()}>전송</button>
          </div>
        </div>
      )}

      {view==="mindmap"&&(()=>{
        const BRANCH_COLORS=["#E8453C","#F7B731","#20BF55","#0C66E4","#8854D0","#FF6B6B","#2980B9","#E67E22"];
        const NODE_H=36,NODE_GAP=12,CHILD_INDENT=200;
        // 트리 레이아웃 계산
        const calcLayout=(node,depth,side,branchColor,parentX,parentY,colorIdx)=>{
          if(!node)return{items:[],height:0};
          const color=depth===0?"#1a1a2e":depth===1?(BRANCH_COLORS[colorIdx%BRANCH_COLORS.length]):branchColor;
          const items=[];
          if(node.collapsed||!(node.children||[]).length){
            items.push({node,depth,side,color,x:0,y:0,h:NODE_H,parentX,parentY});
            return{items,height:NODE_H};
          }
          const childResults=(node.children||[]).map((c,i)=>calcLayout(c,depth+1,side,color,0,0,colorIdx));
          const totalH=childResults.reduce((s,r)=>s+r.height,0)+NODE_GAP*(childResults.length-1);
          items.push({node,depth,side,color,x:0,y:0,h:NODE_H,parentX,parentY,totalChildH:totalH});
          let cy=0;
          childResults.forEach((r,i)=>{
            r.items.forEach((item)=>{items.push({...item,_dy:cy+(r.height/2),_cidx:i});});
            cy+=r.height+(i<childResults.length-1?NODE_GAP:0);
          });
          return{items,height:Math.max(NODE_H,totalH)};
        };

        const renderTree=()=>{
          if(!mmTree)return null;
          const svgPaths=[];const nodes=[];
          const rootW=120;
          // 좌우 분리
          const children=mmTree.children||[];
          const left=children.filter((_,i)=>i%2===1);
          const right=children.filter((_,i)=>i%2===0);
          const CX=600,CY=400;

          const renderSide=(sideNodes,side)=>{
            let cumY=0;
            const allItems=[];
            sideNodes.forEach((child,ci)=>{
              const colorIdx=children.indexOf(child);
              const res=calcLayout(child,1,side,null,0,0,colorIdx);
              res.items.forEach((item)=>{allItems.push({...item,_groupY:cumY,_groupH:res.height,_colorIdx:colorIdx});});
              cumY+=res.height+NODE_GAP*2;
            });
            const totalH=cumY;
            const startY=CY-totalH/2;
            allItems.forEach((item)=>{
              const gY=startY+item._groupY;
              const nodeY=gY+(item._dy!==undefined?item._dy:item.h/2);
              const nodeX=side==="right"?CX+rootW/2+CHILD_INDENT*(item.depth):CX-rootW/2-CHILD_INDENT*(item.depth);
              const branchColor=BRANCH_COLORS[item._colorIdx%BRANCH_COLORS.length];
              const w=item.depth===1?110:100;
              nodes.push({...item,x:nodeX,y:nodeY,w,branchColor});
              if(item.depth>0){
                const px=side==="right"?CX+rootW/2+CHILD_INDENT*(item.depth-1):CX-rootW/2-CHILD_INDENT*(item.depth-1);
                const py=item.depth===1?CY:item.parentY||nodeY;
                const mx=(nodeX+px)/2;
                const x1=side==="right"?px+w:px,x2=side==="right"?nodeX:nodeX+w;
                svgPaths.push(<path key={item.node.id+"l"} d={`M${x1},${py} C${mx},${py} ${mx},${nodeY} ${x2},${nodeY}`} stroke={branchColor} strokeWidth={item.depth===1?3:2} fill="none" opacity={0.85}/>);
              }
            });
          };
          renderSide(right,"right");
          renderSide(left,"left");

          return{svgPaths,nodes,rootW,CX,CY};
        };

        const layout=mmTree?renderTree():null;
        const svgW=1400,svgH=900;

        return(
        <div style={{display:"flex",gap:12,height:"calc(100vh - 130px)"}}>
          {/* 사이드바 */}
          <div style={{width:180,flexShrink:0,background:"var(--card)",borderRadius:10,boxShadow:"var(--sh)",padding:12,display:"flex",flexDirection:"column",gap:8,overflowY:"auto"}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between"}}>
              <span style={{fontSize:13,fontWeight:800}}>마인드맵</span>
              {canEdit&&<button className="btn-save" style={{fontSize:11,padding:"3px 9px"}} onClick={()=>{
                const id=uid();const root=mmMakeNode("중심");
                setMmId(id);setMmTree(root);setMmSel(null);setMmEditId(null);
                mmSaveToDB(id,root,"새 마인드맵");
              }}>+ 새로</button>}
            </div>
            {mindmaps.length===0&&<span className="hint" style={{fontSize:12}}>맵이 없습니다</span>}
            {mindmaps.map((mm)=>(
              <div key={mm.id} onClick={()=>loadMm(mm)}
                style={{padding:"8px 10px",borderRadius:8,cursor:"pointer",background:mmId===mm.id?"#E9F2FF":"var(--bg)",border:mmId===mm.id?"1.5px solid #0C66E4":"1px solid var(--line)",fontSize:13}}>
                <div style={{fontWeight:mmId===mm.id?700:400,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{mm.title||"제목 없음"}</div>
                <div style={{fontSize:11,color:"var(--ink3)",marginTop:2}}>노드 {(()=>{const cnt=(t)=>1+((t&&t.children)||[]).reduce((s,c)=>s+cnt(c),0);return mm.tree?cnt(mm.tree):0;})()}개</div>
                {canEdit&&<div style={{display:"flex",gap:8,marginTop:4}}>
                  <button style={{background:"none",border:"none",color:"#0C66E4",fontSize:11,cursor:"pointer",padding:0}} onClick={(e)=>{e.stopPropagation();duplicateMm(mm);}}>복사</button>
                  <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:11,cursor:"pointer",padding:0}} onClick={(e)=>{e.stopPropagation();if(window.confirm("삭제할까요?"))deleteMm(mm.id);}}>삭제</button>
                </div>}
              </div>
            ))}
          </div>
          {/* 캔버스 */}
          <div style={{flex:1,background:"#F8F9FC",borderRadius:10,boxShadow:"var(--sh)",position:"relative",overflow:"hidden"}}
            onMouseMove={(e)=>{if(mmPan){setMmScroll((s)=>({x:s.x+(e.clientX-mmPan.lx),y:s.y+(e.clientY-mmPan.ly)}));setMmPan({lx:e.clientX,ly:e.clientY});}}}
            onMouseUp={()=>setMmPan(null)}
            onMouseDown={(e)=>{if(e.target===e.currentTarget||e.target.tagName==="svg"||e.target.tagName==="path")setMmPan({lx:e.clientX,ly:e.clientY});}}
          >
            {!mmId&&<div style={{position:"absolute",inset:0,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",color:"var(--ink3)",gap:8}}>
              <span style={{fontSize:40}}>🧠</span>
              <span style={{fontSize:14}}>왼쪽에서 마인드맵을 선택하거나 새로 만드세요</span>
            </div>}
            {/* 툴바 */}
            {mmId&&<div style={{position:"absolute",top:10,left:10,display:"flex",gap:6,zIndex:20}}>
              <button className="riedit" onClick={()=>{const t=prompt("맵 이름",mindmaps.find((m)=>m.id===mmId)?.title||"");if(t&&mmTree)mmSaveToDB(mmId,mmTree,t);}}>이름 변경</button>
              {mmSel&&mmSel!==mmTree?.id&&canEdit&&<>
                <button className="riedit" style={{color:"#0C66E4",borderColor:"#0C66E4"}} onClick={()=>{
                  const newNode=mmMakeNode("노드");
                  const next=mmUpdateNode(mmTree,mmSel,(n)=>({...n,children:[...(n.children||[]),newNode]}));
                  setMmTree(next);setMmEditId(newNode.id);mmSaveToDB(mmId,next);
                }}>+ 하위 노드</button>
                <button className="riedit" style={{color:"var(--danger)"}} onClick={()=>{
                  const next=mmDeleteNode(mmTree,mmSel);
                  setMmTree(next);setMmSel(null);mmSaveToDB(mmId,next);
                }}>노드 삭제</button>
              </>}
              {mmSel===mmTree?.id&&canEdit&&<button className="riedit" style={{color:"#0C66E4",borderColor:"#0C66E4"}} onClick={()=>{
                const newNode=mmMakeNode("노드");
                const next=mmUpdateNode(mmTree,mmSel,(n)=>({...n,children:[...(n.children||[]),newNode]}));
                setMmTree(next);setMmEditId(newNode.id);mmSaveToDB(mmId,next);
              }}>+ 노드 추가</button>}
              <button className="riedit" onClick={()=>setMmScroll({x:0,y:0})}>중앙으로</button>
            </div>}
            {/* SVG + 노드 */}
            {mmTree&&layout&&(
              <div style={{position:"absolute",left:mmScroll.x,top:mmScroll.y,width:svgW,height:svgH,transformOrigin:"0 0"}}>
                <svg style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none"}}>{layout.svgPaths}</svg>
                {/* 루트 노드 */}
                <div style={{position:"absolute",left:layout.CX-60,top:layout.CY-20,width:120,height:40,background:"#1a1a2e",color:"#fff",borderRadius:20,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:900,cursor:"pointer",boxShadow:mmSel===mmTree.id?"0 0 0 3px #FFD700,0 4px 16px rgba(0,0,0,.3)":"0 4px 16px rgba(0,0,0,.2)",zIndex:5,userSelect:"none"}}
                  onClick={()=>setMmSel(mmTree.id)}
                  onDoubleClick={()=>setMmEditId(mmTree.id)}>
                  {mmEditId===mmTree.id
                    ?<input autoFocus defaultValue={mmTree.text} style={{background:"transparent",border:"none",outline:"none",color:"#fff",fontSize:14,fontWeight:900,width:"90%",textAlign:"center"}}
                        onBlur={(e)=>{const next=mmUpdateNode(mmTree,mmTree.id,(n)=>({...n,text:e.target.value.trim()||n.text}));setMmTree(next);setMmEditId(null);mmSaveToDB(mmId,next);}}
                        onKeyDown={(e)=>{if(e.key==="Enter"||e.key==="Escape")e.target.blur();}}/>
                    :<span>{mmTree.text}</span>}
                </div>
                {/* 하위 노드들 */}
                {layout.nodes.map(({node,x,y,w,depth,branchColor,side})=>(
                  <div key={node.id}
                    style={{position:"absolute",left:side==="right"?x:x-w,top:y-NODE_H/2,width:w,height:NODE_H,
                      background:depth===1?branchColor:"#fff",
                      color:depth===1?"#fff":"#1a1a2e",
                      borderRadius:depth===1?8:4,
                      borderBottom:depth>1?`3px solid ${branchColor}`:"none",
                      display:"flex",alignItems:"center",
                      justifyContent:depth===1?"center":"flex-start",
                      padding:depth===1?"0 10px":"0 6px",
                      fontSize:depth===1?13:12.5,fontWeight:depth===1?700:400,
                      cursor:"pointer",
                      boxShadow:mmSel===node.id?`0 0 0 2px #FFD700,0 2px 8px rgba(0,0,0,.15)`:depth===1?"0 2px 8px rgba(0,0,0,.15)":"none",
                      zIndex:mmSel===node.id?5:1,userSelect:"none",
                      overflow:"hidden",whiteSpace:"nowrap",textOverflow:"ellipsis"}}
                    onClick={(e)=>{e.stopPropagation();setMmSel(node.id);}}
                    onDoubleClick={(e)=>{e.stopPropagation();setMmEditId(node.id);}}
                  >
                    {/* 접기/펼치기 */}
                    {(node.children||[]).length>0&&(
                      <span style={{marginRight:4,fontSize:10,opacity:.7,cursor:"pointer",flexShrink:0}}
                        onClick={(e)=>{e.stopPropagation();const next=mmUpdateNode(mmTree,node.id,(n)=>({...n,collapsed:!n.collapsed}));setMmTree(next);mmSaveToDB(mmId,next);}}>
                        {node.collapsed?"▶":"▼"}
                      </span>
                    )}
                    {mmEditId===node.id
                      ?<input autoFocus defaultValue={node.text} style={{background:"transparent",border:"none",outline:"none",color:"inherit",fontSize:"inherit",fontWeight:"inherit",width:"100%"}}
                          onBlur={(e)=>{const next=mmUpdateNode(mmTree,node.id,(n)=>({...n,text:e.target.value.trim()||n.text}));setMmTree(next);setMmEditId(null);mmSaveToDB(mmId,next);}}
                          onKeyDown={(e)=>{if(e.key==="Enter"||e.key==="Escape")e.target.blur();}}/>
                      :<span style={{overflow:"hidden",textOverflow:"ellipsis"}}>{node.text}</span>}
                  </div>
                ))}
              </div>
            )}
            <div style={{position:"absolute",bottom:10,right:10,fontSize:11,color:"var(--ink3)"}}>드래그: 캔버스 이동 · 더블클릭: 텍스트 편집 · 노드 선택 후 툴바에서 하위 추가</div>
          </div>
        </div>
        );
      })()}

      {view==="ref"&&(
        <div>
          <div style={{display:"flex",gap:6,marginBottom:12}}>
            {[["ref","📚 래퍼런스"],["promo","📊 행사 기획·손익"]].map(([k,l])=>(
              <button key={k} onClick={()=>setRefTab(k)} style={{padding:"8px 16px",borderRadius:20,fontSize:13.5,fontWeight:700,cursor:"pointer",border:"1.5px solid #0C66E4",background:refTab===k?"#0C66E4":"#E9F2FF",color:refTab===k?"#fff":"#0C66E4"}}>{l}</button>))}
          </div>
          {refTab==="promo"?(
          <div className="panel" style={{padding:"14px 16px"}}>
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}>
              <b style={{fontSize:15}}>행사 기획·손익</b>
              <button style={{background:"#0C66E4",color:"#fff",border:"none",padding:"8px 16px",borderRadius:6,fontSize:14,fontWeight:700,cursor:"pointer"}} onClick={()=>setPromoDraft(newPromo())}>+ 행사 추가</button>
              <span style={{fontSize:12,color:"var(--ink3)"}}>{promoList.length===promos.length?`${promos.length}건`:`${promoList.length} / ${promos.length}건`}</span>
              <input className="inp" style={{marginLeft:"auto",minWidth:200,maxWidth:280}} placeholder="🔍 행사명·기획·상품·메모 검색" value={promoQ} onChange={(e)=>setPromoQ(e.target.value)} />
            </div>
            <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:10}}>
              {[["전체","전체"],...PST.map((p)=>[p[0],p[1]])].map(([k,l])=><button key={k} onClick={()=>setPromoSt(k)} style={chipStyle(promoSt===k,true)}>{l} {k==="전체"?promos.length:promos.filter((x)=>stageOf(x)===k).length}</button>)}
            </div>
            {promoCats.length>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12}}>
              {["전체",...promoCats].map((c)=><button key={c} onClick={()=>setPromoCat(c)} style={chipStyle(promoCat===c,true)}>{c}</button>)}
            </div>}
            {promoList.length===0?<div style={{padding:"30px 0",textAlign:"center",color:"var(--ink3)",fontSize:13.5}}>{promos.length?"검색/분류 조건에 맞는 행사가 없습니다.":"아직 기록이 없습니다. [+ 행사 추가]로 기획부터 적어 두고, 발송 후 성과를 채우면 손익이 자동 계산됩니다."}</div>:(<>
            {(()=>{
              const t=promoList.reduce((a,x)=>{const c=promoCalc(x),sd=x.noSend?0:1;return{sent:a.sent+sd*pNum(x.sent),read:a.read+sd*pNum(x.read),click:a.click+sd*pNum(x.click),sdOrders:a.sdOrders+sd*c.orders,orders:a.orders+c.orders,rev:a.rev+c.rev,cost:a.cost+c.totalCost,profit:a.profit+(c.profit||0),done:a.done+((pNum(x.sent)>0||c.rev>0||pNum(x.orders)>0)?1:0)};},{sent:0,read:0,click:0,sdOrders:0,orders:0,rev:0,cost:0,profit:0,done:0});
              const div=(x,y)=>y>0?x/y:null;
              const tiles=[["행사 수",promoList.length+"건",`진행 완료 ${t.done}건`],["총 주문금액",fWon(t.rev),"원"],["총 주문고객",fWon(t.orders),"명"],["평균 객단가",fWon(div(t.rev,t.orders)),"원"],["총 비용",fWon(t.cost),"원"],["총 공헌이익",fWon(t.profit),"원"],["ROAS",t.cost>0?Math.round(t.rev/t.cost*100)+"%":"-","주문금액÷비용"],["이익률",t.rev>0?(t.profit/t.rev*100).toFixed(1)+"%":"-","공헌이익÷주문금액"]];
              const reach=[["총 발송 수",fWon(t.sent)],["평균 오픈율",fPct(div(t.read,t.sent))],["평균 CTR",fPct(div(t.click,t.sent))],["평균 CTOR",fPct(div(t.click,t.read))],["평균 CVR",fPct(div(t.sdOrders,t.click))],["평균 구매전환율",fPct(div(t.sdOrders,t.sent))],["건당 획득비용",fWon(div(t.cost,t.orders))]];
              // 상품별 구매 비중 (전체 행사 합산)
              const pm=new Map();
              promoList.forEach((x)=>promoSales(x).forEach((it)=>{const ic=itemCalc(it,x.feeRate,promoCols(x)),nm=(it.name||"").trim();if(!nm||!(ic.sold>0))return;const o=pm.get(nm)||{qty:0,rev:0,n:0};pm.set(nm,{qty:o.qty+ic.sold,rev:o.rev+(ic.rev||0),n:o.n+1});}));
              const prods=[...pm.entries()].map(([name,v])=>({name,...v})).sort((a,b)=>b.rev-a.rev||b.qty-a.qty);
              const pTot=prods.reduce((a,x)=>a+x.rev,0),qTot=prods.reduce((a,x)=>a+x.qty,0);
              // 채널별
              const cm=new Map();
              promoList.forEach((x)=>{const c=promoCalc(x),k=(x.channel||"미지정").trim()||"미지정",o=cm.get(k)||{n:0,rev:0,cost:0,profit:0,orders:0};cm.set(k,{n:o.n+1,rev:o.rev+c.rev,cost:o.cost+c.totalCost,profit:o.profit+(c.profit||0),orders:o.orders+c.orders});});
              const chans=[...cm.entries()].map(([name,v])=>({name,...v})).sort((a,b)=>b.rev-a.rev);
              return(<div className="poverall">
                <div className="poh" onClick={()=>setPromoOpen({...promoOpen,__sum:!promoOpen.__sum})}>
                  <span className="pchev">{promoOpen.__sum?"▾":"▸"}</span><b>전체 결과</b>
                  <span className="pohs">주문금액 {fWon(t.rev)}원 · 주문 {fWon(t.orders)}명 · 공헌이익 <b style={{color:t.profit<0?"#CA3521":"#1F845A"}}>{fWon(t.profit)}원</b></span>
                </div>
                <div className="psum">{tiles.map(([l,v,sub])=>(
                  <div key={l}><span>{l}</span><b style={l==="총 공헌이익"?{color:t.profit<0?"#CA3521":"#1F845A"}:undefined}>{v}</b><i>{sub}</i></div>))}</div>
                {promoOpen.__sum&&<>
                  <div className="psc"><h4>발송·반응 평균 <span style={{fontWeight:500,color:"var(--ink3)",fontSize:12}}>— 보내지 않음 행사는 제외</span></h4>
                    <div className="pgrp">{reach.map(([l,v])=><div key={l} className="pk"><span>{l}</span><b>{v}</b></div>)}</div></div>
                  <div className="psc"><h4>상품별 구매 비중</h4>
                    {prods.length===0?<p className="pmemo">구성 표의 <b>판매 수량</b>을 입력하면 상품별 비중이 집계됩니다.</p>:
                    <div className="pbars">{prods.map((pr)=>{const sh=pTot>0?pr.rev/pTot:(qTot>0?pr.qty/qTot:0);return(
                      <div key={pr.name} className="pbar-row">
                        <span className="pbn">{pr.name}</span>
                        <div className="pbt"><div style={{width:Math.max(2,sh*100)+"%"}} /></div>
                        <span className="pbv"><b>{(sh*100).toFixed(1)}%</b> {fWon(pr.qty)}개 · {fWon(pr.rev)}원</span>
                      </div>);})}</div>}</div>
                  <div className="psc"><h4>채널별 성과</h4>
                    <div style={{overflowX:"auto"}}><table className="rtbl">
                      <thead><tr>{["채널","행사","주문고객","주문금액","비용","공헌이익","ROAS","매출 비중"].map((h)=><th key={h}>{h}</th>)}</tr></thead>
                      <tbody>{chans.map((ch)=>(<tr key={ch.name}><td className="l">{ch.name}</td><td>{ch.n}건</td><td>{fWon(ch.orders)}</td><td><b>{fWon(ch.rev)}</b></td><td>{fWon(ch.cost)}</td><td style={{color:ch.profit<0?"#CA3521":"#1F845A",fontWeight:700}}>{fWon(ch.profit)}</td><td>{ch.cost>0?Math.round(ch.rev/ch.cost*100)+"%":"-"}</td><td>{t.rev>0?fPct(ch.rev/t.rev):"-"}</td></tr>))}</tbody>
                    </table></div></div>
                </>}
              </div>);})()}
            <div className="pcards">{(()=>{
              const RT=(ns,depth)=>ns.filter(tHas).map((n)=>{
                const kids=(n.children||[]).filter(tHas);
                if(n.chk)return <div key={n.id} className="rt-chk">{n.done?"☑":"☐"} {n.label}</div>;
                return(
                  <div key={n.id} className={"rt"+(depth?" sub":"")}>
                    <div className="rt-row"><span className={"rt-l"+(kids.length?" grp":"")}>{n.label}</span>{(n.text||"").trim()&&<p>{n.text}</p>}</div>
                    {kids.length>0&&<div className="rt-kids">{RT(kids,depth+1)}</div>}
                  </div>);});
              return promoList.map((x)=>{
                const c=promoCalc(x),ns=!!x.noSend,done=pNum(x.sent)>0||c.rev>0||c.orders>0,open=!!promoOpen[x.id];
                const items=(x.items||[]).filter((i)=>i.name||i.sale||i.list);
                const hasTree=(x.tree||[]).some(tHas);
                const legacy=[["명분",x.reason],["타겟",x.target],["세그먼트",x.segment],["베네핏",x.benefit]].filter(([,v])=>v);
                return(
                <div key={x.id} className={"pcard"+(open?" open":"")}>
                  <div className="phead" onClick={()=>setPromoOpen({...promoOpen,[x.id]:!open})}>
                    <span className="pchev">{open?"▾":"▸"}</span>
                    <div className="pname">{x.name}{x.cat&&<span className="pch" style={{background:"#F3F0FF",color:"#5E4DB2"}}>{x.cat}</span>}{x.channel&&<span className="pch">{x.channel}</span>}{(()=>{const p=PST.find((q)=>q[0]===stageOf(x))||PST[0];return <span className="pst" style={{background:p[2],color:p[3]}}>{p[1]}</span>;})()}{ns&&<span className="pst">보내지 않음</span>}</div>
                    <div className="pdate">{x.date}{x.endDate&&x.endDate!==x.date?` ~ ${x.endDate}`:""}</div>
                  </div>
                  {open&&<div className="pbody">
                    <div className="pbar">
                      {(()=>{const chips=[["기간",`${x.date||"-"}${x.endDate&&x.endDate!==x.date?` ~ ${x.endDate}`:""}`],
                        ...(ns?[]:[["발송",x.sendAt?x.sendAt.replace("T"," "):(pNum(x.sent)>0?fWon(pNum(x.sent))+"건":"미입력")]]),
                        ...(done?[["주문",fWon(c.orders)+"명"],["매출",fWon(c.rev)+"원"],["공헌이익",fWon(c.profit)+"원"],["이익률",fPct(c.margin)]]:[["결과","아직 입력 전"]])];
                        return chips.map(([l,v])=>(<span key={l} className="pbc"><em>{l}</em><b style={l==="공헌이익"?{color:c.profit==null?"var(--ink3)":c.profit<0?"#CA3521":"#1F845A"}:undefined}>{v}</b></span>));})()}
                      <button type="button" className="btn ghost" style={{marginLeft:"auto",padding:"6px 14px"}} onClick={()=>copyPromo(x)}>📋 복사</button>
                      <button type="button" className="btn ghost" style={{padding:"6px 14px"}} onClick={()=>setPromoDraft({...x,ov:x.ov||{},sales:promoSales(x).map((i)=>({...i,id:i.id||uid()}))})}>✏️ 수정</button>
                    </div>
                    {(hasTree||legacy.length>0)&&<div className="psc"><h4>기획</h4>
                      {hasTree?RT(x.tree,0):legacy.map(([l,v])=><div key={l} className="rt"><div className="rt-row"><span className="rt-l">{l}</span><p>{v}</p></div></div>)}
                    </div>}
                    {(x.contentsText||"").trim()&&<div className="psc"><h4>기획안에 들어가야 할 것들</h4><div className="pmemo">{x.contentsText}</div></div>}
                    {!(x.contentsText||"").trim()&&(x.contents||[]).length>0&&<div className="psc"><h4>기획안에 들어가야 할 것들 <span style={{fontWeight:500,color:"var(--ink3)",fontSize:12}}>— {(x.contents||[]).filter((k)=>k.done).length}/{(x.contents||[]).length} 완료 · 눌러서 체크</span></h4>
                      <div className="pchk">{(x.contents||[]).map((k)=>(
                        <label key={k.id} className={k.done?"on":""}>
                          <input type="checkbox" checked={!!k.done} onChange={()=>commit((dd)=>({...dd,promos:(dd.promos||[]).map((y)=>y.id===x.id?{...y,contents:(y.contents||[]).map((z)=>z.id===k.id?{...z,done:!z.done}:z),updatedAt:Date.now()}:y),updatedAt:Date.now()}),[])} />
                          <span>{k.text}</span></label>))}</div></div>}
                    {(x.checks||[]).length>0&&<div className="psc"><h4>체크리스트 <span style={{fontWeight:500,color:"var(--ink3)",fontSize:12}}>— {(x.checks||[]).filter((k)=>k.done).length}/{(x.checks||[]).length} 완료 · 눌러서 체크</span></h4>
                      <div className="pchk">{(x.checks||[]).map((k)=>(
                        <label key={k.id} className={k.done?"on":""}>
                          <input type="checkbox" checked={!!k.done} onChange={()=>commit((dd)=>({...dd,promos:(dd.promos||[]).map((y)=>y.id===x.id?{...y,checks:(y.checks||[]).map((z)=>z.id===k.id?{...z,done:!z.done}:z),updatedAt:Date.now()}:y),updatedAt:Date.now()}),[])} />
                          <span>{k.text}</span></label>))}</div></div>}
                    {items.length>0&&<div className="psc"><h4>구성</h4>
                      <div style={{overflowX:"auto"}}><table className="rtbl">
                        <thead><tr>{["상품명","수량","정상가","판매가","쿠폰","행사가","개당 가격","적립금","할인율"].map((h)=><th key={h}>{h}</th>)}</tr></thead>
                        <tbody>{items.map((it)=>{const ic=itemCalc(it,x.feeRate,promoCols(x));return(<tr key={it.id}><td className="l">{it.name}</td><td>{fWon(pNum(it.qty))}</td><td>{fWon(pNum(it.list))}</td><td>{fWon(pNum(it.sale))}</td><td>{fWon(pNum(it.coupon))}</td><td><b>{fWon(ic.promo)}</b></td><td>{fWon(ic.per)}</td><td>{fWon(ic.point)}</td><td>{fPct0(ic.disc)}</td></tr>);})}</tbody>
                      </table></div>
                      {x.comp&&<p className="pmemo">{x.comp}</p>}
                    </div>}
                    {!items.length&&x.comp&&<div className="psc"><h4>구성</h4><p className="pmemo">{x.comp}</p></div>}
                    {done?<div className="psc"><h4>총 결과</h4>
                      {crmRows(x,c).length>0&&<div className="pbreak crm">{crmRows(x,c).map(([l,v])=>(<div key={l}><span>{l}</span><b>{v}</b></div>))}</div>}
                      {(()=>{const rows=[["전체 매출",c.rev,1],...c.cols.map((cl)=>[cl.name,c.colTot[cl.id]||0]),["수수료",c.feeCost],...c.fields.filter((f)=>f.deduct&&f.unit!=="개").map((f)=>[f.name||"항목",f.amount]),...(x.costs||[]).filter((z)=>pNum(z.amt)>0).map((z)=>[z.name||"기타",pNum(z.amt)]),["매출 VAT",c.vat],["발송비",c.sendCost],["기타 비용",c.extra]].filter(([,v],i)=>i===0||v>0);
                        return(<div className="pbreak">
                          {rows.map(([l,v],i)=>(<div key={l+i} className={i===0?"hi":""}><span>{l}</span><b>{fWon(v)}</b><i>{i===0||!(c.rev>0)?"":(v/c.rev*100).toFixed(1)+"%"}</i></div>))}
                          <div className="pf"><span>공헌이익</span><b style={{color:c.profit==null?undefined:c.profit<0?"#CA3521":"#1F845A"}}>{fWon(c.profit)}</b><i>{fPct(c.margin)}</i></div>
                        </div>);})()}
                      {c.ics.some((i)=>i.sold>0)&&<div style={{overflowX:"auto",marginTop:12}}><table className="rtbl">
                        <thead><tr>{["상품명","판매수량","행사가",...c.cols.map((cl)=>cl.name||"비용"),"총원가","매출VAT","총매출","수수료","영업이익","이익률","구매비율"].map((h,n)=><th key={h+n}>{h}</th>)}</tr></thead>
                        <tbody>{(()=>{const qt=c.ics.reduce((a,i)=>a+i.sold,0);return c.sales.map((it,n)=>{const ic=c.ics[n];if(!(ic.sold>0))return null;return(
                          <tr key={it.id}><td className="l">{it.name}</td><td><b>{fWon(ic.sold)}</b></td><td>{fWon(ic.promo)}</td>
                          {c.cols.map((cl)=><td key={cl.id}>{fWon((ic.each[cl.id]||0)/(ic.sold||1))}</td>)}
                          <td>{fWon(ic.colSum)}</td><td>{fWon(ic.vat)}</td><td><b>{fWon(ic.rev)}</b></td><td>{fWon(ic.fee)}</td>
                          <td style={{color:ic.profit<0?"#CA3521":"#1F845A",fontWeight:700}}>{fWon(ic.profit)}</td><td>{fPct(ic.margin)}</td><td><b>{qt>0?fPct(ic.sold/qt):"-"}</b></td></tr>);});})()}</tbody>
                      </table></div>}
                    </div>:<div className="psc"><h4>총 결과</h4><p className="pmemo" style={{background:"#F1F2F4"}}>아직 결과가 없어요. [수정] → <b>총 결과</b>에서 상품별 판매수량을 넣으면 매출·공헌이익이 자동 계산돼요.</p></div>}
                    {x.feedback&&<div className="psc"><h4>받은 피드백</h4><div className="pnote" style={{background:"#E9F2FF"}}>{x.feedback}</div></div>}
                    {x.note&&<div className="psc"><h4>특이사항·회고</h4><div className="pnote">{x.note}</div></div>}
                  </div>}
                </div>);});
            })()}</div></>)}
          </div>
          ):(<>
          {/* 툴바 */}
          <div className="panel" style={{marginBottom:12,padding:"12px 16px"}}>
            <div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"center"}}>
              <input className="inp" style={{flex:1,minWidth:160}} placeholder="검색..." value={refQuery} onChange={(e)=>setRefQuery(e.target.value)} />
              {canEdit&&<button className="btn-save" onClick={()=>{setRefDraft({title:"",cat:refCats[0]||"",memo:"",images:[],fav:false});setRefAddOpen(true);}}>+ 추가</button>}
            </div>
            <div style={{marginTop:10}}>
              <div style={{display:"flex",gap:6,flexWrap:"wrap",alignItems:"center"}}><span style={{fontSize:11,color:"var(--ink3)",width:42}}>대분류</span>
                {["전체","즐겨찾기",...refCats].map((c)=>(
                  <button key={c} onClick={()=>{setRefCatFilter(c);setRefSubFilter("전체");setRefSub2Filter("전체");}}
                    style={chipStyle(refCatFilter===c)}>
                    {c==="즐겨찾기"?"⭐ "+c:c}
                  </button>
                ))}
                <button onClick={()=>setRefCatEdit(!refCatEdit)} style={{padding:"5px 10px",borderRadius:20,border:"1.5px solid var(--line)",fontSize:12,background:"var(--bg)",cursor:"pointer"}}>⚙ 분류</button>
              </div>
            </div>
            {refSubOf(refCatFilter).length>0&&(
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:10,alignItems:"center"}}>
                <span style={{fontSize:11,color:"var(--ink3)",width:42}}>중분류</span>
                {["전체",...refSubOf(refCatFilter)].map((c)=><button key={c} onClick={()=>{setRefSubFilter(c);setRefSub2Filter("전체");}} style={chipStyle(refSubFilter===c,true)}>{c}</button>)}
              </div>
            )}
            {refSubFilter!=="전체"&&refSub2Of(refCatFilter,refSubFilter).length>0&&(
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:8,alignItems:"center"}}>
                <span style={{fontSize:11,color:"var(--ink3)",width:42}}>소분류</span>
                {["전체",...refSub2Of(refCatFilter,refSubFilter)].map((c)=><button key={c} onClick={()=>setRefSub2Filter(c)} style={chipStyle(refSub2Filter===c,true)}>{c}</button>)}
              </div>
            )}
            {/* 분류 관리 */}
            {refCatEdit&&(
              <div style={{marginTop:12,padding:12,background:"var(--bg)",borderRadius:8,display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}>
                {refCats.map((c)=>(
                  <span key={c} style={{display:"inline-flex",alignItems:"center",gap:4,background:"var(--card)",border:"1px solid var(--line)",borderRadius:16,padding:"3px 10px",fontSize:12}}>
                    {c}
                    {canEdit&&<button onClick={()=>deleteRefCat(c)} style={{background:"none",border:"none",color:"var(--danger)",cursor:"pointer",fontSize:13,padding:0,lineHeight:1}}>×</button>}
                  </span>
                ))}
                {canEdit&&<div style={{display:"flex",gap:6}}>
                  <input className="inp" style={{width:100,padding:"4px 8px",fontSize:12}} placeholder="새 분류" value={refNewCat} onChange={(e)=>setRefNewCat(e.target.value)}
                    onKeyDown={(e)=>{if(e.key==="Enter"&&refNewCat.trim()){addRefCat(refNewCat);setRefNewCat("");}}} />
                  <button className="btn ghost" style={{fontSize:12,padding:"4px 10px"}} onClick={()=>{addRefCat(refNewCat);setRefNewCat("");}}>추가</button>
                </div>}
              </div>
            )}
          </div>
          {/* 붙여넣기 존 */}
          {canEdit&&(
            <div className={"refpaste"+(refPasteActive?" active":"")} style={{marginBottom:14}}
              tabIndex={0}
              onPaste={async(e)=>{
                const items=Array.from(e.clipboardData.items||[]);
                const imgItem=items.find((i)=>i.type.startsWith("image/"));
                if(!imgItem)return;e.preventDefault();
                const src=await resizeImage(imgItem.getAsFile(),1600,1600,0.9);
                setRefDraft({title:"",cat:refCats[0]||"",memo:"",images:[{id:uid(),src}],fav:false});
                setRefAddOpen(true);
              }}
              onDragOver={(e)=>{e.preventDefault();setRefPasteActive(true);}}
              onDragLeave={()=>setRefPasteActive(false)}
              onDrop={async(e)=>{e.preventDefault();setRefPasteActive(false);const files=Array.from(e.dataTransfer.files).filter((f)=>f.type.startsWith("image/"));if(!files.length)return;const src=await resizeImage(files[0],1600,1600,0.9);setRefDraft({title:"",cat:refCats[0]||"",memo:"",images:[{id:uid(),src}],fav:false});setRefAddOpen(true);}}>
              📋 여기에 이미지를 <b>Ctrl+V</b> 붙여넣거나 <b>드래그</b>해서 바로 추가하세요
            </div>
          )}
          {/* 그리드 */}
          <div className="refgrid">
            {refFiltered.length===0&&<div style={{gridColumn:"1/-1",textAlign:"center",padding:40,color:"var(--ink3)"}}>래퍼런스가 없습니다</div>}
            {refFiltered.map((r)=>(
              <div key={r.id} className={"refcard"+(r.fav?" fav":"")} onClick={()=>r.images?.length&&setLightbox({images:r.images.map((im)=>im.src),index:0})}>
                {r.images?.[0]
                  ?<img src={r.images[0].src} alt={r.title} />
                  :<div style={{height:140,background:"var(--bg)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:32}}>🖼</div>}
                <div className="refbody">
                  {r.cat&&<div className="refcat">{r.cat}{r.sub?" > "+r.sub:""}{r.sub&&r.sub2?" > "+r.sub2:""}</div>}
                  <div className="reftitle">{r.title||"제목 없음"}{(r.images||[]).length>1&&<span style={{fontSize:11,color:"var(--ink3)",fontWeight:400,marginLeft:6}}>🖼 {r.images.length}</span>}</div>
                  {r.memo&&<div className="refmemo">{r.memo}</div>}
                  <div className="reffoot">
                    <span>{new Date(r.createdAt).toLocaleDateString("ko-KR",{month:"numeric",day:"numeric"})}</span>
                    <div style={{display:"flex",gap:8}} onClick={(e)=>e.stopPropagation()}>
                      <button style={{background:"none",border:"none",cursor:"pointer",fontSize:16}} onClick={()=>updateRef(r.id,{fav:!r.fav})} title="즐겨찾기">{r.fav?"⭐":"☆"}</button>
                      {canEdit&&<button style={{background:"none",border:"none",cursor:"pointer",fontSize:13,color:"#0C66E4"}} onClick={()=>{setRefDraft({...r,images:[...(r.images||[])]});setRefAddOpen(true);}}>수정</button>}
                      {canEdit&&<button style={{background:"none",border:"none",cursor:"pointer",fontSize:13,color:"var(--danger)"}} onClick={()=>{if(window.confirm("삭제할까요?"))deleteRef(r.id);}}>삭제</button>}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 추가/수정 모달 */}
          {refAddOpen&&refDraft&&(
            <div className="modal-bg" onClick={()=>setRefAddOpen(false)}>
              <div className="modal" style={{maxWidth:520}} onClick={(e)=>e.stopPropagation()}>
                <div className="modal-head"><h3>{refDraft.id?"래퍼런스 수정":"래퍼런스 추가"}</h3><button className="x" onClick={()=>setRefAddOpen(false)}>×</button></div>
                <div className="modal-body">
                  {/* 이미지 업로드 */}
                  <div style={{marginBottom:14}}>
                    <label style={{fontSize:12,fontWeight:700,color:"var(--ink3)",display:"block",marginBottom:6}}>이미지 <span style={{fontWeight:500}}>· 드래그로 순서 변경 (첫 번째가 대표)</span></label>
                    <div style={{display:"flex",flexWrap:"wrap",gap:8,marginBottom:8}}>
                      {(refDraft.images||[]).map((img,imgIdx)=>(
                        <div key={img.id} style={{position:"relative",opacity:refImgDrag===img.id?.4:1}} draggable={canEdit}
                          onDragStart={()=>setRefImgDrag(img.id)} onDragEnd={()=>setRefImgDrag(null)} onDragOver={(e)=>e.preventDefault()}
                          onDrop={(e)=>{e.preventDefault();if(!refImgDrag||refImgDrag===img.id)return;const l=[...(refDraft.images||[])],f=l.findIndex((x)=>x.id===refImgDrag),t=l.findIndex((x)=>x.id===img.id);if(f<0||t<0)return;const [m]=l.splice(f,1);l.splice(t,0,m);setRefDraft({...refDraft,images:l});setRefImgDrag(null);}}>
                          {imgIdx===0&&(refDraft.images||[]).length>1&&<span style={{position:"absolute",left:3,bottom:3,background:"#0C66E4",color:"#fff",fontSize:10,fontWeight:700,borderRadius:4,padding:"1px 5px"}}>대표</span>}
                          <img src={img.src} alt="" style={{width:90,height:70,objectFit:"cover",borderRadius:7,cursor:"grab",border:"1px solid var(--line)"}} onClick={()=>setLightbox({images:(refDraft.images||[]).map((im)=>im.src),index:imgIdx})} />
                          <button onClick={()=>setRefDraft({...refDraft,images:refDraft.images.filter((x)=>x.id!==img.id)})}
                            style={{position:"absolute",top:2,right:2,background:"rgba(0,0,0,.6)",color:"#fff",border:"none",borderRadius:"50%",width:18,height:18,cursor:"pointer",fontSize:11,padding:0}}>×</button>
                        </div>
                      ))}
                    </div>
                    <div style={{display:"flex",gap:8}}>
                      <label style={{cursor:"pointer",fontSize:12,color:"#0C66E4",fontWeight:700,border:"1px solid #0C66E4",borderRadius:6,padding:"5px 12px"}}>
                        📁 파일 업로드
                        <input type="file" accept="image/*" multiple style={{display:"none"}} onChange={(e)=>handleRefImages(e.target.files)} />
                      </label>
                      <div className="refpaste" style={{flex:1,padding:"8px 12px",fontSize:12}}
                        tabIndex={0}
                        onPaste={async(e)=>{const items=Array.from(e.clipboardData.items||[]);const imgItem=items.find((i)=>i.type.startsWith("image/"));if(!imgItem)return;e.preventDefault();const src=await resizeImage(imgItem.getAsFile(),1600,1600,0.9);setRefDraft((d)=>({...d,images:[...(d.images||[]),{id:uid(),src}]}));}}
                        >Ctrl+V 붙여넣기</div>
                    </div>
                  </div>
                  <div className="fld" style={{marginBottom:10}}><label>제목</label><input value={refDraft.title||""} onChange={(e)=>setRefDraft({...refDraft,title:e.target.value})} placeholder="래퍼런스 제목" /></div>
                  <div className="fld" style={{marginBottom:10}}><label>분류</label>
                    <select value={refDraft.cat||""} onChange={(e)=>setRefDraft({...refDraft,cat:e.target.value})}>
                      <option value="">분류 없음</option>
                      {refCats.map((c)=><option key={c} value={c}>{c}</option>)}
                    </select>
                  </div>
                  <div className="fld" style={{marginBottom:10}}><label>중분류 (선택)</label>
                    <input list="ref-subs" value={refDraft.sub||""} onChange={(e)=>setRefDraft({...refDraft,sub:e.target.value})} placeholder="예) 상세페이지" />
                    <datalist id="ref-subs">{refSubOf(refDraft.cat||"").map((x)=><option key={x} value={x} />)}</datalist>
                  </div>
                  <div className="fld" style={{marginBottom:10}}><label>소분류 (선택)</label>
                    <input list="ref-sub2s" value={refDraft.sub2||""} onChange={(e)=>setRefDraft({...refDraft,sub2:e.target.value})} placeholder="예) 신규맛" />
                    <datalist id="ref-sub2s">{refSub2Of(refDraft.cat||"",refDraft.sub||"").map((x)=><option key={x} value={x} />)}</datalist>
                  </div>
                  <div className="fld" style={{marginBottom:10}}><label>메모</label><textarea value={refDraft.memo||""} onChange={(e)=>setRefDraft({...refDraft,memo:e.target.value})} placeholder="출처, 참고사항, 활용 아이디어..." style={{height:80}} /></div>
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <input type="checkbox" id="refFav" checked={!!refDraft.fav} onChange={(e)=>setRefDraft({...refDraft,fav:e.target.checked})} style={{width:"auto"}} />
                    <label htmlFor="refFav" style={{fontSize:13,cursor:"pointer"}}>⭐ 즐겨찾기</label>
                  </div>
                </div>
                <div className="modal-foot">
                  <span className="spacer" />
                  <button className="btn ghost" onClick={()=>setRefAddOpen(false)}>취소</button>
                  <button className="btn-save" onClick={()=>{
                    if(refDraft.id){updateRef(refDraft.id,refDraft);}
                    else{addRef(refDraft);}
                    setRefAddOpen(false);setRefDraft(null);
                  }}>저장</button>
                </div>
              </div>
            </div>
          )}
          </>)}
        </div>
      )}

      {view==="memo"&&(
        <div>
          <div className="panel" style={{padding:14,marginBottom:12}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
              <div style={{fontSize:14,fontWeight:800}}>메모</div>
              {canEdit&&<button className="btn-save" onClick={()=>setMemoDraft({cat:"",sub:"",title:"",text:""})}>+ 메모 추가</button>}
            </div>
            <div style={{display:"flex",gap:7,marginTop:12,flexWrap:"wrap"}}>
              <input className="inp" style={{flex:1,minWidth:160}} placeholder="검색 (분류·제목·내용·하위항목)" value={memoQuery} onChange={(e)=>setMemoQuery(e.target.value)} />
            </div>
            <div style={{display:"flex",gap:6,marginTop:10,flexWrap:"wrap"}}>
              {memoCatOptions.map((c)=><button key={c} onClick={()=>setMemoCatFilter(c)} style={chipStyle(memoCatFilter===c)}>{c}</button>)}
            </div>
          </div>

          {memoFiltered.length===0&&<div className="empty">{memoQuery||memoCatFilter!=="전체"?"조건에 맞는 메모가 없습니다":"메모가 없습니다. + 메모 추가로 시작하세요."}</div>}

          <div style={{display:"flex",flexDirection:"column",gap:8}}>
            {memoFiltered.map((m)=>{
              const expanded=!!memoExpand[m.id];
              return (
                <div key={m.id} draggable={canEdit}
                  onDragStart={(e)=>{setMemoDrag(m.id);e.dataTransfer.effectAllowed="move";try{e.dataTransfer.setData("text/plain",m.id);}catch(err){}}}
                  onDragOver={(e)=>{e.preventDefault();e.dataTransfer.dropEffect="move";}}
                  onDrop={()=>{if(memoDrag)reorderMemo(memoDrag,m.id);setMemoDrag(null);}}
                  onDragEnd={()=>setMemoDrag(null)}
                  className={"memocard"+(memoDrag===m.id?" dragging":"")}>
                  <div className="memohead">
                    <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>setMemoDraft({...m,subs:[...(m.subs||[])]})}>
                      {(m.cat||m.sub)&&<div className="memopath">{[m.cat,m.sub].filter(Boolean).join(" > ")}</div>}
                      {m.title&&<div className="memotitle">{m.title}</div>}
                      <div className="memotext">{renderNoteText(m.text)}</div>
                    </div>
                    <div style={{display:"flex",gap:6,flexShrink:0}}>
                      <button className="riedit" onClick={()=>setMemoExpand({...memoExpand,[m.id]:!expanded})}>{(m.subs||[]).length>0?`하위 ${(m.subs||[]).length}`:"+하위"}</button>
                      {canEdit&&<button className="riedit" onClick={()=>duplicateMemo(m)}>복사</button>}
                      {canEdit&&<button className="riedit" onClick={()=>setMemoDraft({...m,subs:[...(m.subs||[])]})}>수정</button>}
                    </div>
                  </div>
                  {expanded&&(
                    <div className="memosubs">
                      {(m.subs||[]).length===0&&<span className="hint">하위 항목이 없습니다</span>}
                      {(m.subs||[]).map((s)=>(
                        <div key={s.id} className="cmt">
                          <div className="ch2"><b>{s.author}</b> · {fmtTs(s.ts)}{s.edited&&<span style={{color:"var(--ink3)"}}> (수정됨)</span>}</div>
                          {memoSubEditId===s.id
                            ? <textarea className="hinput" defaultValue={s.text} autoFocus style={{width:"100%",marginTop:4}}
                                onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();editMemoSub(m.id,s.id,e.target.value);setMemoSubEditId(null);}}
                                onBlur={(e)=>{editMemoSub(m.id,s.id,e.target.value);setMemoSubEditId(null);}} />
                            : <p>{s.text}</p>}
                          {canEdit&&memoSubEditId!==s.id&&<div style={{display:"flex",gap:10}}>
                            <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>setMemoSubEditId(s.id)}>수정</button>
                            <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>removeMemoSub(m.id,s.id)}>삭제</button>
                          </div>}
                        </div>
                      ))}
                      {canEdit&&<div className="addrow">
                        <textarea className="hinput" placeholder="하위 항목 입력 (Enter 추가, Shift+Enter 줄바꿈)"
                          value={memoSubText[m.id]||""} onChange={(e)=>setMemoSubText({...memoSubText,[m.id]:e.target.value})}
                          onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();addMemoSub(m.id,memoSubText[m.id]||"");setMemoSubText({...memoSubText,[m.id]:""});}} />
                      </div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}


      {view==="issue"&&(
        <div>
          <div className="panel"><h3>이슈 모아보기</h3>
            <p className="sub">반복 업무와 일반 업무에서 등록된 이슈가 전부 모입니다. 이슈를 클릭하면 히스토리를 기록할 수 있습니다.</p>
            <div style={{display:"flex",gap:7}}>
              {[{id:"all",label:`전체 ${allIssues.length}`},{id:"done",label:`해결 ${allIssues.filter((i)=>i.resolved).length}`},{id:"open",label:`미해결 ${allIssues.filter((i)=>!i.resolved).length}`}].map((f)=>(
                <button key={f.id} className={"chip"+(issueFilter===f.id?" sel":"")} onClick={()=>setIssueFilter(f.id)}>{f.label}</button>
              ))}
            </div>
          </div>
          {(()=>{
            const list=allIssues.filter((i)=>issueFilter==="all"?true:issueFilter==="open"?!i.resolved:i.resolved);
            if(!list.length)return <div className="empty">해당하는 이슈가 없습니다</div>;
            const toggleAny=(i)=>{
              if(i.routineId)toggleIssue(i.routineId,i.id);
              else commit((d)=>({...d,tasks:d.tasks.map((t)=>t.id===i.taskId?{...t,issues:(t.issues||[]).map((x)=>x.id===i.id?{...x,resolved:!x.resolved,resolvedBy:me}:x),updatedAt:Date.now()}:t)}),[]);
            };
            return list.map((i)=>(
              <div key={i.id} className={"issrow"+(i.resolved?" done":"")}>
                <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>setIssueDetail(i)}>
                  <div className="isstext">{i.text}{(i.history||[]).length>0&&<span style={{fontSize:11,color:"var(--pri)",marginLeft:6,fontWeight:700}}>💬{(i.history||[]).length}</span>}</div>
                  <div className="issmeta"><b style={{color:i.src==="업무"?"#0055CC":"#1F845A"}}>{i.src}</b> · {i.routineTitle} · {i.author} · {fmtTs(i.ts)}{i.owner&&` · 담당 ${i.owner}`}</div>
                </div>
                <button className={"issbtn"+(i.resolved?"":" active")} onClick={()=>toggleAny(i)}>{i.resolved?"해결됨 ✓":"미해결"}</button>
                {!i.routineId&&<button className="btn ghost" onClick={()=>{
                  const t=data.tasks.find((x)=>x.id===i.taskId);if(t&&!t.deleted){setView("board");openTask(t);}
                }}>이동</button>}
              </div>
            ));
          })()}
        </div>
      )}

      {view==="list"&&(()=>{
        const STCOL={todo:"#579BFC",doing:"#FDAB3D",review:"#A25DDC",issuecol:"#E2445C",done:"#00C875"};
        const PRCOL={high:"#333E85",mid:"#5559DF",low:"#579BFC"};
        const mdVisible=visible.filter((t)=>{
          if(listDateFrom&&(!t.due||t.due<listDateFrom))return false;
          if(listDateTo&&(!t.due||t.due>listDateTo))return false;
          return true;
        });
        const patch=(t,k,v)=>{
          if(!canEdit)return;
          const now=Date.now();
          const upd={[k]:v};
          if(k==="status")upd.doneAt=v==="done"?(t.doneAt||now):null;
          commit((d)=>({...d,tasks:d.tasks.map((x)=>x.id===t.id?{...x,...upd,updatedAt:now,updatedBy:me}:x)}),
            [mkLog("셀 수정",t,`${k} → ${v}`)]);
        };
        const groups=grpBy==="status"
          ? cols.map((c)=>({key:c.id,label:c.label,color:STCOL[c.id],items:mdVisible.filter((t)=>t.status===c.id)}))
          : data.channels.map((c)=>({key:c.id,label:c.id,color:c.color,items:mdVisible.filter((t)=>t.channel===c.id)})).filter((g)=>g.items.length>0);
        return (
        <div>
          <div className="mdtoolbar">
            <button className="btn" onClick={()=>openNew()}>+ 새로운 태스크</button>
            <span style={{width:12}} />
            <input className="inp" placeholder="검색" value={q} onChange={(e)=>setQ(e.target.value)} style={{width:140}} />
            <span className="mdsep" />
            <span className="mdlbl">그룹</span>
            <select className="sel" value={grpBy} onChange={(e)=>setGrpBy(e.target.value)}>
              <option value="status">상태별</option>
              <option value="channel">채널별</option>
            </select>
            <span className="mdsep" />
            <select className="sel" value={fOwner} onChange={(e)=>setFOwner(e.target.value)}>
              <option value="전체">담당자 전체</option>
              {owners.map((o)=><option key={o} value={o}>{o}</option>)}
            </select>
            <span className="mdsep" />
            <span className="mdlbl">마감</span>
            <input type="date" className="sel" value={listDateFrom} onChange={(e)=>setListDateFrom(e.target.value)} />
            <span style={{color:"var(--ink3)"}}>~</span>
            <input type="date" className="sel" value={listDateTo} onChange={(e)=>setListDateTo(e.target.value)} />
            {(listDateFrom||listDateTo)&&<button className="chip" onClick={()=>{setListDateFrom("");setListDateTo("");}}>해제</button>}
            <span className="spacer" />
            <span className="mdlbl">{mdVisible.length}건</span>
          </div>

          {groups.map((g)=>{
            const open=!collapsed[g.key];
            const items=g.items;
            const stCount=cols.map((c)=>({...c,n:items.filter((t)=>t.status===c.id).length,color:STCOL[c.id]})).filter((c)=>c.n>0);
            const prCount=PRIORITIES.map((p)=>({...p,n:items.filter((t)=>t.priority===p.id).length,color:PRCOL[p.id]})).filter((p)=>p.n>0);
            const dues=items.map((t)=>t.due).filter(Boolean).sort();
            const avgPg=items.length?Math.round(items.reduce((s,t)=>s+(t.progress||0),0)/items.length):0;
            return (
            <div key={g.key} className="mdgroup">
              <button className="mdghead" onClick={()=>setCollapsed({...collapsed,[g.key]:open})}>
                <span className="mdarrow" style={{color:g.color}}>{open?"▾":"▸"}</span>
                <span className="mdgtitle" style={{color:g.color}}>{g.label}</span>
                <span className="mdgcount">{items.length}</span>
              </button>
              {open&&(
                <div className="mdtblwrap" style={{"--gc":g.color}}>
                  <table className="mdtbl">
                    <thead>
                      <tr>
                        <th className="mdspine" />
                        <th style={{minWidth:220}}>태스크</th>
                        <th style={{width:110}}>소유자</th>
                        <th style={{width:130}}>상태</th>
                        <th style={{width:130}}>마감일</th>
                        <th style={{width:120}}>우선순위</th>
                        <th style={{width:120}}>진행률</th>
                        <th style={{minWidth:150}}>메모</th>
                      </tr>
                    </thead>
                    <tbody>
                      {items.length===0&&<tr><td className="mdspine" /><td colSpan={7} className="mdempty">항목이 없습니다</td></tr>}
                      {items.map((t)=>{
                        const d=dayDiff(t.due),late=d!==null&&d<0&&t.status!=="done";
                        return (
                        <tr key={t.id}>
                          <td className="mdspine" />
                          <td className="mdname">
                            <input defaultValue={t.title} disabled={!canEdit}
                              onBlur={(e)=>{const v=e.target.value.trim();if(v&&v!==t.title)patch(t,"title",v);}}
                              onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter")e.target.blur();}} />
                            <button className="mdopen" onClick={()=>openTask(t)} title="상세 열기">⤢</button>
                          </td>
                          <td>
                            <select className="mdplain" value={t.owner||""} disabled={!canEdit}
                              onChange={(e)=>patch(t,"owner",e.target.value)}>
                              <option value="">—</option>
                              {[...new Set([...owners,...data.members.map((m)=>m.name)].filter(Boolean))].map((o)=><option key={o} value={o}>{o}</option>)}
                            </select>
                          </td>
                          <td className="mdcell" style={{background:STCOL[t.status]}}>
                            <select className="mdcolorsel" value={t.status} disabled={!canEdit}
                              onChange={(e)=>patch(t,"status",e.target.value)}>
                              {cols.map((c)=><option key={c.id} value={c.id}>{c.label}</option>)}
                            </select>
                          </td>
                          <td>
                            <div className="mddue">
                              {late&&<span className="mdwarn" title={`${Math.abs(d)}일 지연`}>!</span>}
                              {t.status==="done"&&<span className="mdok">✓</span>}
                              <input type="date" className="mdplain" value={t.due||""} disabled={!canEdit}
                                style={t.status==="done"?{textDecoration:"line-through",color:"var(--ink3)"}:late?{color:"#E2445C",fontWeight:700}:{}}
                                onChange={(e)=>patch(t,"due",e.target.value)} />
                            </div>
                          </td>
                          <td className="mdcell" style={{background:PRCOL[t.priority]}}>
                            <select className="mdcolorsel" value={t.priority} disabled={!canEdit}
                              onChange={(e)=>patch(t,"priority",e.target.value)}>
                              {PRIORITIES.map((p)=><option key={p.id} value={p.id}>{p.label}</option>)}
                            </select>
                          </td>
                          <td>
                            <div className="mdpg">
                              <div className="mdpgbar"><i style={{width:(t.progress||0)+"%"}} /></div>
                              <span>{t.progress||0}%</span>
                            </div>
                          </td>
                          <td>
                            <input className="mdplain" defaultValue={t.memo||""} placeholder="—" disabled={!canEdit}
                              onBlur={(e)=>{const v=e.target.value;if(v!==(t.memo||""))patch(t,"memo",v);}}
                              onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter")e.target.blur();}} />
                          </td>
                        </tr>
                      );})}
                      {canEdit&&(
                        <tr className="mdaddrow">
                          <td className="mdspine" />
                          <td colSpan={7}>
                            <button className="mdadd" onClick={()=>openNew(grpBy==="status"?g.key:"todo")}>+ 태스크 추가</button>
                          </td>
                        </tr>
                      )}
                      <tr className="mdsum">
                        <td className="mdspine" />
                        <td />
                        <td />
                        <td>
                          {stCount.length>0&&<div className="mdstack">
                            {stCount.map((c)=><i key={c.id} title={`${c.label} ${c.n}`} style={{background:c.color,flex:c.n}} />)}
                          </div>}
                        </td>
                        <td>
                          {dues.length>0&&<span className="mdrange">{dues[0].slice(5).replace("-","월 ")}일 – {dues[dues.length-1].slice(5).replace("-","월 ")}일</span>}
                        </td>
                        <td>
                          {prCount.length>0&&<div className="mdstack">
                            {prCount.map((p)=><i key={p.id} title={`${p.label} ${p.n}`} style={{background:p.color,flex:p.n}} />)}
                          </div>}
                        </td>
                        <td><span className="mdrange">평균 {avgPg}%</span></td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );})}
        </div>
        );
      })()}

      {view==="archive"&&(<>
        <div className="panel"><h3>완료 업무 보관함</h3><p className="sub">보드에서 치운 업무입니다. 되돌리면 다시 보드로 올라옵니다.</p>
          <div style={{display:"flex",gap:7}}>{canEdit&&<button className="btn ghost" onClick={()=>setConfirmBox({kind:"archiveDone"})}>완료 {live.filter((t)=>t.status==="done").length}건 보관하기</button>}{isAdmin&&archived.length>0&&<button className="btn warn" onClick={()=>setConfirmBox({kind:"purge"})}>보관함 영구 삭제</button>}</div>
        </div>
        <table className="tbl"><thead><tr><th>채널</th><th>업무명</th><th>담당</th><th>완료</th><th></th></tr></thead>
          <tbody>
            {archived.length===0&&<tr><td colSpan={5} style={{textAlign:"center",color:"#8F959C",padding:20,fontSize:12}}>보관된 업무가 없습니다</td></tr>}
            {archived.slice().sort((a,b)=>(b.doneAt||0)-(a.doneAt||0)).map((t)=>(
              <tr key={t.id}><td><span className="chdot m"><b style={{background:chColor(t.channel)}} />{t.channel}</span></td><td style={{fontWeight:600,color:"#565C64"}}>{t.title}</td><td className="m">{t.owner||"—"}</td><td className="m">{t.doneAt?fmtTs(t.doneAt):"—"}</td><td style={{textAlign:"right"}}>{canEdit&&<button className="btn ghost" onClick={()=>setArchivedFlag(t,false)}>되돌리기</button>}</td></tr>
            ))}
          </tbody>
        </table>
      </>)}

      {view==="log"&&(
        <div><div className="panel"><h3>변경 이력</h3><p className="sub">최근 {LOG_CAP}건까지 남습니다.</p></div>
          {(data.log||[]).length===0&&<div className="empty">기록이 없습니다</div>}
          {(data.log||[]).map((e)=><div key={e.id} className="logrow"><span className="t">{fmtTs(e.ts)}</span><span className="w">{e.who}</span><span><b style={{fontWeight:600}}>{e.action}</b>{e.taskTitle&&<span style={{color:"#565C64"}}> · {e.taskTitle}</span>}{e.detail&&<span style={{fontSize:10.5,color:"#8F959C"}}> — {e.detail}</span>}</span></div>)}
        </div>
      )}

      {/* 탭 관리 모달 */}
      {tabMgr&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setTabMgr(false)}>
          <div className="modal" style={{maxWidth:560}} onClick={(e)=>e.stopPropagation()}>
            <div className="modal-head" style={{padding:"20px 24px"}}><h3 style={{fontSize:17}}>⚙ 탭 관리</h3><button className="x" onClick={()=>setTabMgr(false)}>×</button></div>
            <div className="modal-body" style={{maxHeight:"70vh",overflowY:"auto",display:"flex",flexDirection:"column",gap:10,padding:"0 24px 24px"}}>
              <div style={{fontSize:12.5,color:"var(--ink3)",padding:"12px 16px",background:"#F4F5F7",borderRadius:10,lineHeight:1.8}}>
                ☰ 드래그로 순서 변경 &nbsp;·&nbsp; 👁 숨기기 &nbsp;·&nbsp; 📁 폴더로 이동
              </div>

              {/* 표시 중 탭 */}
              <div style={{fontSize:12,fontWeight:800,color:"var(--ink3)",padding:"12px 0 4px",letterSpacing:"0.5px"}}>표시 중 탭</div>
              {visibleTabs.map((t)=>(
                <div key={t.id} draggable
                  onDragStart={()=>setTabDragId(t.id)}
                  onDragOver={(e)=>e.preventDefault()}
                  onDrop={()=>{
                    if(tabDragId&&tabDragId!==t.id)moveBar(tabDragId,t.id);
                    setTabDragId(null);
                  }}
                  onDragEnd={()=>setTabDragId(null)}
                  style={{display:"flex",alignItems:"center",gap:14,padding:"14px 18px",borderRadius:10,border:"1px solid var(--line)",background:"var(--bg)",cursor:"grab"}}>
                  <span style={{color:"var(--ink3)",fontSize:15,flexShrink:0}}>☰</span>
                  <span style={{flex:1,fontSize:13,fontWeight:600}}>{t.label}</span>
                  {tabFolders.length>0&&<select style={{fontSize:11,border:"1px solid var(--line)",borderRadius:6,padding:"3px 8px",color:"var(--ink3)",background:"var(--bg)",cursor:"pointer"}}
                    defaultValue="" onChange={(e)=>{
                      const fid=e.target.value;if(!fid)return;
                      const folders=tabFolders.map((f)=>f.id===fid?{...f,tabs:[...(f.tabs||[]),t.id]}:f);
                      saveTabConfig({tabFolders:folders,tabOrder:tabOrder.filter((id)=>id!==t.id)});
                      e.target.value="";
                    }}>
                    <option value="">📁 폴더로</option>
                    {tabFolders.map((f)=><option key={f.id} value={f.id}>{f.name}</option>)}
                  </select>}
                  <button style={{background:"none",border:"none",cursor:"pointer",fontSize:17,color:"var(--ink3)",flexShrink:0,padding:"0 2px"}}
                    onClick={()=>{
                      const hidden=[...(data.hiddenTabs||[]),t.id];
                      saveTabConfig({hiddenTabs:hidden,tabOrder:tabOrder.filter((id)=>id!==t.id)});
                    }} title="숨기기">👁</button>
                </div>
              ))}

              {/* 폴더 */}
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 0 6px"}}>
                <div style={{fontSize:12,fontWeight:800,color:"var(--ink3)",letterSpacing:"0.5px"}}>폴더</div>
                <button className="btn-save" style={{fontSize:11,padding:"4px 12px"}} onClick={()=>{const name=prompt("폴더 이름:");if(name?.trim()){saveTabFolders([...tabFolders,{id:uid(),name:name.trim(),tabs:[]}]);}}}>+ 폴더 추가</button>
              </div>
              {tabFolders.length===0&&<div style={{fontSize:12,color:"var(--ink3)",padding:"4px 4px 8px"}}>폴더가 없습니다</div>}
              {tabFolders.map((folder)=>(
                <div key={folder.id} style={{border:"1.5px solid var(--line)",borderRadius:12,padding:"16px 18px",background:"var(--bg)"}}>
                  <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:12}}>
                    <span style={{fontSize:16}}>📁</span>
                    <span style={{flex:1,fontSize:13,fontWeight:700}}>{folder.name}</span>
                    <button title="왼쪽으로" style={{background:"none",border:"1px solid var(--line)",borderRadius:6,cursor:"pointer",fontSize:12,padding:"2px 8px"}} onClick={()=>shiftBar("f:"+folder.id,-1)}>◀</button>
                    <button title="오른쪽으로" style={{background:"none",border:"1px solid var(--line)",borderRadius:6,cursor:"pointer",fontSize:12,padding:"2px 8px"}} onClick={()=>shiftBar("f:"+folder.id,1)}>▶</button>
                    <button style={{background:"none",border:"none",color:"var(--danger)",cursor:"pointer",fontSize:12,fontWeight:700}} onClick={()=>{
                      if(!window.confirm("폴더를 삭제할까요? 탭은 표시 중으로 돌아옵니다."))return;
                      const restored=(folder.tabs||[]);
                      saveTabConfig({tabFolders:tabFolders.filter((f)=>f.id!==folder.id),tabOrder:restored.length?[...tabOrder,...restored]:tabOrder});
                    }}>삭제</button>
                  </div>
                  {(folder.tabs||[]).map((tabId)=>{const t=ALL_TABS.find((x)=>x.id===tabId);if(!t)return null;return(
                    <div key={tabId} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderRadius:8,background:"var(--card)",marginBottom:6,fontSize:13}}>
                      <span style={{flex:1}}>{t.label}</span>
                      <button style={{background:"none",border:"none",color:"#0C66E4",fontSize:11,cursor:"pointer",fontWeight:800}} onClick={()=>{
                        saveTabConfig({tabFolders:tabFolders.map((f)=>f.id===folder.id?{...f,tabs:(f.tabs||[]).filter((id)=>id!==tabId)}:f),tabOrder:[...tabOrder,tabId]});
                      }}>꺼내기</button>
                    </div>
                  );})}
                  {!(folder.tabs||[]).length&&<div style={{fontSize:12,color:"var(--ink3)"}}>비어있음 — 표시 중 탭에서 📁 폴더로 버튼으로 추가하세요</div>}
                </div>
              ))}

              {/* 숨긴 탭 */}
              {(data.hiddenTabs||[]).length>0&&<>
                <div style={{fontSize:12,fontWeight:800,color:"var(--ink3)",padding:"16px 0 6px",letterSpacing:"0.5px"}}>숨긴 탭</div>
                {(data.hiddenTabs||[]).map((id)=>{const t=ALL_TABS.find((x)=>x.id===id);if(!t)return null;return(
                  <div key={id} style={{display:"flex",alignItems:"center",gap:12,padding:"12px 16px",borderRadius:10,border:"1px dashed var(--line)",opacity:.75}}>
                    <span style={{flex:1,fontSize:13}}>{t.label}</span>
                    <button className="riedit" onClick={()=>{
                      const newHidden=(data.hiddenTabs||[]).filter((x)=>x!==id);
                      const newOrder=tabOrder.includes(id)?tabOrder:[...tabOrder,id];
                      saveTabConfig({hiddenTabs:newHidden,tabOrder:newOrder});
                    }}>표시</button>
                  </div>
                );})}
              </>}
            </div>
            <div className="modal-foot" style={{padding:"18px 24px"}}><span className="spacer"/><button className="btn-save" style={{padding:"10px 28px",fontSize:14}} onClick={()=>setTabMgr(false)}>완료</button></div>
          </div>
        </div>
      )}
      {/* 시간표 */}
      {view==="schedule"&&<ScheduleView uid={uid} />}
      {view==="price"&&<PriceView tables={(data.priceTables||[]).filter((t)=>!t.deleted).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0))} canEdit={canEdit} commit={commit} me={me} />}

      {view==="stock"&&(
        <div>
          {/* 입고 예정 패널 */}
          <div className="panel" style={{marginBottom:14}}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:activeInbounds.length>0?12:0}}>
              <h3 style={{margin:0}}>📦 입고 예정 {activeInbounds.length>0&&<span style={{fontSize:12,color:"#0C66E4",fontWeight:400}}>({activeInbounds.length}건 진행중)</span>}</h3>
              {canEdit&&<button className="btn-save" style={{fontSize:13,padding:"8px 24px"}} onClick={()=>{setInboundDraft({productName:"",sku:"",channel:"naver",expectedDate:"",qty:"",status:"입고 준비 중",issues:[],images:[]});setInboundModal("add");}}>+ 입고 등록</button>}
            </div>
            {activeInbounds.length===0&&<div style={{fontSize:13,color:"var(--ink3)"}}>진행 중인 입고 예정이 없습니다</div>}
            {activeInbounds.map((p)=>{
              const stepIdx=INBOUND_STEPS.indexOf(p.status);
              const hasIssue=(p.issues||[]).some((i)=>!i.resolved);
              return(
              <div key={p.id} className="inbound-card" style={{borderColor:hasIssue?"#CA3521":stepIdx===3?"#1F845A":"var(--line)",background:hasIssue?"#FFFBF9":stepIdx===3?"#F0FFF8":"var(--bg)"}}>
                <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:10}}>
                  <div>
                    <div style={{fontWeight:800,fontSize:14}}>{p.productName}</div>
                    <div style={{fontSize:12,color:"var(--ink3)",marginTop:3,display:"flex",gap:12}}>
                      <span>{p.channel==="naver"?"🟢 네이버":"🔵 쿠팡"}</span>
                      {p.sku&&<span>SKU: {p.sku}</span>}
                      {p.qty&&<span>수량: <b>{p.qty}</b>개</span>}
                      {p.expectedDate&&<span>예정일: <b>{p.expectedDate}</b></span>}
                    </div>
                  </div>
                  <div style={{display:"flex",gap:6}}>
                    {canEdit&&<button className="riedit" onClick={()=>{setInboundDraft({...p});setInboundModal("edit");}}>수정</button>}
                    {canEdit&&<button className="riedit" style={{color:"var(--danger)"}} onClick={()=>{if(window.confirm("삭제할까요?"))deleteInboundPlan(p.id);}}>삭제</button>}
                  </div>
                </div>
                <div className="inbound-step">
                  {INBOUND_STEPS.map((step,i)=>(
                    <button key={step} className={"inbound-step-btn"+(i<stepIdx?" done":i===stepIdx?" on":"")}
                      onClick={()=>canEdit&&changeInboundStatus(p.id,step)}>
                      {i<stepIdx?"✔ ":""}{step}
                    </button>
                  ))}
                </div>
                {(p.issues||[]).filter((i)=>!i.resolved).map((iss)=>(
                  <div key={iss.id} style={{background:"#FFECEB",border:"1px solid #CA3521",borderRadius:7,padding:"8px 12px",marginTop:8,fontSize:12}}>
                    <div style={{display:"flex",justifyContent:"space-between",marginBottom:4}}>
                      <span style={{fontWeight:700,color:"#CA3521"}}>⚠ 이슈</span>
                      <div style={{display:"flex",gap:8,color:"var(--ink3)"}}>
                        <span>{new Date(iss.ts).toLocaleDateString("ko-KR")} · {iss.by}</span>
                        {canEdit&&<button style={{background:"none",border:"none",color:"#1F845A",fontSize:11,cursor:"pointer",fontWeight:700}} onClick={()=>updateInboundPlan(p.id,{issues:(p.issues||[]).map((x)=>x.id===iss.id?{...x,resolved:true}:x)})}>해결</button>}
                      </div>
                    </div>
                    <div style={{whiteSpace:"pre-wrap",wordBreak:"break-word"}}>{iss.text}</div>
                    {(iss.images||[]).length>0&&(
                      <div style={{display:"flex",gap:6,marginTop:6,flexWrap:"wrap"}}>
                        {iss.images.map((img,idx)=>(
                          <img key={idx} src={img} alt="" style={{width:80,height:60,objectFit:"cover",borderRadius:5,cursor:"pointer"}} onClick={()=>setLightbox(img)} />
                        ))}
                      </div>
                    )}
                  </div>
                ))}
                {canEdit&&<IssueInput planId={p.id} onAdd={addInboundIssue} />}
              </div>);
            })}
          </div>

          {/* 입고 요청 패널 */}
          {allAlertItems.length>0&&(
            <div className="panel" style={{marginBottom:14,borderLeft:"4px solid #CA3521"}}>
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                <h3 style={{color:"#CA3521",margin:0}}>🚨 입고 요청 ({allAlertItems.length}건)</h3>
              </div>
              {allAlertItems.map((item)=>(
                <div key={`${item.channel}_${item.id}`} className="reorder-card">
                  <div>
                    <div style={{fontWeight:800,fontSize:13}}>{item.name}</div>
                    <div style={{fontSize:11.5,color:"var(--ink3)",marginTop:3}}>
                      <span style={{marginRight:10}}>{item.channel==="naver"?"네이버":"쿠팡"}</span>
                      <span style={{marginRight:10}}>SKU: {item.sku||item.id}</span>
                      현재고 <b style={{color:"#CA3521"}}>{item.stock.toLocaleString()}</b> / 안전재고 <b>{item.safe.toLocaleString()}</b>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {allAlertItems.length===0&&(
            <div className="panel" style={{marginBottom:14,display:"flex",alignItems:"center",gap:10}}>
              <span style={{fontSize:20}}>✅</span>
              <span style={{fontSize:13,color:"var(--ok)",fontWeight:700}}>입고 요청 없음 — 모든 상품이 안전재고 이상입니다</span>
            </div>
          )}

          {/* 채널 탭 */}
          <div className="panel">
            <div className="stock-tabs">
              {["naver","coupang"].map((ch)=>(
                <button key={ch} className={"stock-tab"+(stockTab===ch?" on":"")} onClick={()=>setStockTab(ch)}>
                  {ch==="naver"?"🟢 네이버":"🔵 쿠팡"}
                  <span style={{marginLeft:6,fontSize:11,fontWeight:400,color:"var(--ink3)"}}>
                    {((data.stockData||{})[ch]||[]).length>0&&`${((data.stockData||{})[ch]||[]).length}개 상품`}
                  </span>
                </button>
              ))}
            </div>
            {/* 날짜 조회 */}
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14,padding:"10px 14px",background:"var(--bg)",borderRadius:9,border:"1px solid var(--line)"}}>
              <span style={{fontSize:12,fontWeight:700,color:"var(--ink3)",flexShrink:0}}>📅 날짜 조회</span>
              <input type="date" value={stockViewDate} onChange={(e)=>setStockViewDate(e.target.value)}
                style={{border:"1px solid var(--line2)",borderRadius:6,padding:"4px 10px",fontSize:13}} />
              {stockViewDate&&<button className="btn ghost" style={{fontSize:12,padding:"4px 10px"}} onClick={()=>setStockViewDate("")}>최신으로</button>}
              <span style={{fontSize:12,color:"var(--ink3)"}}>
                {stockViewDate?`${stockViewDate} 기준`:`최신 (${stockItems[0]?.date||"-"})`}
              </span>
            </div>
            <div style={{marginBottom:14}}>
              <label className="stock-upload-zone" style={{display:"block"}}>
                <div style={{fontSize:24,marginBottom:6}}>📊</div>
                <div style={{fontWeight:700,marginBottom:4}}>{stockTab==="naver"?"네이버":"쿠팡"} 재고 엑셀 업로드</div>
                <div style={{fontSize:12}}>엑셀 파일(.xlsx, .xls)을 업로드하면 자동으로 파싱됩니다</div>
                <input type="file" accept=".xlsx,.xls" style={{display:"none"}}
                  onChange={async(e)=>{const f=e.target.files?.[0];if(f){await parseStockExcel(f,stockTab);e.target.value="";}}} />
              </label>
            </div>
            {stockItems.length===0
              ?<div style={{textAlign:"center",padding:40,color:"var(--ink3)"}}>
                  <div style={{fontSize:32,marginBottom:8}}>📦</div>
                  <div>엑셀 파일을 업로드하면 재고가 표시됩니다</div>
                </div>
              :<div style={{overflowX:"auto"}}>
                <table className="stock-table">
                  <thead>
                    <tr>
                      <th style={{width:28,padding:"10px 4px",color:"var(--ink3)",fontSize:12}}>≡</th>
                      <th>상품명</th>
                      <th>SKU</th>
                      <th style={{textAlign:"right"}}>현재고</th>
                      <th style={{textAlign:"right"}}>전일대비</th>
                      <th style={{textAlign:"right"}}>입고</th>
                      <th style={{textAlign:"right"}}>일평균소진</th>
                      <th style={{textAlign:"right"}}>예상소진일</th>
                      <th style={{textAlign:"right"}}>안전재고</th>
                      <th style={{textAlign:"center"}}>입고 예정일</th>
                      <th style={{textAlign:"center"}}>상태</th>
                      {canEdit&&<th style={{width:40}}></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {stockItems.map((item)=>{
                      const safeKey=`${stockTab}_${item.id}`;
                      const safe=stockSafe[safeKey]||0;
                      const hist=item.history||[{date:item.date,stock:item.stock}];
                      const sorted=[...hist].sort((a,b)=>new Date(a.date)-new Date(b.date));
                      const viewStock=stockViewDate?([...sorted].reverse().find((h)=>h.date<=stockViewDate)?.stock??null):item.stock;
                      const isAlert=safe>0&&viewStock!==null&&viewStock<safe;
                      const isSoldout=viewStock===0;
                      const prev=sorted.length>=2?sorted[sorted.length-2]:null;
                      const delta=viewStock!==null&&prev?(viewStock-prev.stock):null;
                      const dailyRate=calcDailyRate(sorted);
                      const daysLeft=dailyRate&&dailyRate>0&&viewStock!==null?Math.floor(viewStock/dailyRate):null;
                      return(
                        <tr key={item.id}
                          className={isSoldout?"stock-row-soldout":isAlert?"stock-row-alert":""}
                          style={{background:isSoldout?"#FFF5F5":isAlert?"#FFFBF9":""}}
                          draggable
                          onDragStart={()=>setStockDragId(item.id)}
                          onDragOver={(e)=>{e.preventDefault();}}
                          onDragLeave={()=>{}}
                          onDrop={(e)=>{
                            e.preventDefault();
                            if(!stockDragId||stockDragId===item.id)return;
                            const cur=[...(data.stockData||{})[stockTab]||[]];
                            const fi=cur.findIndex((x)=>x.id===stockDragId);
                            const ti=cur.findIndex((x)=>x.id===item.id);
                            if(fi<0||ti<0)return;
                            const [moved]=cur.splice(fi,1);
                            cur.splice(ti,0,moved);
                            commit((d)=>({...d,stockData:{...(d.stockData||{}),[stockTab]:cur},stockOrderTs:{...(d.stockOrderTs||{}),[stockTab]:Date.now()},updatedAt:Date.now()}),[]);
                            setStockDragId(null);
                          }}
                          onDragEnd={()=>{setStockDragId(null);}}>
                          <td style={{padding:"9px 4px",textAlign:"center",cursor:"grab",color:"var(--ink3)",fontSize:14,userSelect:"none"}}>≡</td>
                          <td style={{fontWeight:600,cursor:"pointer",color:"#0C66E4",textDecoration:"underline"}} onClick={()=>setStockHistModal(item)}>{item.name||item.sku||item.id}</td>
                          <td style={{color:"var(--ink3)",fontSize:12}}>{item.sku}</td>
                          <td style={{textAlign:"right",fontWeight:700,fontSize:14}}>{viewStock===null?<span style={{color:"var(--ink3)"}}>-</span>:viewStock.toLocaleString()}</td>
                          <td style={{textAlign:"right"}}>
                            {delta===null||delta>=0?<span style={{color:"var(--ink3)"}}>-</span>
                              :<span className="stock-delta-down">▼{Math.abs(delta).toLocaleString()}</span>}
                          </td>
                          <td style={{textAlign:"right"}}>
                            {delta===null||delta<=0?<span style={{color:"var(--ink3)"}}>-</span>
                              :<span className="stock-delta-up">▲{Math.abs(delta).toLocaleString()}</span>}
                          </td>
                          <td style={{textAlign:"right",color:"var(--ink3)"}}>
                            {dailyRate!==null?`${dailyRate.toLocaleString()}개/일`:"-"}
                          </td>
                          <td style={{textAlign:"right"}}>
                            {daysLeft!==null
                              ?<span style={{fontWeight:700,color:daysLeft<=7?"#CA3521":daysLeft<=14?"#F7B731":"var(--ink1)"}}>
                                  {daysLeft}일
                                </span>
                              :"-"}
                          </td>
                          <td style={{textAlign:"right"}}>
                            <input className="stock-safe-input"
                              value={stockSafeEdit[safeKey]??safe}
                              onChange={(e)=>setStockSafeEdit({...stockSafeEdit,[safeKey]:e.target.value})}
                              onBlur={(e)=>{saveSafeStock(stockTab,item.id,e.target.value);setStockSafeEdit((prev)=>{const n={...prev};delete n[safeKey];return n;});}}
                              onKeyDown={(e)=>{if(e.key==="Enter")e.target.blur();}}
                            />
                          </td>
                          <td style={{textAlign:"center"}}>
                            {(()=>{
                              const plan=findInboundPlan(item,stockTab);
                              if(plan)return<span style={{fontSize:12,color:"#0C66E4",fontWeight:700}}>{plan.expectedDate||"날짜 미정"}<br/><span style={{fontSize:10,color:"var(--ink3)",fontWeight:400}}>{plan.status}</span></span>;
                              return canEdit?<button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:11,cursor:"pointer"}} onClick={()=>{setInboundDraft({productName:item.name,sku:item.sku||"",channel:stockTab,expectedDate:"",qty:"",status:"입고 준비 중",issues:[],images:[]});setInboundModal("add");}}>+ 입고등록</button>:"-";
                            })()}
                          </td>
                          <td style={{textAlign:"center"}}>
                            {isSoldout
                              ?<span className="stock-badge-soldout">⛔ 품절</span>
                              :isAlert
                              ?<span className="stock-badge-alert">⚠ 입고 요청</span>
                              :<span className="stock-badge-ok">정상</span>}
                          </td>
                          {canEdit&&<td style={{textAlign:"center"}}>
                            <button style={{background:"none",border:"none",color:"var(--danger)",cursor:"pointer",fontSize:15,padding:"2px 6px"}} onClick={()=>{
                              commit((d)=>({...d,stockData:{...(d.stockData||{}),[stockTab]:((d.stockData||{})[stockTab]||[]).filter((x)=>x.id!==item.id)},updatedAt:Date.now()}),[]);
                            }} title="삭제">×</button>
                          </td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div style={{fontSize:11,color:"var(--ink3)",marginTop:8,textAlign:"right"}}>
                  마지막 업로드: {stockItems[0]?.date||"-"} · 평일 기준 일평균 소진량 계산
                </div>
              </div>
            }
          </div>
        </div>
      )}

      {/* 재고 히스토리 모달 */}
      {stockHistModal&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setStockHistModal(null)}>
          <div className="modal" style={{maxWidth:500}} onClick={(e)=>e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{fontSize:14,margin:0}}>{stockHistModal.name}</h3>
              <button className="x" onClick={()=>setStockHistModal(null)}>×</button>
            </div>
            <div className="modal-body" style={{padding:0}}>
              <div style={{fontSize:11,color:"var(--ink3)",padding:"8px 20px",borderBottom:"1px solid var(--line)"}}>
                SKU: {stockHistModal.sku||stockHistModal.id} · {(stockHistModal.history||[]).length}일 기록
              </div>
              {(()=>{
                const hist=[...(stockHistModal.history||[{date:stockHistModal.date,stock:stockHistModal.stock}])].sort((a,b)=>new Date(a.date)-new Date(b.date));
                const maxStock=Math.max(...hist.map((h)=>h.stock),1);
                return(
                  <div style={{padding:"16px 20px"}}>
                    {hist.length>1&&(
                      <div style={{marginBottom:16}}>
                        <div style={{fontSize:12,fontWeight:700,color:"var(--ink3)",marginBottom:8}}>재고 추이</div>
                        <div style={{display:"flex",alignItems:"flex-end",gap:4,height:80}}>
                          {hist.map((h,i)=>{
                            const pct=Math.max((h.stock/maxStock)*100,2);
                            const prev2=i>0?hist[i-1].stock:null;
                            const col=prev2===null?"#0C66E4":h.stock>prev2?"#1F845A":"#CA3521";
                            return(
                              <div key={h.date} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
                                <div style={{fontSize:9,color:"var(--ink3)"}}>{h.stock}</div>
                                <div style={{width:"100%",height:`${pct}%`,background:col,borderRadius:"3px 3px 0 0",minHeight:4}} />
                                <div style={{fontSize:9,color:"var(--ink3)",transform:"rotate(-40deg)",transformOrigin:"top left",whiteSpace:"nowrap",marginTop:2}}>{h.date.slice(5)}</div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <div style={{fontSize:12,fontWeight:700,color:"var(--ink3)",marginBottom:8}}>날짜별 재고</div>
                    <div style={{maxHeight:240,overflowY:"auto"}}>
                      <table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}>
                        <thead>
                          <tr style={{background:"#F4F5F7"}}>
                            <th style={{padding:"7px 12px",textAlign:"left",fontWeight:700}}>날짜</th>
                            <th style={{padding:"7px 12px",textAlign:"right",fontWeight:700}}>재고</th>
                            <th style={{padding:"7px 12px",textAlign:"right",fontWeight:700}}>전일대비</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...hist].reverse().map((h,i,arr)=>{
                            const prev2=arr[i+1];
                            const delta2=prev2?h.stock-prev2.stock:null;
                            return(
                              <tr key={h.date} style={{borderBottom:"1px solid var(--line)",background:h.date===stockViewDate?"#E9F2FF":""}}>
                                <td style={{padding:"7px 12px",fontWeight:h.date===stockViewDate?800:400}}>{h.date}</td>
                                <td style={{padding:"7px 12px",textAlign:"right",fontWeight:700}}>{h.stock.toLocaleString()}</td>
                                <td style={{padding:"7px 12px",textAlign:"right"}}>
                                  {delta2===null?"-":delta2>0
                                    ?<span style={{color:"#CA3521",fontWeight:700}}>▲{Math.abs(delta2)}</span>
                                    :delta2<0?<span style={{color:"#1F845A",fontWeight:700}}>▼{Math.abs(delta2)}</span>
                                    :<span style={{color:"var(--ink3)"}}>-</span>}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="modal-foot"><span className="spacer"/><button className="btn-save" onClick={()=>setStockHistModal(null)}>닫기</button></div>
          </div>
        </div>
      )}

      {/* 입고 예정 등록/수정 모달 */}
      {inboundModal&&inboundDraft&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setInboundModal(null)}>
          <div className="modal" style={{maxWidth:560}} onClick={(e)=>e.stopPropagation()}>
            <div className="modal-head" style={{padding:"20px 28px",position:"relative"}}><h3 style={{fontSize:16}}>{inboundModal==="add"?"입고 예정 등록":"입고 예정 수정"}</h3><button className="x" onClick={()=>setInboundModal(null)} style={{position:"absolute",top:16,right:20,fontSize:28,lineHeight:1,background:"none",border:"none",cursor:"pointer",color:"var(--ink3)"}}>×</button></div>
            <div className="modal-body" style={{display:"flex",flexDirection:"column",gap:22,padding:"24px 28px"}}>
              <div className="r3">
                <div className="fld"><label>상품명</label><input value={inboundDraft.productName||""} onChange={(e)=>setInboundDraft({...inboundDraft,productName:e.target.value})} placeholder="상품명" /></div>
                <div className="fld"><label>SKU/상품코드</label><input value={inboundDraft.sku||""} onChange={(e)=>setInboundDraft({...inboundDraft,sku:e.target.value})} placeholder="P0000BBC" /></div>
                <div className="fld"><label>채널</label>
                  <select value={inboundDraft.channel||"naver"} onChange={(e)=>setInboundDraft({...inboundDraft,channel:e.target.value})}>
                    <option value="naver">네이버</option>
                    <option value="coupang">쿠팡</option>
                  </select>
                </div>
              </div>
              <div className="r3">
                <div className="fld"><label>입고 예정일</label><input type="date" value={inboundDraft.expectedDate||""} onChange={(e)=>setInboundDraft({...inboundDraft,expectedDate:e.target.value})} /></div>
                <div className="fld"><label>입고 수량</label><input type="number" value={inboundDraft.qty||""} onChange={(e)=>setInboundDraft({...inboundDraft,qty:e.target.value})} placeholder="0" /></div>
                <div className="fld"><label>현재 상태</label>
                  <select value={inboundDraft.status||"입고 준비 중"} onChange={(e)=>setInboundDraft({...inboundDraft,status:e.target.value})}>
                    {INBOUND_STEPS.map((s)=><option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>
              <div className="fld"><label>메모</label>
                <textarea value={inboundDraft.memo||""} onChange={(e)=>setInboundDraft({...inboundDraft,memo:e.target.value})} placeholder="공급사 정보, 특이사항 등..." style={{height:100,resize:"vertical"}} />
              </div>
            </div>
            <div className="modal-foot" style={{padding:"18px 28px"}}>
              <span className="spacer" />
              <button className="btn ghost" onClick={()=>setInboundModal(null)}>취소</button>
              <button className="btn-save" style={{padding:"10px 28px",fontSize:14}} onClick={()=>{
                if(inboundModal==="add")addInboundPlan(inboundDraft);
                else updateInboundPlan(inboundDraft.id,inboundDraft);
                setInboundModal(null);setInboundDraft(null);
              }}>저장</button>
            </div>
          </div>
        </div>
      )}

      {view==="cafe24"&&(
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          <div style={{display:"flex",gap:8}}>
            {[{id:"slowrocket",label:"슬로우로켓"},{id:"kualo",label:"쿠알로"}].map((b)=>(
              <button key={b.id} className={"chip"+(c24Brand===b.id?" sel":"")} onClick={()=>c24SwitchBrand(b.id)}>{b.label}</button>
            ))}
          </div>
          {/* 인증 */}
          <div className="panel">
            <h3 style={{marginBottom:12}}>🔐 카페24 인증 · {c24Brand==="kualo"?"쿠알로":"슬로우로켓"}</h3>
            {c24TokenValid()
              ?<div style={{display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
                  <span style={{color:"var(--ok)",fontWeight:700,fontSize:13}}>✅ 인증됨 · {Math.round((c24Expiry-Date.now())/60000)}분 후 만료 (자동 갱신됨)</span>
                  <button className="btn ghost" onClick={()=>{setC24Token('');setC24Expiry(0);setC24RefreshToken('');localStorage.removeItem('c24_token'+c24Sfx);localStorage.removeItem('c24_expiry'+c24Sfx);localStorage.removeItem('c24_refresh_token'+c24Sfx);c24AddLog('🔓 로그아웃');}}>로그아웃</button>
                </div>
              :<div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                  <button className="btn-save" onClick={c24StartOAuth}>카페24 로그인 &amp; 권한 허용</button>
                  <button className="btn ghost" onClick={c24ManualToken}>토큰 직접 입력</button>
                  <span style={{fontSize:12,color:"var(--ink3)",alignSelf:"center"}}>* {c24Brand==="kualo"?"쿠알로 카페24 몰":"slowrocket.cafe24.com"} 관리자 계정 필요</span>
                </div>}
          </div>

          {/* 서브탭 */}
          <div style={{display:"flex",gap:0,borderBottom:"2px solid var(--line)",marginBottom:0}}>
            {[{id:"schedule",label:"📅 스케줄"},{id:"editor",label:"✏️ 상품 편집기"}].filter((t)=>c24Brand!=="kualo"||t.id==="schedule").map((t)=>(
              <button key={t.id} onClick={()=>setC24SubTab(t.id)}
                style={{padding:"10px 18px",border:"none",cursor:"pointer",fontSize:13,fontWeight:c24SubTab===t.id?800:500,
                  background:"none",color:c24SubTab===t.id?"#0C66E4":"var(--ink3)",
                  borderBottom:c24SubTab===t.id?"3px solid #0C66E4":"3px solid transparent",
                  marginBottom:-2,transition:"all .15s"}}>
                {t.label}
              </button>
            ))}
          </div>

          {/* ── 스케줄 탭 ────────────────────────────────── */}
          {c24SubTab==="schedule"&&<>
          {/* 상품 검색 */}
          <div className="panel">
            <h3 style={{marginBottom:12}}>🛍 상품 검색</h3>
            <div style={{display:"flex",gap:10,marginBottom:10}}>
              <div className="fld" style={{flex:1}}><label>상품코드</label><input value={c24ProductCode} onChange={(e)=>setC24ProductCode(e.target.value)} placeholder="예: P0000BBC" onKeyDown={(e)=>{if(e.key==="Enter")c24SearchProduct();}} /></div>
              <div className="fld" style={{justifyContent:"flex-end"}}><button className="btn-save" onClick={c24SearchProduct} disabled={c24SearchLoading}>{c24SearchLoading?"검색 중...":"🔍 검색"}</button></div>
            </div>
            {c24SearchResult.map((p)=>(
              <div key={p.product_no} onClick={()=>{setC24SelProduct({no:p.product_no,name:p.product_name,selling:p.selling,display:p.display});c24AddLog(`📦 선택: #${p.product_no} ${p.product_name}`);}}
                style={{border:`1.5px solid ${c24SelProduct?.no===p.product_no?"#0C66E4":"var(--line)"}`,borderRadius:8,padding:"10px 14px",marginBottom:8,cursor:"pointer",background:c24SelProduct?.no===p.product_no?"#E9F2FF":"var(--bg)",display:"flex",alignItems:"center",justifyContent:"space-between",fontSize:13}}>
                <div>
                  <b>#{p.product_no}</b> · {p.product_name}
                  <span style={{marginLeft:8,fontSize:11,fontWeight:700,color:p.selling==="T"?"var(--ok)":"var(--danger)"}}>{p.selling==="T"?"판매중":"판매중지"}</span>
                  <span style={{marginLeft:6,fontSize:11,color:"var(--ink3)"}}>{p.display==="T"?"진열중":"미진열"}</span>
                </div>
                {c24SelProduct?.no===p.product_no&&<span style={{fontSize:12,color:"#0C66E4",fontWeight:700}}>✔ 선택됨</span>}
              </div>
            ))}
          </div>
          {/* 스케줄 등록 */}
          <div className="panel">
            <h3 style={{marginBottom:12}}>📅 스케줄 등록
              {c24SelProduct&&<span style={{fontSize:12,fontWeight:400,color:"#0C66E4",marginLeft:8}}>#{c24SelProduct.no} {c24SelProduct.name}</span>}
            </h3>
            <div className="r3" style={{marginBottom:10}}>
              <div className="fld"><label>오픈 일시</label><input type="datetime-local" value={c24OpenAt} onChange={(e)=>setC24OpenAt(e.target.value)} /></div>
              <div className="fld"><label>종료 일시</label><input type="datetime-local" value={c24CloseAt} onChange={(e)=>setC24CloseAt(e.target.value)} /></div>
              <div className="fld"><label>종료 시 처리</label>
                <select value={c24CloseAction} onChange={(e)=>setC24CloseAction(e.target.value)}>
                  <option value="soldout">품절처리 (판매중지)</option>
                  <option value="hide">진열+판매 중지</option>
                  <option value="selling_off">판매만 중지</option>
                </select>
              </div>
            </div>
            <div className="r3" style={{marginBottom:14}}>
              <div className="fld"><label>오픈 시 판매상태</label>
                <select value={c24OpenSelling} onChange={(e)=>setC24OpenSelling(e.target.value)}>
                  <option value="T">판매함</option>
                  <option value="F">판매안함</option>
                </select>
              </div>
              <div className="fld"><label>오픈 시 진열상태</label>
                <select value={c24OpenDisplay} onChange={(e)=>setC24OpenDisplay(e.target.value)}>
                  <option value="T">진열함</option>
                  <option value="F">진열안함</option>
                </select>
              </div>
              <div className="fld" style={{justifyContent:"flex-end"}}>
                <button className="btn-save" onClick={c24AddSchedule}>+ 스케줄 등록</button>
              </div>
            </div>
          </div>
          {/* 스케줄 대시보드 */}
          <div className="panel">
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:16}}>
              <h3>📋 스케줄 현황 <span style={{fontSize:12,color:"var(--ink3)",fontWeight:400}}>({c24Schedules.length}건)</span></h3>
              <div style={{display:"flex",gap:8,fontSize:12}}>
                <span style={{background:"#F4F5F7",padding:"3px 10px",borderRadius:20,color:"var(--ink3)",fontWeight:700}}>⏳ 대기 {c24Schedules.filter((s)=>!s.openDone&&!s.error).length}</span>
                <span style={{background:"#E9F2FF",padding:"3px 10px",borderRadius:20,color:"#0C66E4",fontWeight:700}}>🟢 진행중 {c24Schedules.filter((s)=>s.openDone&&!s.closeDone&&!s.error).length}</span>
                <span style={{background:"#DCFFF1",padding:"3px 10px",borderRadius:20,color:"#1F845A",fontWeight:700}}>✅ 완료 {c24Schedules.filter((s)=>s.openDone&&s.closeDone).length}</span>
                {c24Schedules.filter((s)=>s.error).length>0&&<span style={{background:"#FFECEB",padding:"3px 10px",borderRadius:20,color:"#CA3521",fontWeight:700}}>❌ 오류 {c24Schedules.filter((s)=>s.error).length}</span>}
              </div>
            </div>
            {c24Schedules.length===0&&<div className="hint" style={{textAlign:"center",padding:32}}>등록된 스케줄이 없습니다</div>}
            {c24Schedules.length>0&&(()=>{
              const now=new Date();
              const actionLabel={soldout:"품절처리",hide:"진열+판매중지",selling_off:"판매중지"};
              const fmtDt=(dt)=>{
                if(!dt)return"없음";
                const d=new Date(dt);
                return d.toLocaleString("ko-KR",{month:"numeric",day:"numeric",weekday:"short",hour:"2-digit",minute:"2-digit"});
              };
              const timeLeft=(dt)=>{
                if(!dt)return null;
                const diff=new Date(dt)-now;
                if(diff<0)return null;
                const h=Math.floor(diff/3600000);
                const m=Math.floor((diff%3600000)/60000);
                if(h>24)return `${Math.floor(h/24)}일 후`;
                if(h>0)return `${h}시간 ${m}분 후`;
                return `${m}분 후`;
              };
              const getPhase=(s)=>{
                if(s.error)return"error";
                if(s.openDone&&s.closeDone)return"done";
                if(s.openDone&&!s.closeDone)return"running";
                if(s.openAt&&new Date(s.openAt)>now)return"waiting";
                return"waiting";
              };
              const phaseStyle={
                waiting:{border:"1.5px solid #DFE1E6",bg:"var(--bg)",badge:"#F4F5F7",badgeColor:"#42526E",label:"대기중",icon:"⏳"},
                running:{border:"1.5px solid #0C66E4",bg:"#E9F2FF",badge:"#0C66E4",badgeColor:"#fff",label:"진행중",icon:"🟢"},
                done:{border:"1.5px solid #1F845A",bg:"#DCFFF1",badge:"#1F845A",badgeColor:"#fff",label:"완료",icon:"✅"},
                error:{border:"1.5px solid #CA3521",bg:"#FFECEB",badge:"#CA3521",badgeColor:"#fff",label:"오류",icon:"❌"},
              };
              // 종료일 빠른 순 (종료일 없는 건 맨 뒤). 'YYYY-MM-DDTHH:mm' 문자열이라 사전순 = 시간순
              const byClose=(a,b)=>(a.closeAt?0:1)-(b.closeAt?0:1)||(a.closeAt<b.closeAt?-1:a.closeAt>b.closeAt?1:0);
              return [...c24Schedules].sort(byClose).map((s)=>{
                const phase=getPhase(s);
                const ps=phaseStyle[phase];
                // 타임라인 진행률 계산
                const openTs=s.openAt?new Date(s.openAt).getTime():null;
                const closeTs=s.closeAt?new Date(s.closeAt).getTime():null;
                const nowTs=now.getTime();
                let progress=0;
                if(openTs&&closeTs){
                  if(phase==="done")progress=100;
                  else if(phase==="running")progress=Math.min(99,Math.round((nowTs-openTs)/(closeTs-openTs)*100));
                  else progress=0;
                }
                const hasTimeline=openTs&&closeTs;
                return(
                <div key={s.id} style={{border:ps.border,borderRadius:12,padding:"16px 18px",marginBottom:12,background:ps.bg,transition:"all .2s"}}>
                  {/* 헤더 */}
                  <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",marginBottom:12}}>
                    <div>
                      <div style={{fontSize:14,fontWeight:800,marginBottom:4}}>
                        <span style={{color:"#0C66E4",marginRight:6}}>#{s.productNo}</span>
                        {s.productName}
                      </div>
                      <div style={{fontSize:11,color:"var(--ink3)"}}>
                        종료 시 처리: <b>{actionLabel[s.closeAction]||s.closeAction}</b>
                        {s.openSelling==="T"&&s.openDisplay==="T"&&<span style={{marginLeft:6}}>· 오픈 시 판매+진열</span>}
                      </div>
                    </div>
                    <div style={{display:"flex",alignItems:"center",gap:8,flexShrink:0}}>
                      <span style={{background:ps.badge,color:ps.badgeColor,borderRadius:20,padding:"4px 12px",fontSize:12,fontWeight:800}}>{ps.icon} {ps.label}</span>
                      {canEdit&&<button className="riedit" style={{color:"#0C66E4",borderColor:"#0C66E4"}} onClick={()=>setC24EditSchedule({...s})}>수정</button>}
                      <button className="riedit" style={{color:"var(--danger)"}} onClick={()=>c24DeleteSchedule(s.id)}>삭제</button>
                    </div>
                  </div>
                  {/* 타임라인 */}
                  <div style={{display:"grid",gridTemplateColumns:"1fr auto 1fr",alignItems:"center",gap:8,marginBottom:hasTimeline?12:0}}>
                    {/* 오픈 */}
                    <div style={{background:s.openDone?"#0C66E4":"rgba(0,0,0,.05)",borderRadius:8,padding:"10px 14px"}}>
                      <div style={{fontSize:10,fontWeight:700,color:s.openDone?"#fff":"var(--ink3)",marginBottom:3}}>🟢 오픈</div>
                      <div style={{fontSize:13,fontWeight:700,color:s.openDone?"#fff":"var(--ink1)"}}>{fmtDt(s.openAt)}</div>
                      {s.openDone&&<div style={{fontSize:10,color:"rgba(255,255,255,.8)",marginTop:2}}>✔ 완료됨</div>}
                      {!s.openDone&&s.openAt&&timeLeft(s.openAt)&&<div style={{fontSize:11,color:"#0C66E4",fontWeight:700,marginTop:3}}>{timeLeft(s.openAt)}</div>}
                    </div>
                    {/* 화살표 */}
                    <div style={{textAlign:"center",color:"var(--ink3)",fontSize:18}}>→</div>
                    {/* 종료 */}
                    <div style={{background:s.closeDone?"#1F845A":s.closeAt?"rgba(0,0,0,.05)":"transparent",borderRadius:8,padding:"10px 14px"}}>
                      <div style={{fontSize:10,fontWeight:700,color:s.closeDone?"#fff":"var(--ink3)",marginBottom:3}}>🔴 종료</div>
                      <div style={{fontSize:13,fontWeight:700,color:s.closeDone?"#fff":"var(--ink1)"}}>{fmtDt(s.closeAt)}</div>
                      {s.closeDone&&<div style={{fontSize:10,color:"rgba(255,255,255,.8)",marginTop:2}}>✔ 완료됨</div>}
                      {!s.closeDone&&s.closeAt&&timeLeft(s.closeAt)&&<div style={{fontSize:11,color:"#1F845A",fontWeight:700,marginTop:3}}>{timeLeft(s.closeAt)}</div>}
                    </div>
                  </div>
                  {/* 진행 바 */}
                  {hasTimeline&&(
                    <div>
                      <div style={{display:"flex",justifyContent:"space-between",fontSize:10,color:"var(--ink3)",marginBottom:4}}>
                        <span>{phase==="waiting"?"판매 시작 전":phase==="running"?"판매 진행 중":phase==="done"?"판매 종료됨":"오류 발생"}</span>
                        {phase==="running"&&<span>{progress}%</span>}
                      </div>
                      <div style={{height:6,background:"rgba(0,0,0,.08)",borderRadius:4,overflow:"hidden"}}>
                        <div style={{height:"100%",width:progress+"%",background:phase==="done"?"#1F845A":phase==="running"?"#0C66E4":"#DFE1E6",borderRadius:4,transition:"width .5s"}} />
                      </div>
                    </div>
                  )}
                  {/* 오류 메시지 */}
                  {s.error&&<div style={{marginTop:10,fontSize:12,color:"#CA3521",background:"rgba(202,53,33,.08)",borderRadius:6,padding:"6px 10px"}}>⚠ {s.error}</div>}
                </div>);
              });
            })()}
          </div>
          {/* 수정 모달 */}
          {c24EditSchedule&&(
            <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setC24EditSchedule(null)}>
              <div className="modal" style={{maxWidth:520}} onClick={(e)=>e.stopPropagation()}>
                <div className="modal-head"><h3>스케줄 수정</h3><button className="x" onClick={()=>setC24EditSchedule(null)}>×</button></div>
                <div className="modal-body">
                  <div style={{fontSize:13,fontWeight:700,color:"#0C66E4",marginBottom:14}}>#{c24EditSchedule.productNo} · {c24EditSchedule.productName}</div>
                  <div className="r2" style={{marginBottom:12}}>
                    <div className="fld"><label>오픈 일시</label><input type="datetime-local" value={c24EditSchedule.openAt||""} onChange={(e)=>setC24EditSchedule({...c24EditSchedule,openAt:e.target.value||null})} /></div>
                    <div className="fld"><label>종료 일시</label><input type="datetime-local" value={c24EditSchedule.closeAt||""} onChange={(e)=>setC24EditSchedule({...c24EditSchedule,closeAt:e.target.value||null})} /></div>
                  </div>
                  <div className="fld" style={{marginBottom:12}}><label>종료 시 처리</label>
                    <select value={c24EditSchedule.closeAction} onChange={(e)=>setC24EditSchedule({...c24EditSchedule,closeAction:e.target.value})}>
                      <option value="soldout">품절처리 (판매중지)</option>
                      <option value="hide">진열+판매 중지</option>
                      <option value="selling_off">판매만 중지</option>
                    </select>
                  </div>
                  <div className="r2">
                    <div className="fld"><label>오픈 시 판매상태</label>
                      <select value={c24EditSchedule.openSelling} onChange={(e)=>setC24EditSchedule({...c24EditSchedule,openSelling:e.target.value})}>
                        <option value="T">판매함</option>
                        <option value="F">판매안함</option>
                      </select>
                    </div>
                    <div className="fld"><label>오픈 시 진열상태</label>
                      <select value={c24EditSchedule.openDisplay} onChange={(e)=>setC24EditSchedule({...c24EditSchedule,openDisplay:e.target.value})}>
                        <option value="T">진열함</option>
                        <option value="F">진열안함</option>
                      </select>
                    </div>
                  </div>
                  <div style={{marginTop:12,padding:"10px 12px",background:"#FFF8E1",borderRadius:8,fontSize:12,color:"#7A5F00"}}>
                    ⚠ 수정하면 오픈·종료 완료 상태가 초기화되어 다시 실행됩니다.
                  </div>
                </div>
                <div className="modal-foot">
                  <span className="spacer" />
                  <button className="btn ghost" onClick={()=>setC24EditSchedule(null)}>취소</button>
                  <button className="btn-save" onClick={()=>c24UpdateSchedule(c24EditSchedule)}>저장</button>
                </div>
              </div>
            </div>
          )}

          {/* 로그 */}
          <div className="panel">
            <h3 style={{marginBottom:10}}>📟 실행 로그</h3>
            <div style={{background:"#1a1a2e",color:"#a8ff78",borderRadius:8,padding:12,fontSize:12,fontFamily:"monospace",maxHeight:200,overflowY:"auto",lineHeight:1.7}}>
              {c24Log.map((l,i)=><div key={i}>{l}</div>)}
            </div>
            <button className="btn ghost" style={{marginTop:8,fontSize:12}} onClick={()=>{const cleared=['🗑 로그 초기화'];setC24Log(cleared);try{localStorage.setItem('c24_log'+c24Sfx,JSON.stringify(cleared));}catch(e){}}}>로그 지우기</button>
          </div>
        </>}

        {/* ── 상품 편집기 ─────────────────────────────── */}
        {c24SubTab==="editor"&&(
          <div style={{display:"flex",flexDirection:"column",gap:14}}>
            {/* 서브탭 */}
            <div style={{display:"flex",gap:0,borderBottom:"2px solid var(--line)"}}>
              {[{id:"master",label:"🖼 마스터 이미지"},{id:"products",label:"📦 상품 목록"},{id:"history",label:"📋 전송 이력"}].map((t)=>(
                <button key={t.id} onClick={()=>setEdSubTab(t.id)}
                  style={{padding:"9px 18px",border:"none",cursor:"pointer",fontSize:13,fontWeight:edSubTab===t.id?800:500,
                    background:"none",color:edSubTab===t.id?"#0C66E4":"var(--ink3)",
                    borderBottom:edSubTab===t.id?"3px solid #0C66E4":"3px solid transparent",marginBottom:-2}}>
                  {t.label}
                </button>
              ))}
            </div>

            {/* 분류 탭 */}
            <div style={{display:"flex",gap:6}}>
              {ED_CATS.map((cat)=>(
                <button key={cat} onClick={()=>{setEdCat(cat);setEdChecked({});setEdMsg('');}}
                  style={{padding:"7px 18px",borderRadius:20,border:"1.5px solid",fontSize:13,fontWeight:700,cursor:"pointer",
                    borderColor:edCat===cat?"#0C66E4":"var(--line)",
                    background:edCat===cat?"#0C66E4":"var(--bg)",
                    color:edCat===cat?"#fff":"var(--ink2)"}}>
                  {cat}
                </button>
              ))}
            </div>

            {/* ── 마스터 이미지 ── */}
            {edSubTab==="master"&&(
              <div className="panel" style={{padding:20}}>
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:14}}>
                  <h3 style={{margin:0}}>{edCat} 마스터 이미지</h3>
                  <div style={{fontSize:12,color:"var(--ink3)"}}>{((data.edMasterImages||{})[edCat]||[]).length}장 등록됨</div>
                </div>
                {edMsg&&<div style={{padding:"8px 12px",borderRadius:8,background:edMsg.startsWith("✅")?"#DCFFF1":edMsg.includes("중")?"#E9F2FF":"#FFECEB",color:edMsg.startsWith("✅")?"#1F845A":edMsg.includes("중")?"#0C66E4":"#CA3521",fontSize:13,marginBottom:12}}>{edMsg}</div>}

                {/* 요약설명 */}
                <div style={{marginBottom:16,padding:14,border:"1.5px solid var(--line)",borderRadius:10,background:"var(--bg)"}}>
                  <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                    <label style={{fontWeight:700,fontSize:13,margin:0}}>상품 요약설명</label>
                    <span style={{fontSize:11,color:"var(--ink3)"}}>일괄 전송 시 체크된 상품에 동일 적용</span>
                  </div>

                  {/* 저장된 요약설명 목록 */}
                  {(data.edSavedSummaries||[]).length>0&&(
                    <div style={{marginBottom:10,display:"flex",flexDirection:"column",gap:6}}>
                      {(data.edSavedSummaries||[]).map((s)=>(
                        <div key={s.id} style={{display:"flex",alignItems:"flex-start",gap:8,padding:"8px 12px",borderRadius:8,border:"1.5px solid",
                          borderColor:edSummaryEditId===s.id?"#0C66E4":"var(--line)",background:edSummaryEditId===s.id?"#E9F2FF":"var(--card)"}}>
                          {edSummaryEditId===s.id
                            ?<textarea autoFocus defaultValue={s.text}
                                style={{flex:1,fontSize:12,border:"1px solid var(--line2)",borderRadius:6,padding:"6px 8px",resize:"vertical",minHeight:48,fontFamily:"inherit"}}
                                onBlur={(e)=>{
                                  const v=e.target.value.trim();
                                  if(v&&v!==s.text){
                                    commit((d)=>({...d,edSavedSummaries:(d.edSavedSummaries||[]).map((x)=>x.id===s.id?{...x,text:v}:x),edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
                                  }
                                  setEdSummaryEditId(null);
                                }}
                                onKeyDown={(e)=>{if(e.key==="Escape")setEdSummaryEditId(null);}} />
                            :<div style={{flex:1,cursor:"pointer"}} onClick={()=>setEdSummary({...edSummary,[edCat]:s.text})}>
                                <div style={{fontSize:11,fontWeight:800,color:"var(--ink3)",marginBottom:3}}>{s.label||"저장된 요약설명"}</div>
                                <div style={{fontSize:12,color:"var(--ink1)",lineHeight:1.5,whiteSpace:"pre-wrap"}}>{s.text}</div>
                              </div>
                          }
                          <div style={{display:"flex",flexDirection:"column",gap:4,flexShrink:0}}>
                            <button style={{background:"none",border:"none",color:"#0C66E4",fontSize:11,cursor:"pointer",fontWeight:700,padding:"2px 6px"}}
                              onClick={()=>setEdSummary({...edSummary,[edCat]:s.text})}>적용</button>
                            <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:11,cursor:"pointer",padding:"2px 6px"}}
                              onClick={()=>setEdSummaryEditId(s.id)}>수정</button>
                            <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:11,cursor:"pointer",padding:"2px 6px"}}
                              onClick={()=>{if(window.confirm("삭제할까요?"))commit((d)=>({...d,edSavedSummaries:(d.edSavedSummaries||[]).filter((x)=>x.id!==s.id),edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);}}>삭제</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* 입력란 */}
                  <textarea
                    value={edSummary[edCat]||""}
                    onChange={(e)=>setEdSummary({...edSummary,[edCat]:e.target.value})}
                    placeholder="요약설명 입력 (비워두면 전송 안 함) — 저장 버튼으로 자주 쓰는 문구 보관"
                    style={{width:"100%",minHeight:70,fontSize:13,border:"1px solid var(--line2)",borderRadius:7,padding:"8px 10px",resize:"vertical",fontFamily:"inherit"}} />
                  <div style={{display:"flex",gap:8,marginTop:8,alignItems:"center"}}>
                    <input value={edSumLabel} onChange={(e)=>setEdSumLabel(e.target.value)}
                      placeholder="저장 이름 (예: 기본 설명)" style={{flex:1,fontSize:12,border:"1px solid var(--line2)",borderRadius:6,padding:"5px 9px"}} />
                    <button className="btn ghost" style={{fontSize:12,padding:"5px 14px",flexShrink:0}} onClick={()=>{
                      const text=(edSummary[edCat]||"").trim();
                      if(!text)return;
                      const label=edSumLabel.trim()||"저장된 요약설명";
                      commit((d)=>({...d,edSavedSummaries:[...(d.edSavedSummaries||[]),{id:uid(),label,text,createdAt:Date.now()}],edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
                      setEdSumLabel('');
                    }}>💾 저장</button>
                    <button className="btn ghost" style={{fontSize:12,padding:"5px 14px",flexShrink:0,color:"var(--ink3)"}} onClick={()=>setEdSummary({...edSummary,[edCat]:""})} title="초기화">✕</button>
                  </div>
                </div>

                {/* 이미지 목록 */}
                {((data.edMasterImages||{})[edCat]||[]).map((img,i)=>(
                  <div key={img.id||i} style={{marginBottom:10,border:`2px solid ${edChanged[i]?"#F7B731":"var(--line)"}`,borderRadius:10,background:"var(--card)",overflow:"hidden"}}>
                    <div style={{display:"flex",alignItems:"center",gap:10,padding:"8px 14px",borderBottom:"1px solid var(--line)",background:edChanged[i]?"#FFF8E1":"#F4F5F7"}}>
                      <span style={{fontSize:13,fontWeight:800,color:"#0C66E4",minWidth:32}}>{i+1}번</span>
                      {edChanged[i]&&<span style={{fontSize:11,background:"#F7B731",color:"#7A5F00",padding:"2px 8px",borderRadius:10,fontWeight:700}}>변경됨</span>}
                      <span style={{flex:1,fontSize:12,color:"var(--ink3)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{img.name}</span>
                      <label style={{fontSize:11,color:"#0C66E4",fontWeight:700,cursor:"pointer",border:"1px solid #0C66E4",borderRadius:5,padding:"3px 10px"}}>
                        수정
                        <input type="file" accept="image/*" style={{display:"none"}} onChange={async(e)=>{
                          const f=e.target.files?.[0];if(!f)return;
                          await replaceMasterImage(i,f);
                          e.target.value="";
                        }} />
                      </label>
                      <button style={{fontSize:11,color:"#0C66E4",fontWeight:700,border:"1px solid #0C66E4",borderRadius:5,padding:"3px 10px",background:"none",cursor:"pointer"}} onClick={async()=>{
                        const u=window.prompt("교체할 이미지 링크(URL)를 입력하세요");
                        if(u)await replaceMasterImageFromUrl(i,u);
                      }}>🔗 링크로 교체</button>
                      <button style={{fontSize:11,color:"var(--danger)",fontWeight:700,border:"1px solid var(--danger)",borderRadius:5,padding:"3px 10px",background:"none",cursor:"pointer"}} onClick={()=>{
                        const imgs=((data.edMasterImages||{})[edCat]||[]).filter((_,j)=>j!==i);
                        commit((d)=>({...d,edMasterImages:{...(d.edMasterImages||{}),[edCat]:imgs},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
                        const nc={...edChanged};delete nc[i];setEdChanged(nc);
                      }}>삭제</button>
                      <button style={{fontSize:13,background:"none",border:"none",cursor:"pointer",color:"var(--ink3)",padding:"2px 5px"}} disabled={i===0} onClick={()=>{
                        const imgs=[...((data.edMasterImages||{})[edCat]||[])];[imgs[i-1],imgs[i]]=[imgs[i],imgs[i-1]];
                        commit((d)=>({...d,edMasterImages:{...(d.edMasterImages||{}),[edCat]:imgs},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
                      }}>▲</button>
                      <button style={{fontSize:13,background:"none",border:"none",cursor:"pointer",color:"var(--ink3)",padding:"2px 5px"}} disabled={i===((data.edMasterImages||{})[edCat]||[]).length-1} onClick={()=>{
                        const imgs=[...((data.edMasterImages||{})[edCat]||[])];[imgs[i],imgs[i+1]]=[imgs[i+1],imgs[i]];
                        commit((d)=>({...d,edMasterImages:{...(d.edMasterImages||{}),[edCat]:imgs},edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
                      }}>▼</button>
                    </div>
                    <div style={{padding:10,textAlign:"center",background:"#fff"}}>
                      <img src={img.url} alt={`${i+1}번`} style={{maxWidth:"100%",maxHeight:180,objectFit:"contain",borderRadius:4}} />
                    </div>
                  </div>
                ))}
                {!((data.edMasterImages||{})[edCat]||[]).length&&(
                  <div style={{textAlign:"center",padding:"20px 0",color:"var(--ink3)",fontSize:13}}>이미지를 추가하세요</div>
                )}
                <label style={{display:"flex",alignItems:"center",justifyContent:"center",gap:6,marginTop:8,cursor:"pointer",padding:"12px",border:"2px dashed var(--line2)",borderRadius:8,fontSize:13,color:"#0C66E4",fontWeight:700}}>
                  + 이미지 추가 (여러 장)
                  <input type="file" accept="image/*" multiple style={{display:"none"}} onChange={async(e)=>{
                    const files=Array.from(e.target.files||[]);
                    await addMasterImages(files);
                    e.target.value="";
                  }} />
                </label>
                <div style={{display:"flex",gap:8,marginTop:8}}>
                  <input value={edUrlInput} onChange={(e)=>setEdUrlInput(e.target.value)}
                    placeholder="🔗 이미지 링크(URL)로 추가 — 큰 파일은 카페24 디자인>파일업로더에 올린 뒤 링크를 붙여넣으세요"
                    style={{flex:1,fontSize:12,border:"1px solid var(--line2)",borderRadius:7,padding:"8px 10px"}}
                    onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;e.preventDefault();addMasterImageFromUrl(edUrlInput);setEdUrlInput("");}} />
                  <button className="btn ghost" style={{fontSize:12,padding:"5px 14px",flexShrink:0}} onClick={()=>{addMasterImageFromUrl(edUrlInput);setEdUrlInput("");}}>추가</button>
                </div>

                {/* 전송 버튼 */}
                {(((data.edMasterImages||{})[edCat]||[]).length>0||edSummary[edCat])&&(
                  <div style={{marginTop:16,paddingTop:14,borderTop:"1px solid var(--line)"}}>
                    <div style={{fontSize:12,color:"var(--ink3)",marginBottom:10}}>
                      {Object.keys(edChanged).length>0
                        ?<span style={{color:"#F7B731",fontWeight:700}}>⚠ {Object.keys(edChanged).length}개 이미지가 변경됨 — 변경된 것만 또는 전체 전송 가능</span>
                        :"전송할 상품은 [상품 목록] 탭에서 체크하세요"}
                    </div>
                    <div style={{display:"flex",gap:8,justifyContent:"flex-end",flexWrap:"wrap"}}>
                      {/* 요약설명만 전송 */}
                      {edSummary[edCat]&&(
                        <button className="btn ghost" style={{fontSize:12}} disabled={edSending} onClick={async()=>{
                          if(!c24TokenValid()){setEdMsg("❌ 카페24 로그인 필요");return;}
                          const checkedCodes=Object.entries(edChecked).filter(([,v])=>v).map(([k])=>k);
                          if(!checkedCodes.length){setEdMsg("❌ [상품 목록] 탭에서 상품을 먼저 체크하세요");setEdSubTab('products');return;}
                          setEdSending(true);setEdMsg('요약설명 전송 중...');
                          let ok=0;
                          for(const code of checkedCodes){
                            const found=await c24SearchByCode(code);
                            if(!found)continue;
                            const d=await c24Api({action:'update',productNo:found.product_no,payload:{summary_description:edSummary[edCat]}});
                            if(d.product)ok++;
                          }
                          setEdMsg(`✅ 요약설명 ${ok}/${checkedCodes.length}개 상품 전송 완료!`);
                          setEdSendLog((p)=>[...p,{ts:Date.now(),cat:edCat,codes:checkedCodes,imgIdxs:[],ok:ok>0,msg:`요약설명 ${ok}/${checkedCodes.length}개 전송`}]);
                          setEdSending(false);
                        }}>{edSending?"전송중...":"📝 요약설명만 전송"}</button>
                      )}
                      {/* 변경된 이미지만 */}
                      {Object.keys(edChanged).length>0&&(
                        <button className="btn ghost" style={{color:"#F7B731",borderColor:"#F7B731",fontWeight:700}} disabled={edSending} onClick={async()=>{
                          const targets=Object.keys(edChanged).map(Number);
                          await sendImages(targets);
                        }}>{edSending?"전송중...":"🔄 변경된 이미지만 전송"}</button>
                      )}
                      {/* 전체 */}
                      {(((data.edMasterImages||{})[edCat]||[]).length>0||edSummary[edCat])&&(
                        <button className="btn-save" style={{background:"#1F845A"}} disabled={edSending} onClick={async()=>{
                          const allIdx=((data.edMasterImages||{})[edCat]||[]).map((_,i)=>i);
                          await sendImages(allIdx);
                        }}>{edSending?"전송중...":"🚀 전체 일괄 전송"}</button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── 상품 목록 ── */}
            {edSubTab==="products"&&(
              <div className="panel" style={{padding:20}}>
                <h3 style={{marginBottom:14}}>{edCat} 상품 목록</h3>
                {/* 전체 체크 */}
                <div style={{display:"flex",alignItems:"center",gap:10,padding:"8px 12px",borderRadius:8,background:"#F4F5F7",marginBottom:10}}>
                  <input type="checkbox" id="edCheckAll" style={{width:"auto",cursor:"pointer"}}
                    checked={((data.edProducts||{})[edCat]||[]).length>0&&((data.edProducts||{})[edCat]||[]).every((p)=>edChecked[p.code])}
                    onChange={(e)=>{
                      const all=((data.edProducts||{})[edCat]||[]).reduce((acc,p)=>({...acc,[p.code]:e.target.checked}),{});
                      setEdChecked(all);
                    }} />
                  <label htmlFor="edCheckAll" style={{fontSize:13,fontWeight:700,cursor:"pointer"}}>
                    전체 선택 ({Object.values(edChecked).filter(Boolean).length}/{((data.edProducts||{})[edCat]||[]).length}개 선택됨)
                  </label>
                </div>
                {((data.edProducts||{})[edCat]||[]).map((p)=>{
                  const lastSent=p.lastSentAt?new Date(p.lastSentAt).toLocaleString("ko-KR",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"}):null;
                  return(
                  <div key={p.code} style={{display:"flex",alignItems:"center",gap:10,padding:"10px 14px",borderRadius:9,border:"1.5px solid",marginBottom:6,
                    borderColor:edChecked[p.code]?"#0C66E4":"var(--line)",background:edChecked[p.code]?"#E9F2FF":"var(--card)"}}>
                    <input type="checkbox" style={{width:"auto",cursor:"pointer"}} checked={!!edChecked[p.code]} onChange={(e)=>setEdChecked({...edChecked,[p.code]:e.target.checked})} />
                    <div style={{flex:1}}>
                      <div style={{fontSize:13,fontWeight:700}}>{p.name||p.code}</div>
                      <div style={{fontSize:11,color:"var(--ink3)",marginTop:2}}>
                        {p.code}
                        {lastSent&&<span style={{marginLeft:10,color:"#1F845A"}}>✔ 마지막 전송: {lastSent}</span>}
                      </div>
                    </div>
                    <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:13,cursor:"pointer"}} onClick={()=>{
                      const next={...(data.edProducts||{}),[edCat]:((data.edProducts||{})[edCat]||[]).filter((x)=>x.code!==p.code)};
                      commit((d)=>({...d,edProducts:next,edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
                    }}>×</button>
                  </div>
                );})}
                {!((data.edProducts||{})[edCat]||[]).length&&<div style={{textAlign:"center",padding:20,color:"var(--ink3)"}}>상품을 추가하세요</div>}
                <div style={{borderTop:"1px solid var(--line)",paddingTop:12,marginTop:8,display:"flex",gap:8}}>
                  <input className="inp" style={{flex:1,fontSize:12}} placeholder="상품코드" value={edAddCode} onChange={(e)=>setEdAddCode(e.target.value)} />
                  <input className="inp" style={{flex:1,fontSize:12}} placeholder="상품명 (선택)" value={edAddName} onChange={(e)=>setEdAddName(e.target.value)} />
                  <button className="btn-save" style={{fontSize:12,padding:"6px 14px",flexShrink:0}} onClick={()=>{
                    const code=edAddCode.trim();if(!code)return;
                    const cur=(data.edProducts||{})[edCat]||[];
                    if(cur.some((x)=>x.code===code))return;
                    const next={...(data.edProducts||{}),[edCat]:[...cur,{code,name:edAddName.trim()||code,lastSentAt:null}]};
                    commit((d)=>({...d,edProducts:next,edUpdatedAt:Date.now(),updatedAt:Date.now()}),[]);
                    setEdAddCode('');setEdAddName('');
                  }}>+ 추가</button>
                </div>
              </div>
            )}

            {/* ── 전송 이력 ── */}
            {edSubTab==="history"&&(
              <div className="panel" style={{padding:20}}>
                <h3 style={{marginBottom:14}}>{edCat} 전송 이력</h3>
                {edSendLog.filter((l)=>l.cat===edCat).length===0&&<div style={{textAlign:"center",padding:20,color:"var(--ink3)"}}>전송 이력이 없습니다</div>}
                {[...edSendLog].filter((l)=>l.cat===edCat).reverse().map((log,i)=>(
                  <div key={i} style={{padding:"10px 14px",borderRadius:9,border:"1px solid var(--line)",marginBottom:8,background:"var(--card)"}}>
                    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
                      <span style={{fontSize:12,fontWeight:700,color:log.ok?"#1F845A":"#CA3521"}}>{log.ok?"✅":"❌"} {log.msg}</span>
                      <span style={{fontSize:11,color:"var(--ink3)"}}>{new Date(log.ts).toLocaleString("ko-KR",{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"})}</span>
                    </div>
                    <div style={{fontSize:11,color:"var(--ink3)"}}>
                      상품: {log.codes?.join(", ")} · 이미지: {log.imgIdxs?.map((i)=>i+1+"번").join(", ")}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      </div>
      )}

      {view==="team"&&(<>
        <div className="panel"><h3>접속 계정</h3><p className="sub">현재 로그인할 수 있는 사용자 목록입니다. (권한 구분 없음)</p>
          {data.members.length===0&&<div className="empty">팀원이 없습니다</div>}
          {data.members.map((m)=>(
            <div key={m.name} className="mrow" style={{borderTop:"1px solid var(--line)"}}>
              <span style={{fontWeight:600,fontSize:13,minWidth:90}}>{m.name}{m.name===me&&<span style={{fontSize:10,color:"#8F959C",fontFamily:"monospace"}}> (나)</span>}</span>
              <span style={{fontSize:11,fontFamily:"monospace",color:m.pw?"var(--ok)":"var(--warn)"}}>{m.pw?"🔒 설정됨":"⚠ 비번없음"}</span>
              <span className="spacer" />
              {m.name!==me&&<button className="del" onClick={()=>{if(window.confirm(`"${m.name}" 님을 내보낼까요?`))commit((d)=>({...d,members:d.members.filter((x)=>x.name!==m.name)}),[mkLog("팀원 삭제",null,m.name)]);}}>삭제</button>}
            </div>
          ))}
        </div>
        
        <div className="panel"><h3>판매 채널</h3><p className="sub">상위 채널 아래에 하위 채널을 넣을 수 있습니다. 이름을 클릭하면 수정됩니다.</p>
          {topChannels.map((c)=>{
            const i=data.channels.findIndex((x)=>x.id===c.id);
            const kids=subsOf(c.id);
            const cnt=(id)=>data.tasks.filter((t)=>!t.deleted&&t.channel===id).length;
            return (
            <div key={c.id} style={{borderTop:"1px solid var(--line)",paddingTop:4,marginTop:4}}>
              <div className="mrow" style={{borderTop:"none"}}>
                <input type="color" value={c.color} disabled={!isAdmin} style={{width:34,height:26,padding:0,border:"1px solid #A9B0A6"}}
                  onChange={(e)=>{const color=e.target.value;commit((d)=>({...d,channels:d.channels.map((x,j)=>j===i?{...x,color}:x),channelsUpdatedAt:Date.now()}),[]);}} />
                <input defaultValue={c.id} disabled={!isAdmin}
                  onBlur={(e)=>{const newId=e.target.value.trim();if(!newId||newId===c.id)return;
                    commit((d)=>({...d,
                      channels:d.channels.map((x)=>x.id===c.id?{...x,id:newId}:(x.parent===c.id?{...x,parent:newId}:x)),
                      tasks:d.tasks.map((t)=>t.channel===c.id?{...t,channel:newId}:t),
                      channelsUpdatedAt:Date.now()}),[mkLog("채널 이름 변경",null,`${c.id} → ${newId}`)]);}}
                  style={{fontSize:14,fontWeight:700,border:"none",background:"transparent",width:120,padding:"2px 4px",borderBottom:isAdmin?"1px dashed #A9B0A6":"none"}} />
                <span style={{fontSize:11,color:"var(--ink2)",fontFamily:"monospace"}}>{cnt(c.id)}건</span>
                <span className="spacer" />
                {isAdmin&&<button className="btn ghost" style={{padding:"3px 9px",fontSize:11.5}} onClick={()=>setSubTarget(c.id)}>+ 하위</button>}
                {isAdmin&&topChannels.length>1&&<button className="del" onClick={()=>commit((d)=>({...d,channels:d.channels.filter((x)=>x.id!==c.id&&x.parent!==c.id),channelsUpdatedAt:Date.now()}),[mkLog("채널 삭제",null,c.id)])}>삭제</button>}
              </div>
              {kids.map((k)=>(
                <div key={k.id} className="mrow" style={{borderTop:"none",paddingLeft:22,paddingTop:3,paddingBottom:3}}>
                  <span style={{color:"var(--ink2)",fontSize:12}}>└</span>
                  <input type="color" value={k.color} disabled={!isAdmin} style={{width:26,height:20,padding:0,border:"1px solid #A9B0A6"}}
                    onChange={(e)=>{const color=e.target.value;commit((d)=>({...d,channels:d.channels.map((x)=>x.id===k.id?{...x,color}:x),channelsUpdatedAt:Date.now()}),[]);}} />
                  <input defaultValue={k.id} disabled={!isAdmin}
                    onBlur={(e)=>{const newId=e.target.value.trim();if(!newId||newId===k.id)return;
                      commit((d)=>({...d,
                        channels:d.channels.map((x)=>x.id===k.id?{...x,id:newId}:x),
                        tasks:d.tasks.map((t)=>t.channel===k.id?{...t,channel:newId}:t),
                        channelsUpdatedAt:Date.now()}),[mkLog("하위 채널 이름 변경",null,`${k.id} → ${newId}`)]);}}
                    style={{fontSize:13,border:"none",background:"transparent",width:110,padding:"2px 4px",borderBottom:isAdmin?"1px dashed #CDD3CA":"none"}} />
                  <span style={{fontSize:11,color:"var(--ink2)",fontFamily:"monospace"}}>{cnt(k.id)}건</span>
                  <span className="spacer" />
                  {isAdmin&&<button className="del" onClick={()=>commit((d)=>({...d,channels:d.channels.filter((x)=>x.id!==k.id),channelsUpdatedAt:Date.now()}),[mkLog("하위 채널 삭제",null,k.id)])}>삭제</button>}
                </div>
              ))}
              {subTarget===c.id&&isAdmin&&(
                <div className="addrow" style={{paddingLeft:22,marginTop:4}}>
                  <input autoFocus placeholder={`${c.id} 하위 채널명`} value={newSub} onChange={(e)=>setNewSub(e.target.value)} />
                  <button onClick={()=>addChannel(c.id)}>추가</button>
                  <button style={{background:"transparent",border:"1px solid #A9B0A6",color:"var(--ink2)",padding:"6px 11px",fontSize:12}} onClick={()=>{setSubTarget(null);setNewSub("");}}>취소</button>
                </div>
              )}
            </div>
          );})}
          {isAdmin&&(
            <div className="addrow" style={{marginTop:14,borderTop:"1px solid var(--line)",paddingTop:14}}>
              <input placeholder="상위 채널명 입력 후 추가 버튼 클릭" value={newChannel} onChange={(e)=>setNewChannel(e.target.value)} />
              <button onClick={()=>addChannel(null)}>추가</button>
            </div>
          )}
        </div>
        <div className="panel"><h3>보드 컬럼 이름</h3><p className="sub">보드의 5개 컬럼(대기·진행중·검토컨펌·이슈·완료) 이름을 원하는 대로 바꿉니다.</p>
          {cols.map((c)=>(
            <div key={c.id} className="mrow" style={{borderTop:"1px solid var(--line)"}}>
              <span style={{fontSize:12,color:"var(--ink3)",minWidth:70}}>컬럼 {cols.indexOf(c)+1}</span>
              <input disabled={!canEdit} defaultValue={c.label} placeholder={c.label}
                onBlur={(e)=>{
                  const v=e.target.value.trim();
                  if(!v||v===c.label)return;
                  commit((d)=>({...d,colLabels:{...(d.colLabels||{}),[c.id]:v},colLabelsUpdatedAt:Date.now()}),[mkLog("컬럼명 변경",null,`${c.id} -> ${v}`)]);
                }}
                onKeyDown={(e)=>{if(e.key==="Enter")e.target.blur();}}
                style={{flex:1,maxWidth:220,background:"#FBFCFA",border:"1px solid #C4C9C1",padding:"6px 9px",fontSize:13}} />
              {(data.colLabels||{})[c.id]&&canEdit&&<button className="del" onClick={()=>commit((d)=>{const cl={...(d.colLabels||{})};delete cl[c.id];return{...d,colLabels:cl,colLabelsUpdatedAt:Date.now()};},[mkLog("컬럼명 초기화",null,c.id)])}>초기화</button>}
            </div>
          ))}
        </div>

        <div className="panel"><h3>업무 유형</h3><p className="sub">업무 상세에서 선택할 수 있는 유형을 추가·삭제합니다.</p>
          <div style={{display:"flex",flexWrap:"wrap",gap:7}}>
            {(data.types||TYPES).map((t)=>(
              <span key={t} style={{display:"inline-flex",alignItems:"center",gap:6,background:"#EBECF0",borderRadius:16,padding:"5px 12px",fontSize:13,fontWeight:600,color:"var(--ink2)"}}>
                {t}
                {isAdmin&&(data.types||TYPES).length>1&&<button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:15,lineHeight:1,padding:0}} onClick={()=>{commit((d)=>({...d,types:(d.types||TYPES).filter((x)=>x!==t),typesUpdatedAt:Date.now()}),[mkLog("업무유형 삭제",null,t)]);}}>×</button>}
              </span>
            ))}
          </div>
          {isAdmin&&(
            <div className="addrow" style={{marginTop:12}}>
              <input placeholder="새 업무 유형 입력 후 추가" value={newType} onChange={(e)=>setNewType(e.target.value)} />
              <button onClick={()=>{const t=newType.trim();if(!t)return;if((data.types||TYPES).includes(t)){alert("이미 있는 유형입니다.");return;}commit((d)=>({...d,types:[...(d.types||TYPES),t],typesUpdatedAt:Date.now()}),[mkLog("업무유형 추가",null,t)]);setNewType("");}}>추가</button>
            </div>
          )}
        </div>

        <div className="panel"><h3>반복업무 분류</h3><p className="sub">반복업무를 묶어서 보여줄 분류를 자유롭게 만듭니다. (예: 오전/오후 대신 팀별, 채널별 등)</p>
          <div style={{display:"flex",flexWrap:"wrap",gap:7}}>
            {(data.routineCats&&data.routineCats.length?data.routineCats:["오전","오후"]).map((c)=>(
              <span key={c} style={{display:"inline-flex",alignItems:"center",gap:6,background:"#EBECF0",borderRadius:16,padding:"5px 12px",fontSize:13,fontWeight:600,color:"var(--ink2)"}}>
                {c}
                {isAdmin&&(data.routineCats||["오전","오후"]).length>1&&<button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:15,lineHeight:1,padding:0}} onClick={()=>{commit((d)=>({...d,routineCats:(d.routineCats&&d.routineCats.length?d.routineCats:["오전","오후"]).filter((x)=>x!==c),routineCatsUpdatedAt:Date.now()}),[mkLog("반복업무분류 삭제",null,c)]);}}>×</button>}
              </span>
            ))}
          </div>
          {isAdmin&&(
            <div className="addrow" style={{marginTop:12}}>
              <input placeholder="새 분류 입력 후 추가" value={newRcat} onChange={(e)=>setNewRcat(e.target.value)} />
              <button onClick={()=>{const c=newRcat.trim();if(!c)return;const cur=data.routineCats&&data.routineCats.length?data.routineCats:["오전","오후"];if(cur.includes(c)){alert("이미 있는 분류입니다.");return;}commit((d)=>({...d,routineCats:[...cur,c],routineCatsUpdatedAt:Date.now()}),[mkLog("반복업무분류 추가",null,c)]);setNewRcat("");}}>추가</button>
            </div>
          )}
        </div>

        <div className="panel"><h3>백업</h3><p className="sub">주기적으로 내려받아 두세요.</p>
          <div style={{display:"flex",gap:7}}>
            <button className="btn ghost" onClick={exportJson}>JSON 내려받기</button>
            <button className="btn ghost" onClick={dlLastGood} title="마지막으로 저장에 성공한 상태를 파일로 내려받기">직전 백업 내려받기</button>
            {isAdmin&&<button className="btn ghost" onClick={()=>importRef.current?.click()}>JSON 가져오기</button>}
            <input ref={importRef} type="file" accept=".json" style={{display:"none"}} onChange={(e)=>{const f=e.target.files?.[0];if(f)importJson(f);e.target.value="";}} />
          </div>
        </div>
      </>)}

      </div>
      <div className="note" style={{margin:"18px 16px 0"}}>데이터는 Firebase(구글)에 실시간 저장됩니다. 계약 조건이나 개인정보는 올리지 마세요.</div>

      {pwChange&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setPwChange(null)}><div className="modal sm">
          <h2>비밀번호 변경</h2>
          <div className="modal-body">
            <div className="fld"><label>현재 비밀번호</label><input type="password" value={pwChange.cur} onChange={(e)=>setPwChange({...pwChange,cur:e.target.value})} placeholder="현재 비밀번호" /></div>
            <div className="fld"><label>새 비밀번호</label><input type="password" value={pwChange.next} onChange={(e)=>setPwChange({...pwChange,next:e.target.value})} placeholder="4자 이상" /></div>
            <div className="fld"><label>새 비밀번호 확인</label><input type="password" value={pwChange.next2} onChange={(e)=>setPwChange({...pwChange,next2:e.target.value})} onKeyDown={(e)=>{if(e.key==="Enter")changePw();}} placeholder="새 비밀번호 다시 입력" /></div>
          </div>
          <div className="modal-foot"><span className="spacer" />
            <button className="btn ghost" onClick={()=>setPwChange(null)}>취소</button>
            <button className="btn-save" onClick={changePw}>변경</button>
          </div>
        </div></div>
      )}

      {askName&&(
        <div className="mask"><div className="modal sm"><h2>이름을 알려주세요</h2><p className="hint" style={{lineHeight:1.6,marginBottom:14}}>담당자, 댓글, 변경 이력에 이 이름이 남습니다.</p>
          <div className="fld"><label>이름</label><input autoFocus value={nameInput} onChange={(e)=>setNameInput(e.target.value)} onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;saveMe(nameInput);}} placeholder="예) 김현민" /></div>
          <div className="mfoot"><span className="spacer" />{me&&<button className="btn ghost" onClick={()=>setAskName(false)}>취소</button>}<button className="btn" onClick={()=>saveMe(nameInput)}>시작하기</button></div>
        </div></div>
      )}

      {riAdd&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setRiAdd(null)}><div className="modal sm">
          <h2>{riAdd.id?"항목 수정":"새 항목 추가"}</h2>
          <div className="modal-body">
            <div className="fld"><label>대분류</label><input list="ri-cats" autoFocus value={riAdd.cat} onChange={(e)=>setRiAdd({...riAdd,cat:e.target.value})} placeholder="예) 외부채널" />
              <datalist id="ri-cats">{riCatNames.map((c)=><option key={c} value={c} />)}</datalist>
            </div>
            <div className="fld"><label>중분류</label><input list="ri-subs" value={riAdd.sub} onChange={(e)=>setRiAdd({...riAdd,sub:e.target.value})} placeholder="예) 지그재그" />
              <datalist id="ri-subs">{riSubNames(riAdd.cat).map((s)=><option key={s} value={s} />)}</datalist>
            </div>
            <div className="fld"><label>소분류 (체크 항목)</label><input value={riAdd.title} onChange={(e)=>setRiAdd({...riAdd,title:e.target.value})} placeholder="예) CPC 확인" onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;saveRi();}} /></div>
          </div>
          <div className="mfoot">
            {riAdd.id&&<button className="del" onClick={()=>removeRi(riAdd)}>삭제</button>}
            <span className="spacer" />
            <button className="btn ghost" onClick={()=>setRiAdd(null)}>취소</button>
            <button className="btn-save" onClick={saveRi}>저장</button>
          </div>
        </div></div>
      )}

      {issueDetail&&(()=>{
        const i=issueDetail;
        const addHistory=(text)=>{
          const t=text.trim();if(!t)return;
          const entry={id:uid(),text:t,author:me||"익명",ts:Date.now()};
          if(i.routineId){
            commit((d)=>({...d,routines:(d.routines||[]).map((r)=>r.id===i.routineId?{...r,issues:(r.issues||[]).map((x)=>x.id===i.id?{...x,history:[...(x.history||[]),entry]}:x),updatedAt:Date.now()}:r)}),[]);
          }else{
            commit((d)=>({...d,tasks:d.tasks.map((tk)=>tk.id===i.taskId?{...tk,issues:(tk.issues||[]).map((x)=>x.id===i.id?{...x,history:[...(x.history||[]),entry]}:x),updatedAt:Date.now()}:tk)}),[]);
          }
          setIssueDetail({...i,history:[...(i.history||[]),entry]});
        };
        const applyHist=(newHist)=>{
          if(i.routineId)commit((d)=>({...d,routines:(d.routines||[]).map((r)=>r.id===i.routineId?{...r,issues:(r.issues||[]).map((x)=>x.id===i.id?{...x,history:newHist}:x),updatedAt:Date.now()}:r)}),[]);
          else commit((d)=>({...d,tasks:d.tasks.map((tk)=>tk.id===i.taskId?{...tk,issues:(tk.issues||[]).map((x)=>x.id===i.id?{...x,history:newHist}:x),updatedAt:Date.now()}:tk)}),[]);
          setIssueDetail({...i,history:newHist});
        };
        const editHistory=(hid,text)=>{const t=text.trim();if(!t)return;applyHist((i.history||[]).map((h)=>h.id===hid?{...h,text:t,edited:true}:h));};
        const delHistory=(hid)=>applyHist((i.history||[]).filter((h)=>h.id!==hid));
        const toggleR=()=>{
          if(i.routineId)toggleIssue(i.routineId,i.id);
          else commit((d)=>({...d,tasks:d.tasks.map((tk)=>tk.id===i.taskId?{...tk,issues:(tk.issues||[]).map((x)=>x.id===i.id?{...x,resolved:!x.resolved,resolvedBy:me}:x),updatedAt:Date.now()}:tk)}),[]);
          setIssueDetail({...i,resolved:!i.resolved});
        };
        return (
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setIssueDetail(null)}><div className="modal">
          <h2>이슈 상세</h2>
          <div className="modal-body">
            <div style={{background:"#F5F6F8",borderRadius:8,padding:"12px 14px",marginBottom:16}}>
              <div style={{fontSize:15,fontWeight:700,marginBottom:6}}>{i.text}</div>
              <div className="issmeta"><b style={{color:i.src==="업무"?"#0055CC":"#1F845A"}}>{i.src}</b> · {i.routineTitle} · 등록 {i.author} · {fmtTs(i.ts)}{i.owner&&` · 담당 ${i.owner}`}</div>
              <button className={"issbtn"+(i.resolved?"":" active")} style={{marginTop:10}} onClick={toggleR}>{i.resolved?"해결됨 ✓ (누르면 미해결)":"미해결 (누르면 해결)"}</button>
            </div>
            <div className="sect" style={{marginTop:0,borderTop:"none"}}><h4>히스토리 · 진행 기록</h4>
              {(i.history||[]).length===0&&<span className="hint">아직 기록이 없습니다. 아래에 진행 상황을 적어보세요.</span>}
              {(i.history||[]).map((h)=>(
                <div key={h.id} className="cmt">
                  <div className="ch2"><b>{h.author}</b> · {fmtTs(h.ts)}{h.edited&&<span style={{color:"var(--ink3)"}}> (수정됨)</span>}</div>
                  {h.editing
                    ? <div style={{display:"flex",gap:6,marginTop:4}}>
                        <input defaultValue={h.text} autoFocus style={{flex:1,border:"1px solid var(--line2)",borderRadius:6,padding:"6px 9px",fontSize:14}}
                          onKeyDown={(e)=>{
                            if(e.nativeEvent.isComposing)return;
                            if(e.key==="Enter"){editHistory(h.id,e.target.value);}
                            if(e.key==="Escape")setIssueDetail({...i,history:i.history.map((x)=>x.id===h.id?{...x,editing:false}:x)});
                          }} />
                        <button className="btn ghost" onClick={()=>setIssueDetail({...i,history:i.history.map((x)=>x.id===h.id?{...x,editing:false}:x)})}>취소</button>
                      </div>
                    : <p>{h.text}</p>}
                  {canEdit&&!h.editing&&<div style={{display:"flex",gap:10,marginTop:3}}>
                    <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:12,cursor:"pointer",padding:0}} onClick={()=>setIssueDetail({...i,history:i.history.map((x)=>x.id===h.id?{...x,editing:true}:x)})}>수정</button>
                    <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:12,cursor:"pointer",padding:0}} onClick={()=>delHistory(h.id)}>삭제</button>
                  </div>}
                </div>
              ))}
              {canEdit&&<div className="addrow">
                <textarea className="hinput" placeholder="진행 상황·조치 내용 입력 (Enter 전송, Shift+Enter 줄바꿈)" onKeyDown={(e)=>{
                  if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;
                  e.preventDefault();
                  const v=e.target.value.trim();if(!v)return;
                  addHistory(v);e.target.value="";
                }} />
              </div>}
            </div>
          </div>
          <div className="modal-foot">
            <span className="spacer" />
            <button className="btn ghost" onClick={()=>setIssueDetail(null)}>닫기</button>
          </div>
        </div></div>
        );
      })()}

      {lightbox&&(()=>{
        const isGallery=typeof lightbox==="object"&&lightbox!==null;
        const images=isGallery?lightbox.images:[lightbox];
        const idx=isGallery?lightbox.index:0;
        const src=images[idx];
        const go=(delta)=>{setLbZoom(1);setLbPan({x:0,y:0});setLightbox({images,index:(idx+delta+images.length)%images.length});};
        const closeLb=()=>{setLightbox(null);setLbZoom(1);setLbPan({x:0,y:0});};
        const zoomAt=(next)=>{const z=Math.min(4,Math.max(1,next));setLbZoom(z);if(z<=1)setLbPan({x:0,y:0});};
        return (
        <div onClick={closeLb} style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",cursor:lbZoom>1?"grab":"zoom-out",overflow:"hidden"}}
          onWheel={(e)=>{e.preventDefault();zoomAt(lbZoom+(e.deltaY<0?0.3:-0.3));}}>
          <img src={src} alt=""
            style={{maxWidth:"90vw",maxHeight:"90vh",borderRadius:10,boxShadow:"0 8px 40px rgba(0,0,0,.5)",objectFit:"contain",
              transform:`translate(${lbPan.x}px,${lbPan.y}px) scale(${lbZoom})`,transition:lbDragRef.current?.active?"none":"transform .15s",
              cursor:lbZoom>1?"grab":"zoom-in",touchAction:"none"}}
            onClick={(e)=>{
              e.stopPropagation();
              const dr=lbDragRef.current;
              if(dr&&dr.moved){lbDragRef.current=null;return;}
              lbDragRef.current=null;
              zoomAt(lbZoom>1?1:2.2);
            }}
            onMouseDown={(e)=>{if(lbZoom<=1)return;e.preventDefault();lbDragRef.current={sx:e.clientX,sy:e.clientY,ox:lbPan.x,oy:lbPan.y,moved:false,active:true};}}
            onMouseMove={(e)=>{const dr=lbDragRef.current;if(!dr||!dr.active)return;const dx=e.clientX-dr.sx,dy=e.clientY-dr.sy;if(Math.abs(dx)>3||Math.abs(dy)>3)dr.moved=true;setLbPan({x:dr.ox+dx,y:dr.oy+dy});}}
            onMouseUp={()=>{if(lbDragRef.current)lbDragRef.current.active=false;}}
            onMouseLeave={()=>{if(lbDragRef.current)lbDragRef.current.active=false;}}
            onTouchStart={(e)=>{if(lbZoom<=1)return;const t=e.touches[0];lbDragRef.current={sx:t.clientX,sy:t.clientY,ox:lbPan.x,oy:lbPan.y,moved:false,active:true};}}
            onTouchMove={(e)=>{const dr=lbDragRef.current;if(!dr||!dr.active)return;const t=e.touches[0];const dx=t.clientX-dr.sx,dy=t.clientY-dr.sy;if(Math.abs(dx)>3||Math.abs(dy)>3)dr.moved=true;setLbPan({x:dr.ox+dx,y:dr.oy+dy});}}
            onTouchEnd={()=>{if(lbDragRef.current)lbDragRef.current.active=false;}} />
          <div style={{position:"fixed",bottom:images.length>1?64:24,left:"50%",transform:"translateX(-50%)",display:"flex",gap:6,alignItems:"center",background:"rgba(0,0,0,.5)",borderRadius:20,padding:"5px 8px"}} onClick={(e)=>e.stopPropagation()}>
            <button onClick={()=>zoomAt(lbZoom-0.5)} style={{background:"rgba(255,255,255,.15)",border:"none",color:"#fff",width:28,height:28,borderRadius:"50%",cursor:"pointer",fontSize:16,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center"}}>−</button>
            <span style={{color:"#fff",fontSize:12,fontWeight:700,minWidth:38,textAlign:"center"}}>{Math.round(lbZoom*100)}%</span>
            <button onClick={()=>zoomAt(lbZoom+0.5)} style={{background:"rgba(255,255,255,.15)",border:"none",color:"#fff",width:28,height:28,borderRadius:"50%",cursor:"pointer",fontSize:16,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center"}}>+</button>
            {lbZoom>1&&<button onClick={()=>{setLbZoom(1);setLbPan({x:0,y:0});}} style={{background:"rgba(255,255,255,.15)",border:"none",color:"#fff",fontSize:11,fontWeight:700,borderRadius:14,padding:"0 10px",height:28,cursor:"pointer"}}>초기화</button>}
          </div>
          {images.length>1&&<>
            <button onClick={(e)=>{e.stopPropagation();go(-1);}} style={{position:"fixed",left:16,top:"50%",transform:"translateY(-50%)",background:"rgba(255,255,255,.15)",border:"none",color:"#fff",fontSize:28,width:48,height:48,borderRadius:"50%",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>‹</button>
            <button onClick={(e)=>{e.stopPropagation();go(1);}} style={{position:"fixed",right:16,top:"50%",transform:"translateY(-50%)",background:"rgba(255,255,255,.15)",border:"none",color:"#fff",fontSize:28,width:48,height:48,borderRadius:"50%",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>›</button>
            <div style={{position:"fixed",bottom:24,left:"50%",transform:"translateX(-50%)",background:"rgba(0,0,0,.5)",color:"#fff",borderRadius:20,padding:"6px 16px",fontSize:13,fontWeight:700}}>{idx+1} / {images.length}</div>
          </>}
          <button onClick={closeLb} style={{position:"fixed",top:20,right:24,background:"none",border:"none",color:"#fff",fontSize:32,cursor:"pointer",lineHeight:1}}>×</button>
          <a href={src} download="image" onClick={(e)=>e.stopPropagation()} style={{position:"fixed",bottom:24,right:24,background:"#0C66E4",color:"#fff",borderRadius:8,padding:"8px 18px",fontSize:13,fontWeight:700,textDecoration:"none"}}>⬇ 다운로드</a>
        </div>
        );
      })()}

      {memoDraft&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setMemoDraft(null)}><div className="modal">
          <h2>{memoDraft.id?"메모 수정":"새 메모"}</h2>
          <div className="modal-body">
            <div className="r3">
              <div className="fld"><label>대분류 (선택)</label><input list="memo-cats" value={memoDraft.cat||""} onChange={(e)=>setMemoDraft({...memoDraft,cat:e.target.value})} placeholder="예) 마케팅" />
                <datalist id="memo-cats">{memoCatNames.map((c)=><option key={c} value={c} />)}</datalist>
              </div>
              <div className="fld"><label>중분류 (선택)</label><input list="memo-subs" value={memoDraft.sub||""} onChange={(e)=>setMemoDraft({...memoDraft,sub:e.target.value})} placeholder="예) 브랜드검색" />
                <datalist id="memo-subs">{memoSubNames(memoDraft.cat||"").map((s)=><option key={s} value={s} />)}</datalist>
              </div>
              <div className="fld"><label>소분류 (선택)</label><input value={memoDraft.title||""} onChange={(e)=>setMemoDraft({...memoDraft,title:e.target.value})} placeholder="예) 키워드 아이디어" /></div>
            </div>
            <div className="fld"><label>내용</label>
              <textarea autoFocus value={memoDraft.text||""} onChange={(e)=>setMemoDraft({...memoDraft,text:e.target.value})}
                onKeyDown={(e)=>noteKeyDown(e,memoDraft.text||"",(t)=>setMemoDraft((d)=>d?{...d,text:t}:d))}
                placeholder={"메모 내용을 입력하세요\n**굵게**  {r}빨강{/r}  {c}가운데  · 줄 앞 '• ' 또는 '- ' → 목록, Tab → 들여쓰기, | 표 | 지원"} style={{minHeight:140}} />
              {(memoDraft.text||"").trim()&&<div className="note-preview"><div style={{fontSize:11,color:"var(--ink3)",marginBottom:6}}>미리보기</div><div className="memotext">{renderNoteText(memoDraft.text)}</div></div>}
            </div>
          </div>
          <div className="modal-foot">
            {memoDraft.id&&<button className="del" onClick={()=>removeMemo(memoDraft)}>삭제</button>}
            {memoDraft.id&&<button className="btn ghost" onClick={()=>duplicateMemo(memoDraft)}>복사</button>}
            <span className="spacer" />
            <button className="btn ghost" onClick={()=>setMemoDraft(null)}>닫기</button>
            <button className="btn-save" onClick={saveMemo}>저장</button>
          </div>
        </div></div>
      )}


      {promoDraft&&(()=>{
        const d=promoDraft,c=promoCalc(d);
        const set=(k)=>(e)=>setPromoDraft({...d,[k]:e.target.value});
        const g2={display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 14px"},g4={display:"grid",gridTemplateColumns:"repeat(4,1fr)",gap:"0 12px"};
        const F=(label,k,props)=><div className="fld"><label>{label}</label><input value={d[k]||""} onChange={set(k)} {...props} /></div>;
        const N=(label,k,ph)=>F(label,k,{type:"number",min:0,placeholder:ph||"0"});
        // 자동 계산 칸: 비워 두면 자동값(placeholder), 직접 입력하면 그 값으로 고정
        const A=(label,k,how)=>{const pct=PROMO_PCT.includes(k),a=c.auto[k],on=String(d.ov?.[k]??"")!=="";return(
          <div className="fld"><label>{label} <span style={{fontWeight:500,color:"var(--ink3)"}}>{how}</span></label>
            <input className={on?"inp-ov":"inp-auto"} type="number" value={d.ov?.[k]??""} placeholder={a==null?"자동":`${pct?(a*100).toFixed(1)+"%":fWon(a)}`} onChange={(e)=>setPromoDraft({...d,ov:{...(d.ov||{}),[k]:e.target.value}})} /></div>);};
        return(
        <div className="mask" style={promoFull?{padding:0}:undefined} onClick={(e)=>e.target===e.currentTarget&&setPromoDraft(null)}><div className={"modal promo"+(promoFull?" full":"")}>
          <h2>{d._new?"새 행사":"행사 상세"}<button type="button" className="pfull" onClick={()=>setPromoFull(!promoFull)}>{promoFull?"⤡ 창 모드":"⤢ 전체 화면"}</button></h2>
          <div className="modal-body">
            <div className="psec">① 기획</div>
            <div style={g2}>{F("행사명","name",{autoFocus:true,placeholder:"예) 11월 블랙프라이데이 알림톡"})}{F("채널","channel",{placeholder:"쇼핑몰 선택 시 수수료율 자동 입력",list:"promo-ch",onChange:(e)=>{const v=e.target.value,m=MALL_FEES.find((x)=>x[0]===v);setPromoDraft({...d,channel:v,...(m?{feeRate:String(m[1])}:{})});}})}</div>
            <datalist id="promo-ch">{["알림톡","친구톡","문자(LMS)","앱푸시","이메일","자사몰 기획전","올리브영",...MALL_FEES.map((x)=>x[0])].map((o)=><option key={o} value={o} />)}</datalist>
            <div style={g2}>{F("시작일","date",{type:"date"})}{F("종료일","endDate",{type:"date"})}</div>
            <div style={g2}>{F("카테고리","cat",{placeholder:"예) 정기행사 / 신제품 / 시즌 / 리타겟팅",list:"promo-cat"})}
              <div className="fld"><label>진행 단계</label><select className="inp" value={d.pstage||stageOf(d)} onChange={(e)=>setPromoDraft({...d,pstage:e.target.value})}>{PST.map((p)=><option key={p[0]} value={p[0]}>{p[1]}</option>)}</select></div></div>
            <datalist id="promo-cat">{promoCats.map((o)=><option key={o} value={o} />)}</datalist>
            <div className="fld pbox"><label><span className="pb-ic">🧭</span>기획양식 <span style={{fontWeight:500,color:"var(--ink3)"}}>↳ 하위 단계 · ＋ 같은 단계 추가 · × 삭제</span></label>
              {(()=>{
                const up=(id,fn)=>setPromoDraft({...d,tree:tUpd(d.tree||[],id,fn)});
                const R=(ns,depth)=>ns.map((n)=>(
                  <div key={n.id} style={{marginLeft:depth?18:0,borderLeft:depth?"2px solid var(--line)":"none",paddingLeft:depth?10:0,marginTop:6}}>
                    <div style={{display:"flex",gap:6,alignItems:"flex-start",opacity:n.skip?.45:1}}>
                      {n.chk?(<>
                        <input type="checkbox" checked={!!n.done} onChange={(e)=>up(n.id,(x)=>({...x,done:e.target.checked}))} style={{width:18,flex:"none",marginTop:11}} />
                        <input value={n.label} onChange={(e)=>up(n.id,(x)=>({...x,label:e.target.value}))} style={{flex:1,textDecoration:n.done?"line-through":"none"}} />
                      </>):(<>
                        <input list="promo-lbl" value={n.label} onChange={(e)=>up(n.id,(x)=>({...x,label:e.target.value}))} style={{textDecoration:n.skip?"line-through":"none",width:Math.max(depth?84:112,Math.min(240,(n.label||"").length*14+24)),flex:"none",fontWeight:800,color:depth?"#CA3521":"#0055CC"}} />
                        <textarea rows={1} value={n.text} onChange={(e)=>up(n.id,(x)=>({...x,text:e.target.value}))} placeholder={n.hint||(depth?"내용":"예) 가입 후 구매하지 않은 신규고객에게 첫 구매 계기 만들기")} style={{flex:1,minHeight:38}} />
                      </>)}
                      <button type="button" title={n.skip?"다시 넣기":"넣지 않음"} className="btn ghost" style={{padding:"6px 9px",fontSize:12,background:n.skip?"#FFE2DE":undefined,color:n.skip?"#CA3521":undefined}} onClick={()=>up(n.id,(x)=>({...x,skip:!x.skip}))}>{n.skip?"넣지 않음 ✓":"∅"}</button>
                      <button type="button" title="하위 단계 추가" className="btn ghost" style={{padding:"6px 9px"}} onClick={()=>up(n.id,(x)=>({...x,children:[...(x.children||[]),tNew("")]}))}>↳</button>
                      <button type="button" title="같은 단계에 추가" className="btn ghost" style={{padding:"6px 9px"}} onClick={()=>up(n.id,(x)=>[x,n.chk?tC(""):tNew(x.label)])}>＋</button>
                      <button type="button" title="삭제" className="btn ghost" style={{padding:"6px 9px",color:"#CA3521"}} onClick={()=>up(n.id,()=>null)}>×</button>
                    </div>
                    {!n.skip&&R(n.children||[],depth+1)}
                  </div>));
                return(<>
                  <datalist id="promo-lbl">{["명분","목적","목표","전략","전술","KPI","혜택","메시지","비고"].map((o)=><option key={o} value={o} />)}</datalist>
                  {R(d.tree||[],0)}
                  <button type="button" className="btn ghost" style={{marginTop:10}} onClick={()=>setPromoDraft({...d,tree:[...(d.tree||[]),tNew("")]})}>+ 항목 추가</button>
                </>);
              })()}
            </div>
            <div className="fld pbox"><label><span className="pb-ic">📄</span>기획안에 들어가야 할 것들 <span style={{fontWeight:500,color:"var(--ink3)"}}>기획양식과 별개로, 실제 기획안 문서에 담아야 할 내용을 자유롭게 적는 칸</span></label>
              <textarea rows={6} style={{minHeight:130}} placeholder={"예) 행사 개요 한 장\n예) 할인율·혜택 비교표\n예) 증정품 이미지와 재고 수량\n예) 교환·반품 안내 문구\n예) 채널별 노출 일정"}
                value={d.contentsText??((d.contents||[]).map((k)=>k.text).filter(Boolean).join("\n"))}
                onChange={(e)=>setPromoDraft({...d,contentsText:e.target.value})} />
            </div>
            <div className="fld pbox"><label><span className="pb-ic">✅</span>체크리스트 <span style={{fontWeight:500,color:"var(--ink3)"}}>기획하면서 스스로 점검</span></label>
              <div className="pchk edit">
                {(d.checks||[]).map((k)=>(
                  <div key={k.id} className="pchk-row">
                    <input type="checkbox" checked={!!k.done} onChange={(e)=>setPromoDraft({...d,checks:d.checks.map((z)=>z.id===k.id?{...z,done:e.target.checked}:z)})} />
                    <input value={k.text} placeholder="예) 목적이 한 줄로 설명되는가?" onChange={(e)=>setPromoDraft({...d,checks:d.checks.map((z)=>z.id===k.id?{...z,text:e.target.value}:z)})} style={{textDecoration:k.done?"line-through":"none"}} />
                    <button type="button" className="btn ghost" style={{padding:"5px 9px",color:"#CA3521"}} onClick={()=>setPromoDraft({...d,checks:d.checks.filter((z)=>z.id!==k.id)})}>×</button>
                  </div>))}
                <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:6}}>
                  <button type="button" className="btn ghost" onClick={()=>setPromoDraft({...d,checks:[...(d.checks||[]),{id:uid(),text:"",done:false}]})}>+ 체크 항목 추가</button>
                  {DEF_CHECKS.some((t)=>!(d.checks||[]).some((z)=>z.text===t))&&<button type="button" className="btn ghost" style={{fontSize:12.5}} onClick={()=>setPromoDraft({...d,checks:[...(d.checks||[]),...DEF_CHECKS.filter((t)=>!(d.checks||[]).some((z)=>z.text===t)).map((t)=>({id:uid(),text:t,done:false}))]})}>+ 기본 체크리스트 불러오기</button>}
                </div>
            <div className="fld"><label>구성 <span style={{fontWeight:500,color:"var(--ink3)"}}>행사가 = 판매가 − 쿠폰 · 개당 = 행사가 ÷ 수량 · 적립금 = 행사가 × 적립률 · 할인율 = (정상가 − 행사가) ÷ 정상가</span></label>
              {savedProducts.length>0&&<div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:8,alignItems:"center"}}>
                <span style={{fontSize:12,color:"var(--ink3)"}}>저장된 상품:</span>
                {savedProducts.map((sp)=>(
                  <span key={sp.id} style={{display:"inline-flex",alignItems:"center",gap:4,background:"#E9F2FF",borderRadius:14,padding:"3px 4px 3px 11px",fontSize:12.5,fontWeight:700,color:"#0C66E4"}}>
                    <button type="button" style={{background:"none",border:"none",cursor:"pointer",color:"inherit",font:"inherit",padding:0}} onClick={()=>setPromoDraft({...d,items:[...(d.items||[]),{...sp,id:uid(),sold:"",deleted:false,updatedAt:Date.now()}]})}>+ {sp.name}</button>
                    <button type="button" title="저장 목록에서 삭제" style={{background:"none",border:"none",cursor:"pointer",color:"#8993A4",padding:"0 4px"}} onClick={()=>deleteProduct(sp.id)}>×</button>
                  </span>))}
              </div>}
              <div style={{overflowX:"auto"}}>
                <table className="itbl">
                  <thead><tr><th title="체크한 상품만 ④ 총 결과로 들어갑니다">결과</th>{["상품명","수량","정상가","판매가","쿠폰","행사가","개당 가격","적립률(%)","적립금","할인율",""].map((h)=><th key={h}>{h}</th>)}</tr></thead>
                  <tbody>
                    {(d.items||[]).map((it)=>{const ic=itemCalc(it,d.feeRate,promoCols(d));const upd=(k)=>(e)=>setPromoDraft({...d,items:d.items.map((x)=>x.id===it.id?{...x,[k]:e.target.value}:x),sales:(d.sales||[]).map((r)=>r.srcId===it.id&&(k==="name"||k==="sale")?{...r,[k]:e.target.value}:r)});return(
                      <tr key={it.id}>
                        <td style={{textAlign:"center"}}><input type="checkbox" checked={!!it.pick} style={{width:17,height:17,minWidth:0}} title="총 결과로 가져오기"
                          onChange={(e)=>{const on=e.target.checked;
                            const its=d.items.map((x)=>x.id===it.id?{...x,pick:on}:x);
                            const nm=(it.name||"").trim(),cur=d.sales||[];
                            let sales=cur;
                            if(on){ if(!cur.some((r)=>r.srcId===it.id||(nm&&(r.name||"")===nm))) sales=[...cur,{id:uid(),srcId:it.id,name:it.name,sale:it.sale,qty:it.qty,cost:it.cost,ship:it.ship,cv:it.cv,sold:""}]; }
                            else { const t=cur.find((r)=>r.srcId===it.id||(nm&&(r.name||"")===nm));
                              if(t&&(pNum(t.sold)>0||String(t.revOv??"")!=="")&&!window.confirm("총 결과에 입력한 값이 있어요. 그래도 뺄까요?")){return;}
                              sales=cur.filter((r)=>r!==t); }
                            setPromoDraft({...d,items:its,sales});}} /></td>
                        <td><input style={{minWidth:130}} value={it.name||""} onChange={upd("name")} placeholder="예) 락토컷 초코" /></td>
                        {["qty","list","sale","coupon"].map((k)=><td key={k}><input type="number" min="0" value={it[k]??""} onChange={upd(k)} /></td>)}
                        <td className="calc">{fWon(ic.promo)}</td><td className="calc">{fWon(ic.per)}</td>
                        <td><input type="number" min="0" step="0.1" value={it.pr??""} onChange={upd("pr")} placeholder="예) 1" /></td>
                        <td className="calc">{fWon(ic.point)}</td><td className="calc">{fPct0(ic.disc)}</td>
                        <td style={{whiteSpace:"nowrap"}}><button type="button" title="상품 저장 (다음 행사에서 바로 불러오기)" className="btn ghost" style={{padding:"4px 7px"}} onClick={()=>saveProduct(it)}>💾</button>
                          <button type="button" className="btn ghost" style={{padding:"4px 8px",color:"#CA3521",marginLeft:4}} onClick={()=>setPromoDraft({...d,items:d.items.filter((x)=>x.id!==it.id)})}>×</button></td>
                      </tr>);})}
                  </tbody>
                </table>
              </div>
              <button type="button" className="btn ghost" style={{marginTop:8}} onClick={()=>setPromoDraft({...d,items:[...(d.items||[]),{id:uid(),qty:"1"}]})}>+ 상품 추가</button>
            </div>
            <div className="fld"><label>기타 혜택·사은품 메모</label><textarea value={d.comp||""} onChange={set("comp")} placeholder="예) 쉐이커 증정, 7만원 이상 구매 시 사은품" /></div>
            <div className="psec" style={{display:"flex",alignItems:"center",gap:14,flexWrap:"wrap"}}>② 발송 (입력)
              <label style={{display:"flex",gap:7,alignItems:"center",fontSize:13,fontWeight:700,cursor:"pointer"}}>
                <input type="checkbox" checked={!!d.noSend} onChange={(e)=>setPromoDraft({...d,noSend:e.target.checked})} style={{width:16,height:16}} />
                보내지 않음 <span style={{fontWeight:500,color:"var(--ink3)"}}>— 발송 없이 진행하는 행사</span>
              </label>
            </div>
            {d.noSend
              ? <p className="pmemo" style={{margin:0}}>발송하지 않는 행사예요. 발송 수·오픈율·CTR 같은 발송 지표는 기록·집계에서 빠지고, 아래 <b>총 결과</b>만 반영돼요.</p>
              : <>
                <div style={g4}>{F("발송 시간","sendAt",{type:"datetime-local"})}{N("실제 발송 수","sent")}{N("읽은 고객 수","read")}{N("클릭 고객 수","click")}</div>
                <div style={g4}>{N("건당 발송비 (원)","unitCost","예) 15")}</div>
              </>}
            {!d.noSend&&<>
            <div className="psec">③ 자동 계산 <span style={{fontWeight:500,color:"var(--ink3)",fontSize:12}}>— 비워 두면 자동, 값을 넣으면 그 값으로 고정(노란 칸)</span></div>
            <div style={g4}>{A("오픈율 %","openRate","읽음÷발송")}{A("CTR %","ctr","클릭÷발송")}{A("CTOR %","ctor","클릭÷읽음")}{A("CVR %","cvr","주문÷클릭")}</div>
            <div style={g4}>{A("구매전환율 %","buyRate","주문÷발송")}{A("객단가","aov","주문금액÷주문고객")}{A("발송비","sendCost","발송×건당")}{A("공헌이익","profit","매출×이익률−비용")}</div>
            </>}
            <div className="psec">④ 총 결과 (입력) <span style={{fontWeight:500,color:"var(--ink3)",fontSize:12}}>— 무엇이 얼마나 팔렸는지 넣으면 매출·공헌이익이 자동 계산됩니다</span></div>
            <div className="plegend"><span><i className="lg-in" />직접 입력</span><span><i className="lg-au" />자동 계산</span><span><i className="lg-ov" />자동값을 내가 고침</span></div>
            <div style={g4}><div className="fld"><label>주문고객 수 <span style={{fontWeight:500,color:"var(--ink3)"}}>비우면 판매수량 합계</span></label><input className={String(d.orders??"")!==""?"inp-ov":"inp-auto"} type="number" min="0" value={d.orders??""} placeholder={c.soldQty>0?fWon(c.soldQty):"0"} onChange={set("orders")} /></div>{N("수수료율 (%)","feeRate","예) 3.85")}<div className="fld"><label>매출 VAT <span style={{fontWeight:500,color:"var(--ink3)"}}>자동 = (매출−비용−수수료)÷11</span></label><div style={{display:"flex",gap:6}}><input style={{width:"38%"}} type="number" value={d.vatRate??""} placeholder="율 %(선택)" onChange={set("vatRate")} /><input className={String(d.vatAmt??"")!==""?"inp-ov":"inp-auto"} type="number" value={d.vatAmt??""} placeholder={fWon(c.autoVat)} onChange={set("vatAmt")} /></div></div>{N("기타 비용 (원)","extraCost","위 항목에 없는 비용")}
              {(d.fields||[]).map((f)=>(
                <div className="fld" key={f.id}>
                  <label style={{display:"flex",alignItems:"center",gap:4}}>
                    <input value={f.name} placeholder="항목 이름" onChange={(e)=>setPromoDraft({...d,fields:d.fields.map((z)=>z.id===f.id?{...z,name:e.target.value}:z)})} style={{flex:1,padding:"2px 4px",fontSize:12,fontWeight:700,background:"transparent",border:"none",borderBottom:"1px dashed var(--line2)"}} />
                    <select value={f.unit} onChange={(e)=>setPromoDraft({...d,fields:d.fields.map((z)=>z.id===f.id?{...z,unit:e.target.value}:z)})} style={{width:52,fontSize:11,padding:"1px 2px",border:"none",background:"transparent",color:"var(--ink3)"}}>
                      <option value="원">원</option><option value="%">%</option><option value="개">개</option>
                    </select>
                    <button type="button" title="삭제" style={{background:"none",border:"none",cursor:"pointer",color:"#8993A4",padding:0}} onClick={()=>setPromoDraft({...d,fields:d.fields.filter((z)=>z.id!==f.id)})}>×</button>
                  </label>
                  <input type="number" value={f.val??""} placeholder={f.unit==="%"?"%":f.unit==="개"?"개수":"금액"} onChange={(e)=>setPromoDraft({...d,fields:d.fields.map((z)=>z.id===f.id?{...z,val:e.target.value}:z)})} />
                  {f.unit!=="개"&&<label style={{display:"flex",gap:5,alignItems:"center",fontSize:11.5,color:"var(--ink3)",marginTop:4,cursor:"pointer"}}>
                    <input type="checkbox" checked={!!f.deduct} style={{width:14,height:14}} onChange={(e)=>setPromoDraft({...d,fields:d.fields.map((z)=>z.id===f.id?{...z,deduct:e.target.checked}:z)})} />
                    공헌이익에서 차감{f.unit==="%"&&f.deduct?` (${fWon(c.rev*pNum(f.val)/100)}원)`:""}
                  </label>}
                </div>))}
            </div>
            <button type="button" className="btn ghost" style={{marginBottom:12}} onClick={()=>setPromoDraft({...d,fields:[...(d.fields||[]),{id:uid(),name:"",unit:"원",val:"",deduct:true}]})}>+ 입력칸 추가</button>
            {(()=>{const cols=promoCols(d),rows=d.sales||[],qt=rows.reduce((a,y)=>a+pNum(y.sold),0);
              const setRows=(r)=>setPromoDraft({...d,sales:r});
              const setCols=(ncols)=>setPromoDraft({...d,cols:ncols});
              const upd=(it,k)=>(e)=>setRows(rows.map((x)=>x.id===it.id?{...x,[k]:e.target.value}:x));
              const updCol=(it,cid)=>(e)=>setRows(rows.map((x)=>x.id===it.id?(cid==="cost"?{...x,cost:e.target.value}:cid==="ship"?{...x,ship:e.target.value}:{...x,cv:{...(x.cv||{}),[cid]:e.target.value}}):x));
              const pull=(src)=>setRows([...rows,{id:uid(),srcId:src.id,name:src.name,sale:src.sale,qty:src.qty,cost:src.cost,ship:src.ship,cv:src.cv,sold:""}]);
              const notYet=(d.items||[]).filter((i)=>i.pick&&!rows.some((r)=>r.srcId===i.id||((i.name||"").trim()&&(r.name||"")===i.name)));
              return(<>
                <div style={{overflowX:"auto",marginBottom:8}}>
                  <table className="itbl">
                    <thead><tr>
                      <th>상품명</th><th>행사가</th><th>판매수량</th>
                      {cols.map((cl)=>(<th key={cl.id}>
                        <input value={cl.name} onChange={(e)=>setCols(cols.map((z)=>z.id===cl.id?{...z,name:e.target.value}:z))} style={{width:66,textAlign:"center",fontWeight:700,background:"transparent",border:"none",fontSize:12}} />
                        <button type="button" title="열 삭제" style={{background:"none",border:"none",cursor:"pointer",color:"#8993A4",padding:0}} onClick={()=>setCols(cols.filter((z)=>z.id!==cl.id))}>×</button>
                      </th>))}
                      {["총원가","매출VAT","총매출","수수료","영업이익","이익률","구매비율",""].map((h)=><th key={h}>{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {rows.map((raw)=>{const src=rowSrc(raw,d.items),it=resolveRow(raw,src),ic=itemCalc(it,d.feeRate,cols);
                        const ph=(k)=>src&&String(src[k]??"")!==""?fWon(pNum(src[k])):"행사가";
                        const cls=(k)=>String(raw[k]??"")!==""?"inp-ov":(src&&String(src[k]??"")!==""?"inp-auto":"");
                        return(
                        <tr key={raw.id}>
                          <td><input value={raw.name??""} onChange={upd(raw,"name")} placeholder={src?.name||"상품명"} style={{minWidth:110,fontWeight:700}} /></td>
                          <td><input className={cls("sale")} type="number" value={raw.sale??""} onChange={upd(raw,"sale")} placeholder={ph("sale")} /></td>
                          <td><input type="number" min="0" value={raw.sold??""} onChange={upd(raw,"sold")} placeholder="0" /></td>
                          {cols.map((cl)=>{const k=cl.id==="cost"?"cost":cl.id==="ship"?"ship":null;
                            const v=k?(raw[k]??""):((raw.cv||{})[cl.id]??"");
                            const sv=k?(src?.[k]??""):((src?.cv||{})[cl.id]??"");
                            return <td key={cl.id}><input className={String(v??"")!==""?"inp-ov":(String(sv??"")!==""?"inp-auto":"")} type="number" value={v} onChange={updCol(raw,cl.id)} placeholder={String(sv??"")!==""?fWon(pNum(sv)):"세트당"} /></td>;})}
                          <td className="calc">{fWon(ic.colSum)}</td><td className="calc">{fWon(ic.vat||null)}</td>
                          {[["revOv",ic.autoRev],["feeOv",ic.autoFee],["profitOv",ic.autoProfit]].map(([k,a])=>(
                            <td key={k}><input className={String(raw[k]??"")!==""?"inp-ov":"inp-auto"} type="number" value={raw[k]??""} placeholder={a==null?"자동":fWon(a)} onChange={upd(raw,k)} /></td>))}
                          <td className="calc">{fPct(ic.margin)}</td>
                          <td className="calc">{qt>0&&ic.sold>0?fPct(ic.sold/qt):"-"}</td>
                          <td><button type="button" className="btn ghost" style={{padding:"4px 8px",color:"#CA3521"}} onClick={()=>setRows(rows.filter((z)=>z.id!==raw.id))}>×</button></td>
                        </tr>);})}
                      {rows.length===0&&<tr><td colSpan={11+cols.length} style={{textAlign:"center",color:"var(--ink3)",padding:14,fontSize:13}}>아래에서 ① 기획의 구성 상품을 가져오거나 직접 추가해 주세요.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:8,alignItems:"center"}}>
                  <span style={{fontSize:12,color:"var(--ink3)"}}>① 구성에서 <b>결과</b> 칸을 체크한 상품이 여기로 들어옵니다.</span>
                  {notYet.length>0&&<>
                    {notYet.map((i)=><button key={i.id} type="button" className="btn ghost" style={{fontSize:12.5}} onClick={()=>pull(i)}>+ {i.name||"이름 없음"}</button>)}
                    <button type="button" className="btn ghost" style={{fontSize:12.5,fontWeight:800}} onClick={()=>setRows([...rows,...notYet.map((i)=>({id:uid(),srcId:i.id,name:i.name,sale:i.sale,qty:i.qty,cost:i.cost,ship:i.ship,cv:i.cv,sold:""}))])}>+ 체크한 상품 모두</button>
                  </>}
                </div>
                <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:12,alignItems:"center"}}>
                  <button type="button" className="btn ghost" onClick={()=>setRows([...rows,{id:uid(),qty:"1"}])}>+ 직접 추가</button>
                  {savedProducts.map((sp)=><button key={sp.id} type="button" className="btn ghost" style={{fontSize:12.5}} onClick={()=>setRows([...rows,{...sp,id:uid(),sold:"",deleted:false,updatedAt:Date.now()}])}>+ {sp.name}</button>)}
                  <span style={{fontSize:12,color:"var(--ink3)",marginLeft:8}}>비용 열 추가:</span>
                  <button type="button" className="btn ghost" style={{fontSize:12.5}} onClick={()=>setCols([...cols,{id:uid(),name:""}])}>+ 직접</button>
                  {DEF_COLS.filter((n)=>!cols.some((z)=>z.name===n)).map((n)=><button key={n} type="button" className="btn ghost" style={{fontSize:12.5}} onClick={()=>setCols([...cols,{id:uid(),name:n}])}>+ {n}</button>)}
                </div>
              </>);})()}
            <div style={g4}><div className="fld"><label>전체 매출 (원) <span style={{fontWeight:500,color:"var(--ink3)"}}>비우면 상품별 합계</span></label><input className={String(d.revenue??"")!==""?"inp-ov":"inp-auto"} type="number" min="0" value={d.revenue??""} placeholder={c.itemsRev>0?fWon(c.itemsRev):"0"} onChange={set("revenue")} /></div></div>
            <div className="fld"><label>프로모션·기타 비용</label>
              <div className="pcost">
                {(d.costs||[]).map((cl)=>(
                  <div key={cl.id} className="pcost-row">
                    <input value={cl.name} placeholder="항목명" onChange={(e)=>setPromoDraft({...d,costs:d.costs.map((z)=>z.id===cl.id?{...z,name:e.target.value}:z)})} />
                    <input type="number" min="0" value={cl.amt??""} placeholder="금액" onChange={(e)=>setPromoDraft({...d,costs:d.costs.map((z)=>z.id===cl.id?{...z,amt:e.target.value}:z)})} />
                    <button type="button" className="btn ghost" style={{padding:"5px 9px",color:"#CA3521"}} onClick={()=>setPromoDraft({...d,costs:d.costs.filter((z)=>z.id!==cl.id)})}>×</button>
                  </div>))}
                <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:6}}>
                  <button type="button" className="btn ghost" onClick={()=>setPromoDraft({...d,costs:[...(d.costs||[]),{id:uid(),name:"",amt:""}]})}>+ 비용 항목</button>
                  {DEF_COSTS.filter((n)=>!(d.costs||[]).some((z)=>z.name===n)).map((n)=>(
                    <button key={n} type="button" className="btn ghost" style={{fontSize:12.5}} onClick={()=>setPromoDraft({...d,costs:[...(d.costs||[]),{id:uid(),name:n,amt:""}]})}>+ {n}</button>))}
                </div>
              </div>
            </div>
            {crmRows(d,c).length>0&&<div className="pbreak crm" style={{marginBottom:6}}>{crmRows(d,c).map(([l,v])=>(<div key={l}><span>{l}</span><b>{v}</b></div>))}</div>}
            {(()=>{const rows=[["전체 매출",c.rev,"rev"],...c.cols.map((cl)=>[cl.name,c.colTot[cl.id]||0]),["수수료",c.feeCost],...c.fields.filter((f)=>f.deduct&&f.unit!=="개").map((f)=>[f.name||"항목",f.amount]),...(d.costs||[]).filter((z)=>pNum(z.amt)>0).map((z)=>[z.name||"기타",pNum(z.amt)]),["매출 VAT",c.vat],["발송비",c.sendCost],["기타 비용",c.extra]].filter(([,v],i)=>i===0||v>0);
              return(<div className="pbreak">
                {rows.map(([l,v],i)=>(<div key={l+i} className={i===0?"hi":""}><span>{l}</span><b>{fWon(v)}</b><i>{i===0||!(c.rev>0)?"":(v/c.rev*100).toFixed(1)+"%"}</i></div>))}
                <div className="pf"><span>공헌이익</span><b style={{color:c.profit==null?undefined:c.profit<0?"#CA3521":"#1F845A"}}>{fWon(c.profit)}</b><i>{fPct(c.margin)}</i></div>
              </div>);})()}
            <div className="psec">⑤ 마무리</div>
            <div className="fld" style={{marginTop:14}}><label>받은 피드백 <span style={{fontWeight:500,color:"var(--ink3)"}}>팀장·동료에게 받은 의견을 그대로 적어 두기</span></label><textarea value={d.feedback||""} onChange={set("feedback")} placeholder="예) 혜택이 한눈에 안 들어온다 — 메인 카피에 할인율 먼저" /></div>
            <div className="fld"><label>특이사항 · 회고</label><textarea value={d.note||""} onChange={set("note")} placeholder="잘된 점, 아쉬운 점, 다음에 바꿀 것" /></div>
              </div>
            </div>
          </div>
          <div className="modal-foot">
            {!d._new&&canEdit&&<button className="btn ghost" style={{color:"#CA3521"}} onClick={()=>deletePromo(d.id)}>삭제</button>}
            <button className="btn ghost" title="지금 양식을 다음 행사부터 기본으로 사용" onClick={()=>saveDefaults(d)}>🔖 다음 행사부터 적용</button>
            <button className="btn ghost" style={{fontWeight:800,color:"#0C66E4"}} onClick={savePromoKeep}>💾 중간 저장</button>
            {promoSaved>0&&<span style={{fontSize:13,fontWeight:700,color:"#1F845A"}}>✓ 저장됨</span>}
            {promoDefaults&&<button className="btn ghost" style={{fontSize:12.5}} onClick={clearDefaults}>기본 양식 초기화</button>}
            <button className="btn ghost" style={{marginLeft:"auto"}} onClick={()=>setPromoDraft(null)}>닫기</button>
            <button style={{background:"#0C66E4",color:"#fff",border:"none",padding:"8px 16px",borderRadius:6,fontSize:14,fontWeight:700,cursor:"pointer"}} onClick={savePromo}>저장</button>
          </div>
        </div></div>);
      })()}

      {mlyDraft&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setMlyDraft(null)}><div className="modal mly">
          <h2>{mlyDraft._new?"새 월간 항목":"월간 항목 상세"} · {mlyDraft.month}</h2>
          <div className="modal-body">
            <div className="fld"><label>제목</label><input autoFocus value={mlyDraft.title} onChange={(e)=>setMlyDraft({...mlyDraft,title:e.target.value})} placeholder="예) 월 마감 재고 확인" /></div>
            <div className="fld"><label>설명</label><textarea value={mlyDraft.desc||""} onChange={(e)=>setMlyDraft({...mlyDraft,desc:e.target.value})} placeholder="절차, 기준값, 참고 링크" /></div>
            <div className="sect">
              <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                <h4 style={{margin:0}}>하위 항목</h4>
                {(mlyDraft.subs||[]).some((s)=>s.done)&&<button className="ckclear" onClick={()=>setMlyDraft({...mlyDraft,subs:(mlyDraft.subs||[]).map((s)=>({...s,done:false}))})}>체크 전체 해제</button>}
              </div>
              {(mlyDraft.subs||[]).length===0&&<span className="hint">하위 항목이 없습니다</span>}
              {(mlyDraft.subs||[]).map((s)=>{
                const subOpen=!!mlySubHistOpen[s.id];
                const subsubOpen=!!mlySubsubOpen[s.id];
                const subsubs=s.subsubs||[];
                return (
                <div key={s.id}>
                  <div className="fcitem">
                    <button className={"fccheck"+(s.done?" on":"")} onClick={()=>setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((x)=>x.id===s.id?{...x,done:!x.done}:x)})}>{s.done?"✓":""}</button>
                    {s.editing
                      ? <input defaultValue={s.text} autoFocus style={{flex:1,fontSize:13,border:"1px solid var(--line2)",borderRadius:6,padding:"4px 7px"}}
                          onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"){const v=e.target.value.trim();if(v)setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((x)=>x.id===s.id?{...x,text:v,editing:false}:x)});}if(e.key==="Escape")setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((x)=>x.id===s.id?{...x,editing:false}:x)});}}
                          onBlur={(e)=>{const v=e.target.value.trim();if(v)setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((x)=>x.id===s.id?{...x,text:v,editing:false}:x)});}} />
                      : <span style={{flex:1,fontSize:13,textDecoration:s.done?"line-through":"none",color:s.done?"var(--ink3)":"inherit",cursor:"pointer"}} onClick={()=>setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((x)=>x.id===s.id?{...x,editing:true}:x)})}>{s.text}</span>}
                    <button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:11}} onClick={()=>setMlySubsubOpen({...mlySubsubOpen,[s.id]:!subsubOpen})}>{subsubs.length>0?`하위목록 ${subsubs.filter((x)=>x.done).length}/${subsubs.length}`:"+하위목록"}</button>
                    <button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:11}} onClick={()=>setMlySubHistOpen({...mlySubHistOpen,[s.id]:!subOpen})}>{(s.history||[]).length>0?`히스토리 ${s.history.length}`:"+히스토리"}</button>
                    <button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:15}} onClick={()=>setMlyDraft({...mlyDraft,subs:mlyDraft.subs.filter((x)=>x.id!==s.id)})}>×</button>
                  </div>
                  {subsubOpen&&(
                    <div style={{paddingLeft:31,marginBottom:8}}>
                      {subsubs.length===0&&<span className="hint">하위 목록이 없습니다</span>}
                      {subsubs.map((x)=>(
                        <div key={x.id} style={{display:"flex",alignItems:"center",gap:8,marginBottom:4}}>
                          <button className={"fccheck"+(x.done?" on":"")} onClick={()=>setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((y)=>y.id===s.id?{...y,subsubs:y.subsubs.map((z)=>z.id===x.id?{...z,done:!z.done}:z)}:y)})}>{x.done?"✓":""}</button>
                          <span style={{flex:1,fontSize:12.5,textDecoration:x.done?"line-through":"none",color:x.done?"var(--ink3)":"inherit"}}>{x.text}</span>
                          <button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:14}} onClick={()=>setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((y)=>y.id===s.id?{...y,subsubs:y.subsubs.filter((z)=>z.id!==x.id)}:y)})}>×</button>
                        </div>
                      ))}
                      <div className="addrow"><input placeholder="하위목록 항목 입력 후 Enter" onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;const v=e.target.value.trim();if(!v)return;setMlyDraft({...mlyDraft,subs:mlyDraft.subs.map((y)=>y.id===s.id?{...y,subsubs:[...(y.subsubs||[]),{id:uid(),text:v,done:false}]}:y)});e.target.value="";}} /></div>
                    </div>
                  )}
                  {subOpen&&(
                    <div style={{paddingLeft:31,marginBottom:8}}>
                      {(s.history||[]).length===0&&<span className="hint">기록이 없습니다</span>}

                      {(s.history||[]).map((h)=>(
                        <div key={h.id} className="cmt">
                          <div className="ch2"><b>{h.author}</b> · {fmtTs(h.ts)}{h.edited&&<span style={{color:"var(--ink3)"}}> (수정됨)</span>}</div>
                          {mlySubHistEditId===h.id
                            ? <textarea className="hinput" defaultValue={h.text} autoFocus style={{width:"100%",marginTop:4}}
                                onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();editMlySubHistory(s.id,h.id,e.target.value);setMlySubHistEditId(null);}}
                                onBlur={(e)=>{editMlySubHistory(s.id,h.id,e.target.value);setMlySubHistEditId(null);}} />
                            : <p>{h.text}</p>}
                          {mlySubHistEditId!==h.id&&<div style={{display:"flex",gap:10}}>
                            <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>setMlySubHistEditId(h.id)}>수정</button>
                            <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>removeMlySubHistory(s.id,h.id)}>삭제</button>
                          </div>}
                        </div>
                      ))}
                      <div className="addrow">
                        <textarea className="hinput" placeholder="히스토리 입력 (Enter 추가, Shift+Enter 줄바꿈)"
                          value={mlySubHistText[s.id]||""} onChange={(e)=>setMlySubHistText({...mlySubHistText,[s.id]:e.target.value})}
                          onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();addMlySubHistory(s.id,mlySubHistText[s.id]||"");setMlySubHistText({...mlySubHistText,[s.id]:""});}} />
                      </div>
                    </div>
                  )}
                </div>
                );
              })}
              <div className="addrow"><input placeholder="하위 항목 입력 후 Enter" onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter")return;const v=e.target.value.trim();if(!v)return;setMlyDraft({...mlyDraft,subs:[...(mlyDraft.subs||[]),{id:uid(),text:v,done:false,history:[]}]});e.target.value="";}} /></div>
            </div>
            <div className="sect"><h4>히스토리</h4>
              {(mlyDraft.history||[]).length===0&&<span className="hint">진행 기록이 없습니다</span>}
              {(mlyDraft.history||[]).map((h)=>(
                <div key={h.id} className="cmt">
                  <div className="ch2"><b>{h.author}</b> · {fmtTs(h.ts)}{h.edited&&<span style={{color:"var(--ink3)"}}> (수정됨)</span>}</div>
                  {mlyHistEditId===h.id
                    ? <textarea className="hinput" defaultValue={h.text} autoFocus style={{width:"100%",marginTop:4}}
                        onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();editMlyHistory(h.id,e.target.value);setMlyHistEditId(null);}}
                        onBlur={(e)=>{editMlyHistory(h.id,e.target.value);setMlyHistEditId(null);}} />
                    : <p>{h.text}</p>}
                  {mlyHistEditId!==h.id&&<div style={{display:"flex",gap:10}}>
                    <button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>setMlyHistEditId(h.id)}>수정</button>
                    <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:11,cursor:"pointer",padding:0}} onClick={()=>removeMlyHistory(h.id)}>삭제</button>
                  </div>}
                </div>
              ))}
              <div className="addrow"><textarea className="hinput" placeholder="진행 상황 입력 (Enter 전송, Shift+Enter 줄바꿈)" onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();const v=e.target.value.trim();if(!v)return;setMlyDraft({...mlyDraft,history:[...(mlyDraft.history||[]),{id:uid(),text:v,author:me||"익명",ts:Date.now()}]});e.target.value="";}} /></div>
            </div>
          </div>
          <div className="modal-foot">
            {!mlyDraft._new&&<button className="del" onClick={()=>removeMly(mlyDraft)}>삭제</button>}
            {!mlyDraft._new&&<button className="btn ghost" onClick={()=>duplicateMlyToNextMonth(mlyDraft)}>다음달로 복사</button>}
            <span className="spacer" />
            <button className="btn ghost" onClick={()=>setMlyDraft(null)}>닫기</button>
            <button className="btn-save" onClick={saveMly}>저장</button>
          </div>
        </div></div>
      )}

      {ckDraft&&(()=>{
        const isCL=ckDraft.tab==="checklist";
        return (
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setCkDraft(null)}><div className="modal">
          <h2>{ckDraft._new?"새 항목":"항목 상세"} · {CKTABS.find((t)=>t.id===ckDraft.tab)?.label}</h2>
          <div className="modal-body">
            <div className="fld"><label>제목</label><input autoFocus value={ckDraft.title} onChange={(e)=>setCkDraft({...ckDraft,title:e.target.value})} placeholder="예) 여름 특가전 배너 원복" /></div>
            <div className="fld"><label>분류</label><input list="wb-ckgroups" value={ckDraft.group||""} onChange={(e)=>setCkDraft({...ckDraft,group:e.target.value})} placeholder="예) 매일, 주간, 행사준비 (비워두면 분류 없음)" />
              <datalist id="wb-ckgroups">{[...new Set(checkitems.map((c)=>c.group).filter(Boolean))].map((g)=><option key={g} value={g} />)}</datalist></div>
            {!isCL&&<><div className="r2">
              <div className="fld"><label>시작일</label><input type="date" value={ckDraft.start||""} onChange={(e)=>setCkDraft({...ckDraft,start:e.target.value})} /></div>
              <div className="fld"><label>종료일 (마감)</label><input type="date" value={ckDraft.due||""} onChange={(e)=>setCkDraft({...ckDraft,due:e.target.value})} /></div>
            </div>
            <div className="fld"><label>설명</label><textarea value={ckDraft.desc||""} onChange={(e)=>setCkDraft({...ckDraft,desc:e.target.value})} placeholder="원복 대상, 절차, 참고 링크" /></div></>}
            {isCL&&(
              <div className="sect">
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:10}}>
                  <h4 style={{margin:0}}>체크리스트</h4>
                  {(ckDraft.subs||[]).some((s)=>s.done)&&<button className="ckclear" onClick={()=>setCkDraft({...ckDraft,subs:(ckDraft.subs||[]).map((s)=>({...s,done:false}))})}>체크 전체 해제</button>}
                </div>
                {(ckDraft.subs||[]).length===0&&<span className="hint">하위 체크 항목이 없습니다</span>}
                {(ckDraft.subs||[]).map((s)=>(
                  <div key={s.id}>
                    <div draggable
                      onDragStart={()=>setCkSubDrag(s.id)}
                      onDragOver={(e)=>e.preventDefault()}
                      onDrop={()=>{
                        if(!ckSubDrag||ckSubDrag===s.id)return;
                        const arr=[...ckDraft.subs];
                        const fi=arr.findIndex((x)=>x.id===ckSubDrag);
                        const ti=arr.findIndex((x)=>x.id===s.id);
                        if(fi<0||ti<0)return;
                        const [moved]=arr.splice(fi,1);
                        arr.splice(ti,0,moved);
                        setCkDraft({...ckDraft,subs:arr});
                        setCkSubDrag(null);
                      }}
                      onDragEnd={()=>setCkSubDrag(null)}
                      className={"fcitem"+(ckSubDrag===s.id?" dragging":"")} style={{cursor:"grab",alignItems:"flex-start"}}>
                      <button className={"fccheck"+(s.done?" on":"")} style={{marginTop:4,flexShrink:0}} onClick={()=>setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,done:!x.done}:x)})}>{s.done?"✓":""}</button>
                      {s.editing
                        ?<textarea defaultValue={s.text} autoFocus
                            style={{flex:1,fontSize:13,border:"1px solid var(--line2)",borderRadius:6,padding:"5px 8px",resize:"vertical",minHeight:36,fontFamily:"inherit"}}
                            onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();const v=e.target.value.trim();if(v)setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,text:v,editing:false}:x)});}if(e.key==="Escape")setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,editing:false}:x)});}}
                            onBlur={(e)=>{const v=e.target.value.trim();if(v)setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,text:v,editing:false}:x)});}} />
                        :<span style={{flex:1,fontSize:13,textDecoration:s.done?"line-through":"none",color:s.done?"var(--ink3)":"inherit",cursor:"pointer",whiteSpace:"pre-wrap",wordBreak:"break-word",paddingTop:4}}
                            onClick={()=>setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,editing:true}:x)})}>{s.text}</span>}
                      <button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:15,marginTop:2,flexShrink:0}} onClick={()=>setCkDraft({...ckDraft,subs:ckDraft.subs.filter((x)=>x.id!==s.id)})}>×</button>
                    </div>
                    <div style={{marginLeft:28,marginTop:4,marginBottom:4,paddingLeft:12,borderLeft:"2px solid var(--line2)"}}>
                      {(s.subsubs||[]).map((ss)=>(
                        <div key={ss.id} style={{display:"flex",alignItems:"flex-start",gap:7,padding:"6px 8px",borderRadius:6,border:"1px solid var(--line)",background:"var(--card)",marginBottom:4}}>
                          <button className={"fccheck"+(ss.done?" on":"")} style={{marginTop:3,flexShrink:0,width:18,height:18,fontSize:10}} onClick={()=>setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,subsubs:(x.subsubs||[]).map((y)=>y.id===ss.id?{...y,done:!y.done}:y)}:x)})}>{ss.done?"✓":""}</button>
                          {ss.editing
                            ?<textarea defaultValue={ss.text} autoFocus
                                style={{flex:1,fontSize:12,border:"1px solid var(--line2)",borderRadius:5,padding:"3px 7px",resize:"vertical",minHeight:28,fontFamily:"inherit"}}
                                onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();const v=e.target.value.trim();if(v){setCkDraft((d)=>({...d,subs:d.subs.map((x)=>x.id===s.id?{...x,subsubs:(x.subsubs||[]).map((y)=>y.id===ss.id?{...y,text:v,editing:false}:y)}:x)})  );}}if(e.key==="Escape"){setCkDraft((d)=>({...d,subs:d.subs.map((x)=>x.id===s.id?{...x,subsubs:(x.subsubs||[]).map((y)=>y.id===ss.id?{...y,editing:false}:y)}:x)}));}}}
                                onBlur={(e)=>{const v=e.target.value.trim();if(v)setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,subsubs:(x.subsubs||[]).map((y)=>y.id===ss.id?{...y,text:v,editing:false}:y)}:x)});}}/>
                            :<span style={{flex:1,fontSize:12,textDecoration:ss.done?"line-through":"none",color:ss.done?"var(--ink3)":"inherit",cursor:"pointer",whiteSpace:"pre-wrap",wordBreak:"break-word",paddingTop:3}}
                                onClick={()=>setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,subsubs:(x.subsubs||[]).map((y)=>y.id===ss.id?{...y,editing:true}:y)}:x)})}>{ss.text}</span>}
                          <button style={{background:"none",border:"none",color:"var(--ink3)",cursor:"pointer",fontSize:13,marginTop:2,flexShrink:0}} onClick={()=>setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,subsubs:(x.subsubs||[]).filter((y)=>y.id!==ss.id)}:x)})}>×</button>
                        </div>
                      ))}
                      <textarea className="hinput" style={{fontSize:12,minHeight:28}}
                        placeholder="하위 항목 추가 (Enter, Shift+Enter 줄바꿈)"
                        onKeyDown={(e)=>{
                          if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;
                          e.preventDefault();
                          const v=e.target.value.trim();if(!v)return;
                          setCkDraft({...ckDraft,subs:ckDraft.subs.map((x)=>x.id===s.id?{...x,subsubs:[...(x.subsubs||[]),{id:uid(),text:v,done:false}]}:x)});
                          e.target.value="";
                        }} />
                    </div>
                  </div>
                ))}
                <div className="addrow">
                  <textarea className="hinput" placeholder="체크 항목 입력 (Enter 추가, Shift+Enter 줄바꿈)" onKeyDown={(e)=>{
                    if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;
                    e.preventDefault();
                    const v=e.target.value.trim();if(!v)return;
                    setCkDraft({...ckDraft,subs:[...(ckDraft.subs||[]),{id:uid(),text:v,done:false,subsubs:[]}]});e.target.value="";
                  }} />
                </div>
              </div>
            )}
            <div className="sect"><h4>히스토리</h4>
              {(ckDraft.history||[]).length===0&&<span className="hint">진행 기록이 없습니다</span>}
              {(ckDraft.history||[]).map((h)=>(
                <div key={h.id} className="cmt">
                  <div className="ch2"><b>{h.author}</b> · {fmtTs(h.ts)}</div>
                  <p>{h.text}</p>
                </div>
              ))}
              <div className="addrow">
                <textarea className="hinput" placeholder="진행 상황·메모 입력 (Enter 전송, Shift+Enter 줄바꿈)" onKeyDown={(e)=>{
                  if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;
                  e.preventDefault();
                  const v=e.target.value.trim();if(!v)return;
                  const entry={id:uid(),text:v,author:me||"익명",ts:Date.now()};
                  setCkDraft({...ckDraft,history:[...(ckDraft.history||[]),entry]});
                  e.target.value="";
                }} />
              </div>
            </div>
          </div>
          <div className="modal-foot">
            {!ckDraft._new&&<button className="del" onClick={()=>removeCk(ckDraft)}>삭제</button>}
            {!ckDraft._new&&<button className="btn ghost" onClick={()=>duplicateCk(ckDraft)}>복사</button>}
            <span className="spacer" />
            <button className="btn ghost" onClick={()=>setCkDraft(null)}>닫기</button>
            <button className="btn-save" onClick={saveCk}>저장</button>
          </div>
        </div></div>
        );
      })()}

      {confirmBox&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setConfirmBox(null)}><div className="modal sm">
          <h2>{confirmBox.kind==="purge"?"영구 삭제할까요?":confirmBox.kind==="archiveOne"?"보관함으로 옮길까요?":confirmBox.kind==="archiveCk"?"목록에서 정리할까요?":"완료 업무를 보관할까요?"}</h2>
          <p style={{fontSize:12.5,color:"#565C64",lineHeight:1.6}}>{confirmBox.kind==="purge"?`보관함의 ${archived.length}건이 완전히 사라집니다.`:confirmBox.kind==="archiveOne"?`"${confirmBox.taskTitle}" 업무를 보관함으로 옮기시겠어요?`:confirmBox.kind==="archiveCk"?`"${confirmBox.ckTitle}" 항목을 완료했습니다. 목록에서 삭제할까요? 남겨두면 완료 상태로 표시됩니다.`:`완료 ${live.filter((t)=>t.status==="done").length}건이 보관함으로 이동합니다.`}</p>
          <div className="mfoot"><span className="spacer" />
            <button className="btn ghost" onClick={()=>setConfirmBox(null)}>{confirmBox.kind==="archiveOne"?"보드에 두기":confirmBox.kind==="archiveCk"?"남겨두기":"취소"}</button>
            <button className={confirmBox.kind==="purge"?"btn warn":"btn-save"} onClick={()=>{
              if(confirmBox.kind==="purge")purgeArchive();
              else if(confirmBox.kind==="archiveCk"){const cid=confirmBox.ckId;commit((d)=>({...d,checkitems:(d.checkitems||[]).map((x)=>x.id===cid?{...x,deleted:true,updatedAt:Date.now()}:x)}),[]);setConfirmBox(null);}
              else if(confirmBox.kind==="archiveOne"){const tid=confirmBox.taskId;commit((d)=>({...d,tasks:d.tasks.map((t)=>t.id===tid?{...t,archived:true,updatedAt:Date.now(),updatedBy:me}:t)}),[mkLog("아카이브",{id:tid,title:confirmBox.taskTitle})]);setConfirmBox(null);}
              else archiveDone();
            }}>{confirmBox.kind==="purge"?"영구 삭제":confirmBox.kind==="archiveCk"?"삭제":"보관하기"}</button>
          </div>
        </div></div>
      )}

      {draft&&(
        <div className="mask" onClick={(e)=>e.target===e.currentTarget&&setDraft(null)}><div className="modal" style={{maxWidth:1300,width:"96vw"}}>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4}}>
            <h2 style={{margin:0}}>{draft._new?"새 업무":"업무 상세"}</h2>
            <div style={{display:"flex",gap:8,alignItems:"center"}}>
              <button style={{background:"none",border:"none",fontSize:22,cursor:"pointer",color:"var(--ink3)",lineHeight:1}} onClick={()=>setDraft(null)}>×</button>
            </div>
          </div>
          <div className="modal-body">
          <div className="fld"><label>업무명</label><input autoFocus disabled={!canEdit} value={draft.title} onChange={(e)=>setDraft({...draft,title:e.target.value})} placeholder="예) 쿠팡 락토컷 상세페이지 개편" /></div>
          <div className="r2">
            <div className="fld"><label>시작일</label><input type="date" disabled={!canEdit} value={draft.start||""} onChange={(e)=>setDraft({...draft,start:e.target.value})} /></div>
            <div className="fld"><label>마감일</label><input type="date" disabled={!canEdit} value={draft.due} onChange={(e)=>setDraft({...draft,due:e.target.value})} /></div>
          </div>
          <div className="fld"><label>⏰ 알림 시각 {!notifOn&&<span style={{color:"var(--danger)",fontWeight:400}}>(상단 알림을 켜야 울려요)</span>}</label>
            <div style={{display:"flex",gap:6}}>
              <input type="datetime-local" disabled={!canEdit} value={draft.remindAt||""} onChange={(e)=>setDraft({...draft,remindAt:e.target.value})} style={{flex:1}} />
              {draft.remindAt&&canEdit&&<button type="button" className="btn" onClick={()=>setDraft({...draft,remindAt:""})}>지우기</button>}
            </div>
          </div>
          <div className="r3">
            <div className="fld"><label>우선순위</label><select disabled={!canEdit} value={draft.priority} onChange={(e)=>setDraft({...draft,priority:e.target.value})}>{PRIORITIES.map((p)=><option key={p.id} value={p.id}>{p.label}</option>)}</select></div>
            <div className="fld"><label>상태</label><select disabled={!canEdit} value={draft.status} onChange={(e)=>setDraft({...draft,status:e.target.value})}>{cols.map((c)=><option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
            <div className="fld"><label>반복</label><select disabled={!canEdit} value={draft.repeat} onChange={(e)=>setDraft({...draft,repeat:e.target.value})}>{REPEATS.map((r)=><option key={r.id} value={r.id}>{r.label}</option>)}</select></div>
          </div>
          <div className="fld">
            <label>진행률</label>
            <div className="prow">
              <span className="ppct">{draft.progress||0}%</span>
              <input type="range" min="0" max="100" step="5" disabled={!canEdit}
                value={draft.progress||0}
                onChange={(e)=>{const v=Number(e.target.value);setDraft({...draft,progress:v,status:v===100?"done":draft.status==="done"&&v<100?"doing":draft.status});}}
                className="prange" />
              <span className="pbadge">{cols.find((c)=>c.id===draft.status)?.label}</span>
            </div>
            <div className="pticks"><span>0</span><span>50</span><span>100</span></div>
          </div>
          <div className="sect" style={{paddingTop:10}}
            onPaste={async(e)=>{
              const items=Array.from(e.clipboardData.items||[]);
              const imgItem=items.find((i)=>i.type.startsWith("image/"));
              if(!imgItem||!canEdit)return;
              e.preventDefault();
              const file=imgItem.getAsFile();
              const b64=await resizeImage(file);
              const newImg={id:uid(),src:b64,ts:Date.now(),by:me||"익명"};
              setDraft({...draft,images:[...(draft.images||[]),newImg]});
            }}>
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:8}}>
              <h4 style={{margin:0}}>이미지 <span style={{fontSize:11,color:"var(--ink3)",fontWeight:400}}>(Ctrl+V 붙여넣기 가능)</span></h4>
              {canEdit&&<label style={{cursor:"pointer",fontSize:12,color:"#0C66E4",fontWeight:700,border:"1px solid #0C66E4",borderRadius:6,padding:"4px 10px"}}>
                + 이미지 추가
                <input type="file" accept="image/*" multiple style={{display:"none"}} onChange={async(e)=>{
                  const files=Array.from(e.target.files);
                  const imgs=await Promise.all(files.map((f)=>resizeImage(f)));
                  const newImgs=(imgs).map((b64)=>({id:uid(),src:b64,ts:Date.now(),by:me||"익명"}));
                  setDraft({...draft,images:[...(draft.images||[]),...newImgs]});
                  e.target.value="";
                }} />
              </label>}
            </div>
            {(draft.images||[]).length===0&&<span className="hint">이미지가 없습니다</span>}
            <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
              {(draft.images||[]).map((img)=>(
                <div key={img.id} style={{position:"relative",display:"inline-block"}}>
                  <img src={img.src} alt="" style={{width:120,height:90,objectFit:"cover",borderRadius:8,border:"1px solid var(--line)",cursor:"pointer"}} onClick={()=>setLightbox(img.src)} />
                  {canEdit&&<button onClick={()=>setDraft({...draft,images:(draft.images||[]).filter((x)=>x.id!==img.id)})}
                    style={{position:"absolute",top:2,right:2,background:"rgba(0,0,0,.55)",color:"#fff",border:"none",borderRadius:"50%",width:20,height:20,cursor:"pointer",fontSize:12,display:"flex",alignItems:"center",justifyContent:"center",padding:0}}>×</button>}
                  <div style={{fontSize:10,color:"var(--ink3)",marginTop:2,textAlign:"center"}}>{img.by}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="sect"><h4>히스토리</h4>
            {canEdit&&<div className="addrow"><textarea className="hinput" placeholder="진행 상황·메모 입력 (Enter 전송, Shift+Enter 줄바꿈 / 이미지 Ctrl+V 붙여넣기 가능)" style={{minHeight:260,maxHeight:700}}
              onPaste={async(e)=>{
                const items=Array.from(e.clipboardData.items||[]);
                const imgItem=items.find((i)=>i.type.startsWith("image/"));
                if(!imgItem)return;
                e.preventDefault();
                const file=imgItem.getAsFile();
                const b64=await resizeImage(file);
                setDraft({...draft,history:[...(draft.history||[]),{id:uid(),author:me||"익명",text:"",image:b64,ts:Date.now()}]});
              }}
              onKeyDown={(e)=>{if(e.nativeEvent.isComposing||e.key!=="Enter"||e.shiftKey)return;e.preventDefault();const v=e.target.value.trim();if(!v)return;setDraft({...draft,history:[...(draft.history||[]),{id:uid(),author:me||"익명",text:v,ts:Date.now()}]});e.target.value="";}} /></div>}
            {(draft.history||[]).length===0&&<span className="hint">진행 기록이 없습니다</span>}
            {[...(draft.history||[])].reverse().map((h)=>(
              <div key={h.id} className="cmt">
                <div className="ch2"><b>{h.author}</b> · {fmtTs(h.ts)}{h.edited&&<span style={{fontSize:10,color:"var(--ink3)"}}> (수정됨)</span>}</div>
                {h.image&&<img src={h.image} alt="" style={{maxWidth:"100%",maxHeight:240,borderRadius:8,cursor:"pointer",marginTop:6,border:"1px solid var(--line)"}} onClick={()=>setLightbox(h.image)} />}
                {h.editing
                  ? <div style={{display:"flex",gap:6,marginTop:4}}>
                      <textarea defaultValue={h.text} autoFocus style={{flex:1,border:"1px solid var(--line2)",borderRadius:6,padding:"6px 9px",fontSize:14,minHeight:220,maxHeight:700,resize:"vertical",fontFamily:"inherit",lineHeight:1.5}}
                        onKeyDown={(e)=>{
                          if(e.nativeEvent.isComposing)return;
                          if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();const v=e.target.value.trim();if(v)setDraft({...draft,history:draft.history.map((x)=>x.id===h.id?{...x,text:v,edited:true,editing:false}:x)});}
                          if(e.key==="Escape")setDraft({...draft,history:draft.history.map((x)=>x.id===h.id?{...x,editing:false}:x)});
                        }} />
                      <button className="btn ghost" onClick={()=>setDraft({...draft,history:draft.history.map((x)=>x.id===h.id?{...x,editing:false}:x)})}>취소</button>
                    </div>
                  : h.text&&<p style={{whiteSpace:"pre-wrap"}}>{h.text}</p>}
                {canEdit&&!h.editing&&<div style={{display:"flex",gap:10,marginTop:3}}>
                  {!h.image&&<button style={{background:"none",border:"none",color:"var(--ink3)",fontSize:12,cursor:"pointer",padding:0}} onClick={()=>setDraft({...draft,history:draft.history.map((x)=>x.id===h.id?{...x,editing:true}:x)})}>수정</button>}
                  <button style={{background:"none",border:"none",color:"var(--danger)",fontSize:12,cursor:"pointer",padding:0}} onClick={()=>setDraft({...draft,history:draft.history.filter((x)=>x.id!==h.id)})}>삭제</button>
                </div>}
              </div>
            ))}
          </div>
          <div className="sect"><h4>세부 단계{(draft.checklist||[]).length>0&&` (${draft.checklist.filter((c)=>c.done).length}/${draft.checklist.length})`}</h4>
            {(draft.checklist||[]).map((c)=>(
              <div key={c.id} style={{marginBottom:6}}>
                <div className="item">
                  <input type="checkbox" checked={c.done} disabled={!canEdit} style={{width:"auto"}} onChange={()=>setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,done:!x.done}:x)})} />
                  {c.editing
                    ? <textarea defaultValue={c.text} autoFocus style={{flex:1,border:"1px solid var(--line2)",borderRadius:6,padding:"5px 8px",fontSize:13.5,resize:"vertical",minHeight:36,fontFamily:"inherit"}}
                        onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();const v=e.target.value.trim();if(v)setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,text:v,editing:false}:x)});}if(e.key==="Escape")setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,editing:false}:x)});}}
                        onBlur={(e)=>{const v=e.target.value.trim();if(v)setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,text:v,editing:false}:x)});}} />
                    : <span style={{flex:1,textDecoration:c.done?"line-through":"none",color:c.done?"#8F959C":"inherit",cursor:canEdit?"pointer":"default",whiteSpace:"pre-wrap",wordBreak:"break-word"}} onClick={()=>canEdit&&setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,editing:true}:x)})}>{c.text}</span>}
                  {canEdit&&!c.editing&&<button style={{background:"none",border:"none",cursor:"pointer",color:"var(--ink3)",fontSize:11,padding:"0 4px"}} onClick={()=>setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,expand:!x.expand}:x)})}>{(c.subs||[]).length>0?`하위 ${(c.subs||[]).filter((s)=>s.done).length}/${(c.subs||[]).length}`:"+하위"}</button>}
                  {canEdit&&<button style={{background:"none",border:"none",cursor:"pointer",color:"#8F959C"}} onClick={()=>setDraft({...draft,checklist:draft.checklist.filter((x)=>x.id!==c.id)})}>×</button>}
                </div>
                {canEdit&&c.expand&&(
                  <div style={{paddingLeft:26,marginTop:4}}>
                    {(c.subs||[]).map((s)=>(
                      <div key={s.id} className="item" style={{padding:"3px 0"}}>
                        <input type="checkbox" checked={s.done} style={{width:"auto"}} onChange={()=>setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,subs:x.subs.map((y)=>y.id===s.id?{...y,done:!y.done}:y)}:x)})} />
                        {s.editing
                          ? <textarea defaultValue={s.text} autoFocus style={{flex:1,fontSize:12.5,border:"1px solid var(--line2)",borderRadius:6,padding:"4px 7px",resize:"vertical",minHeight:30,fontFamily:"inherit"}}
                              onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();const v=e.target.value.trim();if(v)setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,subs:x.subs.map((y)=>y.id===s.id?{...y,text:v,editing:false}:y)}:x)});}if(e.key==="Escape")setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,subs:x.subs.map((y)=>y.id===s.id?{...y,editing:false}:y)}:x)});}}
                              onBlur={(e)=>{const v=e.target.value.trim();if(v)setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,subs:x.subs.map((y)=>y.id===s.id?{...y,text:v,editing:false}:y)}:x)});}} />
                          : <span style={{flex:1,fontSize:12.5,textDecoration:s.done?"line-through":"none",color:s.done?"#8F959C":"inherit",cursor:canEdit?"pointer":"default",whiteSpace:"pre-wrap",wordBreak:"break-word"}} onClick={()=>canEdit&&setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,subs:x.subs.map((y)=>y.id===s.id?{...y,editing:true}:y)}:x)})}>{s.text}</span>}
                        <button style={{background:"none",border:"none",cursor:"pointer",color:"#8F959C"}} onClick={()=>setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,subs:x.subs.filter((y)=>y.id!==s.id)}:x)})}>×</button>
                      </div>
                    ))}
                    <div className="addrow" style={{marginTop:3}}><textarea className="hinput" placeholder="하위 항목 입력 (Enter 추가, Shift+Enter 줄바꿈)" style={{fontSize:12.5}} onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;const v=e.target.value.trim();if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();if(!v)return;setDraft({...draft,checklist:draft.checklist.map((x)=>x.id===c.id?{...x,subs:[...(x.subs||[]),{id:uid(),text:v,done:false}]}:x)});e.target.value="";}}} /></div>
                  </div>
                )}
              </div>
            ))}
            {!(draft.checklist||[]).length&&<span className="hint">없음</span>}
            {canEdit&&<div className="addrow"><textarea className="hinput" placeholder="단계 입력 (Enter 추가, Shift+Enter 줄바꿈)" onKeyDown={(e)=>{if(e.nativeEvent.isComposing)return;if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();const v=e.target.value.trim();if(v){setDraft({...draft,checklist:[...(draft.checklist||[]),{id:uid(),text:v,done:false,subs:[]}]});e.target.value="";}}}}/></div>}
          </div>
          <div className="sect"><h4>이슈</h4>
            {(draft.issues||[]).length===0&&<span className="hint">없음</span>}
            {(draft.issues||[]).map((iss)=>(
              <div key={iss.id} className={"iss"+(iss.resolved?" done":"")}>
                <button className="issck" onClick={()=>setDraft({...draft,issues:(draft.issues||[]).map((x)=>x.id===iss.id?{...x,resolved:!x.resolved}:x)})}>
                  {iss.resolved?"✓":""}
                </button>
                <div style={{flex:1}}>
                  <div className="isstext">{iss.text}</div>
                  <div className="issmeta">{iss.author} · {fmtTs(iss.ts)}</div>
                </div>
                {canEdit&&<button style={{background:"none",border:"none",cursor:"pointer",color:"var(--ink3)",fontSize:16}} onClick={()=>setDraft({...draft,issues:(draft.issues||[]).filter((x)=>x.id!==iss.id)})}>×</button>}
              </div>
            ))}
            <div className="addrow">
              <input placeholder="이슈 입력 후 Enter" onKeyDown={(e)=>{
                if(e.nativeEvent.isComposing||e.key!=="Enter")return;
                const v=e.target.value.trim();if(!v)return;
                const iss={id:uid(),text:v,author:me||"익명",ts:Date.now(),resolved:false};
                setDraft({...draft,issues:[iss,...(draft.issues||[])]});
                e.target.value="";
              }} />
            </div>
          </div>

          {!draft._new&&(
            <div className="sect"><h4>이 업무의 이력</h4>
              {(data.log||[]).filter((e)=>e.taskId===draft.id).slice(0,6).map((e)=><div key={e.id} className="item" style={{fontSize:11.5,color:"#565C64"}}><span style={{fontSize:10.5,color:"#8F959C",minWidth:96,fontFamily:"monospace"}}>{fmtTs(e.ts)}</span><span style={{fontSize:10.5,minWidth:54,fontFamily:"monospace"}}>{e.who}</span><span>{e.action}{e.detail&&` · ${e.detail}`}</span></div>)}
              {!(data.log||[]).some((e)=>e.taskId===draft.id)&&<span className="hint">기록 없음</span>}
            </div>
          )}
          </div>
          <div className="modal-foot">
            {!draft._new&&canEdit&&<button className="del" onClick={()=>{if(window.confirm(`"${draft.title}" 업무를 삭제할까요?`))removeTask(draft);}}>삭제</button>}
            {!draft._new&&canEdit&&<button className="btn ghost" onClick={()=>duplicateTask(draft)}>복사</button>}
            {!draft._new&&canEdit&&!draft.archived&&<button className="btn ghost" onClick={()=>{setArchivedFlag(draft,true);setDraft(null);}}>보관</button>}
            {!draft._new&&canEdit&&draft.owner&&draft.owner!==me&&<button className="btn ghost" style={{color:"#0C66E4",borderColor:"#0C66E4"}} onClick={()=>{sendManualNotif(draft,draft.owner);alert(`${draft.owner}님에게 알림을 보냈습니다.`);}}>📬 알림 전송</button>}
            <span className="spacer" />
            <button className="btn ghost" onClick={()=>setDraft(null)}>닫기</button>
            <button className="btn-save" style={{background:"#1F845A"}} onClick={()=>saveDraft(false)}>💾 중간 저장</button>
            <button className="btn" onClick={()=>saveDraft(true)} style={{background:"#0C66E4",color:"#fff"}}>저장</button>
          </div>
        </div></div>
      )}
    </div>
  );
}
