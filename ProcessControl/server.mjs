import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID,createHmac,timingSafeEqual} from "node:crypto";
import {BlockList,isIP} from "node:net";
import {performance} from "node:perf_hooks";
import {makeRun} from "./engine.mjs";
const base=path.dirname(fileURLToPath(import.meta.url)), db=JSON.parse(fs.readFileSync(process.env.PC_DB||"private-db.json","utf8"));
const secret=process.env.PC_SIGNING_KEY, admin=process.env.PC_ADMIN_KEY, trusted=process.env.PC_EDGE_KEY;
if(!secret||secret.length<32)throw Error("PC_SIGNING_KEY must be at least 32 characters");
if(!db.students||!db.traps)throw Error("Private database must contain students and traps");
const origin=process.env.PC_ORIGIN||"https://kayhryu89.github.io", log=process.env.PC_LOG||"process-audit.jsonl";
const sessions=new Map(), records=new Map(), speedSet=[1,5,10,20,50], limit=7200;
const providerRules=Object.entries(JSON.parse(process.env.PC_AGENT_CIDRS||"{}")).map(([name,cidrs])=>{const b=new BlockList();for(const cidr of cidrs){const [ip,n]=cidr.split("/"),v=isIP(ip);if(!v||n===undefined)throw Error("Bad CIDR");b.addSubnet(ip,Number(n),v===6?"ipv6":"ipv4")}return {name,b}});
function eq(a,b){if(!a||!b)return false;const x=Buffer.from(String(a)),y=Buffer.from(String(b));return x.length===y.length&&timingSafeEqual(x,y)}
function classify(req){const ua=String(req.headers["user-agent"]||"");const declared=/ChatGPT-User|Claude-User|Google-Agent|Gemini-User|GoogleOther/i.test(ua);const edge=req.headers["x-pc-agent"];if(trusted&&eq(req.headers["x-pc-edge-key"],trusted)&&["openai","anthropic","google"].includes(edge))return "verified-edge:"+edge;let ip=req.socket.remoteAddress||"";if(ip.startsWith("::ffff:"))ip=ip.slice(7);if(declared&&isIP(ip)){for(const p of providerRules){if(p.b.check(ip,isIP(ip)===6?"ipv6":"ipv4"))return "verified-network:"+p.name}}return declared?"declared-agent":"unverified"}
function audit(s,event,details={}){fs.appendFileSync(log,JSON.stringify({at:new Date().toISOString(),studentId:s.sid,session:s.auditId,runId:s.id,route:s.practice?"practice":"original",reason:s.reason,event,simulationTime:s.run.t,...details})+"\n",{mode:0o600})}
function snap(s,from=0){return {runId:s.id,practice:s.practice,status:s.run.status,settings:s.run.settings,queue:s.run.queue,rows:s.run.rows.slice(Math.max(0,Number.isInteger(from)?from:0))}}
function tick(s){const now=performance.now();if(s.run.status==="running"){s.credit+=Math.max(0,now-s.last)*s.speed/1000;while(s.credit>=1&&s.run.status==="running"){s.run.step();s.credit--}if(s.run.status==="stopped")audit(s,"limit")}s.last=now}
function csv(s,rec){const quote=x=>'"'+String(x).replaceAll('"','""')+'"';const keys=Object.keys(rec.rows[0]);const body="Run_ID,Dataset,"+keys.join(",")+"\n"+rec.rows.map(r=>quote(rec.id)+","+quote(s.practice?"PRACTICE":"PROJECT")+","+keys.map(k=>quote(typeof r[k]==="number"?Number(r[k].toFixed(6)):r[k])).join(",")).join("\n")+"\n";const sig=createHmac("sha256",secret).update(s.sid+"\n"+body).digest("hex");return body+"# HMAC-SHA256,"+sig+"\n"}
function record(s){const rec={id:s.id,rows:s.run.rows.map(r=>({...r}))};records.set(s.token+":"+s.id,rec);return rec}
const mime={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".mjs":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8"};
function send(res,status,data){res.writeHead(status,{"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store"});res.end(JSON.stringify(data))}
const srv=http.createServer(async(req,res)=>{
  const o=req.headers.origin;if(o&&o!==origin&&o!==process.env.PC_LOCAL_ORIGIN){send(res,403,{error:"Origin not allowed"});return}if(o){res.setHeader("Access-Control-Allow-Origin",o);res.setHeader("Vary","Origin")}
  res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization");res.setHeader("X-Content-Type-Options","nosniff");
  if(req.method==="OPTIONS"){res.writeHead(204);res.end();return}
  const u=new URL(req.url,"http://localhost"),route=u.pathname;
  if(req.method==="GET"){const file=route==="/"?"index.html":route.slice(1);if(!["index.html","app.js","config.js","engine.mjs","lab.css"].includes(file)){send(res,404,{error:"Not found"});return}res.writeHead(200,{"Content-Type":mime[path.extname(file)]});res.end(fs.readFileSync(path.join(base,file)));return}
  if(req.method!=="POST"||!route.startsWith("/api/")){send(res,404,{error:"Not found"});return}
  try{
    let raw="";for await(const c of req){raw+=c;if(raw.length>16384)throw Error("Request too large")}const data=JSON.parse(raw||"{}"),cmd=route.slice(5);
    if(cmd==="load"){const sid=String(data.studentId||"");if(!/^\d{6,12}$/.test(sid)||!Object.hasOwn(db.students,sid))throw Error("등록된 학번이 아닙니다.");
      const now=Date.now();for(const [k,s] of sessions)if(now-s.seen>4*3600e3){sessions.delete(k);for(const key of records.keys())if(key.startsWith(k+":"))records.delete(key)}
      if(sessions.size>=300)throw Error("Server busy");
      let reason=classify(req);const teacher=db.students[sid].role==="instructor"&&eq(data.adminKey,admin);
      const practice=reason.startsWith("verified-")||(process.env.PC_ROUTE_DECLARED==="1"&&reason==="declared-agent")||(teacher&&data.practice===true);
      if(teacher&&data.practice===true)reason="instructor-test";
      const p=practice?db.traps[sid]:db.students[sid];if(!p)throw Error("Missing model");
      const s={sid,token:randomUUID(),auditId:randomUUID(),id:randomUUID().slice(0,12),practice,reason,p,run:makeRun(p),last:performance.now(),credit:0,speed:10,seen:now};sessions.set(s.token,s);audit(s,"load");send(res,200,{...snap(s),token:s.token});return}
    const token=String(req.headers.authorization||"").replace(/^Bearer /,""),s=sessions.get(token);if(!s||Date.now()-s.seen>4*3600e3){send(res,401,{error:"Session expired. Reload process."});return}s.seen=Date.now();tick(s);
    if(cmd==="poll"){send(res,200,snap(s,data.from));return}
    if(cmd==="export"){let rec=data.runId&&data.runId!==s.id?records.get(token+":"+data.runId):{id:s.id,rows:s.run.rows};if(!rec)throw Error("Unknown run");audit(s,"export",{exportRun:rec.id});send(res,200,{csv:csv(s,rec)});return}
    if(cmd==="reset"){record(s);audit(s,"reset");s.run=makeRun(s.p);s.id=randomUUID().slice(0,12);s.credit=0;s.last=performance.now();audit(s,"new-run");send(res,200,snap(s));return}
    if(s.run.status==="stopped")throw Error("Reset before another experiment");
    if(cmd==="configure"){s.run.configure(data.values);audit(s,"configure",{values:data.values})}
    else if(cmd==="schedule"){s.run.schedule(data.at,data.key,data.value);audit(s,"schedule",{scheduled:data})}
    else if(cmd==="start"||cmd==="speed"){if(!speedSet.includes(data.speed))throw Error("Invalid speed");s.speed=data.speed;if(cmd==="start"){s.run.status="running";s.credit=0}audit(s,cmd,{speed:s.speed})}
    else if(cmd==="pause"){s.run.status="paused";s.credit=0;audit(s,"pause")}
    else if(cmd==="stop"){s.run.status="stopped";const rec=record(s);audit(s,"stop");send(res,200,{...snap(s,data.from),csv:csv(s,rec)});return}
    else throw Error("Unknown action");
    s.last=performance.now();send(res,200,snap(s,data.from));
  }catch(e){send(res,400,{error:e.message||"Invalid request"})}
});
srv.listen(Number(process.env.PORT||8080),process.env.HOST||"127.0.0.1",()=>console.log("Process Control API listening"));
