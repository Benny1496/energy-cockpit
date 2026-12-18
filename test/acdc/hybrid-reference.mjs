// Private synthetic reference; not Energy Cockpit product code.
// Role assignment and collision checks are adapter preconditions.
// U×I ist eine berechnete Quelle, keine unabhängige Leistungsmessung.
function normalizeElectrical(reading, dimension, policy){
  const n=status=>({status,valueW:null,timing:"unverified",times:[]});
  if(!reading||reading.kind!=="sensor")return n("invalid_configuration");
  const raw=reading.value;
  if(raw===null||raw===undefined||["","unknown","unavailable"].includes(typeof raw==="string"?raw.trim():raw))return n("unavailable");
  if(typeof raw!=="number"&&!(typeof raw==="string"&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim())))return n("invalid");
  const units=dimension==="voltage"?{V:1,mV:0.001}:{A:1,mA:0.001};
  if(typeof reading.unit!=="string"||!Object.hasOwn(units,reading.unit))return n("invalid");
  const value=Number(raw)*units[reading.unit];
  if(!Number.isFinite(value)||(dimension==="voltage"&&value<=0))return n("invalid");
  const t=reading.sampleAtMs;
  const timed=reading.timestampTrusted===true&&Number.isFinite(t)&&t>=0&&Number.isFinite(policy.nowMs);
  if(timed&&t>policy.nowMs)return n("future_time");
  if(timed&&Number.isFinite(policy.maxAgeMs)&&policy.nowMs-t>policy.maxAgeMs)return n("stale");
  return {status:"measured",valueW:value===0?0:value,timing:timed?"timed":"unverified",times:timed?[t]:[]};
}
function normalizePower(reading, role, policy={}){
  const n=(value)=>({status:value,valueW:null,timing:"unverified",times:[]});
  if(!reading||reading.kind==="unconfigured")return n("unconfigured");
  if(reading.kind==="absent"){
    return ["acPv","dcPvInput","mpptOutput","battery","dcResidual"].includes(role)?{...n("absent"),valueW:0,timing:"not-applicable"}:n("invalid_configuration");
  }
  if(reading.kind==="voltage_current"){
    const bad=status=>({...n(status),quality:"estimated"});
    if(!["inverterDc","mpptOutput"].includes(role)||![1,-1].includes(reading.sign))return bad("invalid_configuration");
    const u=normalizeElectrical(reading.voltage,"voltage",policy);
    const i=normalizeElectrical(reading.current,"current",policy);
    if(u.valueW===null||i.valueW===null){
      const statuses=[u.status,i.status];
      return bad(["invalid_configuration","invalid","future_time","stale","unavailable"].find(s=>statuses.includes(s))||"incomplete");
    }
    const p=combinePower([u,i],([v,a])=>v*a*reading.sign,policy);
    if(p.valueW!==null&&role==="mpptOutput"&&p.valueW<0)return bad("invalid");
    return {...p,quality:"estimated"};
  }
  if(reading.kind==="split"||reading.kind==="aggregate"){
    const isSplit=reading.kind==="split";
    if(isSplit&&(!["grid","battery","inverterAc","inverterDc"].includes(role)||reading.sign!==undefined))return n("invalid_configuration");
    const a=isSplit?[reading.positive,reading.negative]:reading.parts;
    if(!Array.isArray(a)||a.length===0||a.some(x=>!x))return n("invalid_configuration");
    const parts=a.map((x)=>isSplit&&x.kind==="absent"&&x.impossible===true?{...n("absent"),valueW:0,timing:"not-applicable"}:normalizePower(x,isSplit?"positivePart":role,policy));
    if(parts.some(x=>x.valueW===null))return {...n("incomplete"),parts:parts.map(x=>x.status)};
    if(isSplit&&parts.some(x=>x.valueW<0))return n("invalid");
    return combinePower(parts, vs=>isSplit?vs[0]-vs[1]:vs.reduce((s,v)=>s+v,0),policy,"measured_aggregate");
  }
  if(reading.kind!=="sensor")return n("invalid_configuration");
  if(reading.value===null||reading.value===undefined||["","unknown","unavailable"].includes(typeof reading.value==="string"?reading.value.trim():reading.value))return n("unavailable");
  const raw=reading.value;
  if(typeof raw!=="number"&&!(typeof raw==="string"&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw.trim())))return n("invalid");
  const v=Number(raw);
  const factor=({W:1,kW:1000,MW:1000000})[reading.unit];
  if(!Number.isFinite(v)||!Object.hasOwn({W:1,kW:1000,MW:1000000},reading.unit))return n("invalid");
  if(reading.sign!==undefined&&reading.sign!==1&&reading.sign!==-1)return n("invalid_configuration");
  if(role==="positivePart"&&reading.sign===-1)return n("invalid_configuration");
  const valueW=v*factor*(reading.sign??1);
  if(!Number.isFinite(valueW)||(["acPv","dcPvInput","mpptOutput","acHome","dcResidual","positivePart"].includes(role)&&valueW<0))return n("invalid");
  const t=reading.sampleAtMs;
  const validTime=reading.timestampTrusted===true&&Number.isFinite(t)&&Number.isFinite(policy.nowMs)&&t<=policy.nowMs;
  if(validTime&&Number.isFinite(policy.maxAgeMs)&&policy.nowMs-t>policy.maxAgeMs)return n("stale");
  return {status:"measured",valueW:valueW===0?0:valueW,timing:validTime?"timed":"unverified",times:validTime?[t]:[]};
}

