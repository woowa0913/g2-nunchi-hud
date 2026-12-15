"""Collect only the synthetic simulator lens alpha plane. No camera, desktop or mic."""
from pathlib import Path
from urllib.request import urlopen
from PIL import Image,ImageDraw
from io import BytesIO
import time,sys,json,hashlib,math
folder=Path(sys.argv[1])
folder.mkdir(parents=True,exist_ok=True)
url='http://127.0.0.1:9927/api/'
layout=folder/'layout.json'
if sys.argv[2]!='show':
 layout.write_text(json.dumps({'caption':[52,114,176],'advice':180}))
geometry=json.loads(layout.read_text()) if layout.exists() else {'caption':[52,95,136],'advice':146}
top,split,bottom=geometry['caption']
def fetch(route):
 with urlopen(url+route,timeout=1.5) as response:return response.read()
def capture(seconds):
 start=time.monotonic()
 epoch=time.time()
 watch='--trials' in sys.argv
 last_id=0
 poll=0
 completed=None
 last=None
 frame=0
 if watch:(folder/'events.jsonl').write_text('')
 with open(folder/'frames.jsonl','w') as log:
  while time.monotonic()-start<seconds:
   try:
    im=Image.open(BytesIO(fetch('screenshot/glasses'))).getchannel('A')
    assert im.size==(576,288)
    digest=hashlib.sha256(im.tobytes()).hexdigest()[:16]
    at=round(time.monotonic()-start,3)
    if digest!=last:
     im.save(folder/(digest+'.png'))
     last=digest
    areas=[im.crop((0,a,576,b)) for a,b in [(top,split),(split,bottom),(geometry['advice'],285)]]
    print(json.dumps(dict(t=at,h=digest,bounds=[area.getbbox() for area in areas])),file=log,flush=True)
    if watch and at>=poll:
     poll=at+1
     entries=json.loads(fetch('console?since_id='+str(last_id)))['entries']
     with open(folder/'events.jsonl','a') as out:
      for e in entries:
       last_id=e['id']
       t=round(e['ts']/1000-epoch,3)
       msg=e['message']
       if t<-.5 or not msg.startswith(('PARENT_CLIP ','PARENT_RESULT ','PARENT_DONE ','PARENT_HINT ','PARENT_RECONNECT ','PARENT_ASR_END ')):continue
       print(json.dumps(dict(t=t,msg=msg),ensure_ascii=False),file=out)
       if msg.startswith('PARENT_DONE '):completed=at
    if completed and at>completed+1:break
   except Exception as e:
    print(e,flush=True)
   frame=max(frame+1,math.ceil((time.monotonic()-start)*8))
   time.sleep(max(0,start+frame/8-time.monotonic()))
def report(start=0,end=10000):
 rows=[json.loads(v) for v in (folder/'frames.jsonl').read_text().splitlines() if v]
 scenes=[]
 for row in rows:
  if not scenes or row['h']!=scenes[-1]['h']:scenes.append({**row,'end':row['t']})
  scenes[-1]['end']=row['t']
 selected=[r for r in scenes if start<=r['t']<=end]
 print('samples',len(rows),'timeline',rows[-1]['t'],'changes',len(scenes),'selected',len(selected),'blank inside',[(r['t'],r['end']) for r in scenes if not any(r['bounds'][:2])])
 if not selected:return
 for page in range(0,len(selected),28):
  group=selected[page:page+28]
  step=bottom-top+20
  sheet=Image.new('L',(2*580,math.ceil(len(group)/2)*step),10)
  painter=ImageDraw.Draw(sheet)
  for i,r in enumerate(group):
   x,y=i%2*580,i//2*step
   im=Image.open(folder/(r['h']+'.png'))
   sheet.paste(im.crop((0,top,576,bottom)),(x,y+16))
   painter.text((x+10,y),str(r['t'])+' - '+str(r['end'])+('  advice' if r['bounds'][2] else ''),fill=186)
  sheet.save(folder/('rows'+str(page//28)+'.png'))
if len(sys.argv)>2 and sys.argv[2]=='show':report(*map(float,sys.argv[3:]))
else:
 capture(float(sys.argv[2]))
 report()
