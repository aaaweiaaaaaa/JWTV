// Keep input validation and local extraction on the visitor's device.
function publicUrl(raw) {
	if (!raw) return "";
	let url;
	try { url = new URL(raw); } catch {}
	if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password ||
		!url.hostname.includes(".") || /(?:^|\.)localhost$|\.(local|internal)$|^\d+\.\d+\.\d+\.\d+$/i.test(url.hostname) ||
		/[?&](?:access_token|token|api_key|key|signature|password|x-amz-signature)=/i.test(url.search)) {
		throw new Error("请输入公开的 http 或 https 链接，移除密码、令牌等私密参数。");
	}
	url.hash = "";
	return url.href;
}

function videoId(value) {
	try {
		const u = new URL(value);
		return /(^|\.)bilibili\.com$/i.test(u.hostname)
			? u.pathname.match(/^\/video\/(BV[a-zA-Z0-9]+)\/?$/)?.[1] : null;
	} catch { return null; }
}

function matchNote(link, notes) {
	if (!link) return;
	const url = new URL(link);
	const id = videoId(link);
	return notes.find(note =>
		((url.origin === location.origin || url.hostname === "weige.cloud") &&
			url.pathname.replace(/\/$/, "") === new URL(note.link, location.origin).pathname.replace(/\/$/, "")) ||
		(id && note.videos.some(v => videoId(v) === id)));
}

