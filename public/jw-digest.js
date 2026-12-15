// Shared by the local reader and the optional server adapter.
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

function localDigest(link, pasted, notes) {
	const note = !pasted && matchNote(link, notes);
	if (!note && !pasted) return null;
	const points = extract(pasted || note.text);
	return {
		title: note ? note.title : "原文摘录",
		kind: note ? "本站笔记" : "粘贴文本",
		summary: note ? note.summary : "按词频和段落位置摘录，保留原文顺序。",
		points,
		terms: note ? note.terms : [],
		source: link,
		reference: note ? new URL(note.link, location.origin).href : "",
		disclaimer: note ? "根据本站整理稿摘录，可能涉及多期节目，未直接解析视频。" : "",
	};
}

function formatNote(result, markdown) {
	const block = (name, value) => value ? (markdown ? "## " : "") + name + "\n\n" + value : "";
	const {title,kind,summary,points,terms,source,reference,disclaimer,answer} = result;
	const clean = s => markdown ? s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/!\[/g,"\\![").replace(/\]\(/g,"]\\(") : s;
	return [
		(markdown ? "# " : "") + clean(title), "JW的播客整理 · " + kind,
		clean(summary || ""), block("关键摘录", (points || []).map((s,i) => (i+1) + ". " + clean(s)).join("\n\n")),
		block("知识点", (terms || []).map(clean).join(" · ")), clean(answer || ""),
		disclaimer, source && "来源　" + source, reference && reference !== source && "站内笔记　" + reference
	].filter(Boolean).join("\n\n") + "\n";
}

