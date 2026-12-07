// Browser-local fixed process lookup. Hashing avoids listing raw IDs, not authentication or secrecy.
const enc=new TextEncoder();
export async function lookupKey(id){const base=await crypto.subtle.importKey("raw",enc.encode(id),"PBKDF2",false,["deriveBits"]);const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt:enc.encode("ProcessControl2026:lookup:v1"),iterations:120000},base,128);return Array.from(new Uint8Array(bits),b=>b.toString(16).padStart(2,"0")).join("")}
export function isDeclaredAgent(ua){return /ChatGPT-User|Claude-User|Google-Agent|Gemini-User|GoogleOther/i.test(String(ua||""))}
export function decodeModel(a){const [Kp_C_per_pct,tau1_s,tau2_s,tau3_s,theta_s,noise_seed]=a;return {Kp_C_per_pct,tau1_s,tau2_s,tau3_s,theta_s,noise_seed}}
let cache;
export async function loadModel(id,practice=false){if(!cache){cache=fetch(new URL("./process-db.json",import.meta.url)).then(r=>{if(!r.ok)throw Error("공정 DB를 불러오지 못했습니다. 페이지를 새로고침하세요.");return r.json()}).catch(e=>{cache=null;throw e})}const [data,key]=await Promise.all([cache,lookupKey(id)]);return Object.hasOwn(data,key)?decodeModel(data[key][practice?1:0]):null}
