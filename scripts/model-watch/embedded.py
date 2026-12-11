"""Decode public document payloads as data. Never evaluate JavaScript or MDX."""
import json
import re
from html import escape,unescape

CONTENT_KEYS={'content','body','markdown','html','topicContent','contentHtml','articleContent'}
TAGS={'table','thead','tbody','tfoot','tr','td','th','span','div','p','h1','h2','h3','h4','a','strong','em','br','code','section','article'}

def mdx_tables(raw):
    """Read literal DocTable columns/rows; no JS/MDX compilation or execution.

    Only strings, arrays and explicit JSX text children are recognized. Computed
    cells, interpolation and arbitrary functions reject that whole table.
    """
    def bracket(start):
        depth=0;quote=None;escaped=False
        for i in range(start,min(len(raw),start+200000)):
            c=raw[i]
            if quote:
                if escaped:escaped=False
                elif c=='\\':escaped=True
                elif c==quote:quote=None
            elif c in ('"',"'",'`'):quote=c
            elif c=='[':depth+=1
            elif c==']':
                depth-=1
                if depth==0:return raw[start:i+1]
        return None
    def literal(s):
        s=s.strip()
        if len(s)>=2 and s[0] in ('`','"',"'") and s[-1]==s[0] and '${' not in s:
            if '\\' in s[1:-1]:return None
            return s[1:-1]
        return None
    for m in re.finditer(r'columns:\[',raw):
        end=raw.find('rows:[',m.end(),m.end()+8000)
        if end<0:continue
        cols=raw[m.start():end]
        if cols.count('title:')>40:continue
        headers=[]
        for col in re.split(r'\{title:',cols)[1:]:
            s=re.match(r'(`[^`]*`|"[^"\n]*")',col)
            if not s:s=re.search(r'children:(`[^`]*`|"[^"\n]*")',col)
            if not s:headers=[];break
            value=literal(s[1])
            if value is None:headers=[];break
            headers.append(value)
        block=bracket(end+len('rows:'))
        if not headers or not block:continue
        # Replace only a narrowly specified inline link node containing a
        # literal href and literal children. Every other expression rejects.
        block=re.sub(r'_jsx\(_components\.a,\{href:`[^`]*`,children:(`[^`]*`)\}\)',r'\1',block)
        pos=0;valid=True
        while pos<len(block):
            token=re.match(r'[\s,\[\]]+|`[^`\\]*`|"[^"\\]*"',block[pos:])
            if not token:valid=False;break
            pos+=len(token[0])
        if not valid:continue
        if '${' in block:continue
        # Convert the proven literal grammar to JSON, not eval.
        safe=re.sub(r'`([^`\\]*)`',lambda x:json.dumps(x[1]),block)
        try:rows=json.loads(safe)
        except ValueError:continue
        if not isinstance(rows,list) or len(rows)>500 or any(not isinstance(r,list) or len(r)!=len(headers) or any(not isinstance(c,str) for c in r) for r in rows):continue
        context=raw[max(0,m.start()-1500):m.start()]
        # The table unit is explicit in literal cells (e.g. $2 / MTok).
        yield '<table><tr>'+''.join('<th>'+escape(h)+'</th>' for h in headers)+'</tr>'+''.join('<tr>'+''.join('<td>'+escape(c)+'</td>' for c in row)+'</tr>' for row in rows)+'</table>'

def documents(raw):
    decoder=json.JSONDecoder();values=[]
    for m in re.finditer(r'<script\b[^>]*type=["\']application/json["\'][^>]*>([\s\S]*?)</script>',raw,re.I):
        try:values.append(json.loads(m[1]))
        except (ValueError,TypeError):pass
    for m in re.finditer(r'(?:window|self)\.[A-Za-z_$][A-Za-z0-9_$]*\s*=\s*(?=[{"])',raw):
        try:obj,_=decoder.raw_decode(raw[m.end():]);values.append(obj)
        except (ValueError,TypeError):pass
    chunks=[]
    for m in re.finditer(r'(?:self\.)?__next_f\.push\(',raw):
        try:
            value,_=decoder.raw_decode(raw[m.end():])
            if isinstance(value,list) and len(value)>1 and isinstance(value[1],str):chunks.append(value[1])
        except (ValueError,TypeError):pass
    result=list(mdx_tables(raw))[:30]
    def content(obj,depth=0):
        if depth>25:return
        if isinstance(obj,dict):
            for key,value in obj.items():
                if key in CONTENT_KEYS and isinstance(value,str) and ('<table' in value or value.count('|')>=4):result.append(value)
                elif isinstance(value,(dict,list)):content(value,depth+1)
        elif isinstance(obj,list):
            for value in obj:content(value,depth+1)
    for value in values:content(value)
    wire={}
    for line in ''.join(chunks).splitlines():
        m=re.match(r'^([0-9a-f]+):(\[.*|\{.*)$',line)
        if m:
            try:wire[m[1]]=json.loads(m[2])
            except (ValueError,TypeError):pass
    budget=[200000]
    def render(value,seen=frozenset(),depth=0):
        budget[0]-=1
        if depth>35 or budget[0]<0:return ''
        if isinstance(value,str):
            m=re.fullmatch(r'\$L?([0-9a-f]+)',value)
            if m and m[1] in wire and m[1] not in seen:return render(wire[m[1]],seen|{m[1]},depth+1)
            return escape(value) if not value.startswith('$') else ''
        if isinstance(value,list):
            if len(value)>=4 and value[0]=='$' and isinstance(value[3],dict):
                tag=value[1];props=value[3]
                children=render(props.get('children'),seen,depth+1)
                if isinstance(tag,str) and tag in TAGS:
                    attrs=''.join(' '+k+'="'+escape(str(props[k]),quote=True)+'"' for k in ['rowSpan','colSpan','href'] if k in props)
                    return '<'+tag+attrs+'>'+children+'</'+tag+'> '
                return children
            return ''.join(render(v,seen,depth+1) for v in value)
        return ''
    for key,value in wire.items():
        output=render(value,frozenset({key}))
        if '<table' in output:result.append(output)
    unique=[];seen=set()
    for doc in result:
        if doc not in seen and len(doc)<=8*1024*1024:unique.append(doc);seen.add(doc)
        if len(unique)>=30:break
    return unique
