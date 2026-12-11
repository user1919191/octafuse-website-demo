"""Trusted bilingual table adapter. Outputs receipts, never edits catalog.

HTML spans and Markdown tables share one bounded matrix representation. A table
cell is eligible only with an exact identity column, known field label and unit.
Unsupported layouts remain visible in coverage rather than becoming guessed data.
"""
import argparse
import json
import re
from decimal import Decimal, InvalidOperation
from html import unescape
from html.parser import HTMLParser
from embedded import documents

PROMO = re.compile(r'促销|活动价|限时|首发优惠|新用户|试用|赠送|优惠券|limited.time|promotion|introductory|free trial|coupon', re.I)
FIELDS = [
 ('cache_write_price', r'cache.{0,8}write|缓存.{0,4}写入|缓存创建'),
 ('image_input_cache_price', r'image.{0,8}(cached|cache)|图像.{0,6}缓存'),
 ('cache_read_price', r'cache.{0,8}(read|hit)|cached input|缓存.{0,4}(读取|命中)'),
 ('image_input_price', r'image input|图像输入'), ('image_output_price', r'image output|图像输出'),
 ('context_window', r'context (window|length)|上下文(长度|窗口)?'),
 ('max_tokens', r'max(imum)? (output|tokens)|输出上限|最大输出|输出长度'),
 ('price_per_second', r'per.second|/second|/sec\b|/秒|每秒'),
 ('price_per_character', r'per.character|/character|/字符|每字符'),
 ('minimum_seconds', r'minimum.seconds|最小计费秒'),
 ('minimum_characters', r'minimum.characters|最小计费字符'),
 ('input_price', r'input|输入|cache miss|缓存未命中'),
 ('output_price', r'output|输出'),
 ('default', r'per.image|/image|/张|每张'),
]

def text(value):
    value=re.sub(r'<sup\b[^>]*>[\s\S]*?</sup>','',str(value),flags=re.I)
    value=re.sub(r'\[([^\]]+)\]\([^)]*\)',r'\1',value)
    return re.sub(r'\s+', ' ', unescape(re.sub(r'<[^>]+>', ' ', value))).replace('\\$','$').replace('**','').strip().strip('`')

class Tables(HTMLParser):
    def __init__(self):
        super().__init__(); self.tables=[]; self.rows=None; self.row=None; self.cell=None; self.model_link=False
    def handle_starttag(self, tag, attrs):
        if tag == 'table': self.rows=[]
        if self.rows is not None and tag == 'tr': self.row=[]
        if self.row is not None and tag in ('td','th'): self.cell=[dict(attrs),'']
        if self.cell is not None and tag=='a' and '/models/' in dict(attrs).get('href',''):
            self.model_link=True;self.cell[0]['model_label']=''
        if tag == 'br' and self.cell is not None: self.cell[1]+=' '
    def handle_data(self, data):
        if self.cell is not None:
            self.cell[1]+=data
            if self.model_link:self.cell[0]['model_label']+=data
    def handle_endtag(self, tag):
        if tag=='a':self.model_link=False
        if tag in ('td','th') and self.cell is not None:
            self.row.append(self.cell); self.cell=None
        if tag == 'tr' and self.row is not None:
            self.rows.append(self.row); self.row=None
        if tag == 'table' and self.rows is not None:
            grid={}
            for r,row in enumerate(self.rows):
                if r>500: raise ValueError('Table row budget')
                c=0
                for attrs,value in row:
                    while (r,c) in grid: c+=1
                    rs=int(attrs.get('rowspan',1)); cs=int(attrs.get('colspan',1))
                    if not (0<rs<=50 and 0<cs<=32 and c+cs<=64): raise ValueError('Table span budget')
                    for dr in range(rs):
                        for dc in range(cs):
                            if (r+dr,c+dc) in grid: raise ValueError('Overlapping table spans')
                            grid[r+dr,c+dc]=text(attrs.get('model_label') or value)
                    c+=cs
            if grid:
                self.tables.append([[grid.get((r,c),'') for c in range(max(c for _,c in grid)+1)] for r in range(max(r for r,_ in grid)+1)])
            self.rows=None

