import json,re,sys,os
from collections import Counter,defaultdict
from docx import Document
from docx.table import Table
from common import *
D='../data/'
J=json.load(open(D+'_raw_jawa.json'));U=json.load(open(D+'_raw_sumbagut.json'))
B=json.load(open(D+'_raw_sumbar.json'));S=json.load(open(D+'_raw_sumbagsel.json'))
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
# ---------- station master list ----------
def parse_station_list():
    d=Document('/mnt/user-data/uploads/Daftar_Stasiun_Kereta_Api_Indonesia.docx'); out=[];area=None
    for el in d.element.body.iterchildren():
        tag=el.tag.split('}')[1]
        if tag=='p':
            t=''.join(x.text or '' for x in el.iter(W+'t')).strip()
            m=re.match(r'^(\d+)\.\s+(.+)$',t)
            if m: area=m[2]
        elif tag=='tbl':
            tb=Table(el,d)
            for r in tb.rows[1:]:
                c=[x.text.strip() for x in r.cells]
                if len(c)>=5 and c[1]: out.append({'area_heading':area,'code':c[1],'name':c[2],'kab_kota':c[3],'layanan':c[4]})
    return out
SL=parse_station_list()
def area_of(h):
    h=h.upper()
    m=re.match(r'DAOP (\d)',h)
    if m: return ('DAOP'+m[1],'Jawa')
    if h.startswith('DIVRE I SUM'): return ('DIVRE1','Sumatera')
    if h.startswith('DIVRE II '): return ('DIVRE2','Sumatera')
    if h.startswith('DIVRE III'): return ('DIVRE3/4','Sumatera')   # shared heading in source
    if h.startswith('KERETA CEPAT'): return ('KCIC/SULAWESI','Lainnya')
    if h.startswith('ANGKUTAN PERKOTAAN'): return ('PERKOTAAN','Lainnya')
    return (h,'?')
# ---------- classification ----------
def classify(kelas_raw):
    k=re.sub(r'\s+',' ',kelas_raw)
    fak=bool(re.search(r'fakultatif',k,re.I))
    kl=k.lower()
    if kl.startswith('commuter line'): cat,sub='commuter','Commuter Line'
    elif 'bandara' in kl.split(' · ')[0].split(' (')[0]: cat,sub='bandara','Bandara'
    elif kl.startswith('barang'): cat,sub='barang','Barang'
    elif kl.startswith('dinas') or kl.startswith('ka dinas'): cat,sub='dinas','Dinas'
    elif re.match(r'(ekonomi lokal|lokal ekonomi|krd ekonomi|ekonomi perkotaan)',kl): cat,sub='lokal','Lokal / Perkotaan'
    else: cat,sub='jarak_jauh','Jarak Jauh'
    return cat,sub,fak
OPER=re.compile(r'PT\.? ?(KAI|KCI)')
def lay_class(kelas_raw):
    k=re.sub(r'\s+',' ',kelas_raw)
    k=re.split(r' (Reguler|FAKULTATIF)\b| · (Reguler|Fakultatif)| \((Reguler|FAKULTATIF)\)',k)[0]
    return k.strip()
def km_of(k):
    m=re.search(r'([\d.,]+) km',k); return m[1] if m else None
# ---------- stops normalisation ----------
def mk(seq,code,name,arr,dep,kind,note=None,raw=None,flags=None):
    return {'seq':seq,'code':code,'name':name,'arr':arr,'dep':dep,'kind':kind,'note':note,'raw':raw,'flags':flags or []}
def finalize(stops):
    seqt=[];ref=[]
    for s in stops:
        for k in ('arr','dep'):
            if s[k]: seqt.append(s[k]); ref.append((s,k))
    days=unroll(seqt)
    for (s,k),dd in zip(ref,days): s['day_'+k]=dd
    for s in stops:
        s.setdefault('day_arr',None); s.setdefault('day_dep',None)
    return stops
trains=[]
def add(region,src,sec,no,name,relasi,kelas,stops,parent_no=None,extra=None):
    cat,sub,fak=classify(kelas)
    if re.search(r'\dF\b|F$',no) and not fak and region!='X': pass
    t={'id':f'{region}:{no}','no':no,'name':name,'relasi':relasi,'source':src,'region_doc':region,
       'category':cat,'subcategory':sub,'class':lay_class(kelas),'facultative':fak or bool(re.search(r'\d+F$',no)),
       'operator':(OPER.search(kelas)[0].replace('PT ','PT. ').replace('PT..','PT.') if OPER.search(kelas) else None),
       'km':km_of(kelas),'pair_group':parent_no,'kelas_raw':re.sub(r'\s+',' ',kelas),'stops':finalize(stops)}
    if extra: t.update(extra)
    trains.append(t)
