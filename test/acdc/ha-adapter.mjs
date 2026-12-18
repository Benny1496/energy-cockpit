// Isolated draft adapter for the EC-ACDC-003-A model; not a card/YAML API.
// An explicit internal contract declares physical roles. No HA write operations.
import { hybridReference } from './hybrid-reference.mjs';
const roleNames = ['acPv','grid','dcPvInput','mpptOutput','inverterAc','inverterDc','battery','acHome','dcResidual'];
const signedRoles = new Set(['grid','inverterAc','inverterDc','battery']);
const absentRoles = new Set(['acPv','dcPvInput','mpptOutput','battery','dcResidual']);
const units = new Set(['W','kW','MW']);
const electricalUnits={voltage:new Set(['V','mV']),current:new Set(['A','mA'])};
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
const record = o => o!==null && typeof o==='object' && !Array.isArray(o);
const keysOnly = (o,keys) => Object.keys(o).every(k=>keys.includes(k));
const validId = id => typeof id==='string' && /^[a-z][a-z0-9_]*\.[a-z0-9_]+$/.test(id);
const invalid = () => ({kind:'invalid_configuration'});
const absent = () => ({kind:'absent'});
function legacyConflicts(legacy={}) {
  const conflicts=[];
  if(legacy.pv_to_battery===true || legacy.pv_to_battery==='direkt') conflicts.push('pv_to_battery');
  if(Number.parseInt(legacy.pv2?.to_battery,10)>=1) conflicts.push('pv2.to_battery');
  if(legacy.pv2?.add_to_home) conflicts.push('pv2.add_to_home');
  if(legacy.grid2?.entity) conflicts.push('grid2');
  const more=Array.isArray(legacy.batteries)?legacy.batteries:record(legacy.batteries)?Object.values(legacy.batteries):[];
  if([legacy.battery,...more].some(b=>b?.behind_meter===true)) conflicts.push('behind_meter');
  return conflicts;
}
function parseTimestamp(state, spec) {
  if(!spec) return null;
  const raw=spec.source==='last_reported'?state.last_reported:state.attributes?.[spec.attribute];
  if(spec.source==='attribute_ms') return Number.isFinite(raw)&&raw>=0?raw:null;
  if(typeof raw!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(raw)) return null;
  const t=Date.parse(raw);
  return Number.isFinite(t)&&t>=0?t:null;
}
function readPower(states,spec,issues,role){
  const state=own(states,spec.entity)?states[spec.entity]:undefined;
  const add=code=>issues.push({code,role,entity:spec.entity});
  if(!record(state)) {
    add('missing_entity');
    return {kind:'sensor',value:undefined,unit:spec.assumedUnit,sign:spec.sign};
  }
  if(own(state,'entity_id')&&state.entity_id!==spec.entity) {
    add('entity_identity_mismatch');
    return {kind:'sensor',value:'invalid',unit:spec.assumedUnit,sign:spec.sign};
  }
  const attrs=record(state.attributes)?state.attributes:{};
  const statedUnit=attrs.unit_of_measurement;
  const unit=statedUnit===undefined||statedUnit===null||statedUnit===''?spec.assumedUnit:statedUnit;
  if(attrs.device_class!==undefined&&attrs.device_class!==null&&attrs.device_class!==''&&attrs.device_class!=='power') {
    add('not_power_device_class');
    return {kind:'sensor',value:'invalid',unit,sign:spec.sign};
  }
  if(!units.has(unit)) add('invalid_or_missing_power_unit');
  const t=parseTimestamp(state,spec.timestamp);
  if(spec.timestamp&&t===null) add('timestamp_unverified');
  return {kind:'sensor',value:state.state,unit,sign:spec.sign,timestampTrusted:t!==null,sampleAtMs:t};
}
function validateSensor(s, positiveOnly=false) {
  if(!record(s)||s.kind!=='sensor'||!keysOnly(s,['kind','entity','sign','assumedUnit','sourceKey','timestamp'])) return false;
  if(!validId(s.entity)||!(s.sign===1||s.sign===-1)||(positiveOnly&&s.sign!==1)) return false;
  if(own(s,'assumedUnit')&&!units.has(s.assumedUnit)) return false;
  if(own(s,'sourceKey')&&(typeof s.sourceKey!=='string'||!s.sourceKey.trim())) return false;
  if(own(s,'timestamp')) {
    const t=s.timestamp;
    if(!record(t)||t.trusted!==true) return false;
    if(t.source==='last_reported') {
      if(!keysOnly(t,['source','trusted'])) return false;
    } else if(t.source==='attribute_iso'||t.source==='attribute_ms') {
      if(!keysOnly(t,['source','trusted','attribute'])||typeof t.attribute!=='string'||!t.attribute.trim()) return false;
    } else return false;
  }
  return true;
}
function validateElectrical(s) {
  // Keine stillschweigende Einheit oder Vorzeichen pro Eingang.
  return record(s)&&keysOnly(s,['kind','entity','sourceKey','timestamp'])&&validateSensor({...s,sign:1});
}
function readElectrical(states,spec,dimension,issues,role){
  const add=code=>issues.push({code,role,entity:spec.entity,dimension});
  const state=own(states,spec.entity)?states[spec.entity]:undefined;
  if(!record(state)){
    add('missing_entity');
    return {kind:'sensor',value:undefined};
  }
  if(own(state,'entity_id')&&state.entity_id!==spec.entity){
    add('entity_identity_mismatch');
    return {kind:'sensor',value:'invalid'};
  }
  const attrs=record(state.attributes)?state.attributes:{};
  const unit=attrs.unit_of_measurement;
  if(attrs.device_class!==undefined&&attrs.device_class!==null&&attrs.device_class!==''&&attrs.device_class!==dimension){
    add('wrong_electrical_device_class');
    return {kind:'sensor',value:'invalid',unit};
  }
  if(!electricalUnits[dimension].has(unit))add('invalid_or_missing_electrical_unit');
  const t=parseTimestamp(state,spec.timestamp);
  if(spec.timestamp&&t===null)add('timestamp_unverified');
  return {kind:'sensor',value:state.state,unit,timestampTrusted:t!==null,sampleAtMs:t};
}
function validateRole(spec,role) {
  if(spec===undefined) return {ok:true,sensors:[]};
  if(!record(spec)) return {ok:false,sensors:[]};
  if(spec.kind==='absent') return {ok:absentRoles.has(role)&&keysOnly(spec,['kind']),sensors:[]};
  if(spec.kind==='unconfigured') return {ok:keysOnly(spec,['kind']),sensors:[]};
  if(spec.kind==='sensor') return {ok:validateSensor(spec),sensors:validateSensor(spec)?[spec]:[]};
  if(spec.kind==='voltage_current'){
    const ok=['inverterDc','mpptOutput'].includes(role)&&keysOnly(spec,['kind','voltage','current','sign'])&&[1,-1].includes(spec.sign)&&validateElectrical(spec.voltage)&&validateElectrical(spec.current);
    return {ok,sensors:ok?[spec.voltage,spec.current]:[]};
  }
  if(spec.kind==='aggregate'){
    const ok=keysOnly(spec,['kind','parts','expectedParts'])&&Number.isSafeInteger(spec.expectedParts)&&spec.expectedParts>0&&Array.isArray(spec.parts)&&spec.parts.length===spec.expectedParts&&spec.parts.every(p=>validateSensor(p));
    return {ok,sensors:ok?spec.parts:[]};
  }
  if(spec.kind==='split'){
    const part=p=>validateSensor(p,true)||(record(p)&&p.kind==='absent'&&p.impossible===true&&keysOnly(p,['kind','impossible']));
    const ok=signedRoles.has(role)&&keysOnly(spec,['kind','positive','negative'])&&part(spec.positive)&&part(spec.negative);
    return {ok,sensors:ok?[spec.positive,spec.negative].filter(p=>p.kind==='sensor'):[]};
  }
  return {ok:false,sensors:[]};
}
function buildReading(spec,role,states,issues){
  if(spec===undefined||spec.kind==='unconfigured') return {kind:'unconfigured'};
  if(spec.kind==='absent') return absent();
  if(spec.kind==='sensor') return readPower(states,spec,issues,role);
  if(spec.kind==='voltage_current')return {kind:spec.kind,sign:spec.sign,voltage:readElectrical(states,spec.voltage,'voltage',issues,role),current:readElectrical(states,spec.current,'current',issues,role)};
  if(spec.kind==='aggregate') return {kind:'aggregate',parts:spec.parts.map(p=>readPower(states,p,issues,role))};
  const part=p=>p.kind==='absent'?{kind:'absent',impossible:true}:readPower(states,p,issues,role);
  return {kind:'split',positive:part(spec.positive),negative:part(spec.negative)};
}
function validPolicy(policy) {
  if(!record(policy)||!keysOnly(policy,['nowMs','maxAgeMs','maxSkewMs'])) return false;
  if(Object.values(policy).some(v=>!Number.isFinite(v)||v<0)) return false;
  return !(own(policy,'maxAgeMs')||own(policy,'maxSkewMs'))||own(policy,'nowMs');
}
function hybridSnapshot(hass,contract,legacy={},policy={}) {
  // Not an implementation of legacy calculation. The caller must retain its old path.
  if(contract?.enabled!==true) return {mode:'standard',issues:[],dependencies:[],readings:null,model:null};
  const issues=[], ctx=record(legacy)?legacy:{};
  const blocked=(code,details)=>({mode:'unsupported',issues:[{code,...details}],dependencies:[],readings:null,model:null});
  if(contract.view!=='normal'||ctx.style==='3d'||ctx.compact===true||['immer','info'].includes(ctx.compact))
    return blocked('unsupported_view',{});
  const conflicts=legacyConflicts(ctx);
  if(conflicts.length) return blocked('unsupported_legacy_combination',{conflicts});
  if(!validPolicy(policy)) return blocked('invalid_time_policy',{});
  if(!record(contract.roles)) return blocked('invalid_role_map',{});
  if(!keysOnly(contract.roles,roleNames)) return blocked('unknown_role',{});
  if(contract.pvReference!==undefined&&!['input','bus-output'].includes(contract.pvReference)) return blocked('invalid_pv_reference',{});
  const states=record(hass?.states)?hass.states:{};
  const deps=new Set(), claims=new Map(), rejected=new Set(), readings={};
  for(const role of roleNames) {
    const spec=own(contract.roles,role)?contract.roles[role]:undefined;
    const valid=validateRole(spec,role);
    if(!valid.ok) {
      rejected.add(role);issues.push({code:'invalid_role_configuration',role});continue;
    }
    for(const sensor of valid.sensors){
      deps.add(sensor.entity);
      for(const identity of ['entity:'+sensor.entity,...(sensor.sourceKey?['source:'+sensor.sourceKey]:[])]) {
        if(!claims.has(identity)) claims.set(identity,[]);
        claims.get(identity).push(role);
      }
    }
  }
  for(const [identity,roles] of claims){
    if(roles.length>1){
      for(const role of roles) rejected.add(role);
      issues.push({code:'duplicate_measurement',identity,roles:[...new Set(roles)].sort()});
    }
  }
  // An absent DC array is a physical declaration, not a substitute for one missing sensor.
  const q=contract.roles.dcPvInput?.kind==='absent',m=contract.roles.mpptOutput?.kind==='absent';
  if(q!==m){
    rejected.add('dcPvInput');rejected.add('mpptOutput');
    issues.push({code:'inconsistent_dc_presence',roles:['dcPvInput','mpptOutput']});
  }
  for(const role of roleNames) readings[role]=rejected.has(role)?invalid():buildReading(own(contract.roles,role)?contract.roles[role]:undefined,role,states,issues);
  const knownGrid=['home','inverter'].includes(contract.gridConnection);
  const acBoundary=knownGrid&&contract.acBoundaryConfirmed===true&&(contract.gridConnection==='home'||(contract.inverterPort==='net-converter-transfer'&&contract.bypassAccounted===true));
  if(!acBoundary) issues.push({code:'ac_boundary_unverified'});
  if(contract.dcBusConfirmed!==true) issues.push({code:'dc_boundary_unverified'});
  const model=hybridReference(readings,{
    validatedAcBoundary:acBoundary,
    validatedDcBoundary:contract.dcBusConfirmed===true,
    validatedMpptBoundary:contract.mpptBoundaryConfirmed===true,
    independentHouse:contract.houseIndependent===true,
    pvReference:contract.pvReference==='bus-output'?'bus-output':'input'
  },policy);
  // The numerical model still exposes known net measurements. For the future
  // four-tile renderer do not route them across an unverified AC topology.
  const unknownLine={valueW:null,direction:'unknown',status:'boundary_unverified'};
  const renderLines={...model.lines,acPv:acBoundary?model.lines.acPv:{...unknownLine},grid:acBoundary?model.lines.grid:{...unknownLine},conversion:acBoundary?model.lines.conversion:{...unknownLine}};
  // Numerische Diagnose bleibt sichtbar, aber U×I-Linien benötigen ausdrücklich
  // eine belegte Zeitbasis sowie eine Alters- und Versatzgrenze. Kein Default.
  for(const [role,key] of [['mpptOutput','dcPv'],['inverterDc','conversion']]){
    if(readings[role].kind!=='voltage_current')continue;
    const m=model.measurements[role];
    if(renderLines[key].valueW!==null&&(m.timing!=='coherent'||!Number.isFinite(policy.maxAgeMs)||!Number.isFinite(policy.maxSkewMs))){
      renderLines[key]={valueW:null,direction:'unknown',status:'time_unverified',quality:'estimated'};
      issues.push({code:'derived_time_unverified',role});
    }
  }
  return {mode:'hybrid',issues,dependencies:[...deps].sort(),readings,model,renderLines};
}
export { hybridSnapshot, legacyConflicts };
