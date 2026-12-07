export function makeRun(p, noise=true) {
  const lag=[p.tau1_s,p.tau2_s,p.tau3_s].filter(x=>x>0), delay=Array(p.theta_s).fill(0);
  let seed=p.noise_seed>>>0, x=lag.map(()=>0), t=0, pv=60, prev=60, u=50, I=0, bias=50, D=0, events=[], queue=[];
  let c={mode:"Manual",type:"PI",manual:50,sp:60,dv:0,kc:1,ti:60,td:0};
  let rows=[row("")], status="ready";
  function uniform(){seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed+0.5)/4294967296}
  function row(event,sat=false){return {time_s:t,SP_C:c.sp,PV_C:pv,MV_pct:u,DV_delta_C:c.dv,mode:c.mode,controller:c.type,Kc:c.kc,Tau_I_s:c.ti,Tau_D_s:c.td,saturation:Number(sat),event}}
  function configure(v){
    const n={...c}; for(const k of Object.keys(v)){
      if(k==="mode"){if(!["Manual","Auto"].includes(v[k]))throw Error("Invalid mode")}
      else if(k==="type"){if(!["P","PI","PID"].includes(v[k]))throw Error("Invalid controller")}
      else {const b={manual:[0,100],sp:[20,100],dv:[-20,20],kc:[0,100],ti:[1,3600],td:[0,600]}[k];if(!b||typeof v[k]!=="number"||!Number.isFinite(v[k])||v[k]<b[0]||v[k]>b[1])throw Error("Invalid "+k)}
      n[k]=v[k];
    }
    const changed=Object.keys(n).filter(k=>n[k]!==c[k]);if(!changed.length)return;
    if(n.mode==="Auto"&&(c.mode!=="Auto"||["type","kc","ti","td"].some(k=>changed.includes(k)))){
      const e=n.sp-pv;D=0;prev=pv;
      if(n.type==="P"){bias=u-n.kc*e;I=0}else{bias=50;I=u-bias-n.kc*e}
    }
    if(n.mode==="Manual"&&c.mode==="Auto"&&!changed.includes("manual"))n.manual=u;
    c=n;events.push("t="+t+" "+changed.map(k=>k+"="+n[k]).join(";"));
  }
  function schedule(at,key,value){if(!Number.isInteger(at)||at<t||at>=7200||!["manual","sp","dv"].includes(key))throw Error("Invalid scheduled step");const b={manual:[0,100],sp:[20,100],dv:[-20,20]}[key];if(!Number.isFinite(value)||value<b[0]||value>b[1])throw Error("Invalid step value");queue=queue.filter(q=>q.at!==at||q.key!==key);queue.push({at,key,value});queue.sort((a,b)=>a.at-b.at);events.push("Scheduled "+key+"="+value+" at "+at)}
  function step(){
    if(t>=7200){status="stopped";return}
    while(queue.length&&queue[0].at===t){const q=queue.shift();configure({[q.key]:q.value})}
    let sat=false;
    if(c.mode==="Manual"){u=c.manual;D=0}
    else {const e=c.sp-pv;const tf=Math.max(1,c.td/10);D=(tf*D+(pv-prev))/(tf+1);const raw=bias+c.kc*e+(c.type==="P"?0:I)-(c.type==="PID"?c.kc*c.td*D:0);u=Math.max(0,Math.min(100,raw));sat=raw!==u;if(c.type!=="P"&&(!sat||(raw>100&&e<0)||(raw<0&&e>0)))I+=c.kc*e/c.ti}
    prev=pv;
    const du=u-50, delayed=delay.length?(delay.push(du),delay.shift()):du, input=p.Kp_C_per_pct*delayed+0.7*c.dv;
    function f(z){return z.map((v,i)=>((i?z[i-1]:input)-v)/lag[i])}
    const a=f(x),b=f(x.map((v,i)=>v+a[i]/2)),d=f(x.map((v,i)=>v+b[i]/2)),e=f(x.map((v,i)=>v+d[i]));
    x=x.map((v,i)=>v+(a[i]+2*b[i]+2*d[i]+e[i])/6);
    t++;pv=60+x[x.length-1]+(noise?0.05*Math.sqrt(-2*Math.log(uniform()))*Math.cos(2*Math.PI*uniform()):0);
    rows.push(row(events.join(" | "),sat));events=[];
    if(t>=7200)status="stopped";
  }
  return {configure,schedule,step,get t(){return t},get rows(){return rows},get settings(){return {...c}},get status(){return status},set status(v){status=v},get queue(){return queue.map(q=>({...q}))}};
}
