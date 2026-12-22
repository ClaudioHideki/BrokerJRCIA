"""Replace only the pinned Zero worker. Never render its environment or restart the stack."""
import copy, http.client, json, socket, subprocess, sys, time
from urllib.parse import quote

name = 'jrc-broker-broker-ophydn-worker-1'
original = 'sha256:fbe1bd7191bc08fb6eea3c663cf011e6b80fadc661a82204a7aa93b5af198846'
entry = ['node', 'apps/api/dist/commands/messaging-worker.js','--watch']

def cli(*args):
    return subprocess.check_output(['docker', *args],text=True,stderr=subprocess.DEVNULL).strip()

def inspect(ref):
    return json.loads(cli('inspect',ref))[0]

def require(ok,stage):
    if not ok: raise RuntimeError(stage)

class Local(http.client.HTTPConnection):
    def connect(self):
        self.sock=socket.socket(socket.AF_UNIX,socket.SOCK_STREAM)
        self.sock.settimeout(30)
        self.sock.connect('/var/run/docker.sock')

def swap(image):
    a=inspect(name)
    conf=copy.deepcopy(a['Config'])
    host=copy.deepcopy(a['HostConfig'])
    require(a['Image']==original and a['State']['Health']['Status']=='healthy' and conf['Entrypoint']==entry,'base')
    require(not a['Mounts'] and host['ReadonlyRootfs'] and not host['Privileged'] and conf['User']=='node','isolation')
    require(not host.get('Binds') and not host.get('PortBindings') and not host.get('Devices'),'mounts')
    env=dict(x.split('=',1) for x in conf['Env'])
    require(env.get('BRANEF_PERMANENT_REENTRY_SCOPE','').endswith('/13') and env.get('AUTOMATION_RUNTIME_V2_ENABLED')=='true' and 'BRANEF_REALTIME' not in env,'scope')
    require(image.startswith('jrc-branef-rt:') and inspect(image)['Config']['User']=='node','image')
    new_id=inspect(image)['Id']
    require(original!=new_id,'image identity')
    conf['Image']=image
    conf['Hostname']=''
    conf['Env'].append('BRANEF_REALTIME=1')
    conf['Labels']['com.docker.compose.image']=new_id
    networks={k:{'Aliases':v['Aliases']} for k,v in a['NetworkSettings']['Networks'].items()}
    require(len(networks)==2 and all(k.startswith('jrc-broker-broker-ophydn_') for k in networks),'networks')
    tmp=name+'-candidate'
    old=name+'-previous-'+a['Id'][:10]
    require(not cli('ps','-aq','--filter','name=^/'+old+'$'),'rollback name in use')
    # Only copy the worker's existing isolation and configuration, in memory, to the local engine.
    conn=Local('localhost')
    conn.request('POST','/containers/create?name='+quote(tmp),json.dumps({**conf,'HostConfig':host,'NetworkingConfig':{'EndpointsConfig':networks}}),{'Content-Type':'application/json'})
    response=conn.getresponse()
    require(response.status==201,'stage')
    staged=json.loads(response.read())['Id']
    conn.close()
    b=inspect(staged)
    require(b['State']['Status']=='created' and b['Image']==new_id and b['Config']['Entrypoint']==entry,'staged worker')
    require(set(b['Config']['Env'])==set(conf['Env']) and b['Config']['Healthcheck']==conf['Healthcheck'],'configuration')
    for key in ['ReadonlyRootfs','CapDrop','SecurityOpt','Memory','NanoCpus','Tmpfs','RestartPolicy','NetworkMode']:
        require(b['HostConfig'][key]==host[key],key)
    print('STAGED',staged[:12],flush=True)
    require(inspect(name)['Id']==a['Id'],'worker changed')
    # No forced stop. The Node handler drains each pending claim before exiting.
    cli('stop','--time','-1',a['Id'])
    try:
        stopped=inspect(a['Id'])['State']
        require(not stopped['Running'] and stopped['ExitCode']==0,'old process did not drain')
        cli('rename',a['Id'],old)
        cli('rename',staged,name)
        cli('start',staged)
        for _ in range(48):
            cur=inspect(staged)
            require(cur['State']['Running'] and cur['RestartCount']==0,'startup')
            if cur['State']['Health']['Status']=='healthy':
                require(set(cur['NetworkSettings']['Networks'])==set(networks),'network mismatch')
                print('HEALTHY',staged[:12],'rollback',old,flush=True)
                return
            time.sleep(2)
        raise RuntimeError('health timeout')
    except BaseException:
        if inspect(staged)['State']['Running']: cli('stop','--time','-1',staged)
        if inspect(staged)['Name']=='/'+name: cli('rename',staged,tmp)
        if inspect(a['Id'])['Name']!='/'+name: cli('rename',a['Id'],name)
        cli('start',a['Id'])
        print('ROLLED BACK',flush=True)
        raise

if __name__=='__main__':
    swap(sys.argv[1])
