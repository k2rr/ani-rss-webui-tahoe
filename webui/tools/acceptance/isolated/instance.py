import json, urllib.request as request, urllib.parse as parse, uuid, os, pathlib, time
from pathlib import Path
here=Path(__file__).resolve().parent
if not __debug__ or os.environ.get('ANI_LOCAL_LAB') != str(here):
    raise SystemExit('只支持由 exercise.py 启动的临时实例')
base=here/'sandbox'
host='http://127.0.0.1:18789/'
opener=request.build_opener(request.ProxyHandler({}))
def raw(path,data=None,method='POST',auth=None,contentType='application/json',headers=None):
    assert path.startswith(('api/','assets/','apple-player/','index.html','sw.js')) or path == ''
    h={'Content-Type':contentType}
    if auth:h['Authorization']=auth
    if headers:h.update(headers)
    if data is not None and not isinstance(data,bytes):data=json.dumps(data).encode('utf-8')
    req=request.Request(host+path,data=data,headers=h,method=method)
    return opener.open(req, timeout=30)
def post(path,data=None,method='POST',auth=None):
    r=json.load(raw('api/'+path,data,method,auth))
    if r.get('code')!=200:raise Exception((path,r['code'],str(r.get('message'))[:90]))
    return r.get('data')
def login():
    return post('login',json.loads((base/'account.json').read_text()))
def upload(path,filename,content,auth):
    assert path in ('plugins/upload','importBackup') and '/' not in filename and '"' not in filename
    b='----'+uuid.uuid4().hex
    data=('--'+b+'\r\nContent-Disposition: form-data; name="file"; filename="'+filename+'"\r\nContent-Type: application/octet-stream\r\n\r\n').encode()+content+('\r\n--'+b+'--\r\n').encode()
    r=json.load(raw('api/'+path,data,'POST',auth,'multipart/form-data; boundary='+b))
    assert r['code']==200,(path,r.get('message','')[:80])
    return r.get('message')