def matrices(raw):
    p=Tables()
    # Markdown is parsed only outside HTML tables to avoid duplicate facts.
    stripped=re.sub(r'<table\b[^>]*>[\s\S]*?</table>', '', raw, flags=re.I)
    stripped=re.sub(r'<(?:script|style)\b[^>]*>[\s\S]*?</(?:script|style)>','',stripped,flags=re.I)
    contexts=[]
    previous=0
    for match in re.finditer(r'<table\b[^>]*>[\s\S]*?</table>',raw,re.I):
        prefix=raw[previous:match.start()];previous=match.end()
        sub=Tables()
        try: sub.feed(match[0])
        except (ValueError,TypeError): continue
        for grid in sub.tables:
            p.tables.append(grid);contexts.append(text(re.sub(r'<(?:script|style)\b[^>]*>[\s\S]*?</(?:script|style)>','',prefix,flags=re.I))[-1200:])
    current=[]; start=0; lines=stripped.splitlines()+['']
    for index,line in enumerate(lines):
        if line.count('|')>=2:
            if not current: start=index
            cells=[text(c) for c in line.strip().strip('|').split('|')]
            if all(re.fullmatch(r':?-{1,}:?',c.replace(' ','')) for c in cells): continue
            current.append(cells)
        else:
            if len(current)>1:
                p.tables.append(current);contexts.append(text(' '.join(lines[max(0,start-12):start])))
            current=[]
    return list(zip(p.tables[:100],contexts[:100]))

def field(label):
    if re.search(r'per.image|/image|/张|每张',label,re.I):
        size=re.search(r'(?:size|尺寸)\s*[=:：]\s*([A-Za-z0-9.×x_-]+)',label,re.I)
        quality=re.search(r'(?:quality|质量)\s*[=:：]\s*([A-Za-z0-9_-]+)',label,re.I)
        if size and quality:return 'image.by_quality_size.'+quality[1]+':'+size[1]
        if size:return 'image.by_size.'+size[1]
        if quality:return 'image.by_quality.'+quality[1]
        if re.search(r'input|输入',label,re.I):return 'image.input.default'
        return 'default'
    if re.search(r'per.(second|minute|hour)|/(second|sec|minute|hour)\b|每(秒|分钟|小时)',label,re.I): return 'price_per_second'
    if re.search(r'per.character|/(?:1[KkMm]\s*)?characters?|每(?:千|百万)?字符',label,re.I):return 'price_per_character'
    if re.search(r'image.{0,8}(cached|cache)|图像.{0,6}缓存',label,re.I): return 'image_input_cache_price'
    if re.search(r'缓存未命中|未命中缓存|cache miss',label,re.I): return 'input_price'
    if re.search(r'缓存命中|命中缓存|cache hit|cach(?:e|ing).{0,12}read|cached input',label,re.I) and not re.search(r'storage|存储',label,re.I): return 'cache_read_price'
    if re.search(r'storage|存储|每小时缓存',label,re.I): return None
    if re.search(r'\d+\s*[mh]\s*writes',label,re.I): return None  # TTL-specific write fee needs a target TTL contract.
    if re.search(r'hits and refreshes',label,re.I):return 'cache_read_price'
    if re.search(r'modalities|模态',label,re.I): return 'modalities'
    if re.search(r'minimum.seconds|最小计费秒',label,re.I): return 'minimum_seconds'
    if re.search(r'minimum.characters|最小计费字符',label,re.I): return 'minimum_characters'
    for key,pattern in FIELDS:
        if re.search(pattern,label,re.I): return key
    if re.search(r'modalities|模态',label,re.I): return 'modalities'
    return None

