import docx, re, json, sys
from common import *
P='/mnt/user-data/uploads/Rekap_Jadwal_KA_Gapeka_Jawa_2026.docx'
d=docx.Document(P)
SECT=['A','B','C','D','E','F','G','H','I']
# map section by order of tables (17 tables: 1 per section? inspect)
ITEM=re.compile(r'^(?P<name>.+?)\s*\((?P<code>[A-Za-z0-9 ]+)\)\s*(?P<rest>.*)$')
LAST=re.compile(r'^(?P<pre>.*)\((?P<code>[A-Z][A-Z0-9]{0,6})\)\s*(?P<rest>(?:\d{1,2}:\d{2}(?:\s*[–-]\s*\d{1,2}:\d{2})?|\(berhenti\))?)\s*$')
def parse_item(txt,bold):
    txt=txt.strip()
    m=LAST.match(txt)
    if not m: return {'raw':txt,'unparsed':True}
    pre=m['pre'].strip(); rest=m['rest'].strip()
    note=None; name=pre
    if re.match(r'^(=|x\s|//|ka\s|\()',pre,re.I) or ' ka ' in pre.lower():
        # source embeds the crossing note (which itself contains the station name) in front of the code
        note=pre; name=None
        mm=re.search(r'\(ka [^()]*?([A-Z][a-z][A-Za-z ]+?)\s+(?:\d|jj|x|//)',pre)
        # best effort: station name recovered later from code
    it={'name':name,'code':m['code'],'bold':bold,'raw':txt}
    ts=re.findall(TIME,rest)
    if len(ts)==2: it['arr'],it['dep']=ts
    elif len(ts)==1: it['t']=ts[0]
    else: it['note_stop']=rest or None
    if rest=='(berhenti)': it['note']='(berhenti)'
    if note: it['note_src']=note
    return it
def stop_items(cell_tc):
    from docx.text.paragraph import Paragraph
    rows=[]
    for p in cell_tc.iterchildren('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}p'):
        para=Paragraph(p,None)
        cols=[]
        cur='';curb=False;first=True
        # iterate runs; split by tab
        buf=[]
        for r in para.runs:
            t=r.text
            parts=t.split('\t')
            for i,pt in enumerate(parts):
                if i>0:
                    cols.append(buf);buf=[]
                if pt: buf.append((pt,bool(r.bold)))
        cols.append(buf)
        rows.append(cols)
    return rows

HDR=re.compile(r'^KA\s+(\S+?):\s*(.+)$')
SIMPLE=re.compile(r'^(?P<code>[A-Za-z0-9]+)\s+(?P<t>\d{1,2}:\d{2})$')
def parse_item2(txt,bold):
    m=SIMPLE.match(txt.strip())
    if m: return {'name':None,'code':m['code'],'bold':bold,'t':m['t']}
    return parse_item(txt,bold)
def order_block(rows):
    ncol=max((len(r) for r in rows),default=0)
    colseq=[[] for _ in range(ncol)]
    for r in rows:
        for ci,c in enumerate(r):
            if c:
                txt=''.join(x[0] for x in c); b=any(x[1] for x in c)
                if txt.strip(): colseq[ci].append((txt,b))
    flat=[]
    for c in colseq: flat+=c
    return [parse_item2(t,b) for t,b in flat]
def order_items(rows):
    blocks=[];cur=None
    for r in rows:
        txt=''.join(x[0] for c in r for x in c).strip()
        m=HDR.match(txt)
        if m and len(r)==1:
            cur={'ka':m[1],'rel':m[2].strip(),'rows':[]}; blocks.append(cur)
        else:
            if cur is None: cur={'ka':None,'rel':None,'rows':[]}; blocks.append(cur)
            cur['rows'].append(r)
    return [{'ka':b['ka'],'rel':b['rel'],'stops':order_block(b['rows'])} for b in blocks]
trains=[]
cur_sec=None
body=d.element.body
# walk body: headings (sections) and tables
from docx.table import Table
from docx.text.paragraph import Paragraph
for el in body.iterchildren():
    tag=el.tag.split('}')[1]
    if tag=='p':
        t=''.join(x.text or '' for x in el.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')).strip()
        m=re.match(r'^([A-I])\. (.+)$',t)
        if m: cur_sec=(m[1],m[2])
    elif tag=='tbl':
        tb=Table(el,d)
        rows=tb.rows
        i=1
        while i<len(rows):
            cells=rows[i].cells
            uniq=[]
            for c in cells:
                if not uniq or c._tc is not uniq[-1]._tc: uniq.append(c)
            if len(uniq)>=5:
                rec={'sec':cur_sec[0],'sec_name':cur_sec[1],'no':uniq[0].text.strip(),'name':uniq[1].text.strip(),
                     'relasi':uniq[2].text.strip(),'jadwal':uniq[3].text.strip(),'kelas':uniq[4].text.strip(),'stops':None}
                # next row is stops (merged) if present
                if i+1<len(rows):
                    nc=rows[i+1].cells
                    if nc[0]._tc is nc[-1]._tc:
                        rec['stops']=order_items(stop_items(nc[0]._tc)); i+=1
                trains.append(rec)
            i+=1
json.dump(trains,open('/home/claude/gapeka/data/_raw_jawa.json','w'),ensure_ascii=False)
print(len(trains))
from collections import Counter
print(Counter(t['sec'] for t in trains))
print(sum(1 for t in trains if t['stops'] is None), 'without stops')
print(sum(1 for t in trains for b in t['stops'] for s in b['stops'] if s.get('unparsed')), 'unparsed items')