# --- Jawa
for r in J:
    for b in r['stops']:
        no=b['ka'] or r['no']; rel=b['rel'] or r['relasi']
        st=[];items=b['stops'];n=len(items)
        for i,it in enumerate(items):
            code=it['code'];nm=it['name']
            nt=it.get('note_src')
            if 'arr' in it: st.append(mk(i+1,code,nm,it['arr'],it['dep'],'stop',nt,it.get('raw')))
            elif 't' in it:
                if i==0: st.append(mk(i+1,code,nm,None,it['t'],'start',nt,it.get('raw')))
                elif i==n-1: st.append(mk(i+1,code,nm,it['t'],None,'end',nt,it.get('raw')))
                else: st.append(mk(i+1,code,nm,it['t'],it['t'],'single_time',nt,it.get('raw'),['jam_tunggal_di_tengah']))
            else: st.append(mk(i+1,code,nm,None,None,'stop_unscheduled',nt or it.get('note'),it.get('raw')))
        pg=r['no'] if b['ka'] else None
        add('JAWA','KP-DJKA 116/2026 Lampiran III','%s. %s'%(r['sec'],r['sec_name']),no,r['name'],rel,r['kelas'],st,pg,
            {'jadwal_doc':r['jadwal']} if not b['ka'] else {'jadwal_doc_pair':r['jadwal']})
# --- Sumbagut
for r in U:
    items=r['stops'];n=len(items);st=[]
    for i,it in enumerate(items):
        ts=it['times'];ls=it['ls'];raw=it['rawtime']
        if len(ts)==2: st.append(mk(i+1,it['code'],it['name'],ts[0],ts[1],'stop',it['note'],raw))
        elif len(ts)==1:
            if i==0: st.append(mk(i+1,it['code'],it['name'],None,ts[0],'start',it['note'],raw))
            elif i==n-1: st.append(mk(i+1,it['code'],it['name'],ts[0],None,'end',it['note'],raw))
            elif ls: st.append(mk(i+1,it['code'],it['name'],ts[0],ts[0],'pass',it['note'],raw))
            else: st.append(mk(i+1,it['code'],it['name'],ts[0],ts[0],'single_time',it['note'],raw,['jam_tunggal_di_tengah']))
        else:
            st.append(mk(i+1,it['code'],it['name'],None,None,'pass' if ls else 'stop_unscheduled',it['note'],raw,['jam_tidak_tercantum']))
    add('SUMBAGUT','KP-DJKA 117/2026 Lampiran II/IV',r['section'],r['no'],r['name'],r['relasi'],r['kelas'],st)
# --- Sumbar
def sb(s):
    s=s.strip()
    t=re.search(r'\d{1,2}:\d{2}',s); return t[0] if t else None
for r in B:
    items=r['stops'];n=len(items);st=[]
    for i,it in enumerate(items):
        a,dp=it['arr_raw'],it['dep_raw'];ta,td=sb(a),sb(dp)
        note=it['note']
        if i==0: st.append(mk(i+1,it['code'],it['name'],None,td,'start',note,f'{a} | {dp}'))
        elif i==n-1: st.append(mk(i+1,it['code'],it['name'],ta,None,'end',note,f'{a} | {dp}'))
        elif a.startswith('Ls'): st.append(mk(i+1,it['code'],it['name'],td,td,'pass',note,f'{a} | {dp}',[] if td else ['jam_tidak_tercantum']))
        elif ta and td: st.append(mk(i+1,it['code'],it['name'],ta,td,'stop',note,f'{a} | {dp}'))
        elif 'Berh' in a: st.append(mk(i+1,it['code'],it['name'],None,None,'stop_unscheduled',note,f'{a} | {dp}'))
        elif 'tidak' in a: st.append(mk(i+1,it['code'],it['name'],None,None,'unknown',note,f'{a} | {dp}',['jam_tidak_tercantum']))
        else: st.append(mk(i+1,it['code'],it['name'],ta,td,'stop',note,f'{a} | {dp}',['format_tidak_dikenali']))
    add('SUMBAR','KP-DJKA 118/2026',r['section'],r['no'],r['name'],r['relasi'],r['kelas'],st)
