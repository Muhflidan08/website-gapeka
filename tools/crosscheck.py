import re,json
from collections import defaultdict,Counter
rows=[];reg=None
for ln in open('/home/claude/Rekap_Semua_Jadwal_KA_GAPEKA_2026.md',encoding='utf8'):
    if ln.startswith('# '):
        reg={'Pulau Jawa':'JAWA','Sumatera Bagian Utara':'SUMBAGUT','Sumatera Bagian Barat':'SUMBAR','Sumatera Bagian Selatan':'SUMBAGSEL'}.get(next((k for k in ('Pulau Jawa','Sumatera Bagian Utara','Sumatera Bagian Barat','Sumatera Bagian Selatan') if k in ln),None))
    if reg and ln.startswith('|') and 'No. KA' not in ln and '---' not in ln:
        c=[x.strip().strip('*').strip() for x in ln.strip().strip('|').split('|')]
        if len(c)>=5 and '→' in c[3]:
            m=re.findall(r'\d{1,2}:\d{2}',c[3]); rows.append((reg,c[0],c[1],c[2],m[0],m[1],c[4]))
print(len(rows),Counter(r[0] for r in rows))
T=json.load(open('../data/trains.json'))
idx=defaultdict(list)
for t in T: idx[(t['region_doc'],t['no'].upper())].append(t)
# pair rows: Lampiran IV numbers may be 'A-B'; match on individual numbers
missing=[];mism=[];ok=0;seen=set()
for reg,no,name,rel,d,a,k in rows:
    parts=[no] 
    cand=idx.get((reg,no.upper()))
    if not cand:
        # try splitting paired numbers
        sp=[p for p in re.split(r'-(?=[A-Z]*\d)',no)]
        cand=[x for p in sp for x in idx.get((reg,p.upper()),[])]
        if len(sp)>1 and cand:
            # compare overall: first dep of first / last arr of last
            first=[x for x in idx.get((reg,sp[0].upper()),[])]; last=idx.get((reg,sp[-1].upper()),[])
            if first and last and first[0]['dep']==d and last[0]['arr']==a: ok+=1; [seen.add(x['id']) for x in cand]; continue
    if not cand: missing.append((reg,no)); continue
    t=cand[0]
    seen.add(t['id'])
    if t['dep']==d and t['arr']==a: ok+=1
    else: mism.append((reg,no,(d,a),(t['dep'],t['arr'])))
print('ok',ok,'missing',len(missing),'mismatch',len(mism))
print(missing[:15]); print(mism[:15])
notin=[t['id'] for t in T if t['id'] not in seen]
print('trains not covered by Lampiran IV row',len(notin),notin[:15])