function extract(text) {
	// Rank sentences with word frequency, retaining source order and spreading
	// selections across the document. Nothing is sent to an outside service.
	const sentences = [...new Set(text.replace(/\r/g, "").replace(/^WEBVTT.*$|^.*-->.*$|^\d+$/gm, "")
		.replace(/^#+ .*$/gm, "").replace(/^[\s]*[-*] +/gm, "").replace(/\*\*/g, "")
		.replace(/：\n+/g, "：").split(/\n+|(?<=[。？！!?])|(?<=\.)\s+/)
		.map(s => s.trim()).filter(s => s.length >= 8))];
	if (!sentences.length) return text.trim() ? [text.trim().slice(0,300)] : [];
	const freq = new Map();
	const rows = sentences.map(sentence => {
		const words = [...new Set(sentence.toLowerCase().match(/[\u3400-\u9fff]{2}|[a-z]{3,}/g) || [])];
		for (const w of words) freq.set(w, 1 + (freq.get(w) || 0));
		return { sentence, words };
	});
	const count = Math.min(rows.length, 5);
	const points = [];
	for (let i = 0; i < count; i++) {
		const group = rows.slice(Math.floor(i*rows.length/count), Math.floor((i+1)*rows.length/count));
		let best = "", high = -1;
		for (const {sentence,words} of group) {
			const score = words.reduce((sum,w) => sum + Math.log(1 + freq.get(w)), 0) /
				Math.sqrt(1 + sentence.length) + (sentence.includes("：") ? .7 : 0);
			if (score > high) { best = sentence; high = score; }
		}
		points.push(best.length > 320 ? best.slice(0, 319) + "…" : best);
	}
	return points;
}


const bytes = s => new TextEncoder().encode(s).length;
const limit = (s,b) => new TextDecoder().decode(new TextEncoder().encode(s).slice(0,b)).replace(/�$/,"");
async function api(path,params) {
	const r=await fetch("/api/"+path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(params),signal:AbortSignal.timeout(path==="source"?28000:85000)});
	const data=await r.json();
	if(!r.ok)throw Error(data.error || "暂时无法读取，请稍后重试。");
	return data;
}
function tag(name,text,cls) {
	const el=document.createElement(name);
	if(text)el.textContent=text;
	if(cls)el.className=cls;
	return el;
}
function setup(root) {
	const $=s=>root.querySelector(s), all=s=>[...root.querySelectorAll(s)];
	const notes=JSON.parse(root.dataset.notes), sources=[], files=[];
	const url=$("#url-entry"), input=$("[data-ask] textarea"), extra=$("[data-supplement] textarea");
	const info=$("[data-info]"), status=$("[data-progress]"), report=$("[data-report]"), messages=$("[data-messages]");
	const mode=$("select"), thread=$("[data-thread]"), exporter=$("[data-download]");
	let active=null, format="pdf", generation=0, serial=0, previous=null, pending=false, exporting=false;
	const selected=()=>sources.filter(s=>s.enabled);
	function tab(name){
		all(".pane").forEach(p=>p.classList.toggle("active",p.classList.contains(name)));
		all("[data-tab]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.tab===name)));
	}
	tab("sources");
	all("[data-tab]").forEach(b=>b.onclick=()=>tab(b.dataset.tab));
	function update(){
		$("[data-num]").textContent=selected().length+" 个来源";
		$("[data-total]").textContent=selected().length+" / "+sources.length;
		$("[data-guide]").textContent=selected().length?selected().map(s=>s.title+" · "+s.kind).join("、"):"添加链接或选择一篇访谈，写下你想了解的问题。可以继续追问，也可以直接指定文档格式。";
	}
	function list(){
		const area=$("[data-list]");area.replaceChildren();
		for(const s of sources){
			const row=tag("div"),check=tag("input"),item=tag("div"),title=tag(s.link?"a":"span",s.title),del=tag("button","×");
			check.type="checkbox";check.checked=s.enabled;check.ariaLabel="选中 "+s.title;
			check.onchange=()=>{s.enabled=check.checked;previous=null;update();};
			if(s.link){title.href=s.link;title.target="_blank";title.rel="noopener noreferrer";}
			item.append(title,tag("small",s.kind+(s.clipped?" · 已截取":"")));
			del.ariaLabel="移除 "+s.title;
			del.onclick=()=>{sources.splice(sources.indexOf(s),1);previous=null;list();};
			row.append(check,item,del);area.append(row);
		}
		update();
	}
	function add(s) {
		if(sources.length>=6) {info.textContent="一次可放入 6 个来源，请先移除不需要的资料。";return false;}
		if(s.link && sources.some(x=>x.link===s.link)) {info.textContent="该来源已添加。";return false;}
		s.enabled=true;s.id=++serial;sources.push(s);previous=null;list();
		info.textContent=s.partial?"当前"+s.kind+"。请补充字幕或正文，或使用 Perplexity 打开原链接。":"已添加，前往「提问」写下需求。";
		return true;
	}
	function fromNote(n,link){
		add({link:link || new URL(n.link,location.origin).href,title:n.person+" · "+n.program,kind:"站内整理稿",
			text:n.summary+"\n"+n.text+"\n知识点："+n.terms.join("、")});
	}
	const post=new URL(location.href).searchParams.get("post");
	const match=post && notes.find(n=>n.link==="/posts/"+post+"/");
	if(match){fromNote(match);tab("chat");}
	all("[data-note]").forEach(b=>b.onclick=()=>fromNote(notes[Number(b.dataset.note)]));
	$("[data-reset]").onclick=()=>{
		sources.length=0;previous=null;url.value=extra.value=info.textContent="";list();serial++;
	};
	$("[data-add]").onsubmit=async e=>{
		e.preventDefault();
		let link;
		try {
			const entered=url.value.trim();
			link=publicUrl(entered.match(/https?:\/\/[^\s，。]+/)?.[0]||entered);
			if(!link) throw Error("请填写一个公开链接。");
		} catch(err){info.textContent=err.message;return;}
		const n=matchNote(link,notes);
		if(n){fromNote(n,link);url.value="";return;}
		const s={link,title:new URL(link).hostname,kind:"读取中…",loading:true,text:""};
		if(!add(s))return;
		url.value="";info.textContent="正在查找公开字幕或正文…";
		let data;
		try {data=await api("source",{url:link});}catch{}
		if(!sources.includes(s))return;
		if(!data?.title) data={title:new URL(link).hostname,kind:"仅链接",partial:true,text:""};
		Object.assign(s,data,{loading:false});
		info.textContent=s.partial?"当前"+s.kind+(s.text?"，可据此拟提纲。分析视频内容请补充字幕。":"，请补充文稿或使用 Perplexity。"):"已读入 "+s.text.length.toLocaleString()+" 个字符。";
		list();
	};
	const fileInput=$("[type=file]");
	fileInput.onchange=async()=>{
		const f=fileInput.files[0];if(!f)return;
		if(f.size>500000){info.textContent="文件需小于 500 KB。";fileInput.value="";return;}
		const text=await f.text();
		extra.value=text.slice(0,50000);
		info.textContent=text.length>50000?"已截取前 50,000 字符，请确认后加入。":"文件已载入，确认后点击加入来源。";
	};
	$("[data-attach]").onclick=()=>{
		const text=extra.value.trim().replace(/^WEBVTT.*$|^.*-->.*$|^\d+\s*$/gm,"").replace(/\n{2,}/g,"\n");
		if(!text.trim()){info.textContent="请粘贴正文或上传字幕文件。";return;}
		if(add({title:fileInput.files[0]?.name || "补充文稿 "+(sources.length+1),text,kind:"用户提供"})){
			extra.value=fileInput.value="";$("[data-supplement]").open=false;
		}
	};
	function syncFormat(next){
		format=next;
		all("[data-format]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.format===format)));
		exporter.firstChild.textContent="下载 "+(format==="docx"?"Word":format.toUpperCase())+" ";
	}
	all("[data-format]").forEach(b=>b.onclick=()=>syncFormat(b.dataset.format));
	function activate(f){
		active=f;
		exporter.disabled=!active||exporting;
		$("[data-edit]").disabled=$("[data-copy]").disabled=!active;
		$("[data-filecount]").textContent=files.length;
		const history=$("[data-files]");history.replaceChildren();
		for(const item of files){
			const b=tag("button",item.title);b.setAttribute("aria-pressed",String(item===active));
			b.onclick=()=>{activate(item);item.node.scrollIntoView({block:"nearest"});};
			history.append(b);
		}
		report.textContent=f?f.kind+" · "+f.answer.length.toLocaleString()+" 字符，已可下载。":"生成回答后即可下载，文件会附上来源和你的问题。";
	}
	function present(question,answer,kind,refs){
		const node=tag("article"),body=tag("div",answer,"answer"),open=tag("button","查看成果与下载 ↗");
		const title=(refs[0]?.title||"访谈笔记").slice(0,20)+" · "+question.slice(0,18);
		const f={title,question,answer,kind,node,body,sources:refs.length?refs.map((s,i)=>"["+(i+1)+"] "+s.title+" · "+s.kind+(s.link?" "+s.link:"")):["手动导入"]};
		open.onclick=()=>{activate(f);tab("studio");};
		node.append(tag("p",question,"question"),tag("small",kind),body,open);
		refs.forEach((s,i)=>node.append(tag("small","["+(i+1)+"] "+s.title+" · "+s.kind)));
		messages.append(node);files.unshift(f);
		$(".lead").hidden=$(".prompts").hidden=$("[data-guide]").hidden=true;
		activate(f);tab("chat");thread.scrollTop=node.offsetTop-messages.offsetTop;
		status.textContent="已生成，可到「成果」编辑或下载。";
	}
	exporter.onclick=async()=>{
		if(!active||exporting)return;
		exporting=exporter.disabled=true;report.textContent="正在排版…";
		try {const {download}=await import("/studio-export.js?v=2");const name=await download(active,format);report.textContent="已请求下载 "+name;}
		catch {report.textContent="生成失败，请换一种格式或复制正文。";}
		finally{exporting=false;exporter.disabled=!active;}
	};
	$("[data-copy]").onclick=async()=>{
		try{await navigator.clipboard.writeText(active.answer);report.textContent="已复制正文";}
		catch{report.textContent="请在编辑窗口手动复制。";}
	};
	const dialog=$("dialog"),edit=$("dialog textarea");
	let editing;
	$("[data-edit]").onclick=()=>{editing=active;edit.value=active.answer;dialog.returnValue="";dialog.showModal();};
	dialog.onclose=()=>{
		if(dialog.returnValue==="ok"&&edit.value.trim()){
			editing.answer=edit.value.trim();editing.body.textContent=editing.answer;activate(editing);
		}
	};
	const imported=$("[data-import] textarea");
	$("[data-import] button").onclick=()=>{
		if(!imported.value.trim()){imported.focus();return;}
		present(input.value.trim()||"导入回答",imported.value.trim(),"Perplexity · 手动导入",selected());
		imported.value="";$("[data-import]").open=false;
	};

	all(".prompts button").forEach(b=>b.onclick=()=>{input.value=b.textContent;input.focus();});
	mode.onchange=()=>{$("[data-privacy]").textContent={
		cloud:"智能分析将选中的文字和问题提交到 Cloudflare AI。请勿上传隐私信息。",
		local:"本地按词频摘取原句，不会联网回答自由提问。",
		perplexity:"仅将问题和公开链接发送至 Perplexity 网页，回答可在成果栏手动导入。"
	}[mode.value];};
	const submit=$("[data-ask] button");
	$("[data-clear]").onclick=()=>{
		generation++;pending=submit.disabled=false;
		messages.replaceChildren();previous=null;
		status.textContent=input.value="";
		$(".lead").hidden=$(".prompts").hidden=$("[data-guide]").hidden=false;
	};
	input.onkeydown=e=>{
		if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();$("[data-ask]").requestSubmit();}
	};
	$("[data-ask]").onsubmit=async e=>{
		e.preventDefault();if(pending)return;
		const refs=selected().map(s=>({...s}));
		const q=input.value.trim()||(mode.value==="local"?"摘取关键原句":"");
		if(!refs.length){status.textContent="请先在「来源」添加内容。";info.textContent=status.textContent;tab("sources");return;}
		if(!q){status.textContent="请输入想了解的问题或具体需求。";input.focus();return;}
		const requested=q.match(/pdf|word|docx|markdown|\.md\b|txt|纯文本/i)?.[0].toLowerCase();
		if(requested)syncFormat(({word:"docx",markdown:"md",".md":"md","纯文本":"txt"})[requested]||requested);
		if(mode.value==="perplexity"){
			const urls=refs.map(s=>s.link).filter(Boolean);
			if(!urls.length){status.textContent="请添加公开链接，粘贴的文字不会发送给 Perplexity。";return;}
			window.open("https://www.perplexity.ai/search?q="+encodeURIComponent(q+"\n请只基于可读取的资料作答，读不到字幕时注明。\n"+urls.join("\n")),"_blank","noopener,noreferrer");
			tab("studio");$("[data-import]").open=true;imported.focus();return;
		}
		if(refs.some(s=>s.loading)){status.textContent="请等待链接读取完成。";return;}
		const metadataOnly=refs.every(s=>s.partial);
		if(!refs.some(s=>s.text.trim()&&(!s.partial||mode.value==="cloud"))){
			status.textContent="当前仅有链接或简介，请先补充正文、字幕，或切换到 Perplexity 网页。";
			info.textContent=status.textContent;tab("sources");$("[data-supplement]").open=true;extra.focus();return;
		}
		if(mode.value==="local"){
			const text=refs.filter(s=>!s.partial).map(s=>s.title+"\n"+extract(s.text).map((p,i)=>(i+1)+". "+p).join("\n")).join("\n\n");
			present(q,text,"本地原句摘录",refs.filter(s=>!s.partial));input.value="";return;
		}
		const thisTurn=++generation;
		pending=submit.disabled=true;
		status.textContent=metadataOnly?"仅依据标题、作者或简介整理，未获取字幕。":"正在分析，请稍候…";
		let clipped=refs.some(s=>s.clipped);
		const key=refs.map(s=>s.id).join(",");
		const context=previous?.key===key ? limit("上轮对话："+previous.question+"\n"+previous.answer,1550) : "";
		const share=Math.floor((11500-bytes(context))/refs.length);
		const material=refs.map((s,i)=>{
			const header="["+(i+1)+"] "+limit(s.title,180)+" · "+s.kind+"\n";
			const body=s.text.replace(/\s+/g," ").trim();
			if(bytes(header+body)<=share)return header+body;
			clipped=true;
			const segments=Array.from(body);
			const width=Math.floor((share-bytes(header)-50)/4);
			return header+"节选："+[0,.33,.66,1].map(p=>{
				const j=Math.floor(Math.max(0,segments.length-Math.ceil(width/3))*p);
				return limit(segments.slice(j,j+width).join(""),width);
			}).join("…");
		}).join("\n\n")+"\n"+context;
		try{
			const data=await api("digest",{question:q,material});
			if(generation!==thisTurn)return;
			if(!data.answer)throw Error("没有读到回答，请重试。");
			previous={key,question:q,answer:data.answer};
			present(q,data.answer,"Cloudflare AI"+(metadataOnly?" · 仅依据视频信息，未读取字幕":"")+(clipped?" · 基于节选":"")+" · 请核对原文",refs);
			if(input.value.trim()===q)input.value="";
		}catch(err){
			if(generation===thisTurn)status.textContent=/[\u4e00-\u9fff]/.test(err.message)?err.message:"请求失败，可改用本地摘录或 Perplexity。";
		}finally{if(generation===thisTurn)pending=submit.disabled=false;}
	};
	list();
}
if (!customElements.get("jw-digest")) {
	customElements.define("jw-digest",class extends HTMLElement {
		connectedCallback(){
			if(this.ready)return;
			if(!this.querySelector("dialog")){requestAnimationFrame(()=>{if(this.isConnected)this.connectedCallback();});return;}
			this.ready=true;
			setup(this);
		}
	});
}