# --- Sumbagsel
mism=[]
for r in S:
    blocks=r['blocks']
    if not blocks:
        # dinas lokomotif: from extra text
        st=[];rows=[e for e in r['extra'] if '\t' in e]
        for i,e in enumerate(rows):
            left,tm=e.split('\t'); m=re.match(r'^(.+?)\s*\((.+?)\)',left)
            tm=re.search(r'\d{1,2}:\d{2}',tm)[0]
            st.append(mk(i+1,m[2],m[1].strip(),None if i==0 else tm,tm if i==0 else None,'start' if i==0 else 'end'))
        add('SUMBAGSEL','KP-DJKA 119/2026',r['section'],r['no'],r['name'],r['relasi'],r['kelas'],st,None,{'note_doc':[e for e in r['extra'] if '\t' not in e][:1]})
        continue
    nos=r['no'].split('-') if len(blocks)>1 else [r['no']]
    for bi,b in enumerate(blocks):
        hm=re.match(r'^KA\s+(\S+)\s*\((.*?)\)\s*(.*)$',b['hdr'] or '')
        no=hm[1] if hm else r['no']; rel=hm[3] if hm else r['relasi']
        items=b['items'];n=len(items);st=[];dayex=[]
        for i,it in enumerate(items):
            ts=it['times'];note=' ; '.join(it['notes']) or None
            if len(ts)==2: st.append(mk(i+1,it['code'],it['name'],ts[0][0],ts[1][0],'stop',note,it['right']));dayex+=[ts[0][1],ts[1][1]]
            elif len(ts)==1:
                if i==0: st.append(mk(i+1,it['code'],it['name'],None,ts[0][0],'start',note,it['right']))
                elif i==n-1: st.append(mk(i+1,it['code'],it['name'],ts[0][0],None,'end',note,it['right']))
                else: st.append(mk(i+1,it['code'],it['name'],ts[0][0],ts[0][0],'pass',note,it['right']))
                dayex.append(ts[0][1])
            else: st.append(mk(i+1,it['code'],it['name'],None,None,'unknown',note,it['right'],['jam_tidak_tercantum']))
        add('SUMBAGSEL','KP-DJKA 119/2026',r['section'],no,r['name'],rel,r['kelas'],st,r['no'] if len(blocks)>1 else None,
            {'jadwal_doc':r['jadwal']})
        # cross-check day offsets with explicit (+n)
        t=trains[-1]; ex=[x for x in dayex]
        ref=[s for s in t['stops'] for k in ('arr','dep') if s[k]]
        calc=[s['day_'+k] for s in t['stops'] for k in ('arr','dep') if s[k]]
        if ex and len(ex)==len(calc) and ex!=calc: mism.append((t['id'],ex,calc))
# ---------- derived: dep/arr, id uniqueness ----------
ids=Counter(t['id'] for t in trains)
dups=[k for k,v in ids.items() if v>1]
for t in trains:
    if ids[t['id']]>1: t['id']+=f"#{t['relasi'].replace(' ','')}"
for t in trains:
    t['dep']=next((s['dep'] for s in t['stops'] if s['dep']),None)
    t['arr']=next((s['arr'] for s in reversed(t['stops']) if s['arr']),None)
    t['origin_code']=t['stops'][0]['code'] if t['stops'] else None
    t['dest_code']=t['stops'][-1]['code'] if t['stops'] else None
# ---------- stations ----------
st_by_code=defaultdict(lambda:{'names':Counter(),'trains':0,'regions':set()})
for t in trains:
    for s in t['stops']:
        e=st_by_code[s['code']]
        if s['name']: e['names'][s['name']]+=1;e['regions'].add(t['region_doc']);e['trains']+=1
def nn(x): return re.sub(r'[^a-z0-9]','',(x or '').lower())
def area2(h):
    h=h.upper()
    m=re.search(r'DAOP\)? (I{1,3}|IV|VI{0,3}|IX)\b',h)
    rom={'I':1,'II':2,'III':3,'IV':4,'V':5,'VI':6,'VII':7,'VIII':8,'IX':9}
    if m: return ('DAOP%d'%rom[m[1]],'Jawa')
    if 'DIVRE) III' in h: return ('DIVRE3','Sumatera')
    if 'DIVRE) IV' in h: return ('DIVRE4','Sumatera')
    if 'DIVRE) II' in h: return ('DIVRE2','Sumatera')
    if 'DIVRE) I' in h: return ('DIVRE1','Sumatera')
    if 'SULAWESI' in h: return ('SULSEL','Sulawesi')
    return (h,'?')
