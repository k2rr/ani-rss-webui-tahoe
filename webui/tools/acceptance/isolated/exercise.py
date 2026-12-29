"""只在临时目录启动固定版本、固定环回地址的 ANI-RSS，退出时销毁测试数据。"""
import argparse
import contextlib
import functools
import hashlib
import http.server
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path

tools = Path(__file__).resolve().parent
web = tools.parents[2]
artifacts = web / 'dist-rc'
runner = argparse.ArgumentParser(description=__doc__)
runner.add_argument('--jar', type=Path, required=True, help='未改动的 ANI-RSS 4.1.7 服务 JAR')
runner.add_argument('--webplayer', type=Path, required=True, help='锁定版本的 webplayer 目录')
runner.add_argument('--legacy', type=Path, help='可选的 local.3 回退包')
runner.add_argument('--fixture', action='store_true', help='另需预先生成目标为 fixture-only/ui-test 的本地模拟商店包')
runner.add_argument('--store', action='store_true', help='在隔离服务中验证正式包及其本地索引，全程不联网安装')
runner.add_argument('--previous', type=Path, help='可选的 0.9.0 菜单版，用于 --store 升级回退验证')
runner.add_argument('--lifecycle-only', action='store_true', help='跳过浏览器和视频')
runner.add_argument('--audio-only', action='store_true', help='只跑两条音轨的启动与切换，模拟浏览器延迟分发首个音频片段')
runner.add_argument('--check-pcm', action='store_true', help='仅在无声 Chromium 内检查两条 AAC 解码后的左右声道')
args = runner.parse_args()
if (args.store and args.fixture) or (args.previous and not args.store):
    runner.error('请单独使用 --fixture 或 --store [--previous 菜单版.jar]')
if args.check_pcm:
    if args.lifecycle_only:
        runner.error('--check-pcm 需要浏览器')
    args.audio_only = True
backend = args.jar.resolve(strict=True)
player = args.webplayer.resolve(strict=True)
legacy = args.legacy.resolve(strict=True) if args.legacy else None
ffmpeg = os.environ.get('FFMPEG') or shutil.which('ffmpeg')

def digest(filename):
    return hashlib.sha256(filename.read_bytes()).hexdigest()

if not __debug__:
    raise SystemExit('请使用启用了断言的 Python')
if digest(backend) != 'e42594c0588ab3f2f87ab2e3cf5d9f627eef0c7959d9ed842f3700571ebdde8e':
    raise SystemExit('服务端 JAR 摘要不同')
if digest(player / 'tools/together-server.mjs') != '85d64d5306dadc4d63958a92da8c4eb91ad5921b2eb26ca28a5152e2ec226718':
    raise SystemExit('请使用 shared/appProfile.ts 中 PLAYER_SOURCE 指定的播放器提交')
if legacy and digest(legacy) != 'c60c5754f320bdccd264d4b9422dabf46c28a71c5d9d78e5a9fbc16f2af2622a':
    raise SystemExit('旧版本的摘要不同')
if not args.lifecycle_only and not ffmpeg:
    raise SystemExit('需要 ffmpeg 生成静音测试片')
if args.fixture:
    fixture = json.loads((artifacts / 'store/plugins.json').read_text())['plugins'][0]
    assert (fixture['owner'], fixture['repo'], fixture['version']) == ('fixture-only','ui-test','1.0.0')
if args.store:
    release = json.loads((artifacts / 'store/plugins.json').read_text())['plugins'][0]
    assert release['id'] == 'ani-rss-plugin-webui-tahoe' and release['filename'] == release['id'] + '.jar'
    assert release['owner'] and release['repo'] and release['owner'] != 'fixture-only'
    with zipfile.ZipFile(artifacts / 'store' / release['filename']) as package:
        assert json.loads(package.read('plugin.json')) == release
    if args.previous and digest(args.previous) != '18ab8950e2d38b3fcc4476d736c631198d377894bffdc4de5bfdf83bbf609f85':
        raise SystemExit('菜单版摘要不一致')

def check_ports():
    for port in [18789,18790,18791,18793]:
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(('127.0.0.1',port))