// Loaded once from the shared layout, also works after Swup replaces the page.
if (!customElements.get("jw-digest")) {
	customElements.define("jw-digest", class extends HTMLElement {
		connectedCallback() {
			if (this.ready) return;
			const $ = selector => this.querySelector(selector);
			// The module runs after HTML parsing. On client-side navigation
			// wait for the whole custom element to have been attached.
			if (!$("form")) { requestAnimationFrame(() => { if (this.isConnected) this.connectedCallback(); }); return; }
			this.ready = true;
			const notes = JSON.parse(this.dataset.notes);
			const field = $("#jw-url"), input = $("#jw-text"), response = $("details textarea");
			const status = $("[role=status]"), output = $("[data-output]"), saved = $("[data-save]");
			const actions = this.querySelectorAll("[data-action]");
			let current, version = 0;
			const show = (result, focus = true) => {
				current = result;
				saved.textContent = status.textContent = "";
				output.replaceChildren();
				function add(tag, value) {
					const node = document.createElement(tag);
					node.textContent = value;
					output.append(node);
					return node;
				}
				add("h3", result.title);
				if (result.summary) add("p", result.summary);
				if (result.points?.length) {
					add("h4", "关键摘录");
					const list = add("ol", "");
					for (const point of result.points) {
						const li = document.createElement("li");
						li.textContent = point;
						list.append(li);
					}
				}
				if (result.terms?.length) {
					add("h4", "知识点");
					add("p", result.terms.join("　·　"));
				}
				if (result.answer) add("div", result.answer);
				if (result.disclaimer) add("p", result.disclaimer);
				const sourceLink = (href,label) => {
					const a = add("a", label + " ↗");
					a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
				};
				if (result.source) sourceLink(result.source, "查看来源");
				if (result.reference && result.reference !== result.source) sourceLink(result.reference, "阅读站内笔记");
				$("[data-kind]").textContent = result.kind;
				$(".preview strong").textContent = result.title;
				$("[data-count]").textContent = formatNote(result,false).trim().length.toLocaleString() + " 字符";
				actions.forEach(button => button.disabled = false);
				if (focus && matchMedia("(max-width:700px)").matches) {
					output.focus({preventScroll:true});
					output.scrollIntoView({block:"start"});
				}
			};
			function reset() {
				version++;
				if (!current) return;
				current = null;
				output.textContent = "准备好后，点击「提炼要点」或导入回答。";
				status.textContent = saved.textContent = "";
				$("[data-kind]").textContent = "等待提炼";
				$(".preview strong").textContent = "等待生成";
				$("[data-count]").textContent = "生成后即可保存";
				actions.forEach(b => b.disabled = true);
			}
			this.addEventListener("input", event => {
				reset();
				status.textContent = "";
				if (event.target === field && input.value.trim()) {
					status.textContent = "将优先摘录粘贴的文字，链接仅作为来源。";
				}
			});
			const link = () => publicUrl(field.value.trim());
			const sample = $("[data-sample]");
			function useSample(focus) {
				reset();
				input.value = response.value = "";
				field.value = new URL(sample.dataset.sample,location.origin).href;
				const result = localDigest(field.value,"",notes);
				if (result) show({...result,kind:"站内示例"}, focus);
			}
			sample?.addEventListener("click", () => useSample(true));
			if (sample && !field.value && !input.value) {
				const url = new URL(sample.dataset.sample,location.origin).href;
				const result = localDigest(url,"",notes);
				if (result) show({...result,kind:"站内示例"}, false);
			}
			$("form").addEventListener("submit", async event => {
				event.preventDefault();
				reset();
				try {
					const url = link(), text = input.value.trim();
					if (!url && !text) throw new Error("请填写链接或粘贴正文。");
					const local = localDigest(url,text,notes);
					if (local) return show(local);
					// Only opt in with a same-origin API endpoint set at build time.
					if (this.dataset.api === "/api/digest") {
						const seq = version;
						status.textContent = "正在读取公开页面…";
						const res = await fetch("/api/digest", {method:"POST", headers:{"Content-Type":"application/json"},
							body:JSON.stringify({url}),signal:AbortSignal.timeout(60000)});
						const data = await res.json();
						if (seq !== version) return;
						if (res.ok && typeof data.answer === "string" && data.answer.trim()) {
							return show({kind:"Perplexity", title:"链接分析", source:url, answer:data.answer,
								disclaimer:"基于可读取的网页文字，未转录音视频。"});
						}
					}
					status.textContent = "本站未收录此链接。请用下方 Perplexity 打开并导入回答，或粘贴文章正文、视频字幕再提炼。";
				} catch (e) {
					status.textContent = e.message.startsWith("请") ? e.message : "暂时无法分析，请粘贴正文或字幕重试。";
				}
			});
			$("[data-open]").addEventListener("click", () => {
				try {
					const url = link();
					if (!url) throw new Error("请先填写公开链接。");
					const prompt = "请用中文提炼以下链接的主题、核心观点、案例和方法，并标明依据。若无法读取正文或视频字幕，请说明限制，不要推测内容。\n" + url;
					window.open("https://www.perplexity.ai/search?q=" + encodeURIComponent(prompt),"_blank","noopener,noreferrer");
					$("details").open = true;
					status.textContent = "请把新窗口中的回答粘贴到下方，再点「导入回答」。";
				} catch (e) { status.textContent = e.message; }
			});
			$("[data-import]").addEventListener("click", () => {
				try {
					const answer = response.value.trim();
					if (!answer) { response.focus(); throw new Error("请先粘贴回答。"); }
					reset();
					show({ source:link(), kind:"手动导入", title:"Perplexity 阅读笔记", answer });
				} catch (e) { status.textContent = e.message; }
			});
			actions.forEach(button => button.addEventListener("click", async () => {
				if (!current) return;
				const action = button.dataset.action;
				const text = formatNote(current,action === "md");
				if (action === "copy") {
					try { await navigator.clipboard.writeText(text); saved.textContent = "已复制到剪贴板"; }
					catch { saved.textContent = "浏览器未允许复制，请下载纯文本文件。"; }
					return;
				}
				const a = document.createElement("a");
				a.href = URL.createObjectURL(new Blob(["\ufeff",text], {type:action === "md" ? "text/markdown;charset=utf-8" : "text/plain;charset=utf-8"}));
				a.download = current.title.replace(/[\\/:*?"<>|]/g,"-").slice(0,65) + "." + action;
				this.append(a);
				a.click(); a.remove();
				setTimeout(() => URL.revokeObjectURL(a.href),30000);
				saved.textContent = "已请求下载 " + a.download;
			}));
		}
	});
}
