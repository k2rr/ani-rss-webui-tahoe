from instance import *
import subprocess,signal,sys,socket,zipfile,hashlib,io,contextlib,re
processes=[]
rc=here.parent
local=rc/'legacy'/'ani-rss-plugin-webui-apple-local.jar'
out=rc/'packages'
preview=out/'acceptance/ani-rss-webui-appui.jar'
stable=out/'store/ani-rss-plugin-webui-tahoe.jar'
def ping():
    msg=json.load(raw('api/ping',method='GET'))
    assert msg['code']==200
    return msg.get('data') or str(uuid.UUID(msg['message']))
def digest(file):return hashlib.sha256(file.read_bytes()).hexdigest()
def verify_sandbox():
    assert host=='http://127.0.0.1:18789/' and base==(rc/'isolated/sandbox').resolve()
    pid=int((base/'pid').read_text())
    ps=subprocess.check_output(['ps','-p',str(pid),'-o','command=']).decode()
    assert pid>2 and str(here/'ani-rss.jar') in ps and '--config='+str(base/'config') in ps and '--server.address=127.0.0.1 --server.port=18789' in ps
    return pid
def stop():
    pid=verify_sandbox()
    os.kill(pid,signal.SIGTERM)
    for i in range(600):
        for p in processes:p.poll()
        try:os.kill(pid,0)
        except ProcessLookupError:break
        time.sleep(.1)
    else:raise RuntimeError('Sandbox shutdown timed out')
def start():
    p=subprocess.Popen([sys.executable,str(here/'boot.py')],cwd=here,start_new_session=True,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    processes.append(p)
    for i in range(420):
        if p.poll() is not None:raise RuntimeError('Sandbox did not start')
        try:
            if ping():return
        except Exception:pass
        time.sleep(.16)
    raise RuntimeError('Sandbox startup timeout')
def restart():
    old=ping();stop();start()
    assert old!=ping()
def check(tag=None):
    verify_sandbox()
    t=login()
    v=post('about',auth=t)['version']
    assert v=='4.1.7'
    assert post('listAni',auth=t)['total']==0
    c=post('config',auth=t)
    assert c.get('downloadToolHost')=='http://127.0.0.1:18791'
    m=post('plugins?refresh=true',auth=t)['plugins']
    body=raw('index.html',method='GET').read()
    installed=[(row['filename'],row['installedVersion']) for row in m if row.get('installed')]
    if tag:
        if tag=='stock':
            assert not any(x[0].startswith('ani-rss-') for x in installed)
            assert b'ani-rss-webui' not in body
        else:
            jar={'local':local,'rc':preview,'store':stable}[tag]
            assert len([x for x in installed if x[0]==jar.name])==1
            assert [row['filename'] for row in m if row.get('installed') and row.get('type')=='webui']==[jar.name]
            assert all(not (base/'config/plugins'/other.name).exists() for other in (local,preview,stable) if other!=jar)
            assert digest(jar)==digest(base/'config/plugins'/jar.name)
            with zipfile.ZipFile(jar) as archive:
                assert archive.read('META-INF/resources/index.html')==body
                for matcher in re.findall(rb'(?:src|href)="(?:\./)?(assets/[^"]+)"',body):
                    fn=matcher.decode()
                    assert raw(fn,method='GET').read()==archive.read('META-INF/resources/'+fn)
                assert raw('apple-player/play.html',method='GET').read()==archive.read('META-INF/resources/apple-player/play.html')
    print('4.1.7 / login / config / subscriptions=0 / server assets OK',tag,installed,flush=True)
    return m
def install(kind):
    verify_sandbox()
    f={'local':local,'rc':preview,'store':stable}[kind]
    if kind=='local':assert digest(f)=='c60c5754f320bdccd264d4b9422dabf46c28a71c5d9d78e5a9fbc16f2af2622a'
    t=login()
    print('Upload',kind,digest(f),flush=True)
    upload('plugins/upload',f.name,f.read_bytes(),t)
    restart()
    check(kind)
def uninstall(kind):
    verify_sandbox()
    f={'local':local,'rc':preview,'store':stable}[kind]
    post('plugins/delete?filename='+f.name,auth=login())
    restart()
    check('stock')
def catalog(enabled=True,version=None):
    verify_sandbox()
    data=json.loads((stable.parent/'plugins.json').read_bytes()) if enabled else {'tags':['WebUI'],'plugins':[]}
    if version:
        data['plugins'][0]['version']=version
    (base/'registry/plugins.json').write_text(json.dumps(data))

def check_distinct_packages():
    rows=check('rc')
    old=next(x for x in rows if x['filename']==preview.name)
    new=next(x for x in rows if x['filename']==stable.name)
    assert old['installedVersion']=='0.9.0' and not old.get('hasUpdate')
    assert not new.get('installed') and not new.get('hasUpdate') and new['version']=='1.0.0'
    print('0.9.0 and Tahoe have distinct IDs. Initial switch requires installation.',flush=True)
def player(add=True):
    verify_sandbox()
    f='private-fixture-player.jar'
    if add:
        data=io.BytesIO()
        with zipfile.ZipFile(data,'w') as z:
            z.writestr('plugin.json',json.dumps(dict(id='private-fixture-player',name='Test Only',version='1.0.0',type='player')))
            z.writestr('META-INF/resources/player/play.html','<p>independent-player-fixture</p>')
        upload('plugins/upload',f,data.getvalue(),login())
    else:post('plugins/delete?filename='+f,auth=login())
    restart()
    if add:assert opener.open(host+'player/play.html').read()==b'<p>independent-player-fixture</p>'
    check('rc')
def restore():
    verify_sandbox()
    t=login()
    data=raw('api/exportBackup',method='GET',auth=t).read()
    pkg=preview.name
    (base/'rc-backup.zip').write_bytes(data)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        print('Synthetic backup',z.namelist()[:15],flush=True)
        assert 'plugins/'+pkg in z.namelist()
    post('plugins/delete?filename='+pkg,auth=t)
    assert not (base/'config/plugins'/pkg).exists()
    upload('importBackup','rc-backup.zip',data,t)
    assert (base/'config/plugins'/pkg).exists()
    restart()
    check('rc')
if __name__=='__main__':
    for arg in sys.argv[1:]:
        if arg in ['local','rc','store']:install(arg)
        elif arg in ['stop','start','restart','check','restore']:globals()[arg]()
        elif arg.startswith('uninstall-'):uninstall(arg[10:])
        elif arg in ['publish-fixture','clear-fixture']:catalog(arg=='publish-fixture')
        elif arg in ['add-player','del-player']:player(arg=='add-player')
        elif arg.startswith('check-'):check(arg[6:])
        else:raise ValueError(arg)
