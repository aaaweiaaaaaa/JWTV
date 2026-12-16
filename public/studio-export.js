// Files are rendered on the visitor's device. No document upload or external fonts.
const encode = s => new TextEncoder().encode(s);
const mime = {pdf:"application/pdf",docx:"application/vnd.openxmlformats-officedocument.wordprocessingml.document",txt:"text/plain",md:"text/markdown"};
function uint(value, bytes=4) {
	return Uint8Array.from({length:bytes},(_,i)=>(value >>> (8*i)) & 255);
}
function crc32(data) {
	let crc=-1;
	for(const byte of data) {
		crc ^= byte;
		for(let bit=0;bit<8;bit++) crc=(crc>>>1)^((crc&1)?0xedb88320:0);
	}
	return ~crc;
}
// Store-only ZIP for a small, editable OOXML document.
function docx(lines) {
	const paragraphs=lines.map((s,i)=>{
		const clean=s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
		const heading=i===0 || s.startsWith("## ");
		return '<w:p><w:pPr><w:spacing w:after="120" w:line="370"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Calibri" w:eastAsia="Microsoft YaHei"/>'+
			(heading?'<w:b/><w:color w:val="145F5C"/>':'')+'<w:sz w:val="'+(i===0?36:heading?28:22)+'"/></w:rPr><w:t xml:space="preserve">'+clean.replace(/^## /,"")+'</w:t></w:r></w:p>';
	}).join("");
	const files={
		"[Content_Types].xml":'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
		"_rels/.rels":'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
		"word/document.xml":'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+paragraphs+'<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'
	};
	const parts=[],directory=[];
	let offset=0;
	for(const [name,xml] of Object.entries(files)){
		const data=encode('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+xml);
		const common=[uint(20,2),uint(0,2),uint(0,2),uint(0,2),uint(33,2),uint(crc32(data)),uint(data.length),uint(data.length),uint(name.length,2),uint(0,2)];
		parts.push(uint(0x04034b50),...common,name,data);
		directory.push(uint(0x02014b50),uint(20,2),...common,uint(0,2),uint(0),uint(0),uint(offset),name);
		offset+=30+name.length+data.length;
	}
	const dir=new Blob(directory);
	return new Blob([...parts,dir,uint(0x06054b50),uint(0),uint(3,2),uint(3,2),uint(dir.size),uint(offset),uint(0,2)],{type:mime.docx});
}

// Rasterize at 180 dpi so Chinese glyphs survive on devices without CJK fonts.
// Each page is drawn independently to avoid mobile canvas size limits.
async function pdf(lines) {
	const canvas=document.createElement("canvas");
	canvas.width=1488;canvas.height=2105;
	const ctx=canvas.getContext("2d");
	if(!ctx) throw Error("Canvas unavailable");
	ctx.scale(2.5,2.5);
	const pages=[];
	let y=0;
	const font=(size,bold=false)=>{ctx.font=(bold?"bold ":"")+size+'px "Microsoft YaHei","PingFang SC","Noto Sans CJK SC",sans-serif';};
	function begin(){
		ctx.fillStyle="#fff";ctx.fillRect(0,0,596,843);
		font(10,true);ctx.fillStyle="#13675f";ctx.fillText("JW    /    访谈工作台",48,45);
		ctx.textAlign="right";ctx.fillText("WEIGE.CLOUD     ·     "+String(pages.length+1).padStart(2,"0"),547,45);ctx.textAlign="left";
		ctx.fillRect(48,57,499,1);y=91;
	}
	async function end(){
		const jpg=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.93));
		if (!jpg) throw Error("Failed to render");
		pages.push(jpg);
	}
	begin();
	for(const [i,s] of lines.entries()){
		if(!s.trim()){y+=6;continue;}
		const heading=s.startsWith("## ");
		const size=!i?20:heading?14:11;
		const height=size*1.82;
		const style=()=>{font(size,!i||heading);ctx.fillStyle=heading?"#096761":"#182929";};
		if(heading)y+=10;
		style();
		let line="";
		async function emit(){
			if(y>790 || heading && y>765){await end();begin();style();}
			ctx.fillText(line,48,y,499);y+=height;line="";
		}
		for(const ch of s.replace(/^## /,"")){
			if(ctx.measureText(line+ch).width>499) await emit();
			line+=ch;
		}
		if(line) await emit();
		y+=3;
	}
	await end();
	const parts=["%PDF-1.4\n"],offsets=[0];
	let pos=parts[0].length;
	function object(...args){
		offsets.push(pos);
		for(const p of [offsets.length-1+" 0 obj\n",...args,"\nendobj\n"]){parts.push(p);pos+=p.size??p.length;}
	}
	object("<< /Type /Catalog /Pages 2 0 R >>");
	object("<< /Type /Pages /Count "+pages.length+" /Kids ["+pages.map((_,i)=>(3+i*3)+" 0 R").join(" ")+"] >>");
	pages.forEach((jpg,i)=>{
		const n=3+i*3;
		object("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /I "+(n+1)+" 0 R >> >> /Contents "+(n+2)+" 0 R >>");
		object("<< /Type /XObject /Subtype /Image /Width 1488 /Height 2105 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length "+jpg.size+" >>\nstream\n",jpg,"\nendstream");
		const stream="q 595 0 0 842 0 0 cm /I Do Q\n";
		object("<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream");
	});
	parts.push("xref\n0 "+offsets.length+"\n0000000000 65535 f \n",...offsets.slice(1).map(i=>String(i).padStart(10,"0")+" 00000 n \n"),
		"trailer\n<< /Root 1 0 R /Size "+offsets.length+" >>\nstartxref\n"+pos+"\n%%EOF\n");
	return new Blob(parts,{type:mime.pdf});
}

export async function download(file,format) {
	const lines=[file.title,"", "## 提问",file.question,"","## "+file.kind,...file.answer.split(/\r?\n/),"","## 来源",...file.sources];
	const doc=lines.join("\n");
	const text=format==="md" ? "# "+doc.replace(/</g,"&lt;").replace(/!\[/g,"\\![").replace(/\]\(/g,"]\\(") : doc.replace(/^## /gm,"");
	const blob=format==="pdf"?await pdf(lines):format==="docx"?docx(lines):new Blob(["\ufeff",text],{type:mime[format]+";charset=utf-8"});
	const a=document.createElement("a");
	a.href=URL.createObjectURL(blob);
	a.download=file.title.replace(/[\\/:*?"<>|\x00-\x1f]/g,"-").slice(0,50)+"."+format;
	a.dataset.noSwup="";
	document.body.append(a);
	a.click();a.remove();
	setTimeout(()=>URL.revokeObjectURL(a.href),60000);
	return a.download;
}
