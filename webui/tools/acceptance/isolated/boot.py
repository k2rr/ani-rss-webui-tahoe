"""Local test service. This command has no option for a remote host or real configuration."""
from pathlib import Path
import os, json, secrets, socket, hashlib, shutil
root = Path(__file__).resolve().parent
if os.environ.get('ANI_LOCAL_LAB') != str(root): raise SystemExit('请使用 exercise.py 在临时目录启动')
os.chdir(root)
os.umask(0o077)
base = root/'sandbox'
home = base/'home'
cfg = base/'config'
tmp = base/'tmp'
for d in (base, home, cfg, tmp,base/'registry'):
    d.mkdir(exist_ok=True,mode=0o700)
port = 18789
with socket.socket() as sock:
    sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
    sock.bind(('127.0.0.1',port))
(hosts:=base/'hosts').write_text('127.0.0.1 localhost\n::1 localhost\n')
if not (cfg/'config.v2.json').exists():
    sample=secrets.token_hex(18)
    (base/'login-text').write_text(sample)
    cred = {'username':'studio-test','password':hashlib.md5(sample.encode()).hexdigest()}
    (base/'account.json').write_text(json.dumps(cred))
    (cfg/'config.v2.json').write_text(json.dumps({'login':cred,'multiLoginForbidden':False,'configBackup':False,'updateTotalEpisodeNumber':False,'rssSleepMinutes':60,'tmdb':False,'mikan':False,'downloadToolHost':'http://127.0.0.1:18791'}))
if not (cfg/'ani.v2.json').exists():
    (cfg/'ani.v2.json').write_text('[]')
if not (base/'registry/plugins.json').exists():
    (base/'registry/plugins.json').write_text(json.dumps({'tags':['WebUI'],'plugins':[]}))
assert hashlib.sha256((root/'ani-rss.jar').read_bytes()).hexdigest() == 'e42594c0588ab3f2f87ab2e3cf5d9f627eef0c7959d9ed842f3700571ebdde8e'
java = Path(os.environ.get('JAVA_HOME',''))/'bin/java' if os.environ.get('JAVA_HOME') else Path(shutil.which('java')).resolve()
cmd = [str(java),'-Xmx384m','-Xms32m','-XX:TieredStopAtLevel=1','--enable-native-access=ALL-UNNAMED',
    '--add-opens=java.base/java.net=ALL-UNNAMED','--add-opens=java.base/sun.net.www.protocol.https=ALL-UNNAMED',
    '-Djava.awt.headless=true','-Duser.home='+str(home),'-Djava.io.tmpdir='+str(tmp),'-Dfile.encoding=UTF-8','-Djdk.net.hosts.file='+str(hosts),
    '-jar',str(root/'ani-rss.jar'),'--config='+str(cfg),'--server.address=127.0.0.1','--server.port='+str(port),
    '--ani-rss.plugins-source=http://127.0.0.1:18790/plugins.json','--ani-rss.themes-source=http://127.0.0.1:18790/themes.json']
os.umask(0o077)
os.chdir(base)
(base/'pid').write_text(str(os.getpid()))
with (base/'startup.log').open('a') as f:
    os.dup2(f.fileno(),1); os.dup2(f.fileno(),2)
os.execve(str(java),cmd,{'HOME':str(home),'CONFIG':str(cfg),'PATH':'/usr/bin:/bin:/usr/sbin:/sbin','LANG':'en_US.UTF-8','TMPDIR':str(tmp)})