L2=json.load(open(D+'_raw_list2.json'))
for r in L2: r['ar']=area2(r['area_heading'])
for r in SL: r['ar']=area_of(r['area_heading'])
byc1=defaultdict(list);byc2=defaultdict(list);byn=defaultdict(list)
for r in SL: byc1[r['code']].append(r);byn[nn(r['name'])].append(('daftar_1',r))
for r in L2: byc2[r['code']].append(r);byn[nn(r['name'])].append(('daftar_2',r))
stations=[];code2id={};collisions=[];code_conflicts=[];area_conflicts=[]
for code in sorted(set(st_by_code)|set(byc1)|set(byc2)):
    e=st_by_code.get(code)
    names=list(e['names']) if e else []
    if len(names)>1: collisions.append((code,dict(e['names'])))
    sname=names[0] if names else None   # name as written in the GAPEKA schedule
    c1=byc1.get(code,[]);c2=byc2.get(code,[])
    ok1=[r for r in c1 if not sname or nn(r['name'])==nn(sname)]
    ok2=[r for r in c2 if not sname or nn(r['name'])==nn(sname)]
    bad=[r for r in c1+c2 if sname and nn(r['name'])!=nn(sname)]
    if bad: code_conflicts.append((code,sname,[r['name'] for r in bad]))
    chosen=None;how=None;src=None
    if ok2: chosen,how,src=ok2[0],'kode','daftar_2'
    elif ok1: chosen,how,src=ok1[0],'kode','daftar_1'
    if not chosen and sname and (c1 or c2):
        import difflib
        def norm(x): return nn(re.sub(r'\(.*?\)|bandara|internasional','',x.lower()))
        best=max(((difflib.SequenceMatcher(None,norm(sname),norm(r['name'])).ratio(),i,r) for i,r in enumerate(c2+c1)),key=lambda z:(z[0],-z[1]))
        if best[0]>=0.85:
            chosen,how=best[2],'kode (ejaan nama berbeda)'; src='daftar_2' if best[2] in c2 else 'daftar_1'
            bad=[r for r in bad if r is not best[2]]
            code_conflicts[:]=[c for c in code_conflicts if c[0]!=code]
            if bad: code_conflicts.append((code,sname,[r['name'] for r in bad]))
    if not chosen and sname:
        cands={}
        for sr,r in byn.get(nn(sname),[]): cands[(sr,r['code'])]=(sr,r)
        codes={k[1] for k in cands}
        if len(codes)==1:
            sr,r=next((v for k,v in cands.items() if k[0]=='daftar_2'),next(iter(cands.values())))
            chosen,how,src=r,'nama (kode berbeda)',sr
    ar=chosen['ar'] if chosen else (None,None)
    cand_areas=None
    if ok1 and ok2 and ok1[0]['ar'][0]!=ok2[0]['ar'][0] and not ok1[0]['ar'][0].startswith('DIVRE3/4'):
        cand_areas={'daftar_1':ok1[0]['ar'][0],'daftar_2':ok2[0]['ar'][0]}
        ar=(None,None)
    if ok1 and ok2 and ok1[0]['ar'][0]!=ok2[0]['ar'][0] and not ok1[0]['ar'][0].startswith('DIVRE3/4'):
        area_conflicts.append((code,sname,ok1[0]['ar'][0],ok2[0]['ar'][0]))
    stations.append({'id':f'STN-{code}','code':code,'name':sname or (chosen['name'] if chosen else None),
        'area':ar[0],'island':ar[1],'kab_kota':chosen['kab_kota'] if chosen else None,
        'provinsi':chosen.get('provinsi') if chosen else None,
        'layanan_note':chosen.get('layanan') if chosen else None,
        'area_source':src if ar[0] else None,'area_candidates_conflict':cand_areas,'area_match':how,'master_code':(chosen['code'] if chosen and chosen['code']!=code else None),
        'in_master_list':bool(chosen),'in_schedules':bool(e),'schedule_regions':sorted(e['regions']) if e else [],
        'code_conflict_with':[r['name'] for r in bad] or None,'lat':None,'lon':None})
    code2id[code]=f'STN-{code}'
