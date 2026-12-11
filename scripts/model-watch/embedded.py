"""Decode public document payloads as data. Never evaluate JavaScript or MDX."""
import json
import re
from html import escape,unescape

CONTENT_KEYS={'content','body','markdown','html','topicContent','contentHtml','articleContent'}
TAGS={'table','thead','tbody','tfoot','tr','td','th','span','div','p','h1','h2','h3','h4','a','strong','em','br','code','section','article'}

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
    result=[]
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