def media_files(directory):
    subtitle = directory / 'proof.srt'
    subtitle.write_text('1\n00:00:00,100 --> 00:00:06,600\n即将抵达海岸 · 第 1 集\n\n2\n00:00:06,900 --> 00:00:17,800\nThe blue horizon · 02\n')
    def encode(*flags):
        subprocess.run([ffmpeg,'-v','error','-nostdin',*flags], cwd=directory,check=True)
    # 两个不同的宽带测试信号。第一轨只有左声道，第二轨只有右声道，便于识别实际切换。
    audio = ['-f','lavfi','-i','anullsrc=r=48000:cl=stereo']
    if args.check_pcm:
        audio = ['-f','lavfi','-i','anoisesrc=r=48000:a=0.09:s=34,pan=stereo|c0=c0|c1=0*c0',
                 '-f','lavfi','-i','anoisesrc=r=48000:a=0.09:s=53,pan=stereo|c0=0*c0|c1=c0']
    encode('-f','lavfi','-i','testsrc2=size=960x540:rate=24',*audio,
           '-map','0:v','-map','1:a','-map','2:a' if args.check_pcm else '1:a','-t','18','-c:v','libx264','-preset','veryfast','-threads','2',
           '-pix_fmt','yuv420p','-g','48','-c:a','aac','-metadata:s:a:0','language=chi','-metadata:s:a:1','language=jpn','proof.mkv')
    encode('-i','proof.mkv','-map','0:v','-map','0:a:0','-c','copy','-movflags','+faststart','proof.mp4')
    encode('-i','proof.srt','proof.ass')

