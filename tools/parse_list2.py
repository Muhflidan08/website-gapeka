import re,json
rows=[];area=None;island=None
for ln in open('/mnt/user-data/uploads/daftar_stasiun_kereta_api_aktif_di_indonesia.md',encoding='utf8'):
    ln=ln.rstrip('\n')
    m=re.match(r'^###\s+\d+\.\s+(.+)$',ln)
    if m: area=m[1]; continue
    m=re.match(r'^##\s+(I+)\.\s+(.+)$',ln)
    if m: island=m[2]; continue
    if ln.startswith('|') and area:
        c=[x.strip() for x in ln.strip().strip('|').split('|')]
        if len(c)>=5 and re.match(r'^\d+$',c[0]):
            rows.append({'area_heading':area,'island_heading':island,'name':c[1],'code':c[2],'kab_kota':c[3],'provinsi':c[4]})
json.dump(rows,open('../data/_raw_list2.json','w'),ensure_ascii=False)
from collections import Counter
print(len(rows),Counter(r['area_heading'] for r in rows))
print(len({r['code'] for r in rows}),'unique codes')