def decimal(value, label, currency, key):
    if key=='modalities':
        # Explicit directional columns only; do not infer output from input.
        values=[x for x in ['text','image','audio','video','file','embedding'] if re.search(r'\b'+x+r'\b',value,re.I)]
        if not values: return None
        return values
    value=value.strip().replace(',',''); label=label.replace(',','')
    if re.fullmatch(r'free|免费',value,re.I) and not PROMO.search(label): value='0'
    if not re.fullmatch(r'(?:[$¥￥]\s*)?(?:(?:MAXIMUM|最大(?:值|输出)?)[：:]?\s*)?\d+(?:\.\d+)?\s*[KM]?(?:\s*(?:tokens|元))?(?:\s*/\s*(?:MTok|1M tokens|million tokens))?',value,re.I): return None
    match=re.search(r'\d+(?:\.\d+)?',value)
    if not match: return None
    n=Decimal(match[0]); unit=label+' '+value
    if key in ('context_window','max_tokens'):
        if re.search(r'\d\s*M\b|million|百万',unit,re.I): n*=1000000
        elif re.search(r'\d\s*K\b|thousand|千',unit,re.I): n*=1000
        if n!=n.to_integral_value() or n<=0: return None
    elif key.endswith('_price'):
        if re.search(r'1\s*M\b|/\s*M\s*tokens|MTok|million|百万',unit,re.I): pass
        elif re.search(r'1\s*K\b|1000\s*token|thousand|千',unit,re.I): n*=1000
        else: return None
    elif key=='price_per_character':
        if re.search(r'1\s*M\b|million|百万',label,re.I): n/=1000000
        elif re.search(r'1\s*K\b|1000|thousand|千',label,re.I): n/=1000
    elif key=='price_per_second':
        if re.search(r'/minute|per.minute|每分钟',label,re.I): n/=60
        elif re.search(r'/hour|per.hour|每小时',label,re.I): n/=3600
    try:
        f=float(n)
        if n<0 or n>9007199254740991 or Decimal(str(f))!=n: return None
        return int(n) if n==n.to_integral_value() else f
    except (InvalidOperation,OverflowError): return None

def currency_of(label, hint=None):
    cny=bool(re.search(r'CNY|RMB|人民币|[¥￥]|元',label,re.I))
    usd=bool(re.search(r'USD|美元|US\$|\$',label,re.I))
    if cny and usd: return None
    return 'cny' if cny else 'usd' if usd else hint

def model_header(value):
    clean=re.sub(r'[（(][^）)]*[）)]','',value)
    clean=re.sub(r'\s+','',clean)
    return bool(re.fullmatch(r'model(?:name|id)?|模型(?:名称|名|ID|版本)?',clean,re.I))

