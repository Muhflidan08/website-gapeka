import docx, re, json
from docx.table import Table
from docx.text.paragraph import Paragraph
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
d=docx.Document('/mnt/user-data/uploads/Rekap_Jadwal_KA_GAPEKA_2026_Sumbagsel.docx')
# section tracking via body order
sec=None;sub=None;out=[]
HDR=re.compile(r'^KA\s+(\S+)\s*\((.*?)\)\s*(.*)$')
NAME=re.compile(r'^(?P<name>.+?)\s*\((?P<code>[A-Za-z0-9 ]+)\)(?P<tail>.*)$')
def cell_items(nt,parent):
    T=Table(nt,parent)
    hdr=None;cols=None
    rows=T.rows
    # header row = first row if all cells identical (merged)
    first=[]
    for c in rows[0]._tr.findall(W+'tc'): first.append(c)
    items=[]
    start=0
    if len(first)==1 or len({c.xpath('string(.)') for c in first})==1:
        hdr=rows[0].cells[0].text.strip(); start=1
    ncol=len(T.columns)
    colseq=[[] for _ in range(ncol)]
    for r in rows[start:]:
        seen=[]
        for ci,tc in enumerate(r._tr.findall(W+'tc')):
            paras=[Paragraph(p,None) for p in tc.iterchildren(W+'p')]
            txts=[p.text for p in paras]
            if not any(t.strip() for t in txts): continue
            colseq[min(ci,ncol-1)].append(txts)
    for c in colseq:
        items+=c
    return hdr,items
def parse_item(txts):
    t0=txts[0].strip(); notes=[t.strip() for t in txts[1:] if t.strip()]
    if '\t' in t0: left,right=t0.split('\t',1)
    else: left,right=t0,''
    m=NAME.match(left.strip())
    nm,code=(m['name'].strip(),m['code'].strip()) if m else (left.strip(),None)
    tail=(m['tail'].strip() if m else '')
    plus=re.findall(r'\d{1,2}:\d{2}(?:\s*\(\+\d\))?',right)
    times=[]
    for x in plus:
        tm=re.search(r'\d{1,2}:\d{2}',x)[0]; dd=re.search(r'\(\+(\d)\)',x)
        times.append((tm,int(dd[1]) if dd else 0))
    return {'name':nm,'code':code,'times':times,'tail':tail or None,'notes':notes,'right':right.strip()}
for el in d.element.body.iterchildren():
    tag=el.tag.split('}')[1]
    if tag=='p':
        t=''.join(x.text or '' for x in el.iter(W+'t')).strip()
        if re.match(r'^[A-F]\. ',t): sec=t
        elif t.startswith('## ') : pass
        elif t and len(t)<80 and not t.startswith('Perjalanan') and sec and sec[0] in 'AB' : sub=t if not re.match(r'^[A-F]\. ',t) else sub
    elif tag=='tbl':
        tb=Table(el,d)
        if tb.rows[0].cells[0].text.strip()!='No. KA' or len(tb.rows)<2: continue
        c=[]
        for cc in tb.rows[1].cells:
            if not c or cc._tc is not c[-1]._tc: c.append(cc)
        c=[x.text.strip() for x in c]
        rec={'src':'Sumbagsel','section':sec,'sub':sub,'no':c[0],'name':c[1],'relasi':c[2],'jadwal':c[3],'kelas':c[4],'blocks':[]}
        if len(tb.rows)>2:
            tc=tb.rows[2]._tr.findall(W+'tc')[0]
            for nt in tc.findall(W+'tbl'):
                hdr,items=cell_items(nt,tb)
                rec['blocks'].append({'hdr':hdr,'items':[parse_item(x) for x in items]})
            extra=[''.join(x.xpath('string(.)')) for x in tc.iterchildren(W+'p')]
            rec['extra']=[e for e in extra if e.strip()]
        out.append(rec)
json.dump(out,open('../data/_raw_sumbagsel.json','w'),ensure_ascii=False)
from collections import Counter
print(len(out),Counter((r['section'],r['sub']) for r in out))
print(sum(1 for r in out if not r['blocks']),'without blocks')
print(sum(len(r['blocks']) for r in out),'blocks')