function combinePower(parts, calculate, policy={}, status="calculated"){
  const notKnown=(reason)=>({status:reason,valueW:null,timing:"unverified",times:[]});
  if(parts.some(p=>!p||p.valueW===null))return notKnown("incomplete");
  const times=parts.flatMap(p=>p.times);
  const allTimed=parts.every(p=>p.timing!=="unverified");
  const skew=times.length>1?Math.max(...times)-Math.min(...times):0;
  if(Number.isFinite(policy.maxSkewMs)&&skew>policy.maxSkewMs)return notKnown("time_mismatch");
  const v=calculate(parts.map(p=>p.valueW));
  if(!Number.isFinite(v))return notKnown("invalid");
  return {status,valueW:v===0?0:v,timing:allTimed&&(skew===0||Number.isFinite(policy.maxSkewMs))?"coherent":"unverified",times,...(parts.some(p=>p.quality==="estimated")?{quality:"estimated"}:{})};
}

function hybridReference(readings, config={}, policy={}){
  const roleNames=["acPv","grid","dcPvInput","mpptOutput","inverterAc","inverterDc","battery","acHome","dcResidual"];
  const m=Object.fromEntries(roleNames.map(k=>[k,normalizePower(readings[k],k,policy)]));
  const unknown=(reason)=>({status:reason,valueW:null,timing:"unverified",times:[]});
  const c=(roles,f)=>combinePower(roles.map(k=>m[k]),f,policy);
  let h=config.validatedAcBoundary===true?c(["acPv","grid","inverterAc"],([s,g,a])=>s+g-a):unknown("boundary_unverified");
  if(h.valueW!==null&&h.valueW<0)h={...h,status:"implausible",diagnosticW:h.valueW,valueW:null};
  const measuredHouse=config.independentHouse===true&&m.acHome.valueW!==null;
  const acHome=measuredHouse?m.acHome:h;
  const houseDifference=measuredHouse?combinePower([m.acHome,h],([a,b])=>a-b,policy):unknown("no_independent_reference");
  const pvRef=config.pvReference==="bus-output"?"mpptOutput":"dcPvInput";
  const pvCombined=c(["acPv",pvRef],([s,q])=>s+q);
  const mpptDifference=config.validatedMpptBoundary===true?c(["dcPvInput","mpptOutput"],([q,m])=>q-m):unknown("boundary_unverified");
  const inverterDifference=config.validatedAcBoundary===true&&config.validatedDcBoundary===true?c(["inverterAc","inverterDc"],([a,d])=>a-d):unknown("boundary_unverified");
  const dcUnallocated=config.validatedDcBoundary===true?c(["mpptOutput","inverterDc","battery"],([m,d,b])=>m+d-b):unknown("boundary_unverified");
  const dcImbalance=combinePower([dcUnallocated,m.dcResidual],([r,l])=>r-l,policy);
  const line=(r,positive,negative)=>({valueW:r.valueW===null?null:Math.abs(r.valueW),direction:r.valueW===null?"unknown":r.valueW===0?"idle":r.valueW>0?positive:negative,status:r.status,...(r.quality==="estimated"?{quality:"estimated"}:{})});
  return {measurements:m,acHome,houseCalculated:h,houseDifference,pvCombined,pvReference:pvRef,mpptDifference,inverterDifference,dcUnallocated,dcImbalance,verifiedInverterLoss:unknown("not_proven"),sourceAttribution:unknown("not_proven"),lines:{
    acPv:line(m.acPv,"pv-to-ac","invalid"),
    grid:line(m.grid,"grid-to-ac","ac-to-grid"),
    dcPv:line(config.validatedDcBoundary===true?m.mpptOutput:unknown("boundary_unverified"),"pv-to-dc","invalid"),
    battery:line(config.validatedDcBoundary===true?m.battery:unknown("boundary_unverified"),"dc-to-battery","battery-to-dc"),
    conversion:line(config.validatedDcBoundary===true?m.inverterDc:unknown("boundary_unverified"),"ac-to-dc","dc-to-ac")
  }};
}

export {normalizePower, combinePower, hybridReference};