def extract(bundle):
    facts=[]; coverage=[]
    for source in bundle['snapshots']:
        raw=source['raw']; count=0
        try:
            tables=matrices(raw)
            for doc in documents(raw):
                tables.extend(matrices(doc))
                if len(tables)>200:break
        except (ValueError,TypeError) as error:
            coverage.append({'vendor':source['vendor'],'source_id':source['source_id'],'url':source['url'],
                             'status':'parse_failed','reason':str(error)})
            continue
        aliases=source.get('aliases',{}); known=source.get('models',{})
        identity_names={k:k for k in known}
        for model,data in known.items():
            name=data.get('display_name')
            if name and sum(d.get('display_name')==name for d in known.values())==1: identity_names[name]=model
        def identity(cell):
            cell=re.sub(r'\s*\(\d+\)$','',cell).strip().strip('`')
            if cell in aliases: return aliases[cell]
            if cell in identity_names: return identity_names[cell]
            # Direct API identifiers are accepted, never fuzzy prefix/name matches.
            if re.fullmatch(r'[A-Za-z][A-Za-z0-9]*[-_.][A-Za-z0-9._:/-]{2,150}',cell): return cell
            return None
        for ti,(grid,context) in enumerate(tables):
            if not grid or len(grid)>550: continue
            header_index=next((i for i,row in enumerate(grid[:5]) if any(model_header(c) for c in row)),None)
            page_model=source.get('page_model_id')
            if header_index is None and page_model:
                # A protected registry pins this page's exact product identity;
                # the response must still name it. No model guessed from nearby text.
                if page_model.lower() not in text(raw).lower(): continue
                for candidate_header,row in enumerate(grid[:4]):
                    if any(re.search(r'计费项|billing item',c,re.I) for c in row):
                        header_index=candidate_header;break
            if header_index is None: continue
            header=grid[header_index]
            # Two-row grouped headers: Model/Name, Base tokens/Input etc.
            if header_index+1<len(grid):
                second=grid[header_index+1]
                if second and re.fullmatch(r'Name|Model|名称',second[0],re.I) and any(field(c) for c in second[1:]):
                    header=['Model']+[header[i]+' '+second[i] for i in range(1,min(len(header),len(second)))];header_index+=1
            transposed=bool(re.fullmatch(r'MODEL|模型',header[0],re.I) and sum(bool(identity(c)) for c in header[1:])>=1)
            cells=[]
            if page_model and any(re.search(r'计费项|billing item',c,re.I) for c in header):
                labelcol=next(i for i,c in enumerate(header) if re.search(r'计费项|billing item',c,re.I))
                for ri,row in enumerate(grid[header_index+1:],header_index+1):
                    for ci,h in enumerate(header):
                        if ci!=labelcol and ci<len(row):cells.append((ri,ci,page_model,row[labelcol]+' '+h,row[ci],h))
                transposed=True
            elif transposed:
                columns=[(i,identity(c)) for i,c in enumerate(header) if identity(c)]
                first=min(i for i,_ in columns)
                for ri,row in enumerate(grid[header_index+1:],header_index+1):
                    label=' '.join(dict.fromkeys(row[:first]))
                    for ci,model in columns:
                        if ci<len(row): cells.append((ri,ci,model,label,row[ci], ' '.join(row[:first])))
            else:
                idcol=next(i for i,c in enumerate(header) if model_header(c))
                for ri,row in enumerate(grid[header_index+1:],header_index+1):
                    if idcol>=len(row): continue
                    model=identity(row[idcol])
                    if not model: continue
                    range_columns=[i for i,h in enumerate(header) if re.search(r'input tokens per request|输入.?Token数|token range|上下文区间',h,re.I)]
                    if any(i<len(row) and not re.search(r'no tiered pricing|无阶梯|unlimited|不限',row[i],re.I) for i in range_columns):
                        # A displayed 0<Token<=1M range is not an unbounded
                        # tier. It needs the source-specific interval adapter.
                        continue
                    row_scope=' '.join(row[i] for i,h in enumerate(header) if i<len(row) and re.search(r'type|mode|类型|模式',h,re.I))
                    boundary=None
                    boundcols=[i for i,h in enumerate(header) if re.fullmatch(r'tier upto|upto|档位上限',h,re.I)]
                    if boundcols:
                        bound=row[boundcols[0]] if boundcols[0]<len(row) else ''
                        if bound.lower() not in ('null','unlimited','无上限'):
                            boundvalue=decimal(bound,'context length',None,'context_window')
                            if boundvalue is None: continue
                            boundary=boundvalue
                    for ci,label in enumerate(header):
                        if ci<len(row) and ci!=idcol: cells.append((ri,ci,model,label,row[ci],label))
            for ri,ci,model,label,cell,scope in cells:
                key=field(label)
                if not transposed:
                    row_scope=' '.join(grid[ri][i] for i,h in enumerate(header) if i<len(grid[ri]) and re.search(r'type|mode|类型|模式',h,re.I))
                    if re.search(r'batch|批量',row_scope,re.I): continue
                if not key or PROMO.search(label) or PROMO.search(cell): continue
                if re.search(r'worked example|hypothetical|示例计费|假设模型|演示价格',context,re.I): continue
                if re.fullmatch(r'free|免费',cell,re.I) and PROMO.search(context): continue
                if re.search(r'继续适用|grandfather|existing customers|previously.*users',context,re.I): continue
                table_scope=' '.join(header)
                # Whole-table promotion labels are conservative; a distinct original
                # column can still be processed if the target header says original.
                if PROMO.search(table_scope) and not re.search(r'原价|list price|standard price',label,re.I): continue
                mode='off-peak' if re.search(r'off.peak|非高峰|空闲|低峰',scope,re.I) else 'peak' if re.search(r'peak|高峰',scope,re.I) else 'standard'
                cur=currency_of(label+' '+cell)
                if not cur: cur=currency_of(table_scope+' '+context)
                # A locale never establishes a currency; the table must label it.
                if key not in ('context_window','max_tokens','modalities','minimum_seconds','minimum_characters') and cur is None: continue
                value=decimal(cell,label if key in ('context_window','max_tokens','modalities') else label+' '+context,cur,key)
                if value is None: continue
                direction='output' if re.search(r'output|输出',label,re.I) else 'input' if re.search(r'input|输入',label,re.I) else None
                if key=='modalities' and not direction: continue
                # Unit/footnotes can change tier identity; unsupported interval
                # layouts are not silently collapsed to the open-ended tier.
                boundary=None
                if not transposed:
                    boundcol=next((i for i,h in enumerate(header) if re.fullmatch(r'tier upto|upto|档位上限',h,re.I)),None)
                    if boundcol is not None and boundcol<len(grid[ri]):
                        bound=grid[ri][boundcol]
                        if bound.lower() not in ('null','unlimited','无上限'):
                            boundary=decimal(bound,'context length',None,'context_window')
                            if boundary is None: continue
                if re.search(r'\d+\s*[Kk]?\s*[-–<>≤≥]|长上下文|long.context|batch|批量',label,re.I): continue
                facts.append({'vendor':source['vendor'],'model_id':model,'field':key,'direction':direction,
                              'currency':cur,'tier_upto':boundary,'mode':mode,'value':value,
                              'scope':source.get('scope','unspecified'),
                              'token_kind':'image' if re.search(r'image.*token|图像.*token',label,re.I) else 'audio' if re.search(r'audio.*token|音频.*token',label,re.I) else None,
                              'receipt':{'source_id':source['source_id'],'url':source['url'],'locale':source.get('locale','unknown'),
                                         'body_hash':source['body_hash'],'table':ti,'row':ri,'column':ci,
                                         'header':label,'cell':cell,'identity':model,'fetched_at':source['fetched_at']},
                              'calendar_unrepresentable': bool(re.search(r'public holidays|法定节假日',text(raw),re.I)),
                              'calendar_text':next((text(line) for line in raw.splitlines() if re.search(r'Peak hours|高峰时段',line,re.I)),''),
                              'billing_timezone':source.get('billing_timezone')})
                count+=1
        coverage.append({'vendor':source['vendor'],'source_id':source['source_id'],'url':source['url'],
                         'locale':source.get('locale'),'tables':len(tables),'facts':count,
                         'status':'partial' if len(tables)>=100 else 'parsed' if count else 'adapter_missing',
                         'reason':'Table budget reached; remaining tables not claimed verified' if len(tables)>=100 else None if count else 'No uniquely supported identity/header/unit table; Codex must supply another official table or report layout gap'})
    return {'schema_version':2,'facts':facts,'coverage':coverage}

if __name__=='__main__':
    ap=argparse.ArgumentParser();ap.add_argument('--bundle',required=True);ap.add_argument('--output',required=True);args=ap.parse_args()
    with open(args.bundle,encoding='utf-8') as f: bundle=json.load(f)
    result=extract(bundle)
    with open(args.output,'w',encoding='utf-8') as f:json.dump(result,f,ensure_ascii=False,indent=2,allow_nan=False)
    print(json.dumps({'facts':len(result['facts']),'sources':len(result['coverage'])}))
