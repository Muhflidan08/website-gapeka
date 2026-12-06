import docx, re, json
from common import *
UP='/mnt/user-data/uploads/'
NAME=re.compile(r'^(?P<name>.+?)\s*\((?P<code>[A-Za-z0-9 ]+)\)\s*$')
def uniq(row):
    cs=[]
    for c in row.cells:
        if not cs or c._tc is not cs[-1]._tc: cs.append(c)
    return [c.text.strip() for c in cs]
def body_iter(d):
    from docx.table import Table
    sec=None
    for el in d.element.body.iterchildren():
        tag=el.tag.split('}')[1]
        if tag=='p':
            t=''.join(x.text or '' for x in el.iter('{http://schemas.openxmlformats.org/wordprocessingml/2006/main}t')).strip()
            if t: sec=t
        elif tag=='tbl': yield sec,Table(el,d)
def tparse(s):
    """returns dict(kind, t, t2) from sumbagut time cell"""
    s=s.strip()
    ls=s.startswith('Ls')
    ts=re.findall(r'\d{1,2}:\d{2}(?::\d{2})?',s)
    ts=[x[:5] for x in ts]
    return ls,ts
def parse_sumbagut():
    d=docx.Document(UP+'Rekap_Jadwal_KA_Sumbagut_GAPEKA_2026.docx'); out=[]
    for sec,tb in body_iter(d):
        if not sec or not re.match(r'^\d+\.',sec): continue
        cur=None
        for r in tb.rows:
            c=uniq(r)
            if c[0]=='No. KA': continue
            if len(c)>=5 and re.search(r'→',c[3]):
                cur={'src':'Sumbagut','section':sec,'no':c[0],'name':c[1],'relasi':c[2],'jadwal':c[3],'kelas':c[4],'stops':[]}; out.append(cur)
            elif cur is not None:
                m=NAME.match(c[0]); 
                nm,code=(m['name'],m['code']) if m else (c[0],None)
                tcell=c[1] if len(c)>1 else ''; note=c[2] if len(c)>2 else ''
                # cells may be merged differently; fall back: search any cell with time
                alltxt=[x for x in c[1:] if re.search(r'\d{1,2}:\d{2}',x)]
                tcell=alltxt[0] if alltxt else ''
                others=[x for x in c[1:] if x and x!=tcell]
                ls,ts=tparse(tcell)
                st={'name':nm,'code':code,'ls':ls,'times':ts,'note':' '.join(others) or None,'rawtime':tcell}
                cur['stops'].append(st)
    return out
def parse_sumbar():
    d=docx.Document(UP+'Rekap_Jadwal_KA_Sumbar_Gapeka_2026.docx'); out=[]
    for sec,tb in body_iter(d):
        cur=None
        for r in tb.rows:
            c=uniq(r)
            if c[0]=='No. KA' or c[0].startswith('Stasiun /'): continue
            if len(c)>=5 and re.search(r'→',' '.join(c)):
                # header row: no, name, relasi, jadwal, kelas
                jad=[x for x in c if '→' in x][0]; kelas=c[-1]
                cur={'src':'Sumbar','section':sec,'no':c[0],'name':c[1],'relasi':c[2],'jadwal':jad,'kelas':kelas,'stops':[]}; out.append(cur)
            elif cur is not None and len(c)>=3:
                m=NAME.match(c[0]); nm,code=(m['name'],m['code']) if m else (c[0],None)
                arr=c[1]; dep=c[2]; note=c[3] if len(c)>3 else ''
                cur['stops'].append({'name':nm,'code':code,'arr_raw':arr,'dep_raw':dep,'note':note or None})
    return out
if __name__=='__main__':
    a=parse_sumbagut(); b=parse_sumbar()
    json.dump(a,open('../data/_raw_sumbagut.json','w'),ensure_ascii=False)
    json.dump(b,open('../data/_raw_sumbar.json','w'),ensure_ascii=False)
    print(len(a),len(b))
    from collections import Counter
    print(Counter(t['section'] for t in a)); print(Counter(t['section'] for t in b))
    print(sum(1 for t in a if len(t['stops'])==0),sum(1 for t in b if len(t['stops'])==0),'no stops')