class Catalog(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def do_GET(self):
        if self.path.split('?')[0] not in ('/plugins.json','/themes.json'):
            self.send_error(404)
            return
        super().do_GET()

def browsers(work):
    for key in ('DARK','SW','ENGINE','PATHMODE','W','H','ROOT','LABEL','AXE','KEYS','MORE','REDUCE','AUDIO_DELAY','REJECT_AUDIO','CHECK_PCM'):
        os.environ.pop(key,None)
    def run(script, *params, **env):
        subprocess.run(['node',str(tools/(script+'.mjs')),*params],cwd=work,
                       env={**os.environ,**env},check=True,timeout=180)
    if args.check_pcm:
        run('media','mkv','ass',LABEL='pcm-delay',W='390',H='844',AUDIO_DELAY='160',CHECK_PCM='1')
        run('media','mkv','srt',LABEL='pcm-refused',W='390',H='844',REJECT_AUDIO='1',CHECK_PCM='1')
        return
    run('media','mkv','ass',LABEL='audio-delay',W='390',H='844',AUDIO_DELAY='160')
    run('media','mkv','srt',LABEL='audio-refused',W='390',H='844',REJECT_AUDIO='1')
    if args.audio_only:
        return
    run('real','initial',PATHMODE='root',SW='1')
    run('real','initial')
    run('real','initial',PATHMODE='index',ENGINE='webkit',DARK='1')
    run('real','change')
    run('real','receipts')
    run('real','receipts',PATHMODE='index',ENGINE='webkit',DARK='1')
    run('real','passkey')
    run('media','none','none',LABEL='mediaMissing')
    for label,engine,w,h,video,sub in [
        ('mediaWide','chromium',1320,850,'mkv','srt'), ('mediaSmall','chromium',390,844,'mkv','ass'),
        ('mediaWK','webkit',390,844,'mp4','srt'), ('mediaXS','chromium',320,692,'mkv','srt'),
        ('mediaLand','chromium',844,390,'mkv','srt')]:
        run('media',video,sub,ENGINE=engine,LABEL=label,W=str(w),H=str(h),KEYS='1',MORE='1',AXE='1')
    run('rooms')
    run('rooms',ENGINE='webkit')

def execute(work, cleanup):
    os.umask(0o077)
    lab = work / 'isolated'
    data = lab / 'sandbox'
    registry = data / 'registry'
    registry.mkdir(parents=True)
    (registry/'plugins.json').write_text('{"tags":["WebUI"],"plugins":[]}')
    (registry/'themes.json').write_text('[]')
    for file in ('boot.py','instance.py','lifecycle.py'):
        shutil.copyfile(tools/file,lab/file)
    shutil.copyfile(backend,lab/'ani-rss.jar')
    channels = ['store'] if args.store else (['acceptance','store'] if args.fixture else ['acceptance'])
    for channel in channels:
        shutil.copytree(artifacts/channel,work/'packages'/channel)
    if args.previous:
        (work/'packages/acceptance').mkdir()
        shutil.copyfile(args.previous,work/'packages/acceptance/ani-rss-webui-appui.jar')
    os.environ['ANI_TEST_MARKER'] = ('|'.join([release['id'],release['version'],'store',release['owner'],release['repo']])
                                     if args.store else 'ani-rss-webui-appui|0.9.0|acceptance||')
    if legacy:
        (work/'legacy').mkdir()
        shutil.copyfile(legacy,work/'legacy/ani-rss-plugin-webui-apple-local.jar')
    os.environ.update(ANI_LOCAL_LAB=str(lab),LOCAL_WEBPLAYER=str(player))
    sys.path.insert(0,str(lab))
    import lifecycle as service
    check_ports()
    httpd=http.server.ThreadingHTTPServer(('127.0.0.1',18790),functools.partial(Catalog,directory=registry))
    threading.Thread(target=httpd.serve_forever,daemon=True).start()
    cleanup.callback(httpd.server_close)
    cleanup.callback(httpd.shutdown)
    def stop():
        for child in service.processes:
            if child.poll() is None:
                child.terminate()
                try:
                    child.wait(timeout=40)
                except subprocess.TimeoutExpired:
                    child.kill()
                    child.wait()
    cleanup.callback(stop)
    service.start()
    service.check('stock')
    if args.store:
        if args.previous and not args.audio_only:
            service.install('rc')
            service.catalog()
            service.check_distinct_packages()
        service.catalog()
        service.install('store')
        row = next(x for x in service.check('store') if x['filename'] == service.stable.name)
        for key in ('id','filename','version','owner','repo','description','name','minVersion'):
            assert row[key] == release[key], key
        assert not row.get('hasUpdate') and row['installedVersion'] == release['version']
        if not args.audio_only:
            # 仅模拟更新提示，绝不向 GitHub 发送安装请求。
            major,minor,patch=release['version'].split('.')
            newer=f'{major}.{minor}.{int(patch)+1}'
            service.catalog(version=newer)
            row=next(x for x in service.check('store') if x['filename']==service.stable.name)
            assert row['installedVersion']==release['version'] and row['version']==newer and row['hasUpdate']
            print('Tahoe same filename upgrade detected:',release['version'],'->',newer,flush=True)
            service.catalog()
            if args.previous:
                service.install('rc')
                service.check_distinct_packages()
                service.install('store')
            service.uninstall('store')
            service.catalog(False)
            if args.previous:
                service.install('rc')
            service.install('store')
            service.catalog()
            service.check('store')
    elif not args.audio_only:
        if legacy:
            service.install('local')
        service.install('rc')
        service.player()
        service.player(False)
        service.restore()
        if args.fixture:
            service.catalog()
            service.check_distinct_packages()
            service.install('store')
            service.uninstall('store')
            service.catalog(False)
        else:
            service.uninstall('rc')
        if legacy:
            service.install('local')
    if not args.store:
        service.install('rc')
    if args.lifecycle_only:
        return
    media_files(data)
    proxy=subprocess.Popen(['node',str(tools/'proxy.mjs')],cwd=work)
    cleanup.callback(proxy.wait)
    cleanup.callback(proxy.terminate)
    for _ in range(90):
        if proxy.poll() is not None:
            raise RuntimeError('测试代理启动失败')
        try:
            with socket.create_connection(('127.0.0.1',18793),timeout=.2):
                break
        except OSError:
            time.sleep(.05)
    else:
        raise RuntimeError('未连接到测试代理')
    for path in ['records','proofs']:
        (work/path).mkdir()
    browsers(work)
    out=Path(tempfile.mkdtemp(prefix='test-',dir=artifacts))
    for path in ['records','proofs']:
        shutil.copytree(work/path,out/path)
    print('浏览器记录保存在',out)

if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='ani-ui-') as workdir, contextlib.ExitStack() as cleanup:
        execute(Path(workdir).resolve(),cleanup)
