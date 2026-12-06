import re
TIME=r'\d{1,2}:\d{2}'
def tmin(s):
    h,m=s.split(':'); return int(h)*60+int(m)
def unroll(times):
    """times: list of 'HH:MM' or None -> day offsets assuming chronological order"""
    out=[];day=0;prev=None
    for t in times:
        if t is None: out.append(None); continue
        v=tmin(t)
        if prev is not None and v<prev-1: day+=1   # allow tiny equal
        out.append(day); prev=v
    return out
