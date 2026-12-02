import json,sys
rows=json.load(open(sys.argv[1]))
def q(a,p):
    a=sorted(a)
    if not a: return None
    i=(len(a)-1)*p;k=int(i);return a[k]+(a[min(k+1,len(a)-1)]-a[k])*(i-k)
def grp(r):
    if r['source']!='smt': return r['source']
    n=r['strict']['tiles']; return 'smt-S' if n<=32 else 'smt-M' if n<=96 else 'smt-L'
G={}
for r in rows:
    for g in {grp(r), 'smt-all' if r['source']=='smt' else None}-{None}: G.setdefault(g,[]).append(r)
order=['smt-S','smt-M','smt-L','smt-all','412','v2-hospital','v2-school']
def dist(name,vals):
    return f"{name}: n={len(vals)} q25/med/q75/q90/max = {q(vals,.25)}/{q(vals,.5)}/{q(vals,.75)}/{q(vals,.9)}/{max(vals) if vals else None}"
out={}
for g in order:
    R=G[g]; S=[r['strict'] for r in R]
    spE=[x['steps'] for s in S for x in s['spurs'] if x['cls']=='empty']
    spEv=[x['steps'] for s in S for x in s['spurs'] if x['cls']=='event']
    spT=[x['steps'] for s in S for x in s['spurs'] if x['cls']=='transition']
    br=[b['depth'] for s in S for b in s['branches']]
    brEmpty=[b['depth'] for s in S for b in s['branches'] if not b['event']]
    det=[d for s in S for d in s['detours']]
    ll=[d for s in S for d in s['loopLens']]
    og=[x for r in R for x in r['dir']['gains']]
    rl=[x['len'] for s in S for x in s['routes']]
    dec=sum(x['decisions'] for s in S for x in s['routes']); fk=sum(x['forks'] for s in S for x in s['routes'])
    nr=sum(r['dir']['noReturn'] for r in R); now=sum(r['dir']['oneWays'] for r in R); noalt=sum(r['dir']['noAlternative'] for r in R)
    tiles=sum(s['tiles'] for s in S)
    print('=====',g,'maps',len(R),'tiles',tiles)
    for name,v in [('spur empty',spE),('spur event',spEv),('spur transition',spT),('branch depth (all)',br),('branch depth (no event)',brEmpty),('detour if loop seg blocked',det),('loop length',ll),('one-way gain (dir)',og),('route length',rl)]:
        print('  '+dist(name,v))
    print(f'  routes={len(rl)} steps/decision={sum(rl)/dec if dec else None:.2f} steps/real-fork={(sum(rl)/fk) if fk else float("nan"):.2f} forks share of decisions={fk/dec if dec else 0:.2f}')
    print(f'  one-ways={now} noReturn={nr} noAlternative={noalt}')
    out[g]=dict(spur_empty=spE,spur_event=spEv,branch=br,detour=det,loop=ll,oneway_gain=og,route=rl,dec=dec,forks=fk,oneways=now,noreturn=nr,noalt=noalt,tiles=tiles)
json.dump(out,open(sys.argv[2],'w'))