rescued=[(s_['code'],s_['master_code'],s_['name']) for s_ in stations if s_['area_match']=='nama (kode berbeda)']
# ---------- overrides hasil verifikasi manual ----------
# data/station_overrides.json berisi koreksi area/island/kab_kota untuk stasiun yang tidak
# tercantum pada daftar sumber. Tanpa ini, rebuild akan menghapus koreksi tersebut.
_ov_path=D+'station_overrides.json'
if os.path.exists(_ov_path):
    _ov={o['code']:o for o in json.load(open(_ov_path))}
    for s_ in stations:
        o=_ov.get(s_['code'])
        if o:
            s_['area']=o['area']; s_['island']=o.get('island')
            if o.get('kab_kota'): s_['kab_kota']=o['kab_kota']
            s_['area_source']=o.get('area_source','admin'); s_['area_match']=o.get('area_match')
            s_['area_candidates_conflict']=None
    area_conflicts=[c for c in area_conflicts if c[0] not in _ov]
    print(f'overrides diterapkan: {len(_ov)}')
sched=[];routes=[]
for t in trains:
    for s in t['stops']:
        s['station_id']=code2id[s['code']]
    routes.append({'train_id':t['id'],'stations':[s['station_id'] for s in t['stops']]})
# areas traversed (only where station has area from master list)
amap={s['id']:s['area'] for s in stations}
for t in trains:
    t['areas']=sorted({amap[s['station_id']] for s in t['stops'] if amap.get(s['station_id'])})
    t['areas_unmapped_stations']=sorted({s['code'] for s in t['stops'] if not amap.get(s['station_id'])})
    t['n_stops']=len(t['stops'])
# ---------- write ----------
tr_out=[{k:v for k,v in t.items() if k!='stops'} for t in trains]
for t in tr_out: pass
for t in trains:
    for s in t['stops']:
        sched.append({'train_id':t['id'],**{k:s[k] for k in ('seq','station_id','code','arr','day_arr','dep','day_dep','kind','note','raw','flags')}})
json.dump(tr_out,open(D+'trains.json','w'),ensure_ascii=False)
json.dump(stations,open(D+'stations.json','w'),ensure_ascii=False)
json.dump(sched,open(D+'schedules.json','w'),ensure_ascii=False)
json.dump(routes,open(D+'routes.json','w'),ensure_ascii=False)
cats={'jarak_jauh':'Kereta Api Jarak Jauh','commuter':'Commuter Line','lokal':'Kereta Lokal / Perkotaan','bandara':'Kereta Bandara','barang':'Kereta Barang','dinas':'Kereta Dinas (Rangkaian & Lokomotif)'}
json.dump([{'id':k,'name':v,'count':sum(1 for t in tr_out if t['category']==k)} for k,v in cats.items()],open(D+'train_categories.json','w'),ensure_ascii=False)
json.dump(sorted({(s['area'],s['island']) for s in stations if s['area']}),open(D+'operational_areas.json','w'),ensure_ascii=False)
# ---------- report ----------
rep={'trains_total':len(trains),'per_region':Counter(t['region_doc'] for t in trains),'per_category':Counter(t['category'] for t in trains),
 'facultative':sum(t['facultative'] for t in trains),'stations_total':len(stations),
 'stations_in_master':sum(s['in_master_list'] for s in stations),'stations_in_schedules':sum(s['in_schedules'] for s in stations),
 'schedule_codes_not_in_master':sorted(s['code'] for s in stations if s['in_schedules'] and not s['in_master_list']),
 'master_not_in_schedules':sum(1 for s in stations if s['in_master_list'] and not s['in_schedules']),
 'code_name_collisions':collisions,'duplicate_train_ids':dups,'day_offset_mismatch':mism[:20],'n_day_mismatch':len(mism),
 'flags':Counter(f for t in trains for s in t['stops'] for f in s['flags']),
 'kinds':Counter(s['kind'] for t in trains for s in t['stops']),
 'trains_without_stops':[t['id'] for t in trains if not t['stops']],
 'schedule_rows':len(sched),'rescued_by_name':rescued,'code_conflicts':code_conflicts,'area_conflicts':area_conflicts,'by_source':Counter(s['area_source'] for s in stations if s['in_schedules']),'still_unmapped':sorted((s['code'],s['name']) for s in stations if s['in_schedules'] and not s['area'])}
json.dump(rep,open(D+'_report.json','w'),ensure_ascii=False,indent=1,default=dict)
print(json.dumps(rep,ensure_ascii=False,indent=1,default=dict)[:5000])
