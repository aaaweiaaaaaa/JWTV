if(!customElements.get("jw-editor"))customElements.define("jw-editor",class extends HTMLElement{
 connectedCallback(){
 if(this.ready)return;
 if(!this.querySelector("textarea")){requestAnimationFrame(()=>{if(this.isConnected)this.connectedCallback()});return}
 this.ready=true;
 const $=s=>this.querySelector(s),el=id=>$("#"+id+"-jw");
 const login=el("login"),panel=$("section"),form=el("edit"),list=el("files"),slug=el("slug"),body=$("textarea"),status=$("[role=status]"),fields=$("fieldset");
 const mapping={title:"title",category:"program",series:"guest",description:"desc",image:"image",sourceLink:"link"};
 let path="",sha="",head="",busy=false;
 const msg=s=>{status.textContent=s};
 async function request(action,values={}){
 const r=await fetch("/api/editor",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,...values}),signal:AbortSignal.timeout(30000)});
 const d=await r.json();
 if(r.status===401){login.hidden=false;panel.hidden=true}
 if(!r.ok)throw Error(d.error||"编辑服务暂不可用。");
 return d;
 }
 async function run(fn){
 if(busy)return;
 busy=true;this.querySelectorAll("button").forEach(b=>b.disabled=true);
 try{await fn()}catch(e){msg(e.message||"请求失败。");status.scrollIntoView({block:"nearest"})}
 finally{busy=false;this.querySelectorAll("button").forEach(b=>b.disabled=false)}
 }
 async function load(){
 const {files}=await request("list");
 list.replaceChildren(...files.sort((a,b)=>Number(b.startsWith("posts/"))-Number(a.startsWith("posts/"))).map(f=>new Option(f,f)));
 panel.hidden=false;login.hidden=true;msg("选择访谈、人物资料或关于页面。");
 }
 login.onsubmit=e=>{e.preventDefault();run(async()=>{
 await request("login",{email:$("input[type=email]").value.trim(),password:$("input[type=password]").value});
 login.reset();await load()
 })};
 el("logout").onclick=()=>run(async()=>{await request("logout");form.reset();form.hidden=panel.hidden=true;login.hidden=false;msg("已退出。")});
 function show(file,raw,version){
 form.reset();path=file;sha=version;head="";const post=!file||file.startsWith("posts/");
 fields.hidden=fields.disabled=!post;
 slug.readOnly=!!file;slug.value=file?file.split("/").pop().slice(0,-3):"";
 if(post){
 const parts=raw.replace(/\r/g,"").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
 if(!parts)throw Error("请在 Pages CMS 编辑此文件。");
 head=parts[1];body.value=parts[2];
 for(const [key,id] of Object.entries(mapping)){
 let v=head.match(new RegExp("^"+key+": *(.*)$","m"))?.[1]||"";
 if(v.startsWith('"'))v=JSON.parse(v);
 el(id).value=v.replace(/^'|'$/g,"");
 }
 }else body.value=raw;
 form.hidden=false;msg(file||"新增访谈");
 }
 el("open").onclick=()=>run(async()=>{const f=list.value;const d=await request("read",{path:f});show(f,d.content,d.sha)});
 el("new").onclick=()=>show("","---\npublished: "+new Date().toISOString().slice(0,10)+"\ncategory: 罗永浩的十字路口\ntags: [知识]\ndraft: false\ncomment: true\n---\n\n## 访谈内容整理\n\n\n## 技术与商业知识\n\n1. **概念**　说明\n","");
 form.onsubmit=e=>{e.preventDefault();run(async()=>{
 const dest=path||"posts/"+slug.value+".md";
 let content=body.value;
 if(!fields.disabled){
 let meta=head;
 function set(k,v){
 const re=new RegExp("^"+k+":.*$","m");
 meta=re.test(meta)?meta.replace(re,()=>k+": "+v):meta+"\n"+k+": "+v;
 }
 for(const [key,id] of Object.entries(mapping))set(key,JSON.stringify(el(id).value.trim()));
 set("updated",new Date().toISOString().slice(0,10));
 content="---\n"+meta+"\n---\n"+content;
 }
 const d=await request("save",{path:dest,content,sha});
 if(!path)list.add(new Option(dest,dest));
 list.value=path=dest;sha=d.sha;slug.readOnly=true;
 msg("已提交 "+dest+"，Cloudflare 构建成功后生效。");status.scrollIntoView({block:"nearest"})
 })};
 run(load);
 }
});