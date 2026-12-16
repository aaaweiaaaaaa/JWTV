const base="https://api.github.com/repos/aaaweiaaaaaa/JWTV";
const enc=new TextEncoder();
const cookie="__Host-jweditor";
const send=(data,status=200,session)=>Response.json(data,{status,headers:{
 "Cache-Control":"no-store",
 ...(session===undefined?{}:{"Set-Cookie":cookie+"="+session+"; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age="+(session?3600:0)})
}});
function valid(path){
 return /^(?:posts\/[a-z0-9-]+|people\/(?:sunxue|lex-fridman|whynottv|luoyonghao|xiaojun)\/[a-z0-9-]+|spec\/about)\.md$/.test(path);
}
async function mac(key,value){
 return new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode(value)));
}
async function verify(key,value,signature){
 return crypto.subtle.verify("HMAC",key,signature,enc.encode(value));
}
function b64(bytes){
 let s="";
 for(let i=0;i<bytes.length;i+=4096)s+=String.fromCharCode(...bytes.slice(i,i+4096));
 return btoa(s);
}
export async function editor(req,env){
 if(req.method!=="POST" || req.headers.get("Origin")!=="https://weige.cloud" || new URL(req.url).origin!=="https://weige.cloud" || req.headers.get("Content-Type")!=="application/json")return send({error:"请从本站操作。"},403);
 try{
 const size=Number(req.headers.get("content-length"));
 if(!size||size>180000)return send({error:"请求大小有误。"},413);
 const {action,email,password,path,content,sha}=await req.json();
 if(action==="logout")return send({ok:true},200,"");
 if(!env.JW_ADMIN_PASSWORD || !env.JW_CONTENT_TOKEN)return send({error:"站内编辑尚未启用，请使用下方 Pages CMS。"},503);
 const key=await crypto.subtle.importKey("raw",enc.encode(env.JW_CONTENT_TOKEN+"|"+env.JW_ADMIN_PASSWORD),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
 if(action==="login"){
 if(!(await env.STUDIO_RATE.limit({key:"login-"+req.headers.get("CF-Connecting-IP")})).success)return send({error:"尝试过多，稍后再试。"},429);
 if(typeof password!=="string"||password.length>256||!(await verify(key,"password:"+password,await mac(key,"password:"+env.JW_ADMIN_PASSWORD)))||email!=="2205823486@qq.com")return send({error:"邮箱或密码错误。"},401);
 const exp=String(Date.now()+3600000);
 return send({ok:true},200,exp+"."+b64(await mac(key,"login:"+exp)));
 }
 const match=req.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-jweditor=(\d+)\.([A-Za-z0-9+/=]+)/);
 if(!match || Number(match[1])<=Date.now()||!(await verify(key,"login:"+match[1],Uint8Array.from(atob(match[2]),c=>c.charCodeAt(0)))))return send({error:"请登录后继续。"},401);
 const github=(uri,opts={})=>fetch(base+uri,{...opts,redirect:"error",headers:{"Authorization":"Bearer "+env.JW_CONTENT_TOKEN,"User-Agent":"JWTV-editor","Accept":"application/vnd.github+json","Content-Type":"application/json","Cache-Control":"no-cache"}});
 if(action==="list"){
 const r=await github("/git/trees/main?recursive=1");
 if(!r.ok)return send({error:"无法读取仓库，请检查仓库授权。"},502);
 const files=(await r.json()).tree.map(t=>t.path).filter(p=>p.startsWith("src/content/")).map(p=>p.slice(12)).filter(valid);
 return send({files});
 }
 if(typeof path!=="string"||path.length>140||!valid(path))return send({error:"请使用小写英文、数字或短横线命名。"},400);
 const uri="/contents/src/content/"+path;
 if(action==="read"){
 const r=await github(uri+"?ref=main");
 if(!r.ok)return send({error:"读取失败，请刷新重试。"},502);
 const d=await r.json();
 return send({sha:d.sha,content:new TextDecoder().decode(Uint8Array.from(atob(d.content),c=>c.charCodeAt(0)))});
 }
 if(action!=="save"||typeof content!=="string"||!content.trim()||content.length>75000|| (sha&&!/^[a-f0-9]{40}$/.test(sha)) || (path!=="spec/about.md"&&!/^---\n[\s\S]+?\n---\n/.test(content)))return send({error:"请检查 Markdown 内容和文件头。"},400);
 const r=await github(uri,{method:"PUT",body:JSON.stringify({message:"docs: update "+path,branch:"main",content:b64(enc.encode(content)),...(sha?{sha}:{})})});
 if(!r.ok)return send({error:[409,422].includes(r.status)?"同名文件已存在或内容已改变，请先复制修改，再重新打开。":"保存失败，请检查仓库写入权限。"},r.status===409?409:400);
 return send({sha:(await r.json()).content.sha});
 }catch{return send({error:"操作失败，请稍后重试。"},400)}
}
